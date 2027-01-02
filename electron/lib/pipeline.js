"use strict";

const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { probeSource, runFFmpeg, bestEncoder, ffprobe } = require("./media");
const { pickClips, AGENTS } = require("./highlights");
const { buildAss, targetSize } = require("./ass");
const { normalizeSegments, segmentsDuration, remapWords, remapSentences } = require("./timeline");
const ytdlp = require("./ytdlp");
const chat = require("./chat");
const { generateClipMeta } = require("./meta-agent");
const { generateHookWav } = require("./tts");
const accountsStore = require("./accounts");
const { rulesFromSettings, applyCampaignRules, checkClipRules, campaignTopics, normalizeTags } = require("./campaign-rules");
const { atomicWriteJson } = require("./storage-safe");

/* Altyazı yerel ayarı: dil kodundan bölge koduna (tr → tr-TR). */
const CAPTION_LOCALES = {
  tr: "tr-TR", en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", pt: "pt-BR",
  ru: "ru-RU", ar: "ar-SA", zh: "zh-CN", ja: "ja-JP", ko: "ko-KR", hi: "hi-IN", ur: "ur-PK",
  id: "id-ID", ms: "ms-MY", nl: "nl-NL", pl: "pl-PL", uk: "uk-UA", el: "el-GR", sv: "sv-SE",
  no: "nb-NO", da: "da-DK", fi: "fi-FI", cs: "cs-CZ", sk: "sk-SK", ro: "ro-RO", hu: "hu-HU",
  bg: "bg-BG", hr: "hr-HR", sr: "sr-RS", he: "he-IL", fa: "fa-IR", az: "az-AZ", kk: "kk-KZ",
  uz: "uz-UZ", vi: "vi-VN", th: "th-TH", bn: "bn-BD", ta: "ta-IN", te: "te-IN", ca: "ca-ES", sw: "sw-KE",
};
function captionLocaleFor(language) {
  return CAPTION_LOCALES[String(language || "").toLowerCase()] || "en-US";
}

/* Demo projesinin kaynak yolu paket içindeki gerçek videoya yönlendirilir. */
function resolveProjectSourcePath(summary) {
  let sourcePath = summary?.source?.path;
  if (["__DEMO_SOURCE__", "__BUNDLED_DEMO__"].includes(sourcePath)) {
    const res = process.resourcesPath || path.join(path.dirname(app.getPath("exe")), "resources");
    const demo = [
      path.join(res, "samples", "demo-kaynak.mp4"),
      path.join(__dirname, "..", "..", "public", "samples", "demo-kaynak.mp4"),
      path.join(__dirname, "..", "..", "dist", "samples", "demo-kaynak.mp4"),
    ].find((file) => fs.existsSync(file));
    if (demo) sourcePath = demo;
  }
  return sourcePath;
}

let activeController = null;

const STAGE_WEIGHTS = {
  download: 15,
  probe: 2,
  audio: 4,
  transcribe: 39,
  faces: 6,
  analyze: 5,
  select: 3,
  render: 26,
};

const STAGE_LABELS = {
  download: "Video indiriliyor",
  probe: "Video okunuyor",
  audio: "Ses çıkarılıyor",
  transcribe: "Konuşma yazıya çevriliyor",
  faces: "Yüzler izleniyor",
  analyze: "Sahne ve sessizlik analizi",
  select: "Ajanlar klipleri seçiyor",
  render: "Klipler oluşturuluyor",
};

function pythonDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "python")
    : path.join(__dirname, "..", "..", "python");
}

function modelsDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "models")
    : path.join(__dirname, "..", "..", "models");
}

function userModelsDir() {
  return path.join(app.getPath("userData"), "models");
}

function kesitTempRoot() {
  const base = process.env.KESIT_TEMP_ROOT && String(process.env.KESIT_TEMP_ROOT).trim()
    ? String(process.env.KESIT_TEMP_ROOT).trim()
    : app.getPath("temp");
  return path.join(base, "kesit");
}

function killProcessTree(child) {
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

/* Yalnızca 72 saatten eski job / rerender / scenes önekli geçici klasörleri budar;
   aktif işlere ve bugünkü klasörlere asla dokunmaz. */
function pruneOldTempJobs(maxAgeMs = 72 * 60 * 60 * 1000) {
  try {
    const root = kesitTempRoot();
    if (!fs.existsSync(root)) return;
    const now = Date.now();
    for (const entry of fs.readdirSync(root)) {
      if (!/^(job|rerender|scenes)-/.test(entry)) continue;
      const full = path.join(root, entry);
      try {
        const st = fs.statSync(full);
        if (now - st.mtimeMs > maxAgeMs) fs.rmSync(full, { recursive: true, force: true });
      } catch { /* meşgul klasör atlanır */ }
    }
  } catch { /* budama hatası iş akışını durdurmaz */ }
}

/* Kalıcı kaynak önbelleği: eski projelerin proje.json/rerender erişimi için 30 gün / 20 GB sınırı. */
function pruneSourceCache(dir, maxAgeMs = 30 * 24 * 60 * 60 * 1000, maxBytes = 20 * 1024 * 1024 * 1024) {
  try {
    const now = Date.now();
    const items = [];
    let total = 0;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        if (now - st.mtimeMs > maxAgeMs) {
          fs.rmSync(full, { force: true });
          continue;
        }
        items.push({ full, size: st.size, mtime: st.mtimeMs });
        total += st.size;
      } catch {}
    }
    items.sort((a, b) => a.mtime - b.mtime);
    for (const item of items) {
      if (total <= maxBytes) break;
      try { fs.rmSync(item.full, { force: true }); total -= item.size; } catch {}
    }
  } catch {}
}

/* İndirilen/kaydedilen dosyayı geçici job klasöründen kalıcı önbelleğe taşır.
   job-* klasörü iş bitince silindiği için proje.json bu kalıcı yolu saklar. */
function persistSourceFile(filePath, keyHint = "") {
  if (!filePath || !fs.existsSync(filePath)) return filePath;
  try {
    const targetDir = path.join(app.getPath("userData"), "cache", "sources");
    fs.mkdirSync(targetDir, { recursive: true });
    const ext = path.extname(filePath) || ".mp4";
    const base = safeName(path.basename(filePath, ext)) || "kaynak";
    const hash = crypto.createHash("sha1").update(String(keyHint || filePath)).digest("hex").slice(0, 10);
    const dest = path.join(targetDir, `${base}-${hash}${ext}`);
    const size = fs.statSync(filePath).size;
    try {
      if (fs.existsSync(dest) && fs.statSync(dest).size === size) {
        fs.unlinkSync(filePath);
      } else {
        fs.renameSync(filePath, dest);
      }
    } catch {
      fs.copyFileSync(filePath, dest);
      try { fs.unlinkSync(filePath); } catch {}
    }
    pruneSourceCache(targetDir);
    return dest;
  } catch {
    return filePath;
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Yarım kalmış (boş/kesik) JSON dosyaları tüm işi düşürmesin. */
function readJson(file, fallback = null) {
  try {
    let raw = fs.readFileSync(file, "utf8");
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function even(value) {
  return Math.max(2, Math.round(value / 2) * 2);
}

function fpsValue(value) {
  if (!value) return 30;
  if (typeof value === "number") return clamp(Math.round(value), 23, 60);
  const [a, b] = String(value).split("/").map(Number);
  const fps = b ? a / b : Number(value);
  return Number.isFinite(fps) && fps > 0 ? clamp(Math.round(fps), 23, 60) : 30;
}

function srtTime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = Math.floor(total % 60);
  const ms = Math.round((total - Math.floor(total)) * 1000);
  const pad = (n, size = 2) => String(n).padStart(size, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(ms, 3)}`;
}

/** Klip için saniye saniye .srt altyazısı üretir. */
function buildSrt(clip, offset = 0, timeScale = 1) {
  const shift = Number(offset) || 0;
  const ts = Math.max(0.25, Math.min(4, Number(timeScale) || 1));
  const totalDur = Math.max(0.1, Number(clip.duration) || 0) * ts;
  const words = (clip.words || [])
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > clip.start)
    .map((w) => ({
      text: String(w.word || w.text || "").trim(),
      start: Math.max(0, (w.start - clip.start) * ts + shift),
      end: Math.max(0, Math.min(totalDur, (w.end - clip.start) * ts + shift)),
    }))
    .filter((w) => w.text && w.end > w.start + 0.02);

  const lines = [];
  if (words.length) {
    let current = [];
    let chars = 0;
    for (let i = 0; i < words.length; i += 1) {
      const word = words[i];
      const prev = current[current.length - 1];
      const gap = prev ? word.start - prev.end : 0;
      current.push(word);
      chars += word.text.length + 1;
      const next = words[i + 1];
      const nextGap = next ? next.start - word.end : 0;
      if (current.length >= 8 || chars >= 44 || gap > 0.7 || nextGap > 0.7) {
        lines.push(current);
        current = [];
        chars = 0;
      }
    }
    if (current.length) lines.push(current);
  } else {
    for (const sentence of clip.sentences || []) {
      const start = Math.max(0, (sentence.start - clip.start) * ts + shift);
      const end = Math.max(start + 0.4, Math.min(totalDur, (sentence.end - clip.start) * ts + shift));
      lines.push([{ text: String(sentence.text || "").trim(), start, end }]);
    }
  }

  return lines
    .filter((line) => line.length && line[0].text)
    .map((line, index) => {
      const start = line[0].start;
      const end = Math.max(start + 0.4, line[line.length - 1].end);
      const text = line.map((item) => item.text).join(" ");
      return `${index + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${text}`;
    })
    .join("\n\n");
}

function resolutionShortSide(resolution) {
  const map = { "480p": 480, "540p": 540, "720p": 720, "1080p": 1080, "1440p": 1440, "2160p": 2160 };
  return map[resolution] || 1080;
}

/** Aynı kaynak + model + dil için transkript önbelleği. */
function transcriptCacheFile(source, settings) {
  try {
    const stat = fs.statSync(source.path);
    const key = crypto
      .createHash("sha1")
      .update([
        path.resolve(source.path),
        stat.size,
        Math.round(stat.mtimeMs),
        Number(source.duration || 0).toFixed(3),
        settings.model || "small",
        settings.language || "tr",
      ].join("|"))
      .digest("hex");
    return path.join(app.getPath("userData"), "cache", "transcripts", `${key}.json`);
  } catch {
    return null;
  }
}

/** Ayarlara göre video kodlayıcı argümanları. */
function encoderArgs(settings) {
  const detected = settings.encoder === "cpu" ? { id: "x264", name: "CPU (x264)" } : bestEncoder();
  if (detected.id === "nvenc") {
    return {
      id: detected.id,
      name: detected.name,
      args: ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "20", "-b:v", "0"],
    };
  }
  if (detected.id === "qsv") {
    return {
      id: detected.id,
      name: detected.name,
      args: ["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "20"],
    };
  }
  if (detected.id === "amf") {
    return {
      id: detected.id,
      name: detected.name,
      args: ["-c:v", "h264_amf", "-quality", "balanced", "-qp_i", "20", "-qp_p", "22"],
    };
  }
  return {
    id: "x264",
    name: "CPU (x264)",
    args: ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"],
  };
}

function timestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function safeName(name) {
  return String(name || "video")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\p{L}\p{N}\-_ ]/gu, "")
    .trim()
    .slice(0, 60) || "video";
}

function spawnPython(script, args, { onJson, signal, cwd, timeoutMs = 20 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const { resolvePython } = require("./python");
    const python = resolvePython();
    const scriptPath = path.join(pythonDir(), script);

    if (!fs.existsSync(scriptPath)) {
      reject(new Error(`Python betiği bulunamadı: ${scriptPath}`));
      return;
    }

    const child = spawn(python, ["-u", scriptPath, ...args], {
      cwd,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
        KESIT_USER_MODELS_DIR: userModelsDir(),
        KESIT_MODELS_DIR: modelsDir(),
        HF_HUB_OFFLINE: "1",
        TRANSFORMERS_OFFLINE: "1",
      },
    });

    let stderr = "";
    let buffer = "";
    let detachAbort = null;
    let timer = null;
    let timedOut = false;
    let settled = false;

    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (detachAbort && signal) signal.removeEventListener("abort", detachAbort);
    };

    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          onJson?.(JSON.parse(trimmed));
        } catch {
          onJson?.({ type: "log", message: trimmed });
        }
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 30000) stderr = stderr.slice(-15000);
    });

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Python başlatılamadı (${python}): ${error.message}`));
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (signal?.aborted || timedOut) {
        if (signal?.aborted && !timedOut) {
          const error = new Error("İptal edildi");
          error.cancelled = true;
          reject(error);
          return;
        }
        const error = new Error(`Python işlemi zaman aşımına uğradı (${script}, ${Math.round(timeoutMs / 60000)} dk): işlem durduruldu.`);
        error.timedOut = true;
        reject(error);
        return;
      }
      if (code !== 0) {
        const tail = stderr.trim().split(/\r?\n/).slice(-10).join("\n");
        reject(new Error(tail || `Python hatası (kod ${code})`));
        return;
      }
      resolve();
    });

    if (Number(timeoutMs) > 0) {
      timer = setTimeout(() => {
        if (settled) return;
        timedOut = true;
        killProcessTree(child);
      }, Number(timeoutMs));
    }

    if (signal) {
      if (signal.aborted) {
        killProcessTree(child);
      } else {
        detachAbort = () => killProcessTree(child);
        signal.addEventListener("abort", detachAbort, { once: true });
      }
    }
  });
}

