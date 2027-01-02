"use strict";

/**
 * Kesit — GÖMÜLÜ ajan (sıfır kurulum).
 *
 * Ollama / API anahtarı / internet GEREKMEZ.
 * OpenCV ile görüntü etiketleri + transkript kelimeleri birlikte kullanılır.
 * Github'dan indirilen taşınabilir sürümde varsayılan olarak bu çalışır.
 */

const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const campaignEngine = require("./campaign-rules");

let FFMPEG = process.env.KESIT_FFMPEG || "ffmpeg";
try { FFMPEG = process.env.KESIT_FFMPEG || require("./media").FFMPEG || "ffmpeg"; } catch {}
let PYTHON = process.env.KESIT_PYTHON || "python";
try { PYTHON = require("./python").resolvePython(); } catch {}

function isPackagedApp() {
  try { if (require("electron").app?.isPackaged) return true; } catch { /* düz Node testi */ }
  return process.env.KESIT_PACKAGED === "1";
}

function pythonScript(name) {
  /* Paketli EXE'de .py dosyaları app.asar içinde DEĞİL, resources/python altında durur. */
  if (isPackagedApp()) {
    const res = process.env.KESIT_RESOURCES || process.resourcesPath || "";
    return path.join(res, "python", name);
  }
  return path.join(__dirname, "..", "..", "python", name);
}

function killTree(child) {
  if (!child || !child.pid || child.killed) return;
  try {
    if (process.platform === "win32") {
      const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
      killer.on("error", () => { try { child.kill("SIGKILL"); } catch {} });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    try { child.kill("SIGKILL"); } catch {}
  }
}

const STOP = new Set(`
  bir bu şu ve veya ama ile için gibi dan den tan ten mi mu mı mü ne ki da de
  ben sen o biz onlar benim senin bizim onların çok az daha en nasıl neden nerede
  zaman şey insan insanlar video klip canlı yayın evet hayır tamam iyi kötü bugün
  şimdi sonra önce burada orada bu şu biraz sadece gerçekten bence bak dinle gör
  gel git yap oldu değil var yok her herkes hiç birşey
`.trim().split(/\s+/));

function clean(text) {
  return String(text || "").replace(/\s+/g, " ").replace(/[^\p{L}\p{N}\s?!.,'-]/gu, " ").trim();
}

function titleCase(s) {
  return s.replace(/(^|\s)(\p{L})/gu, (_m, p1, c) => p1 + c.toLocaleUpperCase("tr-TR"));
}

function keywords(text, limit = 8) {
  const words = clean(text)
    .toLocaleLowerCase("tr-TR")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w) && !/^\d+$/.test(w));
  const counts = new Map();
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([w]) => w);
}

function makeTitle(text, visualTags, fallback) {
  const sentences = clean(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/[.!?]+$/, "").trim())
    .filter((s) => s.length > 12);
  let base = sentences.sort((a, b) => b.length - a.length)[0] || clean(text) || fallback || "Kesit";
  const words = base.split(/\s+/).filter(Boolean).slice(0, 9);
  base = words.join(" ");
  if (base.length > 68) base = `${base.slice(0, 65).replace(/\s+\S*$/, "")}...`;
  let title = titleCase(base);
  if (visualTags.includes("birden fazla kişi") && !/kişi|arkadaş|ekip/i.test(title)) {
    const short = title.length > 52 ? `${title.slice(0, 49)}...` : title;
    return short;
  }
  return title || "Kesit";
}

function makeDescription(text, visual, visualTags) {
  const first = clean(text).split(/(?<=[.!?])\s+/)[0] || "";
  const vis = visualTags.slice(0, 3).join(", ");
  const parts = [];
  if (vis) parts.push(`Görüntüde ${vis} öne çıkıyor.`);
  if (first) parts.push(first.length > 180 ? `${first.slice(0, 177)}...` : first);
  if (!parts.length && visual) parts.push(visual.slice(0, 180));
  return parts.join(" ").slice(0, 320) || "Bu klip Kesit ile oluşturuldu.";
}

function makeHashtags(text, visualTags, existing, language) {
  const base = language === "tr"
    ? ["kesit", "shorts", "reels", "tiktok", "keşfet", "dikeyvideo"]
    : ["shorts", "reels", "tiktok", "viral", "fyp", "verticalvideo"];
  const visualTagMap = {
    "aydınlık ortam": "aydinlik",
    "karanlık ortam": "gece",
    "canlı renkler": "renkli",
    "soluk renkler": "minimal",
    "sıcak tonlar": "sicakton",
    "soğuk tonlar": "sogukton",
    "doğal tonlar": "dogal",
    "birden fazla kişi": "arkadaslar",
    "bir kişi görünüyor": "konusmacı",
    "kalabalık/detaylı görüntü": "kalabalik",
    "sade görüntü": "sade",
  };
  const raw = [
    ...keywords(text, 5),
    ...visualTags.map((t) => visualTagMap[t]).filter(Boolean),
    ...(existing || []).map((t) => String(t).replace(/^#/, "")),
    ...base,
  ];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let tag = clean(item).replace(/\s+/g, "");
    if (!tag || tag.length < 3 || tag.length > 22) continue;
    tag = `#${tag.replace(/[^\p{L}\p{N}_]/gu, "")}`;
    const key = tag.toLocaleLowerCase("tr-TR");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 10) break;
  }
  return out;
}