function median(values) {
  if (!values.length) return 0.5;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function faceCenterFor(clip, faces) {
  if (Number.isFinite(Number(clip?.faceCx))) return Number(clip.faceCx);
  if (!Array.isArray(faces) || !faces.length) return 0.5;
  const inside = faces.filter((f) => f.t >= clip.start && f.t <= clip.end && Number.isFinite(f.cx));
  if (!inside.length) return median(faces.map((f) => f.cx));
  return median(inside.map((f) => f.cx));
}

/** Verilen an konuşma aralıklarının dışında mı (sessizlik/boşluk)? */
function gapAt(time, speech) {
  if (!Array.isArray(speech) || !speech.length) return null;
  const first = speech[0];
  if (time < first.start) return { start: 0, end: first.start };
  for (let i = 0; i < speech.length - 1; i += 1) {
    if (time > speech[i].end && time < speech[i + 1].start) {
      return { start: speech[i].end, end: speech[i + 1].start };
    }
  }
  const last = speech[speech.length - 1];
  if (time > last.end) return { start: last.end, end: last.end + 1 };
  return null;
}

/** Sahne kesintileri ve sessizlikler klip sınırlarını iyileştirir. */
function refineClips(clips, { cuts = [], speech = [] }) {
  const safeCuts = cuts
    .filter((cut) => Number.isFinite(cut?.t))
    .sort((a, b) => a.t - b.t);

  return clips.map((clip) => {
    const originalStart = Number(clip.start) || 0;
    const originalEnd = Number(clip.end) || originalStart + (Number(clip.duration) || 0);
    const originalDuration = Math.max(0.1, originalEnd - originalStart);
    const minDuration = Math.max(4, Math.min(8, originalDuration * 0.6));
    let start = originalStart;
    let end = originalEnd;
    const adjustments = { scene: false, silence: false };

    if (safeCuts.length) {
      const headWindow = Math.min(1.5, originalDuration * 0.2);
      const tailWindow = Math.min(1.5, originalDuration * 0.2);
      const headCut = safeCuts.find((cut) => cut.t > start + 0.25 && cut.t <= start + headWindow);
      const tailCut = [...safeCuts].reverse().find((cut) => cut.t < end - 0.25 && cut.t >= end - tailWindow);
      if (headCut && headCut.t + 0.12 < end - minDuration) {
        start = headCut.t + 0.12;
        adjustments.scene = true;
      }
      if (tailCut && tailCut.t - 0.12 > start + minDuration) {
        end = tailCut.t - 0.12;
        adjustments.scene = true;
      }
    }

    if (speech.length) {
      const startGap = gapAt(start, speech);
      if (startGap) {
        const next = speech.find((part) => part.start >= startGap.end - 0.01);
        const candidate = next ? next.start : startGap.end;
        if (candidate > start && candidate < end - minDuration) {
          start = candidate;
          adjustments.silence = true;
        }
      }
      const endGap = gapAt(Math.min(end - 0.02, end), speech) || gapAt(end, speech);
      if (endGap) {
        const candidate = endGap.start;
        if (candidate > start + minDuration && candidate < end) {
          end = candidate;
          adjustments.silence = true;
        }
      }
    }

    if (end - start < minDuration) {
      start = originalStart;
      end = originalEnd;
      adjustments.scene = false;
      adjustments.silence = false;
    }

    return {
      ...clip,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      duration: Math.round((end - start) * 1000) / 1000,
      /* Sınırlar değiştiyse kelimeleri ve cümleleri yeni aralığa kırp; aksi halde
         kesilen baştaki kelimeler altyazıda 0. saniyeye yığılır. */
      words: (clip.words || []).filter((w) => (
        Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > start + 0.02 && w.start < end - 0.02
      )),
      sentences: (clip.sentences || [])
        .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > start && s.start < end)
        .map((s) => ({
          ...s,
          start: Math.max(start, s.start),
          end: Math.min(end, s.end),
        })),
      originalStart,
      originalEnd,
      adjusted: adjustments,
    };
  });
}

/* FFmpeg filtre argümanı için yol kaçışı: \ → /, : → \: */
function ffPath(file) {
  return String(file || "").replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function lookFilters(settings) {
  const filters = [];
  const look = settings.look || "none";
  if (look === "warm") filters.push("eq=saturation=1.08:contrast=1.04:brightness=0.01", "colorbalance=rs=0.05:gs=0.01:bs=-0.05");
  else if (look === "cool") filters.push("eq=saturation=1.02:contrast=1.03", "colorbalance=rs=-0.04:gs=0.0:bs=0.06");
  else if (look === "mono") filters.push("hue=s=0", "eq=contrast=1.06");
  else if (look === "vivid") filters.push("eq=saturation=1.3:contrast=1.08", "unsharp=5:5:0.5:5:5:0.0");

  const grain = Number(settings.grain) || 0;
  if (grain > 0) filters.push(`noise=alls=${Math.round(clamp(grain, 1, 30))}:allf=t+u`);
  /* Kullanıcının yüklediği LUT (.cube) renk tonu uygular. */
  if (settings.lutFile && existingFile(settings.lutFile) && /\.cube$/i.test(settings.lutFile)) {
    filters.push(`lut3d=file='${ffPath(settings.lutFile)}'`);
  }
  return filters;
}

function buildFilters({ clip, settings, source, faces, assName, target }) {
  const filters = [];
  const rotationAware = { width: source.width, height: source.height };
  const srcAR = rotationAware.width / rotationAware.height;
  const targetAR = target.width / target.height;
  const reframe = String(settings.reframe || "auto").toLowerCase();
  const followFace = settings.faceFollow !== false && reframe !== "off";
  const needsCrop = Math.abs(srcAR - targetAR) > 0.01;

  if (reframe === "split" && needsCrop && targetAR < srcAR) {
    /* Bölünmüş ekran: solda konuşmacıya yakın, sağda daha geniş kadraj. */
    const halfW = even(target.width / 2);
    const baseCropW = even(rotationAware.height * targetAR);
    const faceCropW = even(Math.min(baseCropW, baseCropW * 0.78));
    const wideCropW = even(Math.min(rotationAware.width, baseCropW * 1.25));
    const center = followFace ? faceCenterFor(clip, faces) : 0.5;
    const fx = even(clamp(center * rotationAware.width - faceCropW / 2, 0, rotationAware.width - faceCropW));
    const wx = even(clamp(center * rotationAware.width - wideCropW / 2, 0, rotationAware.width - wideCropW));
    filters.push(
      `split=2[fv][wv];[fv]crop=${faceCropW}:${even(rotationAware.height)}:${fx}:0,scale=${halfW}:${target.height}:flags=lanczos[left];` +
      `[wv]crop=${wideCropW}:${even(rotationAware.height)}:${wx}:0,scale=${halfW}:${target.height}:flags=lanczos[right];` +
      `[left][right]hstack=inputs=2`
    );
  } else {
    let cropW;
    let cropH;
    let x = 0;
    let y = 0;
    if (needsCrop) {
      if (targetAR < srcAR) {
        cropH = rotationAware.height;
        cropW = even(rotationAware.height * targetAR);
        if (reframe === "speaker") cropW = even(Math.max(2, cropW * 0.84));
        const center = followFace ? faceCenterFor(clip, faces) : 0.5;
        x = Math.round(clamp(center * rotationAware.width - cropW / 2, 0, rotationAware.width - cropW));
        x = even(x);
        x = Math.min(x, even(rotationAware.width - cropW));
      } else {
        cropW = rotationAware.width;
        cropH = even(rotationAware.width / targetAR);
        x = 0;
        y = even((rotationAware.height - cropH) / 2);
      }
      filters.push(`crop=${even(cropW)}:${even(cropH)}:${x}:${y}`);
    }
    filters.push(`scale=${target.width}:${target.height}:flags=lanczos`);
  }

  filters.push("setsar=1");
  filters.push(...lookFilters(settings));

  const motion = settings.motion || "none";
  if (motion === "subtle" || motion === "strong") {
    const fps = fpsValue(source.fps);
    const step = motion === "strong" ? 0.0016 : 0.0008;
    const maxZoom = motion === "strong" ? 1.09 : 1.045;
    filters.push(`fps=${fps}`);
    filters.push(
      `zoompan=z='min(zoom+${step},${maxZoom})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${target.width}x${target.height}:fps=${fps}`
    );
  }

  /* Hız değişimi: görüntü zamanı ve altyazı zamanı aynı oranda ölçeklenir. */
  const speed = clamp(Number(clip?.speed) || 1, 0.5, 2);
  if (Math.abs(speed - 1) > 0.001) filters.push(`setpts=PTS/${speed}`);

  if (assName) filters.push(`subtitles=${assName}`);

  return filters.join(",");
}

/** Kapak görselinin altına klibin başlığını yazar. */
async function overlayCoverTitle(thumb, title, workDir, signal) {
  const clean = String(title || "").replace(/\s+/g, " ").trim();
  if (!clean) return false;
  const windir = process.env.WINDIR || "C:/Windows";
  const fontFile = ["arialbd.ttf", "arial.ttf", "segoeuib.ttf"].map((name) => `${windir}/Fonts/${name}`).find((file) => fs.existsSync(file));
  if (!fontFile) return false;

  /* Başlığı en fazla iki satıra böl (satır başına ~22 karakter). */
  const words = clean.replace(/[…]+$/u, "").split(" ");
  const lines = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > 22 && lines.length < 1) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  const text = lines.slice(0, 2).join("\n");
  const textFile = path.join(workDir, "kapak-baslik.txt");
  fs.writeFileSync(textFile, text, "utf8");

  const temp = path.join(workDir, "kapak-baslik.jpg");
  try {
    await runFFmpeg(
      [
        "-i", thumb,
        "-vf", `drawtext=textfile=kapak-baslik.txt:fontfile='${ffPath(fontFile)}':fontsize=34:fontcolor=white:borderw=5:bordercolor=black@0.85:line_spacing=6:x=(w-text_w)/2:y=h-text_h-46`,
        "-q:v", "3", "-y", temp,
      ],
      { cwd: workDir, signal }
    );
    if (fs.existsSync(temp) && fs.statSync(temp).size > 1000) {
      fs.copyFileSync(temp, thumb);
      return true;
    }
  } catch {
    /* başlık yazılamazsa kapak yine geçerli */
  }
  return false;
}

/**
 * Klibin ilk saniyelerine yerel Windows TTS ile kısa bir giriş cümlesi ekler.
 * Ses klip boyunca uzatılır (apad + atrim) ve ana sesle karıştırılır.
 */
async function applySpokenHook({ output, clip, workDir, signal, emit }) {
  const hookText = String(clip.title || "").replace(/[…]+$/u, "").replace(/\s+/g, " ").trim().slice(0, 90);
  if (!hookText) return false;
  const raw = path.join(workDir, `hook-${clip.index}-raw.wav`);
  const tts = await generateHookWav({ text: hookText, voice: "", outFile: raw, rate: 1, volume: 95 });
  if (!tts.ok) {
    if (emit) emit({ type: "log", message: `Sesli giriş atlandı: ${String(tts.error || "").slice(0, 140)}` });
    return false;
  }
  const tempOut = path.join(workDir, `hook-${clip.index}-mixed.mp4`);
  const dur = Math.max(1, Number(clip.duration) || 1).toFixed(2);
  try {
    await runFFmpeg(
      [
        "-i", output,
        "-i", raw,
        "-filter_complex",
        `[1:a]apad,atrim=0:${dur}[h];[0:a][h]amix=inputs=2:duration=first:normalize=0[aout]`,
        "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart", "-y", tempOut,
      ],
      { cwd: workDir, signal }
    );
    if (fs.existsSync(tempOut) && fs.statSync(tempOut).size > 1000) {
      fs.copyFileSync(tempOut, output);
      return true;
    }
  } catch (error) {
    if (emit) emit({ type: "log", message: `Sesli giriş eklenemedi: ${String(error?.message || error).slice(0, 140)}` });
  } finally {
    try { if (fs.existsSync(raw)) fs.unlinkSync(raw); } catch {}
    try { if (fs.existsSync(tempOut)) fs.unlinkSync(tempOut); } catch {}
  }
  return false;
}

function existingFile(file) {
  if (!file) return false;
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Çıktı MP4 sesini video akışını yeniden kodlamadan -14 LUFS / -1 dBTP seviyesine getirir.
 * Müzik karışımı (amix) ve hız değişiminden SONRA tek kez çalıştırılır.
 */
async function normalizeOutputAudio(output, signal, emit, opts = {}) {
  if (!output || !fs.existsSync(output)) return false;
  if (opts.mute || opts.masterAudio === false) return false;
  const dir = path.dirname(output);
  const tmp = path.join(dir, `.loudnorm-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.mp4`);
  try {
    await runFFmpeg(
      [
        "-i", output,
        "-map", "0:v:0?", "-map", "0:a:0?",
        "-c:v", "copy",
        "-af", "loudnorm=I=-14:TP=-1:LRA=11",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-movflags", "+faststart",
        "-y", tmp,
      ],
      { cwd: dir, signal }
    );
    if (!fs.existsSync(tmp) || fs.statSync(tmp).size < 512) throw new Error("Ses normalizasyon çıktısı oluşmadı.");
    try {
      fs.renameSync(tmp, output);
    } catch (renameError) {
      if (["EXDEV", "EPERM", "EBUSY", "EACCES"].includes(renameError?.code)) {
        fs.copyFileSync(tmp, output);
        try { fs.unlinkSync(tmp); } catch {}
      } else {
        throw renameError;
      }
    }
    return true;
  } catch (error) {
    if (signal?.aborted || error?.cancelled) throw error;
    emit?.({ type: "log", message: `Ses normalizasyonu (-14 LUFS) atlandı: ${String(error?.message || error).slice(0, 160)}` });
    return false;
  } finally {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
  }
}

/** Logo/watermark filtresi: genişlik çıktı genişliğinin ayarlı oranıdır. */
function logoFilter(settings, target, safeZone = false) {
  const scale = clamp(Number(settings.logoScale) || 0.12, 0.04, 0.5);
  const opacity = clamp(Number(settings.logoOpacity) || 0.85, 0.1, 1);
  const logoW = Math.max(2, even(target.width * scale));
  const padX = Math.round(target.width * (safeZone ? 0.15 : 0.04));
  const padY = Math.round(target.height * (safeZone ? 0.15 : 0.04));
  const position = String(settings.logoPosition || "top-right");
  const x = position.includes("left") ? `${padX}` : `W-w-${padX}`;
  const y = position.includes("bottom") ? `H-h-${padY}` : `${padY}`;
  return {
    prep: `[1:v]scale=${logoW}:-2,format=rgba,colorchannelmixer=aa=${opacity.toFixed(2)}[wm]`,
    overlay: `[vb][wm]overlay=${x}:${y}:format=auto`,
  };
}

async function renderClip({ clip, settings, source, faces, workDir, clipsDir, signal, onProgress, emit, captionLocale }) {
  const target = targetSize(settings.aspect, resolutionShortSide(settings.resolution));
  const captionsOn = settings.captions !== false && clip.captions !== false;
  const assName = captionsOn ? `klip-${String(clip.index).padStart(2, "0")}.ass` : null;
  const timing = clamp(Number(clip.captionTiming ?? settings.captionTiming) || 0, -0.5, 0.5);
  const speed = clamp(Number(clip.speed) || 1, 0.5, 2);
  const outDuration = clip.duration / speed;

  if (assName) {
    const ass = buildAss(clip, {
      width: target.width,
      height: target.height,
      styleName: settings.captionStyle || "punch",
      wordsPerLine: Number(settings.wordsPerLine) || 4,
      locale: captionLocale || "en-US",
      position: settings.captionPosition || "bottom-center",
      sizeScale: Number(settings.captionSize) || 1,
      opacity: Number(settings.captionOpacity) || 1,
      hookTitle: settings.hookTitle === false ? "" : clip.title,
      offsetSeconds: timing,
      endCardText: settings.endCard === false ? "" : (settings.endCardText || ""),
      endCardSeconds: settings.endCardSeconds,
      fontName: settings.captionFont || "",
      color: settings.captionColor || "",
      highlight: settings.captionHighlight || "",
      shadow: settings.captionShadow !== false,
      timeScale: 1 / speed,
      safeZone: Boolean(clip.safeZone ?? settings.safeZone),
      safeZoneShiftCaptions: (clip.safeZoneShiftCaptions ?? settings.safeZoneShiftCaptions) !== false,
      ctaText: clip.ctaApplied === false ? "" : String(clip.overlayCta ?? settings.overlayCta ?? ""),
    });
    fs.writeFileSync(path.join(workDir, assName), ass, "utf8");
  }

  const output = path.join(clipsDir, `klip-${String(clip.index).padStart(2, "0")}.mp4`);
  const safeZoneOn = Boolean(clip.safeZone ?? settings.safeZone);
  const chain = buildFilters({ clip, settings, source, faces, assName, target });

  const logoCandidate = clip.logoFile || settings.logoFile;
  const musicCandidate = clip.musicFile || settings.musicFile;
  const logoPath = clip.logoApplied === false ? null : (existingFile(logoCandidate) ? logoCandidate : null);
  const musicPath = existingFile(musicCandidate) ? musicCandidate : null;

  const audioFilters = [];
  if (settings.denoise) audioFilters.push("afftdn=nf=-25");
  if (Math.abs(speed - 1) > 0.001) audioFilters.push(`atempo=${speed}`);
  /* Son loudnorm normalde tüm render + müzik karışımı bittikten sonra normalizeOutputAudio ile yapılır.
     Parça içi render'larda (skipFinalLoudnorm) parça başına loudnorm uygulanmaz; birleşim sonrası tek geçiş yapılır. */

  /* Kaynak girdisi klip süresi kadar okunur (hız değişince taşmasın). */
  const inputArgs = ["-ss", clip.start.toFixed(3), "-t", clip.duration.toFixed(3), "-i", source.path];
  if (logoPath) inputArgs.push("-i", logoPath);
  let musicIndex = -1;
  if (musicPath && !settings.mute) {
    inputArgs.push("-stream_loop", "-1", "-i", musicPath);
    musicIndex = logoPath ? 2 : 1;
  }

  const filters = [];
  if (logoPath) {
    const logo = logoFilter(settings, target, safeZoneOn);
    filters.push(`[0:v]${chain}[vb]`);
    filters.push(logo.prep);
    filters.push(`${logo.overlay}[vout]`);
  } else {
    filters.push(`[0:v]${chain}[vout]`);
  }

  let audioMap = null;
  let audioIsFilterLabel = false;
  if (!settings.mute) {
    if (musicIndex >= 0) {
      const volume = clamp(Number(settings.musicVolume) || 0.18, 0, 1);
      const sourceAudio = source.hasAudio ? `[0:a]${audioFilters.length ? audioFilters.join(",") : "anull"}` : `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${outDuration.toFixed(3)}`;
      if (settings.musicDucking === false) {
        filters.push(`${sourceAudio}[voice];[${musicIndex}:a]volume=${volume.toFixed(2)}[m];[voice][m]amix=inputs=2:duration=first:normalize=0[aout]`);
      } else {
        filters.push(`${sourceAudio}[voice];[voice]asplit=2[v1][v2];[${musicIndex}:a]volume=${volume.toFixed(2)}[m];[m][v2]sidechaincompress=threshold=0.02:ratio=10:attack=20:release=400[md];[v1][md]amix=inputs=2:duration=first:normalize=0[aout]`);
      }
      audioMap = "[aout]";
      audioIsFilterLabel = true;
    } else {
      audioMap = "0:a:0?";
    }
  }

  const audioArgs = settings.mute
    ? ["-an"]
    : [
      "-map", audioMap,
      "-c:a", "aac",
      "-b:a", "192k",
      "-ar", "48000",
      ...(audioFilters.length && !audioIsFilterLabel ? ["-af", audioFilters.join(",")] : []),
    ];

  const useComplex = Boolean(logoPath || musicIndex >= 0);
  const videoOutputArgs = useComplex
    ? ["-filter_complex", filters.join(";"), "-map", "[vout]"]
    : ["-map", "0:v:0", "-vf", chain];

  let encoder = encoderArgs(settings);
  const renderOnce = (codecArgs) => runFFmpeg(
    [
      ...inputArgs,
      "-t", outDuration.toFixed(3),
      ...videoOutputArgs,
      ...audioArgs,
      ...codecArgs,
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      "-y", output,
    ],
    { cwd: workDir, totalSeconds: outDuration, onProgress, signal }
  );

  try {
    await renderOnce(encoder.args);
  } catch (error) {
    if (signal?.aborted || error.cancelled || encoder.id === "x264") throw error;
    emit({ type: "log", message: `${encoder.name} kullanılamadı; CPU (x264) ile tekrar deneniyor.` });
    encoder = encoderArgs({ ...settings, encoder: "cpu" });
    await renderOnce(encoder.args);
  }

  let normalizedAudio = false;
  if (!settings.mute && settings.masterAudio !== false && !settings.skipFinalLoudnorm) {
    normalizedAudio = await normalizeOutputAudio(output, signal, emit, settings);
  }

  const srtPath = path.join(clipsDir, `klip-${String(clip.index).padStart(2, "0")}.srt`);
  let subtitle = null;
  try {
    const srt = buildSrt(clip, timing, 1 / speed);
    if (srt.trim()) {
      fs.writeFileSync(srtPath, `${srt}\n`, "utf8");
      subtitle = srtPath;
    }
  } catch {
    /* altyazı dosyası üretilemezse klip yine de geçerli */
  }

  const thumb = path.join(clipsDir, `klip-${String(clip.index).padStart(2, "0")}.jpg`);
  let thumbMeta = null;
  const coverTime = Number(clip.coverTime);
  if (Number.isFinite(coverTime) && coverTime >= 0 && coverTime < clip.duration) {
    try {
      await runFFmpeg(
        ["-ss", Math.min(clip.duration - 0.05, Math.max(0, coverTime)).toFixed(2), "-i", output, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", "-y", thumb],
        { cwd: workDir, signal }
      );
      if (fs.existsSync(thumb)) thumbMeta = { time: coverTime, score: 1 };
    } catch {
      /* yedek olarak akıllı kapak denenir */
    }
  }
  if (!thumbMeta && settings.smartThumb !== false) {
    try {
      await spawnPython(
        "thumb.py",
        ["--video", output, "--out", thumb, "--count", "5"],
        { signal, onJson: () => {} }
      );
      thumbMeta = readJson(`${thumb}.json`);
    } catch (error) {
      if (error.cancelled) throw error;
      emit({ type: "log", message: `Akıllı kapak atlandı: ${error.message}` });
    }
  }
  if (!fs.existsSync(thumb)) {
    try {
      await runFFmpeg(
        ["-ss", "0.6", "-i", output, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", "-y", thumb],
        { cwd: workDir, signal }
      );
    } catch {
      /* kapak üretilemezse klip yine de geçerli */
    }
  }

  /* Kapak başlığı: istenirse kapak görselinin altına klip başlığı yazılır. */
  let coverTitled = false;
  if (settings.coverTitle && fs.existsSync(thumb)) {
    coverTitled = await overlayCoverTitle(thumb, clip.coverTitleText || clip.title, workDir, signal);
  }

  const result = {
    ...clip,
    output,
    thumb: fs.existsSync(thumb) ? thumb : null,
    thumbMeta: thumbMeta ? { time: thumbMeta.time, score: thumbMeta.score } : null,
    subtitle,
    captions: captionsOn,
    captionTiming: timing,
    speed,
    watermark: Boolean(logoPath),
    music: Boolean(musicPath && !settings.mute),
    coverTitle: coverTitled,
    coverTime: Number.isFinite(coverTime) ? coverTime : null,
    sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
    width: target.width,
    height: target.height,
    aspect: settings.aspect || clip.aspect || "9:16",
    encoder: encoder.id,
    normalizedAudio,
    overlayCta: clip.overlayCta !== undefined ? clip.overlayCta : (settings.overlayCta || ""),
    ctaApplied: clip.ctaApplied !== false,
    safeZone: safeZoneOn,
    safeZoneShiftCaptions: (clip.safeZoneShiftCaptions ?? settings.safeZoneShiftCaptions) !== false,
  };

  emit({ type: "clip", clip: result });
  return result;
}


async function runPipeline({ payload, settings, emit }) {
  const controller = new AbortController();
  activeController = controller;
  const signal = controller.signal;

  const overall = { started: Date.now(), stage: null, fraction: 0 };
  let completedWeight = 0;
  const activeWeights = { ...STAGE_WEIGHTS };
  if (!payload?.url) delete activeWeights.download;
  const totalWeight = () => Object.values(activeWeights).reduce((a, b) => a + b, 0);

  const stageEvent = (stage, status, extra = {}) => {
    if (status === "running") overall.stage = stage;
    emit({
      type: "stage",
      stage,
      label: STAGE_LABELS[stage] || stage,
      status,
      percent: status === "done" ? 100 : Math.round((overall.fraction || 0) * 100),
      ...extra,
    });
  };

  const progress = (stage, fraction, message) => {
    const weight = activeWeights[stage] || 0;
    overall.fraction = Math.min(
      1,
      (completedWeight + weight * clamp(fraction, 0, 1)) / Math.max(1, totalWeight())
    );
    if (message) emit({ type: "log", message });
    emit({ type: "progress", percent: Math.round(overall.fraction * 100), stage });
  };

  const finishStage = (stage) => {
    completedWeight += activeWeights[stage] || 0;
    overall.fraction = Math.min(1, completedWeight / Math.max(1, totalWeight()));
    stageEvent(stage, "done");
    emit({ type: "progress", percent: Math.round(overall.fraction * 100), stage });
  };

  let workDir = null;
  let chatSession = null;
  let transcriptFailed = null;
  const warnings = [];

  try {
    pruneOldTempJobs();
    const jobId = `job-${Date.now()}`;
    workDir = path.join(kesitTempRoot(), jobId);
    fs.mkdirSync(workDir, { recursive: true });

    let sourcePath = payload?.sourcePath;
    let chatStoppedElapsed = 0;
    let chatRawPeaks = [];

    const authOpts = {
      cookiesFromBrowser: settings.cookiesFromBrowser,
      cookiesFile: settings.cookiesFile,
      proxy: settings.proxy,
      referer: settings.referer,
    };

    /* 0. indirme / canlı kayıt (opsiyonel) */
    if (payload?.live && payload?.url) {
      stageEvent("download", "running");
      const liveSeconds = Math.round(clamp(Number(payload.liveSeconds || settings.liveSeconds) || 180, 30, 900));
      emit({ type: "log", message: `Canlı yayın kaydediliyor: ${liveSeconds} saniye…` });
      /* Sohbet sinyali: yayın sırasında sohbeti dinle, hareketli anları klip puanına ekle. */
      if (settings.chatSignal !== false) {
        try {
          const platformId = payload?.platform?.id || (typeof payload?.platform === "string" ? payload.platform : "") || "";
          chatSession = chat.startChatCapture({ platform: platformId, url: payload.url });
          emit({ type: "log", message: "Sohbet sinyali dinleniyor (Twitch)." });
        } catch {
          chatSession = null;
        }
      }
      if (!ytdlp.isInstalled()) {
        emit({ type: "log", message: "yt-dlp kuruluyor (bir kez)..." });
        await ytdlp.install((f) => progress("download", clamp(f, 0, 1) * 0.1, null));
      }
      try {
        sourcePath = await ytdlp.record(payload.url, workDir, {
          ...authOpts,
          seconds: liveSeconds,
          signal,
          onProgress: (f) => progress("download", 0.1 + clamp(f, 0, 1) * 0.9),
          onLine: (line) => {
            if (/ERROR|error/i.test(line)) emit({ type: "log", message: line.slice(0, 200) });
          },
        });
      } catch (error) {
        error.stage = "download";
        throw error;
      }
      if (chatSession) {
        try {
          chatSession.stop();
          chatRawPeaks = chatSession.peaks() || [];
        } catch {
          chatRawPeaks = [];
        }
        chatStoppedElapsed = chatSession.elapsedSeconds ? chatSession.elapsedSeconds() : 0;
        chatSession = null;
      }
      emit({ type: "log", message: `Canlı kayıt hazır: ${liveSeconds} saniye.` });
      progress("download", 1);
      finishStage("download");
    } else if (payload?.url) {
      stageEvent("download", "running");
      emit({ type: "log", message: "Bağlantıdan video indiriliyor…" });
      if (!ytdlp.isInstalled()) {
        emit({ type: "log", message: "yt-dlp kuruluyor (bir kez)..." });
        await ytdlp.install((f) => progress("download", clamp(f, 0, 1) * 0.15, null));
      }
      try {
        sourcePath = await ytdlp.download(payload.url, workDir, {
          ...authOpts,
          signal,
          onProgress: (f) => progress("download", 0.15 + clamp(f, 0, 1) * 0.85),
          onLine: (line) => {
            if (/\[download\]/.test(line)) emit({ type: "log", message: line.slice(0, 180) });
          },
        });
      } catch (error) {
        error.stage = "download";
        throw error;
      }
      emit({ type: "log", message: `Video indirildi: ${path.basename(sourcePath)}` });
      progress("download", 1);
      finishStage("download");
    }

    if (!sourcePath || !fs.existsSync(sourcePath)) {
      const missingError = new Error("Kaynak video bulunamadı.");
      missingError.stage = payload?.url ? "download" : "probe";
      throw missingError;
    }

    /* İndirilen/kaydedilen video geçici job klasörü silinse de proje için kalıcı kalsın. */
    if (payload?.url) {
      sourcePath = persistSourceFile(sourcePath, payload.url);
    }

    /* 1. probe */
    stageEvent("probe", "running");
    const source = await probeSource(sourcePath);
    emit({ type: "source", source });
    progress("probe", 1);
    finishStage("probe");

    /* Sohbet tepeleri kayıt zamanına kaydırılır (kayıt yayının son kısmıdır). */
    const chatShift = Math.max(0, chatStoppedElapsed - source.duration);
    const chatPeaks = (chatRawPeaks || [])
      .map((peak) => ({ ...peak, t: Number(peak.t) - chatShift }))
      .filter((peak) => Number.isFinite(peak.t) && peak.t >= 0 && peak.t <= source.duration);
    if (chatRawPeaks && chatRawPeaks.length) {
      emit({ type: "log", message: `Sohbet sinyali: ${chatPeaks.length} hareketli an bulundu.` });
    }

    if (source.duration < 5) throw new Error("Video çok kısa (en az 5 saniye olmalı).");
    if (!source.hasAudio) {
      emit({ type: "log", message: "Ses akışı yok; konuşma yazıya çevrilemeyecek, sahne/görsel modu kullanılacak." });
    }

    /* çıktı klasörleri */
    const baseOutput = settings.outputDir || path.join(app.getPath("videos"), "Kesit");
    const titleForName = payload?.title || source.name;
    const projectDir = path.join(baseOutput, `${safeName(titleForName)}-${timestamp()}`);
    const clipsDir = path.join(projectDir, "klipler");
    fs.mkdirSync(clipsDir, { recursive: true });

    /* 2-3. ses + transkripsiyon (önbellek varsa iki adım da atlanır) */
    const language = settings.language === "auto" ? "auto" : settings.language || "tr";
    const cachePath = settings.cacheTranscript === false ? null : transcriptCacheFile(source, settings);
    let transcript = cachePath ? readJson(cachePath) : null;
    let audioWav = null;
    let usedCache = false;
    if (transcript && (!Array.isArray(transcript.segments) || !transcript.segments.length)) transcript = null;

    if (!source.hasAudio) {
      transcript = { segments: [], words: [], language };
      finishStage("audio");
      finishStage("transcribe");
    } else if (transcript) {
      usedCache = true;
      emit({ type: "log", message: "Transkript önbellekten alındı; ses çıkarma ve yazıya çevirme atlandı." });
      finishStage("audio");
      finishStage("transcribe");
    } else {
      stageEvent("audio", "running");
      const wav = path.join(workDir, "audio.wav");
      await runFFmpeg(
        ["-i", source.path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-y", wav],
        {
          totalSeconds: source.duration,
          signal,
          onProgress: (f) => progress("audio", f),
        }
      );
      if (!fs.existsSync(wav)) throw new Error("Ses çıkarılamadı.");
      audioWav = wav;
      finishStage("audio");

      stageEvent("transcribe", "running");
      const transcriptPath = path.join(workDir, "transcript.json");

      const onPythonMessage = (message) => {
        if (message.type === "progress" && Number.isFinite(message.percent)) {
          progress("transcribe", message.percent / 100, message.message);
        } else if (message.type === "status") {
          emit({ type: "log", message: message.message });
        } else if (message.type === "log") {
          emit({ type: "log", message: message.message });
        }
      };

      try {
        await spawnPython(
          "transcribe.py",
          ["--audio", wav, "--model", settings.model || "small", "--language", language, "--out", transcriptPath],
          { signal, timeoutMs: 45 * 60 * 1000, onJson: onPythonMessage }
        );
        if (!fs.existsSync(transcriptPath)) throw new Error("Transkript dosyası oluşmadı.");
        transcript = readJson(transcriptPath);
        if (!transcript) {
          throw new Error("Transkript dosyası okunamadı (yarım kalmış olabilir). İşlemi yeniden başlatmayı dene.");
        }
        if (cachePath) {
          try {
            fs.mkdirSync(path.dirname(cachePath), { recursive: true });
            fs.copyFileSync(transcriptPath, cachePath);
          } catch {
            /* önbellek yazılamazsa iş devam eder */
          }
        }
      } catch (error) {
        if (error.cancelled || signal.aborted) throw error;
        const rawLines = String(error?.message || error).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const shortReason = (rawLines[rawLines.length - 1] || "bilinmeyen hata").slice(0, 200);
        transcriptFailed = shortReason;
        warnings.push(`Konuşma yazıya çevrilemedi: ${transcriptFailed} (konuşma yerine görsel/sahne analizi kullanıldı)`);
        emit({ type: "log", message: `Konuşma yazıya çevrilemedi: ${transcriptFailed}` });
        emit({ type: "log", message: "Konuşma yerine görsel/sahne analizi ve ses enerjisi ile devam ediliyor; klip altyazısız üretilebilir." });
        transcript = { segments: [], words: [], language };
      }
      finishStage("transcribe");
    }

    /* Altyazı çevirisi — isteğe bağlı, yerel ve ücretsiz. */
    const captionTarget = String(settings.captionTarget || "").trim();
    const sourceLanguage = String(transcript.language || settings.language || "tr").toLowerCase();
    if (settings.captions !== false && captionTarget && captionTarget !== sourceLanguage) {
      try {
        const translateInput = path.join(workDir, "transcript-for-translate.json");
        fs.writeFileSync(translateInput, JSON.stringify(transcript), "utf8");
        const translatedPath = path.join(workDir, "transcript-translated.json");
        await spawnPython(
          "translate.py",
          ["--input", translateInput, "--out", translatedPath, "--from", sourceLanguage, "--to", captionTarget],
          {
            signal,
            onJson: (message) => {
              if (message.type === "status" || message.type === "log") emit({ type: "log", message: message.message });
            },
          }
        );
        const translated = readJson(translatedPath);
        if (translated?.segments?.length) {
          transcript = translated;
          emit({
            type: "log",
            message: `Altyazılar ${sourceLanguage} → ${captionTarget} çevrildi (${translated.engine || "yerel"}).`,
          });
        }
      } catch (error) {
        if (error.cancelled) throw error;
        emit({ type: "log", message: `Altyazı çevirisi atlandı: ${String(error?.message || error).slice(0, 160)}` });
      }
    }

    let segments = Array.isArray(transcript.segments) ? transcript.segments : [];
    let words = Array.isArray(transcript.words) ? transcript.words : [];
    let noSpeech = false;
    if (!segments.length) {
      noSpeech = true;
      if (!transcriptFailed) {
        emit({ type: "log", message: "Konuşma bulunamadı; sessiz/görsel mod devrede: sahne kesimi ve ses enerjisine göre klip aranacak." });
      }
    } else {
      emit({ type: "log", message: `Transkript hazır: ${segments.length} cümle, ${words.length} kelime.` });
    }
    /* Transkript kalite kontrolü: konuşmanın ne kadarını yazıya döktü. */
    const lastSpeechEnd = words.reduce((max, w) => Math.max(max, Number(w.end) || 0), 0)
      || segments.reduce((max, s) => Math.max(max, Number(s.end) || 0), 0);
    const transcriptCoverage = noSpeech ? 0 : clamp(lastSpeechEnd / Math.max(1, source.duration), 0, 1);
    if (!noSpeech && transcriptCoverage < 0.6) {
      emit({ type: "log", message: `Dikkat: Transkript videonun %${Math.round(transcriptCoverage * 100)}'ini kapsıyor. Daha büyük model veya doğru dil seçmek sonucu iyileştirebilir.` });
    }

    /* 4. yüzler */
    const facesPath = path.join(workDir, "faces.json");
    const wantFaces = settings.faceFollow !== false && settings.aspect !== "16:9";
    if (wantFaces) {
      stageEvent("faces", "running");
      try {
        await spawnPython(
          "faces.py",
          ["--video", source.path, "--out", facesPath, "--interval", "0.75"],
          {
            signal,
            onJson: (message) => {
              if (message.type === "progress" && Number.isFinite(message.percent)) {
                progress("faces", message.percent / 100);
              }
            },
          }
        );
      } catch (error) {
        if (error.cancelled) throw error;
        emit({ type: "log", message: `Yüz izleme atlandı: ${error.message}` });
      }
      finishStage("faces");
    } else {
      completedWeight += activeWeights.faces || 0;
      overall.fraction = completedWeight / Math.max(1, totalWeight());
      stageEvent("faces", "done");
      emit({ type: "progress", percent: Math.round(overall.fraction * 100), stage: "faces" });
    }

    const facesData = readJson(facesPath);
    const faces = Array.isArray(facesData?.samples) ? facesData.samples : [];
    if (wantFaces && !Array.isArray(facesData?.samples)) {
      emit({ type: "log", message: "Yüz verisi okunamadı; kadraj ortalanarak devam ediliyor." });
    }

    /* 5. sahne kesintisi ve sessizlik analizi */
    stageEvent("analyze", "running");
    let cuts = [];
    let speech = [];
    let silences = [];
    const wantScenes = settings.sceneDetect !== false;
    const wantSilence = settings.silenceTrim !== false;
    const analysisParts = Number(wantScenes) + Number(wantSilence);
    const analysisFraction = (index, fraction) => {
      if (!analysisParts) return progress("analyze", 1);
      return progress("analyze", (index + clamp(fraction, 0, 1)) / analysisParts);
    };

    let analysisIndex = 0;
    const onAnalysisJson = (index) => (message) => {
      if (message.type === "progress" && Number.isFinite(message.percent)) {
        analysisFraction(index, message.percent / 100);
      } else if (message.type === "status" || message.type === "log") {
        if (message.message) emit({ type: "log", message: message.message });
      }
    };

    if (wantScenes) {
      const index = analysisIndex++;
      const scenesPath = path.join(workDir, "scenes.json");
      try {
        await spawnPython(
          "scenes.py",
          [
            "--video", source.path,
            "--out", scenesPath,
            "--threshold", String(Number(settings.sceneThreshold) || 0.35),
            "--min-gap", "1.0",
          ],
          { signal, onJson: onAnalysisJson(index) }
        );
        const data = readJson(scenesPath);
        cuts = Array.isArray(data?.cuts) ? data.cuts : [];
        analysisFraction(index, 1);
        emit({ type: "log", message: `Sahne analizi: ${cuts.length} kesinti bulundu.` });
      } catch (error) {
        if (error.cancelled) throw error;
        emit({ type: "log", message: `Sahne analizi atlandı: ${error.message}` });
        analysisFraction(index, 1);
      }
    }

    if (wantSilence) {
      const index = analysisIndex++;
      const silencePath = path.join(workDir, "silence.json");
      if (!source.hasAudio) {
        emit({ type: "log", message: "Ses akışı olmadığı için sessizlik analizi atlandı." });
        analysisFraction(index, 1);
      } else {
        try {
          if (!audioWav || !fs.existsSync(audioWav)) {
            audioWav = path.join(workDir, "audio-analysis.wav");
            await runFFmpeg(
              ["-i", source.path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-y", audioWav],
              { totalSeconds: source.duration, signal }
            );
          }
          await spawnPython(
            "silence.py",
            [
              "--audio", audioWav,
              "--out", silencePath,
              "--threshold-db", String(Number(settings.silenceThresholdDb) || -38),
              "--min-duration", "0.35",
              "--padding", "0.12",
            ],
            { signal, onJson: onAnalysisJson(index) }
          );
          const data = readJson(silencePath);
          silences = Array.isArray(data?.silences) ? data.silences : [];
          speech = Array.isArray(data?.speech) ? data.speech : [];
          analysisFraction(index, 1);
          emit({ type: "log", message: `Sessizlik analizi: ${silences.length} boşluk bulundu.` });
        } catch (error) {
          if (error.cancelled) throw error;
          emit({ type: "log", message: `Sessizlik analizi atlandı: ${error.message}` });
          analysisFraction(index, 1);
        }
      }
    }

    if (!analysisParts) emit({ type: "log", message: "Sahne ve sessizlik analizi kapalı; ham sınırlar kullanılacak." });
    finishStage("analyze");

    /* 6. klip seçimi */
    stageEvent("select", "running");
    const faceRatio = (start, end) => {
      const inside = faces.filter((sample) => sample.t >= start && sample.t <= end);
      if (!inside.length) return 0;
      return inside.filter((sample) => Number(sample.fw) > 0).length / inside.length;
    };

    /* Kampanya modu: brief'teki süre kuralı, zorunlu kelimeler ve hashtag'ler.
       Kurallar konuşma/transkriptten bağımsız olarak tüm kliplere uygulanır. */
    const campaignInfo = payload?.campaignInfo || null;
    const campaignRules = rulesFromSettings(settings, campaignInfo);
    const campaign = campaignRules.enabled;
    const campaignKeywords = campaign
      ? String(settings.campaignKeywords || "").split(/[,\n;]/).map((s) => s.trim()).filter(Boolean)
      : [];
    const campaignHashtags = campaign
      ? String(settings.campaignHashtags || "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean).map((s) => (s.startsWith("#") ? s : `#${s}`))
      : [];
    let targetLength = Number(settings.clipLength) || 30;
    if (campaign && !Number(settings.clipLength)) {
      const rule = /(\d+)\s*(?:-|–|to|ile)\s*(\d+)/.exec(String(settings.campaignBrief || ""));
      if (rule) {
        const lo = Number(rule[1]);
        const hi = Number(rule[2]);
        if (lo >= 5 && hi <= 300 && hi > lo) targetLength = Math.round((lo + hi) / 2);
      }
    }

    const selectedClips = pickClips(segments, {
      targetLength,
      count: Number(settings.clipCount) || 5,
      words,
      sourceName: payload?.title || source.name || path.basename(sourcePath),
      language: transcript.language || settings.language || "tr",
      recordingDuration: payload?.live ? source.duration : 0,
      faceRatio,
      chatPeaks,
      campaignKeywords,
    });
    const clips = refineClips(selectedClips, { cuts, speech })
      .map((clip) => ({ ...clip, faceCx: faceCenterFor(clip, faces) }));
    if (campaignHashtags.length) {
      for (const clip of clips) {
        clip.hashtags = [...campaignHashtags, ...(clip.hashtags || [])]
          .filter((tag, i, arr) => arr.indexOf(tag) === i)
          .slice(0, 12);
      }
    }
    if (campaign) {
      emit({ type: "log", message: `Kampanya modu açık: hedef ${targetLength} sn, ${campaignKeywords.length} zorunlu kelime, ${campaignHashtags.length} sabit hashtag.` });
    }

    /* AI metadata ajanı: kayıtlı AI hesabı → Ollama → gömülü ajan sırasıyla çalışır.
       Görüntü kareleri + transkript birlikte kullanılır; hiçbiri yoksa klasik üretim kalır. */
    const metaAgentEnabled = settings.metaAgentEnabled !== false;
    if (metaAgentEnabled) {
      let agentOk = 0;
      for (const clip of clips) {
        try {
          const meta = await generateClipMeta({
            clip,
            sourceName: payload?.title || source.name || path.basename(sourcePath),
            language: transcript.language || settings.language || "tr",
            settings,
            sourcePath,
            workDir,
            emit,
            accounts: accountsStore.list("ai"),
            campaignRules,
          });
          if (meta?.title) clip.title = meta.title;
          if (meta?.description) clip.description = meta.description;
          if (Array.isArray(meta?.hashtags) && meta.hashtags.length) clip.hashtags = meta.hashtags;
          if (Array.isArray(meta?.tags) && meta.tags.length) clip.tags = meta.tags;
          if (Array.isArray(meta?.visualTags) && meta.visualTags.length) clip.visualTags = meta.visualTags;
          if (meta?.visualSummary) clip.visualSummary = meta.visualSummary;
          if (meta?.metaSource) clip.metaSource = meta.metaSource;
          if (typeof meta?.visualAnalyzed === "boolean") clip.visualAnalyzed = meta.visualAnalyzed;
          if (meta?.visionModel) clip.visionModel = meta.visionModel;
          if (meta?.textModel) clip.textModel = meta.textModel;
          agentOk += 1;
        } catch (error) {
          emit({ type: "log", message: `AI metadata ajanı atlandı (klip ${clip.index}): ${String(error?.message || error).slice(0, 160)}` });
          // İlk hatada genelde Ollama yok/erişilemiyor; tekrar denemeyip heuristiğe düş.
          if (agentOk === 0) break;
        }
      }
      if (agentOk > 0) emit({ type: "log", message: `AI metadata ajanı ${agentOk}/${clips.length} klip için başlık/açıklama/hashtag üretti.` });
    }
    const refinedCount = clips.filter((clip) => clip.adjusted?.scene || clip.adjusted?.silence).length;
    if (refinedCount) {
      emit({ type: "log", message: `${refinedCount} klip sınırı sahne/sessizlik analizine göre ayarlandı.` });
    }
    if (!clips.length) {
      const target = Math.max(10, Math.min(90, Number(targetLength) || 30));
      const duration = Number(source.duration) || 0;
      const wanted = clamp(Number(settings.clipCount) || 5, 1, 8);
      const maxCount = Math.max(1, Math.min(wanted, Math.floor(duration / Math.max(8, target * 0.7)) || 1));
      const scenePoints = (cuts || []).map((c) => Number(c?.t ?? c?.time ?? c)).filter((t) => Number.isFinite(t) && t > 2 && t < duration - 2).sort((a,b)=>a-b);
      const ranges = [];
      let cursor = 0;
      for (const t of scenePoints) { if (t - cursor >= 6) ranges.push({ start: cursor, end: t }); cursor = t; }
      if (duration - cursor >= 6) ranges.push({ start: cursor, end: duration });
      const usable = ranges.length ? ranges : [{ start: 0, end: duration }];
      let visual = [];
      for (const r of usable) {
        let pos = r.start;
        while (pos + 6 < r.end && visual.length < maxCount * 3) {
          const end = Math.min(r.end, pos + target);
          const dur = end - pos;
          if (dur >= 6) visual.push({ start: pos, end, duration: dur, score: 1, energy: 0, reason: "Görsel/sahne" });
          pos += target;
        }
      }
      if (!visual.length && duration > 0) {
        const end = Math.min(duration, Math.max(6, target));
        visual.push({ start: 0, end, duration: Math.max(1, end), score: 1, energy: 0, reason: "Görsel" });
      }
      const mid = duration / 2;
      const baseName = payload?.title || source.name || "Video";
      visual = visual
        .sort((a, b) => (Math.abs((a.start + a.end) / 2 - mid) - Math.abs((b.start + b.end) / 2 - mid)))
        .slice(0, maxCount)
        .sort((a, b) => a.start - b.start)
        .map((c, i) => {
          const start = clamp(c.start, 0, Math.max(0, duration - 1));
          const end = clamp(c.end, start + 1, duration || start + target);
          const clock = (t) => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.round(Math.max(0, t) % 60)).padStart(2, "0")}`;
          const topics = campaign ? campaignTopics(campaignRules) : [];
          const rotated = topics.length ? [...topics.slice(i % topics.length), ...topics.slice(0, i % topics.length)] : [];
          const topicText = rotated.slice(0, 2).join(" ") || baseName;
          const text = `${campaignRules.brand || baseName} — ${topicText} · ${clock(start)}`;
          const sentence = { text, start, end, words: [], confidence: 0 };
          const clipHashtags = campaign
            ? normalizeTags([...campaignRules.hashtags, ...rotated.slice(0, 3).map((t) => `#${t}`), "#kesit", "#shorts"], 12)
            : ["#kesit", "#shorts", "#reels", "#clip"];
          return {
            index: i + 1,
            start,
            end,
            duration: end - start,
            text,
            sentences: [sentence],
            words: [],
            title: campaign
              ? `${campaignRules.brand || baseName} · ${topicText}`
              : `${baseName} · sahne ${clock(start)}`,
            description: campaign
              ? `${campaignRules.title || campaignRules.brand || baseName} için ${topicText} anı (${clock(start)}–${clock(end)}).`
              : `Sahne/görsel akışına göre ${clock(start)}–${clock(end)} aralığında seçilen klip.`,
            hashtags: clipHashtags,
            score: 1,
            signals: [{ key: "visual", label: noSpeech ? "Görsel/sahne modu" : "Görsel fallback", value: 1 }],
            reason: noSpeech ? "Konuşma bulunamadı; sahne/görsel akışına göre seçildi." : "Konuşma penceresi yok; sahne/görsel akışına göre seçildi.",
            faceCx: 0.5,
            adjusted: { scene: false, silence: false },
          };
        });
      if (visual.length) {
        clips.push(...visual);
        emit({ type: "log", message: `${noSpeech ? "Sessiz mod" : "Görsel fallback"}: ${visual.length} klip oluşturuldu.` });
      }
      if (!clips.length) {
        throw new Error(payload?.live
          ? "Canlı kayıtta yeterli konuşma/görsel hareket bulunamadı. Konuşmalı bir yayın deneyin veya kayıt süresini artırın."
          : "Klip için uygun bölüm bulunamadı. Video çok kısa veya okunamadı olabilir.");
      }
    }
    /* Konuşmalı, sessiz, görsel fallback veya AI metadata ile üretilmiş fark etmez:
       her bölünen klip kampanya kurallarına göre son kez işlenir. */
    if (campaign) {
      for (const clip of clips) applyCampaignRules(clip, campaignRules);
      emit({ type: "log", message: `${campaignRules.brand || campaignRules.title || "Kampanya"} konusuna göre ${clips.length} klip için ayrı başlık/açıklama/etiket/hashtag üretildi (${campaignRules.hashtags.length} zorunlu hashtag, ${campaignRules.keywords.length} anahtar kelime).` });
    }
    emit({ type: "log", message: `${clips.length} klip seçildi · ${AGENTS.length} yerel ajan çalıştı.` });
    progress("select", 1);
    finishStage("select");

    /* 6. render */
    stageEvent("render", "running");
    const rendered = [];
    const perClipWeight = 1 / clips.length;
    const captionLocale = captionLocaleFor(transcript.language || settings.language);

    for (let i = 0; i < clips.length; i += 1) {
      if (signal.aborted) throw Object.assign(new Error("İptal edildi"), { cancelled: true });
      const clip = clips[i];
      emit({ type: "log", message: `Klip ${i + 1}/${clips.length} hazırlanıyor…` });
      const result = await renderClip({
        clip,
        settings,
        source,
        faces,
        workDir,
        clipsDir,
        signal,
        emit,
        captionLocale,
        onProgress: (f) => progress("render", i * perClipWeight + f * perClipWeight),
      });
      if (settings.spokenHook && !settings.mute && fs.existsSync(result.output)) {
        result.spokenHook = await applySpokenHook({ output: result.output, clip: result, workDir, signal, emit });
      }
      rendered.push(result);
    }
    /* Son kontrol: render/AI ajanı başlık-açıklamayı değiştirmiş olsa bile
       teslim edilen her klip kampanya kurallarına uygun kalır. */
    if (campaign) for (const clip of rendered) applyCampaignRules(clip, campaignRules);
    finishStage("render");

    /* Sahne aralıkları: kesinti noktalarından kullanıcıya gösterilebilir listeye dönüşür. */
    const sceneRanges = [];
    const totalDuration = Number(source.duration) || 0;
    let sceneStart = 0;
    for (const cut of cuts) {
      const t = clamp(Number(cut?.t ?? cut?.time ?? cut), sceneStart, totalDuration);
      if (t - sceneStart > 0.3) {
        sceneRanges.push({ index: sceneRanges.length, start: sceneStart, end: t, duration: t - sceneStart });
      }
      sceneStart = t;
    }
    if (totalDuration - sceneStart > 0.3) {
      sceneRanges.push({
        index: sceneRanges.length,
        start: sceneStart,
        end: totalDuration,
        duration: totalDuration - sceneStart,
      });
    }

    /* proje özeti */
    const summary = {
      app: "Kesit",
      createdAt: new Date().toISOString(),
      agents: AGENTS,
      source: {
        path: source.path,
        name: payload?.title || source.name,
        width: source.width,
        height: source.height,
        duration: source.duration,
        url: payload?.url || null,
        platform: payload?.platform?.id || payload?.platform || null,
        platformName: payload?.platform?.name || null,
        live: Boolean(payload?.live),
      },
      settings,
      encoder: rendered[0]?.encoder || (settings.encoder === "cpu" ? "x264" : "auto"),
      transcript: {
        language: transcript.language || language,
        segments: segments.length,
        words: words.length,
        cached: usedCache,
        coverage: Number(transcriptCoverage.toFixed(3)),
      },
      chat: { peaks: chatPeaks.length },
      warnings,
      campaign: {
        enabled: campaign,
        targetLength,
        keywords: campaignRules.keywords,
        hashtags: campaignRules.hashtags,
        duration: campaignRules.duration,
        brand: campaignRules.brand,
        title: campaignRules.title,
        url: campaignRules.url,
        publisherName: campaignRules.publisherName,
        publisherUrl: campaignRules.publisherUrl,
        platforms: campaignRules.platforms,
        bannerUrl: campaignInfo?.bannerUrl || "",
        avatarUrl: campaignInfo?.avatarUrl || "",
        rateLabel: campaignInfo?.rateLabel || "",
        sourceProvider: campaignInfo?.sourceProvider || "",
        sourceType: campaignInfo?.sourceType || "",
      },
      analysis: {
        sceneCuts: cuts.length,
        scenes: sceneRanges,
        silences: silences.length,
        speechWindows: speech.length,
        enabled: { scenes: wantScenes, silence: wantSilence },
      },
      clips: rendered.map((c) => ({
        index: c.index,
        start: c.start,
        end: c.end,
        duration: c.duration,
        score: c.score,
        agentScores: c.agentScores,
        wps: c.wps,
        title: c.title,
        description: c.description,
        hashtags: c.hashtags,
        tags: c.tags || [],
        campaignRuleCheck: c.campaignRuleCheck || null,
        altTitles: c.altTitles || [],
        reasons: c.reasons,
        encoder: c.encoder,
        adjusted: c.adjusted || null,
        thumbMeta: c.thumbMeta || null,
        words: Array.isArray(c.words) ? c.words : [],
        sentences: Array.isArray(c.sentences) ? c.sentences : [],
        faceCx: Number.isFinite(Number(c.faceCx)) ? Number(c.faceCx) : null,
        captions: c.captions !== false,
        captionTiming: Number(c.captionTiming) || 0,
        coverTime: Number.isFinite(Number(c.coverTime)) ? Number(c.coverTime) : null,
        speed: Number(c.speed) || 1,
        watermark: Boolean(c.watermark),
        music: Boolean(c.music),
        coverTitle: Boolean(c.coverTitle),
        file: path.basename(c.output),
        srt: c.subtitle ? path.basename(c.subtitle) : null,
      })),
    };
    atomicWriteJson(path.join(projectDir, "proje.json"), summary);

    emit({
      type: "done",
      clips: rendered,
      agents: AGENTS,
      projectDir,
      sourceName: payload?.title || source.name,
      sourceUrl: payload?.url || null,
      thumb: rendered[0]?.thumb || null,
      duration: source.duration,
      campaignInfo: campaign ? {
        id: campaignInfo?.id || "",
        title: campaignRules.title,
        brand: campaignRules.brand,
        organization: campaignInfo?.organization || "",
        organizationName: campaignInfo?.organizationName || campaignRules.publisherName,
        organizationUrl: campaignRules.publisherUrl,
        publisherName: campaignRules.publisherName,
        publisherUrl: campaignRules.publisherUrl,
        url: campaignRules.url,
        bannerUrl: campaignInfo?.bannerUrl || "",
        avatarUrl: campaignInfo?.avatarUrl || "",
        rateLabel: campaignInfo?.rateLabel || "",
        platforms: campaignRules.platforms,
        description: (campaignInfo?.description || campaignRules.brief || "").slice(0, 2600),
        duration: campaignRules.duration,
        hashtags: campaignRules.hashtags,
        keywords: campaignRules.keywords,
        sourceProvider: campaignInfo?.sourceProvider || "",
        sourceType: campaignInfo?.sourceType || "",
      } : null,
      warnings,
      elapsedMs: Date.now() - overall.started,
    });
    activeController = null;
    return { clips: rendered, projectDir };
  } catch (error) {
    activeController = null;
    if (error.cancelled || signal.aborted) {
      emit({ type: "cancelled" });
    } else {
      const failedStage = error.stage || overall.stage || null;
      if (failedStage) {
        try { stageEvent(failedStage, "error"); } catch { /* yoksay */ }
      }
      const rawMessage = String(error.message || error);
      const detailText = error.detail || error.errorDetail || (error.userMessage && error.userMessage !== rawMessage ? rawMessage : "");
      emit({
        type: "error",
        message: error.userMessage || rawMessage,
        detail: detailText ? String(detailText).slice(0, 600) : undefined,
        errorCode: error.errorCode || null,
        stage: failedStage,
      });
    }
    throw error;
  } finally {
    activeController = null;
    if (chatSession) {
      try { chatSession.stop(); } catch { /* yoksay */ }
      chatSession = null;
    }
    if (workDir) {
      try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* meşgulse sonra budanır */ }
    }
  }
}

/**
 * Kayıtlı bir klibi düzenleme ayarlarıyla yeniden render eder.
 * createNew=true ise aynı proje içinde yeni bir manuel klip üretir.
 */
function wordsInRange(words, start, end, removed = new Set()) {
  return (Array.isArray(words) ? words : []).filter((w, i) => (
    !removed.has(i)
    && Number.isFinite(w.start) && Number.isFinite(w.end)
    && w.end > start + 0.02 && w.start < end - 0.02
  )).sort((a, b) => a.start - b.start);
}

function sentencesInRange(sentences, start, end) {
  return (Array.isArray(sentences) ? sentences : [])
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > start && s.start < end)
    .map((s) => ({ ...s, start: Math.max(start, s.start), end: Math.min(end, s.end) }))
    .sort((a, b) => a.start - b.start);
}

async function renderSegmentsClip({ clip, settings, source, workDir, clipsDir, signal, emit, captionLocale }) {
  const preserveOrder = Boolean(clip.preserveSegmentOrder || clip.preserveOrder);
  const segments = normalizeSegments(clip.segments, { min: 0, max: Number(source.duration) || Infinity, minDuration: 0.25, maxSegments: 120, preserveOrder });
  const useSegments = segments.length > 1 || (segments.length === 1 && (Math.abs(segments[0].start - clip.start) > 0.05 || Math.abs(segments[0].end - clip.end) > 0.05));
  if (!useSegments) {
    const rendered = await renderClip({ clip: { ...clip, segments: undefined }, settings, source, faces: [], workDir, clipsDir, signal, onProgress: () => {}, emit, captionLocale });
    return {
      rendered,
      finalWords: wordsInRange(rendered.words || clip.words || [], clip.start, clip.end),
      finalSentences: sentencesInRange(rendered.sentences || clip.sentences || [], clip.start, clip.end),
      finalDuration: rendered.duration,
      segments: [{ start: clip.start, end: clip.end }],
      normalizedAudio: Boolean(rendered.normalizedAudio),
    };
  }

  const segmentDir = path.join(workDir, `segs-${clip.index}`);
  fs.mkdirSync(segmentDir, { recursive: true });
  const renderedSegments = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const segClip = {
      ...clip,
      index: Number(clip.index) * 1000 + i,
      start: seg.start,
      end: seg.end,
      duration: seg.end - seg.start,
      words: wordsInRange(clip.words, seg.start, seg.end),
      sentences: sentencesInRange(clip.sentences, seg.start, seg.end),
      coverTime: null,
      hookTitle: i === 0 ? clip.title : "",
      overlayCta: i === 0 ? clip.overlayCta : "",
      ctaApplied: clip.ctaApplied,
    };
    const segSettings = {
      ...settings,
      endCard: i === segments.length - 1 ? settings.endCard : false,
      hookTitle: i === 0 ? settings.hookTitle : false,
      smartThumb: false,
      coverTitle: false,
      spokenHook: false,
      skipFinalLoudnorm: true,
    };
    emit({ type: "log", message: `Timeline parçası ${i + 1}/${segments.length} render ediliyor (${(seg.start).toFixed(2)}s–${seg.end.toFixed(2)}s)…` });
    const result = await renderClip({ clip: segClip, settings: segSettings, source, faces: [], workDir, clipsDir: segmentDir, signal, onProgress: () => {}, emit, captionLocale });
    renderedSegments.push({ seg, result });
  }

  const concatList = path.join(workDir, `concat-${clip.index}.txt`);
  fs.writeFileSync(concatList, renderedSegments.map((s) => `file '${s.result.output.replace(/\\\\/g, "/")}'`).join("\n"), "utf8");
  const output = path.join(clipsDir, `klip-${String(clip.index).padStart(2, "0")}.mp4`);
  await runFFmpeg(["-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", "-movflags", "+faststart", "-y", output], { cwd: workDir, signal });
  const normalizedAudio = !settings.mute && settings.masterAudio !== false
    ? await normalizeOutputAudio(output, signal, emit, settings)
    : false;

  const speed = clamp(Number(clip.speed) || 1, 0.5, 2);
  const outputWords = remapWords(clip.words, segments, speed);
  const outputSentences = remapSentences(clip.sentences, segments, speed);
  const finalDuration = segmentsDuration(segments) / speed;
  const merged = { ...clip, start: 0, end: finalDuration, duration: finalDuration, words: outputWords, sentences: outputSentences, segments };

  // Store source-timestamp words/sentences for editor, but output-timeline for SRT.
  const finalWords = wordsInRange(clip.words, -Infinity, Infinity).filter((w) => segments.some((seg) => w.end > seg.start + 0.02 && w.start < seg.end - 0.02));
  const finalSentences = sentencesInRange(clip.sentences, -Infinity, Infinity).filter((s) => segments.some((seg) => s.end > seg.start && s.start < seg.end));

  const timing = clamp(Number(clip.captionTiming ?? settings.captionTiming) || 0, -0.5, 0.5);
  const captionsOn = settings.captions !== false && clip.captions !== false;
  const srtPath = path.join(clipsDir, `klip-${String(clip.index).padStart(2, "0")}.srt`);
  let subtitle = null;
  try {
    const srt = buildSrt(merged, timing, 1);
    if (srt.trim()) { fs.writeFileSync(srtPath, `${srt}\n`, "utf8"); subtitle = srtPath; }
  } catch {}

  const thumb = path.join(clipsDir, `klip-${String(clip.index).padStart(2, "0")}.jpg`);
  let thumbMeta = null;
  const coverTime = Number(clip.coverTime);
  if (Number.isFinite(coverTime) && coverTime >= 0 && coverTime < finalDuration) {
    try {
      await runFFmpeg(["-ss", Math.min(finalDuration - 0.05, Math.max(0, coverTime)).toFixed(2), "-i", output, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", "-y", thumb], { cwd: workDir, signal });
      if (fs.existsSync(thumb)) thumbMeta = { time: coverTime, score: 1 };
    } catch {}
  }
  if (!thumbMeta && settings.smartThumb !== false) {
    try {
      await spawnPython("thumb.py", ["--video", output, "--out", thumb, "--count", "5"], { signal, onJson: () => {} });
      thumbMeta = readJson(`${thumb}.json`);
    } catch {}
  }
  if (!fs.existsSync(thumb)) {
    try { await runFFmpeg(["-ss", Math.min(0.6, Math.max(0, finalDuration / 3)).toFixed(2), "-i", output, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", "-y", thumb], { cwd: workDir, signal }); } catch {}
  }
  let coverTitled = false;
  if (settings.coverTitle && fs.existsSync(thumb)) {
    coverTitled = await overlayCoverTitle(thumb, clip.coverTitleText || clip.title, workDir, signal);
  }

  const rendered = {
    ...clip,
    output,
    thumb: fs.existsSync(thumb) ? thumb : null,
    thumbMeta: thumbMeta ? { time: thumbMeta.time, score: thumbMeta.score } : null,
    subtitle,
    captions: captionsOn,
    captionTiming: timing,
    speed,
    watermark: Boolean(renderedSegments[0]?.result?.watermark),
    music: Boolean(renderedSegments[0]?.result?.music),
    coverTitle: coverTitled,
    coverTime: Number.isFinite(coverTime) ? coverTime : null,
    sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
    width: targetSize(settings.aspect || clip.aspect || "9:16", resolutionShortSide(settings.resolution)).width,
    height: targetSize(settings.aspect || clip.aspect || "9:16", resolutionShortSide(settings.resolution)).height,
    aspect: settings.aspect || clip.aspect || "9:16",
    encoder: renderedSegments[0]?.result?.encoder || "x264",
    duration: finalDuration,
    start: Math.min(...segments.map((s) => s.start)),
    end: Math.max(...segments.map((s) => s.end)),
    segments: segments.map((s) => ({ ...s })),
    preserveSegmentOrder: preserveOrder,
    overlayCta: clip.overlayCta !== undefined ? clip.overlayCta : (settings.overlayCta || ""),
    ctaApplied: clip.ctaApplied !== false,
    safeZone: Boolean(clip.safeZone ?? settings.safeZone),
    safeZoneShiftCaptions: (clip.safeZoneShiftCaptions ?? settings.safeZoneShiftCaptions) !== false,
    normalizedAudio,
  };
  return { rendered, finalWords, finalSentences, finalDuration, segments, normalizedAudio };
}

async function rerenderClip({ projectDir, clipIndex, edit, emit = () => {}, createNew = false }) {
  const summaryPath = path.join(projectDir, "proje.json");
  const summary = readJson(summaryPath);
  if (!summary) throw new Error("Proje dosyası bulunamadı.");
  if (!Array.isArray(summary.clips)) summary.clips = [];

  let index = -1;
  let old = null;
  if (createNew) {
    const nextIndex = summary.clips.reduce((m, c) => Math.max(m, Number(c.index) || 0), 0) + 1;
    const src = summary.source || {};
    const dur = Math.max(1, Number(src.duration) || Number(edit?.end) || 60);
    const s = clamp(Number(edit?.start) || 0, 0, Math.max(0, dur - 1));
    const e = clamp(Number(edit?.end) || Math.min(dur, s + 30), s + 1, dur);
    old = {
      index: nextIndex,
      start: s,
      end: e,
      duration: e - s,
      score: 0,
      agentScores: {},
      title: String(edit?.title || `Manuel Klip ${nextIndex}`).trim(),
      description: String(edit?.description || "").trim(),
      hashtags: Array.isArray(edit?.hashtags) ? edit.hashtags : [],
      tags: Array.isArray(edit?.tags) ? edit.tags : [],
      altTitles: [],
      reasons: ["Manuel olarak seçildi"],
      words: [],
      sentences: [],
      captions: edit?.captions !== false,
      captionTiming: Number(edit?.captionTiming) || 0,
      coverTime: Number.isFinite(Number(edit?.coverTime)) ? Number(edit.coverTime) : null,
      speed: clamp(Number(edit?.speed) || 1, 0.5, 2),
    };
  } else {
    index = summary.clips.findIndex((clip) => Number(clip.index) === Number(clipIndex));
    if (index < 0) throw new Error("Klip projede bulunamadı.");
    old = summary.clips[index];
  }

  const sourcePath = resolveProjectSourcePath(summary);
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error("Kaynak video bulunamadı (taşınmış veya silinmiş olabilir). Klip yeniden render edilemez.");
  }
  const source = await probeSource(sourcePath);
  const total = Number(source.duration) || 0;
  const start = clamp(Number(edit?.start ?? old.start), 0, Math.max(0, total - 0.5));
  const end = clamp(Number(edit?.end ?? old.end), start + 0.5, total);
  if (!(end > start)) throw new Error("Bitiş zamanı başlangıçtan büyük olmalı.");

  const baseSettings = { ...(summary.settings || {}) };
  for (const key of ["logoFile", "musicFile", "aspect", "resolution", "overlayCta", "safeZone", "safeZoneShiftCaptions"]) {
    if (edit && edit[key] !== undefined) baseSettings[key] = edit[key];
  }
  const speed = clamp(Number(edit?.speed ?? old.speed ?? baseSettings.clipSpeed ?? 1) || 1, 0.5, 2);
  const preserveOrder = Boolean(edit?.preserveOrder ?? edit?.preserveSegmentOrder ?? (Array.isArray(edit?.segments) ? false : old.preserveSegmentOrder));
  const segmentInput = Array.isArray(edit?.segments) && edit.segments.length
    ? edit.segments
    : (edit?.start === undefined && edit?.end === undefined && Array.isArray(old.segments) && old.segments.length
      ? old.segments
      : [{ start, end }]);
  const segments = normalizeSegments(
    segmentInput,
    { min: 0, max: total || Infinity, minDuration: 0.25, maxSegments: 120, preserveOrder }
  );
  const safeSegments = segments.length ? segments : [{ start, end }];
  const segStart = Math.min(...safeSegments.map((s) => s.start));
  const segEnd = Math.max(...safeSegments.map((s) => s.end));

  const removed = new Set((Array.isArray(edit?.removedWords) ? edit.removedWords : []).map(Number).filter(Number.isFinite));
  const baseWords = Array.isArray(edit?.words) ? edit.words : (Array.isArray(old.words) ? old.words : []);
  const keptWords = baseWords.filter((w, i) => (
    !removed.has(i) && Number.isFinite(w.start) && Number.isFinite(w.end)
  ));
  const words = keptWords
    .filter((w) => safeSegments.some((seg) => w.end > seg.start + 0.02 && w.start < seg.end - 0.02))
    .sort((a, b) => a.start - b.start);
  const sentenceSource = Array.isArray(edit?.sentences) ? edit.sentences : (Array.isArray(old.sentences) ? old.sentences : []);
  const sentences = sentenceSource
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && safeSegments.some((seg) => s.end > seg.start && s.start < seg.end))
    .map((s) => ({ ...s }))
    .sort((a, b) => a.start - b.start);

  const captions = edit?.captions !== false && baseSettings.captions !== false;
  const captionTiming = clamp(Number(edit?.captionTiming ?? old.captionTiming ?? baseSettings.captionTiming) || 0, -0.5, 0.5);
  const hashtags = Array.isArray(edit?.hashtags)
    ? edit.hashtags.map((tag) => String(tag || "").trim()).filter(Boolean)
    : (old.hashtags || []);
  const tags = Array.isArray(edit?.tags)
    ? [...new Set(edit.tags.map((tag) => String(tag || "").trim().replace(/^#/, "").toLocaleLowerCase("tr-TR")).filter(Boolean))].slice(0, 12)
    : (old.tags || []);
  const coverTime = Number.isFinite(Number(edit?.coverTime)) ? Number(edit.coverTime) : null;

  const clip = {
    ...old,
    start: segStart,
    end: segEnd,
    duration: segmentsDuration(safeSegments),
    segments: safeSegments,
    speed,
    words,
    sentences,
    text: words.map((w) => w.word || w.text || "").join(" ").trim() || old.text || "",
    title: String(edit?.title ?? old.title ?? "").trim() || old.title || "Klip",
    description: String(edit?.description ?? old.description ?? "").trim(),
    hashtags,
    tags,
    captions,
    captionTiming,
    coverTime,
    coverTitleText: String(edit?.coverTitleText ?? old.coverTitleText ?? "").trim() || "",
    preserveSegmentOrder: preserveOrder,
    overlayCta: edit?.overlayCta !== undefined ? String(edit.overlayCta || "") : (old.overlayCta ?? baseSettings.overlayCta ?? ""),
    ctaApplied: edit?.ctaApplied !== undefined ? Boolean(edit.ctaApplied) : old.ctaApplied,
    safeZone: Boolean(edit?.safeZone ?? old.safeZone ?? baseSettings.safeZone),
    safeZoneShiftCaptions: (edit?.safeZoneShiftCaptions ?? old.safeZoneShiftCaptions ?? baseSettings.safeZoneShiftCaptions) !== false,
    logoApplied: edit?.logoApplied !== undefined ? Boolean(edit.logoApplied) : old.logoApplied,
    musicApplied: edit?.musicApplied !== undefined ? Boolean(edit.musicApplied) : old.musicApplied,
    logoFile: baseSettings.logoFile || old.logoFile || "",
    musicFile: baseSettings.musicFile || old.musicFile || "",
  };
  const faces = [];
  const clipsDir = path.join(projectDir, "klipler");
  fs.mkdirSync(clipsDir, { recursive: true });
  const workDir = path.join(kesitTempRoot(), `rerender-${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });
  const locale = captionLocaleFor(summary.transcript?.language || baseSettings.language);

  let renderedBundle;
  try {
    renderedBundle = await renderSegmentsClip({
      clip,
      settings: baseSettings,
      source,
      workDir,
      clipsDir,
      signal: new AbortController().signal,
      emit,
      captionLocale: locale,
    });
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      /* geçici klasör silinemezse sorun değil */
    }
  }
  const rendered = renderedBundle.rendered;

  const updated = {
    ...old,
    start: rendered.start,
    end: rendered.end,
    duration: rendered.duration,
    title: rendered.title,
    description: rendered.description,
    hashtags: rendered.hashtags,
    tags: rendered.tags || tags,
    words: renderedBundle.finalWords || [],
    sentences: renderedBundle.finalSentences || [],
    captions: rendered.captions !== false,
    captionTiming: rendered.captionTiming || 0,
    coverTime: rendered.coverTime ?? null,
    coverTitleText: clip.coverTitleText || "",
    speed: rendered.speed || speed,
    coverTitle: Boolean(rendered.coverTitle),
    segments: (renderedBundle.segments || clip.segments || [{ start: clip.start, end: clip.end }]).map((s) => ({ ...s })),
    preserveSegmentOrder: Boolean(rendered.preserveSegmentOrder ?? clip.preserveSegmentOrder),
    overlayCta: rendered.overlayCta ?? clip.overlayCta ?? "",
    ctaApplied: rendered.ctaApplied !== false,
    safeZone: Boolean(rendered.safeZone),
    safeZoneShiftCaptions: rendered.safeZoneShiftCaptions !== false,
    width: rendered.width || clip.width || null,
    height: rendered.height || clip.height || null,
    aspect: rendered.aspect || baseSettings.aspect || old.aspect || "9:16",
    watermark: Boolean(rendered.watermark),
    music: Boolean(rendered.music),
    logoApplied: Boolean(rendered.watermark || edit?.logoApplied || old.logoApplied),
    musicApplied: Boolean(rendered.music || edit?.musicApplied || old.musicApplied),
    normalizedAudio: Boolean(rendered.normalizedAudio),
    logoFile: baseSettings.logoFile || old.logoFile || "",
    musicFile: baseSettings.musicFile || old.musicFile || "",
    text: clip.text,
    sizeBytes: rendered.sizeBytes || 0,
    file: path.basename(rendered.output),
    srt: rendered.subtitle ? path.basename(rendered.subtitle) : null,
    edited: true,
    updatedAt: new Date().toISOString(),
  };
  if (createNew) {
    summary.clips.push(updated);
  } else {
    summary.clips[index] = updated;
  }
  summary.updatedAt = new Date().toISOString();
  atomicWriteJson(summaryPath, summary);

  const clipFile = path.join(clipsDir, updated.file);
  const thumbFile = path.join(clipsDir, updated.file.replace(/\.mp4$/i, ".jpg"));
  const resultClip = {
    index: updated.index,
    start: updated.start,
    end: updated.end,
    duration: updated.duration,
    score: updated.score,
    agentScores: updated.agentScores || {},
    wps: updated.wps || 0,
    text: updated.text || "",
    title: updated.title,
    description: updated.description || "",
    hashtags: updated.hashtags || [],
    altTitles: updated.altTitles || [],
    reasons: updated.reasons || [],
    words: updated.words || [],
    sentences: updated.sentences || [],
    captions: updated.captions !== false,
    captionTiming: updated.captionTiming || 0,
    coverTime: updated.coverTime ?? null,
    coverTitleText: updated.coverTitleText || "",
    speed: updated.speed || speed,
    edited: true,
    file: updated.file,
    output: clipFile,
    thumb: fs.existsSync(thumbFile) ? thumbFile : null,
    subtitle: updated.srt && fs.existsSync(path.join(clipsDir, updated.srt)) ? path.join(clipsDir, updated.srt) : null,
    sizeBytes: fs.existsSync(clipFile) ? fs.statSync(clipFile).size : 0,
    tags: Array.isArray(updated.tags) ? updated.tags : [],
    segments: updated.segments || [],
    preserveSegmentOrder: Boolean(updated.preserveSegmentOrder),
    overlayCta: updated.overlayCta || "",
    ctaApplied: updated.ctaApplied !== false,
    safeZone: Boolean(updated.safeZone),
    safeZoneShiftCaptions: updated.safeZoneShiftCaptions !== false,
    width: updated.width || null,
    height: updated.height || null,
    aspect: updated.aspect || "9:16",
    watermark: Boolean(updated.watermark),
    music: Boolean(updated.music),
    logoApplied: Boolean(updated.logoApplied),
    musicApplied: Boolean(updated.musicApplied),
    normalizedAudio: Boolean(updated.normalizedAudio),
    logoFile: updated.logoFile || "",
    musicFile: updated.musicFile || "",
    campaignRuleCheck: updated.campaignRuleCheck || null,
  };
  const campaignRules = edit?.rulesOverride && typeof edit.rulesOverride === "object"
    ? { ...edit.rulesOverride, enabled: true }
    : rulesFromSettings({ ...(summary.settings || {}), campaignEnabled: Boolean(summary.campaign?.enabled || summary.settings?.campaignEnabled) }, {
      ...(summary.campaignInfo || {}),
      ...(summary.campaign || {}),
    });
  if (campaignRules.enabled) {
    if (!edit?.preserveMeta) {
      applyCampaignRules(updated, campaignRules);
      /* Editörde kullanıcının elle değiştirdiği alanları kampanya motoru ezmesin;
         yine de kural kontrolü güncel hâliyle yapılsın. */
      const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
      const keep = {
        title: edit?.title !== undefined && String(edit.title).trim() !== String(old.title || "").trim(),
        description: edit?.description !== undefined && String(edit.description).trim() !== String(old.description || "").trim(),
        hashtags: Array.isArray(edit?.hashtags) && !same(edit.hashtags, old.hashtags),
        tags: Array.isArray(edit?.tags) && !same(
          (edit.tags || []).map((t) => String(t || "").trim().replace(/^#/, "").toLocaleLowerCase("tr-TR")),
          (old.tags || []).map((t) => String(t || "").trim().toLocaleLowerCase("tr-TR"))
        ),
      };
      for (const field of ["title", "description", "hashtags", "tags"]) {
        if (keep[field]) {
          updated[field] = clip[field];
          resultClip[field] = clip[field];
        }
      }
    }
    updated.campaignRuleCheck = checkClipRules(updated, campaignRules);
    resultClip.campaignRuleCheck = updated.campaignRuleCheck;
    summary.clips[createNew ? summary.clips.length - 1 : index] = updated;
    atomicWriteJson(summaryPath, summary);
  }

  return { ok: true, clip: resultClip, message: `Klip yeniden render edildi (${rendered.duration.toFixed(1)} sn).` };
}

function startPipeline({ payload, settings, emit, onFinish }) {
  const run = { running: true };
  runPipeline({ payload, settings, emit })
    .catch(() => {
      /* hata zaten emit edildi */
    })
    .finally(() => {
      run.running = false;
      onFinish?.();
    });
  return run;
}

function cancelPipeline() {
  if (activeController) {
    try {
      activeController.abort();
    } catch {
      /* yoksay */
    }
    activeController = null;
  }
}


/**
 * Seçilen sahnelerden yeni bir klip üretir. Sahneler ayrı ayrı render edilip
 * birleştirilir; böylece istenmeyen sahneler gerçekten çıkarılmış olur.
 */
async function renderSceneClip({ projectDir, sceneIds = [], options = {}, emit = () => {} }) {
  const summaryPath = path.join(projectDir, "proje.json");
  const summary = readJson(summaryPath);
  if (!summary) throw new Error("Proje dosyası bulunamadı.");
  const sourcePath = resolveProjectSourcePath(summary);
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error("Kaynak video bulunamadı. Sahne klibi oluşturulamıyor.");
  }

  const ids = [...new Set((Array.isArray(sceneIds) ? sceneIds : []).map(Number))]
    .filter(Number.isFinite);
  const scenes = Array.isArray(summary.analysis?.scenes) ? summary.analysis.scenes : [];
  const selected = scenes.filter((scene) => ids.includes(Number(scene.index)))
    .sort((a, b) => Number(a.start) - Number(b.start));
  if (!selected.length) throw new Error("Hiç sahne seçilmedi.");

  const baseSettings = { ...(summary.settings || {}) };
  const speed = clamp(Number(options.speed ?? summary.clips?.[0]?.speed ?? baseSettings.clipSpeed ?? 1) || 1, 0.5, 2);
  const maxSeconds = clamp(Number(options.maxSeconds) || 90, 5, 300);
  const chosen = [];
  let chosenSeconds = 0;
  for (const scene of selected) {
    const seconds = (Number(scene.end) - Number(scene.start)) / speed;
    if (chosen.length && chosenSeconds + seconds > maxSeconds) break;
    chosen.push(scene);
    chosenSeconds += seconds;
  }
  emit({ type: "log", message: `${chosen.length} sahne seçildi (${chosenSeconds.toFixed(1)} sn).` });

  const source = await probeSource(sourcePath);
  const total = Number(source.duration) || 0;
  const clips = Array.isArray(summary.clips) ? summary.clips : [];
  const nextIndex = clips.reduce((max, clip) => Math.max(max, Number(clip.index) || 0), 0) + 1;
  const allWords = clips.flatMap((clip) => Array.isArray(clip.words) ? clip.words : []);
  const allSentences = clips.flatMap((clip) => Array.isArray(clip.sentences) ? clip.sentences : []);

  const workDir = path.join(kesitTempRoot(), `scenes-${Date.now()}`);
  const segmentDir = path.join(workDir, "segments");
  fs.mkdirSync(segmentDir, { recursive: true });
  const clipsDir = path.join(projectDir, "klipler");
  fs.mkdirSync(clipsDir, { recursive: true });

  const title = String(options.title || `Sahne Klibi ${nextIndex}`).trim().slice(0, 90);
  const description = String(options.description || "").trim();
  const hashtags = Array.isArray(options.hashtags)
    ? options.hashtags.map((tag) => String(tag || "").trim()).filter(Boolean)
    : [];
  const timing = clamp(Number(options.captionTiming ?? baseSettings.captionTiming) || 0, -0.5, 0.5);

  const renderedSegments = [];
  try {
    for (let i = 0; i < chosen.length; i += 1) {
      const scene = chosen[i];
      const start = clamp(Number(scene.start) || 0, 0, Math.max(0, total - 0.5));
      const end = clamp(Number(scene.end) || total, start + 0.5, total);
      const words = allWords
        .filter((word) => Number.isFinite(word.start) && Number.isFinite(word.end) && word.start >= start && word.end <= end)
        .map((word) => ({ ...word }));
      const sentences = allSentences
        .filter((sentence) => Number.isFinite(sentence.start) && Number.isFinite(sentence.end) && sentence.start >= start && sentence.end <= end)
        .map((sentence) => ({ ...sentence }));
      const clip = {
        index: 5000 + i,
        start,
        end,
        duration: end - start,
        score: 0,
        agentScores: {},
        title: i === 0 ? title : "",
        description,
        hashtags,
        altTitles: [],
        reasons: [`Sahne ${scene.index + 1}`],
        words,
        sentences,
        captions: options.captions !== false && baseSettings.captions !== false,
        captionTiming: timing,
        coverTime: null,
        speed,
      };
      const segmentSettings = {
        ...baseSettings,
        endCard: false,
        hookTitle: i === 0 ? baseSettings.hookTitle : false,
        smartThumb: false,
        coverTitle: false,
        spokenHook: false,
        skipFinalLoudnorm: true,
      };
      emit({ type: "log", message: `Sahne ${scene.index + 1}/${chosen.length} render ediliyor…` });
      const result = await renderClip({
        clip,
        settings: segmentSettings,
        source,
        faces: [],
        workDir,
        clipsDir: segmentDir,
        signal: new AbortController().signal,
        onProgress: () => {},
        emit,
        captionLocale: captionLocaleFor(summary.transcript?.language || baseSettings.language),
      });
      renderedSegments.push({ clip, result, seconds: (end - start) / speed, scene });
    }

    if (!renderedSegments.length) throw new Error("Render edilecek sahne kalmadı.");
    const concatList = path.join(workDir, "concat.txt");
    fs.writeFileSync(
      concatList,
      renderedSegments.map((segment) => `file '${segment.result.output.replace(/\\/g, "/")}'`).join("\n"),
      "utf8"
    );
    const output = path.join(clipsDir, `klip-${String(nextIndex).padStart(2, "0")}.mp4`);
    await runFFmpeg(
      ["-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", "-movflags", "+faststart", "-y", output],
      { cwd: workDir }
    );
    const sceneNormalizedAudio = !baseSettings.mute && baseSettings.masterAudio !== false
      ? await normalizeOutputAudio(output, new AbortController().signal, emit, baseSettings)
      : false;

    const mergedWords = [];
    let offset = 0;
    for (const segment of renderedSegments) {
      for (const word of segment.clip.words) {
        mergedWords.push({
          ...word,
          start: offset + (Number(word.start) - segment.clip.start) / speed,
          end: offset + (Number(word.end) - segment.clip.start) / speed,
        });
      }
      offset += segment.seconds;
    }
    const mergedClip = { start: 0, duration: offset, words: mergedWords };
    const srt = buildSrt(mergedClip, timing, 1);
    const srtPath = path.join(clipsDir, `klip-${String(nextIndex).padStart(2, "0")}.srt`);
    if (srt.trim()) fs.writeFileSync(srtPath, `${srt}\n`, "utf8");

    const thumb = path.join(clipsDir, `klip-${String(nextIndex).padStart(2, "0")}.jpg`);
    try {
      await runFFmpeg(
        ["-ss", Math.min(1.2, offset / 2).toFixed(2), "-i", output, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", "-y", thumb],
        { cwd: workDir }
      );
      if (baseSettings.coverTitle && fs.existsSync(thumb)) {
        await overlayCoverTitle(thumb, title, workDir, new AbortController().signal);
      }
    } catch {
      /* kapak kritik değil */
    }

    const updated = {
      index: nextIndex,
      start: chosen[0].start,
      end: chosen[chosen.length - 1].end,
      duration: offset,
      score: 0,
      agentScores: {},
      wps: mergedWords.length ? Math.round((mergedWords.length / Math.max(1, offset)) * 60 * 10) / 10 : 0,
      title,
      description,
      hashtags,
      altTitles: [],
      reasons: chosen.map((scene) => `Sahne ${scene.index + 1}`),
      words: mergedWords,
      sentences: [],
      captions: options.captions !== false && baseSettings.captions !== false,
      captionTiming: timing,
      coverTime: null,
      speed,
      scenes: chosen.map((scene) => Number(scene.index)),
      sceneSource: true,
      edited: true,
      file: path.basename(output),
      srt: fs.existsSync(srtPath) ? path.basename(srtPath) : null,
      thumbMeta: null,
      encoder: renderedSegments[0]?.result?.encoder || null,
      normalizedAudio: sceneNormalizedAudio,
      width: renderedSegments[0]?.result?.width || null,
      height: renderedSegments[0]?.result?.height || null,
      updatedAt: new Date().toISOString(),
    };
    summary.clips = [...clips, updated];
    summary.updatedAt = new Date().toISOString();
    atomicWriteJson(summaryPath, summary);

    const resultClip = {
      ...updated,
      output,
      thumb: fs.existsSync(thumb) ? thumb : null,
      subtitle: updated.srt ? path.join(clipsDir, updated.srt) : null,
      sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
    };
    emit({ type: "log", message: `Sahne klibi hazır: ${offset.toFixed(1)} sn.` });
    return { ok: true, clip: resultClip, message: `${chosen.length} sahne birleştirildi (${offset.toFixed(1)} sn).` };
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      /* geçici klasör silinemezse sorun değil */
    }
  }
}

module.exports = {
  startPipeline,
  cancelPipeline,
  buildSrt,
  rerenderClip,
  renderSceneClip,
  normalizeOutputAudio,
  _test: { spawnPython, persistSourceFile, pruneOldTempJobs, kesitTempRoot },
};