function extractOneFrame(ffmpegArgs, out, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let child;
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        if (ok && fs.existsSync(out) && fs.statSync(out).size > 0) resolve(out);
        else resolve(null);
      } catch { resolve(null); }
    };
    try {
      child = spawn(FFMPEG, ffmpegArgs, { windowsHide: true, stdio: "ignore" });
    } catch { finish(false); return; }
    const timer = setTimeout(() => { killTree(child); finish(false); }, timeoutMs);
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

/* Async: ana süreci/UI'ı bloklamaz (eskiden spawnSync ile klip başına saniyelerce kilitleniyordu). */
async function extractFrames({ sourcePath, start, end, count = 2, workDir }) {
  const frames = [];
  const dur = Math.max(0.5, Number(end) - Number(start) || 1);
  const n = Math.max(1, Math.min(3, Number(count) || 2));
  const dir = workDir || process.cwd();
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  for (let i = 0; i < n; i += 1) {
    const ratio = n === 1 ? 0.5 : 0.2 + (0.6 * i) / (n - 1);
    const time = Math.max(0, Number(start) + dur * ratio);
    const out = path.join(dir, `embedded-frame-${Date.now()}-${process.pid}-${i}.jpg`);
    const found = await extractOneFrame([
      "-hide_banner", "-loglevel", "error",
      "-ss", time.toFixed(2), "-i", sourcePath,
      "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "4", "-y", out,
    ], out);
    if (found) frames.push(found);
  }
  return frames;
}

function runVisualTags(frames) {
  return new Promise((resolve) => {
    const scriptPath = pythonScript("visual_tags.py");
    if (!frames.length || !fs.existsSync(scriptPath)) return resolve(null);
    const child = spawn(PYTHON, [
      scriptPath,
      "--frames", frames.join(","),
      "--ffmpeg", FFMPEG,
      "--width", "480",
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { killTree(child); }, 30000);
    child.stdout.on("data", (d) => { out += d.toString(); });
    child.stderr.on("data", (d) => { err += d.toString(); });
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const line = out.split(/\r?\n/).find((l) => l.trim().startsWith("{"));
        resolve(line ? JSON.parse(line) : null);
      } catch {
        resolve(null);
      }
    });
  });
}

async function generateEmbeddedMeta({ clip, sourceName, language, settings, sourcePath, workDir, emit = () => {}, campaignRules = null }) {
  const text = String(clip.text || (clip.words || []).map((w) => w.word || w.text || "").join(" "));
  let visualTags = [];
  let visual = "";
  let visionEngine = null;
  const frames = sourcePath
    ? await extractFrames({ sourcePath, start: clip.start, end: clip.end, count: Number(settings?.metaAgentFrames) || 2, workDir })
    : [];
  if (frames.length) {
    const result = await runVisualTags(frames);
    if (result?.tags?.length) {
      visualTags = result.tags;
      visual = result.summary || "";
      visionEngine = result.engine === "ffmpeg+pure-python" ? "ffmpeg-local" : "opencv-local";
      emit({ type: "log", message: `Gömülü görüntü analizi: ${visualTags.slice(0, 4).join(", ")}` });
    }
    for (const f of frames) { try { fs.unlinkSync(f); } catch {} }
  }
  let title = makeTitle(text, visualTags, sourceName);
  let description = makeDescription(text, visual, visualTags);
  let hashtags = makeHashtags(text, visualTags, clip.hashtags, language);
  let tags = keywords([text, visual, visualTags.join(" ")].join(" "), 10);

  /* Kampanya modunda gömülü ajan da seçili kampanyanın konusunu ve kurallarını kullanır. */
  if (campaignRules?.enabled) {
    const enriched = campaignEngine.applyCampaignRules({
      ...clip,
      text,
      visualTags,
      visualSummary: visual,
      hashtags: [...(clip.hashtags || []), ...hashtags],
    }, campaignRules);
    title = enriched.title;
    description = enriched.description;
    hashtags = enriched.hashtags;
    tags = enriched.tags || tags;
  }

  return {
    title,
    description,
    hashtags,
    tags,
    visualTags,
    visualSummary: visual,
    metaSource: "embedded",
    visualAnalyzed: Boolean(visualTags.length),
    visionModel: visualTags.length ? (visionEngine || "embedded-vision") : null,
    textModel: "embedded-heuristic",
  };
}

module.exports = { generateEmbeddedMeta, runVisualTags, extractFrames, pythonScript };
