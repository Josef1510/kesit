"use strict";

/**
 * Kesit — AI metadata ajanı (çoklu sağlayıcı + gömülü yedek).
 *
 * Öncelik sırası:
 *   1. Kayıtlı AI hesapları (Gemini / OpenAI / OpenRouter / Groq)
 *   2. Yerel Ollama (varsa)
 *   3. Gömülü ajan (OpenCV + yerel sezgi) — SIFIR KURULUM, her zaman çalışır
 *
 * Başlık/açıklama/hashtag yalnızca konuşmadan değil, klibin GERÇEK GÖRÜNTÜSÜNDEN
 * de üretilir. Harici sağlayıcı kullanılsa bile görüntü kareleri base64 olarak
 * gönderilir; hiçbir dosya sunucuya yüklenmez.
 */

const http = require("node:http");
const https = require("node:https");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { generateEmbeddedMeta } = require("./embedded-agent");

let FFMPEG = process.env.KESIT_FFMPEG || "ffmpeg";
try { FFMPEG = process.env.KESIT_FFMPEG || require("./media").FFMPEG || "ffmpeg"; } catch {}
const VISION_HINTS = ["qwen2.5vl", "qwen2-vl", "llava", "bakllava", "moondream", "vision", "clip"];

function clampText(text, max = 2200) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

function normalizeTags(tags, fallback = [], limit = 10) {
  const list = Array.isArray(tags) ? tags : String(tags || "").split(/[\s,]+/);
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    let t = String(raw || "").trim();
    if (!t) continue;
    if (!t.startsWith("#")) t = `#${t.replace(/^#+/, "")}`;
    t = "#" + t.slice(1).replace(/[^\p{L}\p{N}_]/gu, "");
    const key = t.toLocaleLowerCase("tr-TR");
    if (t.length < 3 || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out.length ? out : fallback;
}

function extractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch {}
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) {
    try { return JSON.parse(m[0]); } catch {}
  }
  return null;
}

function postJson(urlStr, body, timeoutMs = 20000, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(urlStr); } catch (e) { return reject(e); }
    const lib = url.protocol === "https:" ? https : http;
    const data = Buffer.from(JSON.stringify(body));
    const req = lib.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: url.pathname + url.search,
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": data.length, ...extraHeaders },
      timeout: timeoutMs,
    }, (res) => {
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { buf += c; if (buf.length > 6_000_000) req.destroy(new Error("Yanıt çok büyük")); });
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`HTTP ${res.statusCode}: ${buf.slice(0, 300)}`));
        }
        try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error(`JSON okunamadı: ${e.message}`)); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("Zaman aşımı")));
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

function getJson(urlStr, timeoutMs = 4000, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(urlStr); } catch (e) { return reject(e); }
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: url.pathname + url.search,
      method: "GET",
      headers: extraHeaders,
      timeout: timeoutMs,
    }, (res) => {
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { buf += c; });
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("Zaman aşımı")));
    req.on("error", reject);
    req.end();
  });
}

async function availableModels(baseUrl, timeoutMs = 4000) {
  try {
    const data = await getJson(`${baseUrl}/api/tags`, timeoutMs);
    return (data?.models || []).map((m) => String(m.name || "")).filter(Boolean);
  } catch {
    return [];
  }
}

function pickModel(models, configured, hints, exclude = []) {
  const wanted = String(configured || "").trim();
  if (wanted) return wanted;
  const allowed = models.filter((name) => !exclude.some((x) => name.toLowerCase().includes(x.toLowerCase())));
  for (const hint of hints) {
    const found = allowed.find((name) => name.toLowerCase().includes(hint.toLowerCase()));
    if (found) return found;
  }
  return allowed[0] || models[0] || null;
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

function extractOneFrame(ffmpegArgs, out, timeoutMs = 15000) {
  return new Promise((resolve) => {
    let child;
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        if (ok && fs.existsSync(out) && fs.statSync(out).size > 0) resolve(true);
        else resolve(false);
      } catch { resolve(false); }
    };
    try {
      child = spawn(FFMPEG, ffmpegArgs, { windowsHide: true, stdio: "ignore" });
    } catch { finish(false); return; }
    const timer = setTimeout(() => { killTree(child); finish(false); }, timeoutMs);
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

/* Async kare çıkarma: Electron ana sürecini bloklamaz. */
async function extractFrames({ sourcePath, start, end, count = 2, workDir }) {
  const frames = [];
  const dur = Math.max(0.5, Number(end) - Number(start) || 1);
  const n = Math.max(1, Math.min(3, Number(count) || 2));
  const dir = workDir || process.cwd();
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  for (let i = 0; i < n; i += 1) {
    const ratio = n === 1 ? 0.5 : 0.2 + (0.6 * i) / (n - 1);
    const time = Math.max(0, Number(start) + dur * ratio);
    const out = path.join(dir, `meta-frame-${Date.now()}-${process.pid}-${i}.jpg`);
    const ok = await extractOneFrame([
      "-hide_banner", "-loglevel", "error",
      "-ss", time.toFixed(2), "-i", sourcePath,
      "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", "-y", out,
    ], out);
    if (ok) {
      try { frames.push({ file: out, data: fs.readFileSync(out).toString("base64"), time }); } catch {}
    }
  }
  return frames;
}

function cleanupFrames(frames) {
  for (const f of frames || []) {
    try { if (f.file) fs.unlinkSync(f.file); } catch {}
  }
}

function buildPrompt({ clip, visual, sourceName, language, campaignRules }) {
  const lang = language === "en" ? "English" : "Türkçe";
  const speech = clampText(clip.text || (clip.words || []).map((w) => w.word || w.text || "").join(" "), 1400);
  const title = String(clip.title || "").trim();
  const reason = Array.isArray(clip.reasons) && clip.reasons.length ? `\nNeden seçildi: ${clip.reasons.join(", ")}` : "";
  const campaignLines = campaignRules?.enabled ? [
    `KAMPANYA KURALLARI (zorunlu):`,
    `- Marka/kampanya: ${clampText([campaignRules.brand, campaignRules.title].filter(Boolean).join(" · "), 140)}`,
    campaignRules.hashtags?.length ? `- Zorunlu hashtag'ler (mutlaka hashtags listesinde bulunsun): ${campaignRules.hashtags.join(" ")}` : "",
    campaignRules.keywords?.length ? `- Açıklamada geçmesi gereken kelimeler: ${campaignRules.keywords.slice(0, 8).join(", ")}` : "",
    campaignRules.captionHint ? `- Caption kuralı: ${clampText(campaignRules.captionHint, 180)}` : "",
    `- Konuşma olmasa bile görüntü karelerine göre üret; sessiz/desteklenmeyen transkript bahsi geçmesin.`,
  ].filter(Boolean) : [];
  return [
    `Sen bir kısa dikey video (shorts/reels/tiktok) metadata editörüsün. Cevabı ${lang} olarak ver.`,
    `SADECE geçerli JSON döndür: {"title":"...","description":"...","hashtags":["#...","#..."]}`,
    `Kurallar:`,
    `- title: en fazla 70 karakter, klibin GÖRÜNTÜ + KONUŞMA içeriğine özgü, jenerik dolgu yok, tırnak yok.`,
    `- description: 1-2 kısa cümle; klibin gerçekten gösterdiği/söylediği somut konuyu anlat.`,
    `- hashtags: 5-10 adet, her biri # ile başlamalı, görüntüdeki/konuşmadaki somut konuya uygun.`,
    `- Uydurma bilgi yazma. Görüntü analizi ve transkripti KAYNAK olarak kullan.`,
    ...campaignLines,
    `Kaynak video: ${clampText(sourceName || "video", 120)}`,
    `Taslak başlık: ${clampText(title, 120)}`,
    `Klip süresi: ${Math.round(Number(clip.duration) || 0)} sn${reason}`,
    ``,
    `--- GÖRÜNTÜ ANALİZİ (karelerden) ---`,
    visual || "(görüntü analizi kullanılamadı)",
    ``,
    `--- KONUŞMA / TRANSKRİPT ---`,
    speech || "(konuşma yok)",
  ].join("\n");
}

function finishMeta(parsed, clip, providerLabel, visual, visionLabel, modelLabel, campaignRules) {
  const title = clampText(parsed.title || "", 90);
  const description = clampText(parsed.description || "", 340);
  const hashtags = normalizeTags(
    campaignRules?.enabled
      ? [...(campaignRules.hashtags || []), ...(Array.isArray(parsed.hashtags) ? parsed.hashtags : []), ...(clip.hashtags || [])]
      : (Array.isArray(parsed.hashtags) ? parsed.hashtags : (clip.hashtags || [])),
    clip.hashtags || [],
    campaignRules?.enabled ? 14 : 10
  );
  if (!title && !description) throw new Error("AI yanıtı boş");
  return {
    title: title || clip.title,
    description: description || clip.description,
    hashtags: hashtags.length ? hashtags : (clip.hashtags || []),
    tags: campaignRules?.enabled
      ? require("./campaign-rules").buildTags({ ...clip, hashtags }, campaignRules)
      : undefined,
    metaSource: providerLabel,
    visualAnalyzed: Boolean(visual),
    visionModel: visual ? (visionLabel || null) : null,
    textModel: modelLabel,
  };
}

/* ------------------------------- Ollama ------------------------------- */

async function describeOllamaFrames({ frames, url, model, language, timeoutMs, emit }) {
  if (!frames.length || !model) return "";
  const lang = language === "en" ? "English" : "Türkçe";
  const prompt = [
    `Bu görüntüler dikey bir video klibinin ${frames.length} farklı anına ait kareler.`,
    `SADECE görüntüde GÖRÜNEN şeyleri tarif et: kişiler, nesneler, mekan/ortam, eylemler, ekrandaki yazı, renkler, ruh hali.`,
    `Konuşmayı/transkripti KULLANMA. Somut ve gerçekçi ol.`,
    `Yanıtı MUTLAKA ${lang} olarak ver, başka dil KULLANMA. JSON değil, düz metin, 2-3 cümle.`,
  ].join("\n");
  try {
    const res = await postJson(`${url}/api/generate`, {
      model, prompt, images: frames.map((f) => f.data), stream: false,
      options: { temperature: 0.2, num_predict: 160 },
    }, timeoutMs);
    const text = String(res?.response || "").trim();
    if (emit && text) emit({ type: "log", message: `Görüntü analizi (${model}): ${text.slice(0, 120)}` });
    return text;
  } catch (e) {
    if (emit) emit({ type: "log", message: `Görüntü analizi atlandı: ${String(e?.message || e).slice(0, 120)}` });
    return "";
  }
}

async function generateOllama({ clip, sourceName, language, settings, sourcePath, workDir, emit, timeoutMs, campaignRules }) {
  const baseUrl = String(settings?.metaAgentUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const models = await availableModels(baseUrl, 4000);
  if (!models.length) throw new Error("Ollama bulunamadı");
  const visionModel = pickModel(models, settings?.metaAgentVisionModel, VISION_HINTS);
  const textModel = pickModel(models, settings?.metaAgentModel, ["qwen2.5", "llama", "mistral", "qwen"], VISION_HINTS);
  let visual = "";
  const frames = sourcePath
    ? await extractFrames({ sourcePath, start: clip.start, end: clip.end, count: Number(settings?.metaAgentFrames) || 2, workDir })
    : [];
  try {
    if (frames.length && visionModel) {
      visual = await describeOllamaFrames({ frames, url: baseUrl, model: visionModel, language, timeoutMs, emit });
    }
  } finally {
    cleanupFrames(frames);
  }
  const prompt = buildPrompt({ clip, visual, sourceName, language, campaignRules });
  const res = await postJson(`${baseUrl}/api/generate`, {
    model: textModel || models[0], prompt, stream: false, format: "json",
    options: { temperature: 0.4, num_predict: 280 },
  }, timeoutMs);
  const rawText = String(res?.response || "");
  const parsed = extractJson(rawText);
  if (!parsed) throw new Error(`Ollama JSON değil: ${rawText.slice(0, 120)}`);
  return finishMeta(parsed, clip, "ollama-local", visual, visionModel, textModel || models[0], campaignRules);
}

/* --------------------------- Gemini / OpenAI --------------------------- */

async function describeExternalFrames({ account, frames, language, timeoutMs, emit }) {
  if (!frames.length) return "";
  const lang = language === "en" ? "English" : "Türkçe";
  const prompt = `Bu kareler bir video klibindendir. SADECE görüntüde görünenleri tarif et (kişi, nesne, mekan, eylem, yazı, renk). Yanıt ${lang}, 2-3 cümle, düz metin.`;
  const provider = String(account.provider || "").toLowerCase();
  try {
    if (provider === "gemini") {
      const model = String(account.model || "gemini-2.0-flash").replace(/^models\//, "");
      const parts = [{ text: prompt }, ...frames.map((f) => ({ inline_data: { mime_type: "image/jpeg", data: f.data } }))];
      const res = await postJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(account.apiKey)}`,
        { contents: [{ parts }], generationConfig: { temperature: 0.2, maxOutputTokens: 160 } },
        timeoutMs
      );
      const text = String(res?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join(" ") || "").trim();
      if (emit && text) emit({ type: "log", message: `Görüntü analizi (${model}): ${text.slice(0, 120)}` });
      return text;
    }
    const hosts = {
      openai: "https://api.openai.com/v1",
      openrouter: "https://openrouter.ai/api/v1",
      groq: "https://api.groq.com/openai/v1",
    };
    const model = account.visionModel || account.model || "gpt-4o-mini";
    const content = [
      { type: "text", text: prompt },
      ...frames.map((f) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${f.data}` } })),
    ];
    const res = await postJson(`${hosts[provider]}/chat/completions`, {
      model, messages: [{ role: "user", content }], temperature: 0.2, max_tokens: 180,
    }, timeoutMs, { Authorization: `Bearer ${account.apiKey}` });
    const text = String(res?.choices?.[0]?.message?.content || "").trim();
    if (emit && text) emit({ type: "log", message: `Görüntü analizi (${model}): ${text.slice(0, 120)}` });
    return text;
  } catch (e) {
    if (emit) emit({ type: "log", message: `Görüntü analizi atlandı (${account.provider}): ${String(e?.message || e).slice(0, 120)}` });
    return "";
  }
}

async function generateExternal({ account, clip, sourceName, language, sourcePath, workDir, emit, settings, timeoutMs, campaignRules }) {
  const frames = sourcePath
    ? await extractFrames({ sourcePath, start: clip.start, end: clip.end, count: Number(settings?.metaAgentFrames) || 2, workDir })
    : [];
  let visual = "";
  try {
    visual = await describeExternalFrames({ account, frames, language, timeoutMs, emit });
  } finally {
    cleanupFrames(frames);
  }
  const finalPrompt = buildPrompt({ clip, visual, sourceName, language, campaignRules });
  const provider = String(account.provider || "").toLowerCase();
  let rawText = "";
  if (provider === "gemini") {
    const model = String(account.model || "gemini-2.0-flash").replace(/^models\//, "");
    const res = await postJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(account.apiKey)}`,
      { contents: [{ parts: [{ text: finalPrompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.4, maxOutputTokens: 300 } },
      timeoutMs
    );
    rawText = String(res?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join(" ") || "");
  } else {
    const hosts = {
      openai: "https://api.openai.com/v1",
      openrouter: "https://openrouter.ai/api/v1",
      groq: "https://api.groq.com/openai/v1",
    };
    const model = account.model || "gpt-4o-mini";
    const res = await postJson(`${hosts[provider]}/chat/completions`, {
      model, messages: [{ role: "user", content: finalPrompt }], temperature: 0.4, max_tokens: 320,
      ...(provider === "openai" ? { response_format: { type: "json_object" } } : {}),
    }, timeoutMs, { Authorization: `Bearer ${account.apiKey}` });
    rawText = String(res?.choices?.[0]?.message?.content || "");
  }
  const parsed = extractJson(rawText);
  if (!parsed) throw new Error(`${provider} JSON değil: ${rawText.slice(0, 120)}`);
  return finishMeta(parsed, clip, provider, visual, account.visionModel || account.model, account.model, campaignRules);
}

/* --------------------------- Orkestrasyon --------------------------- */

/* Başarısız olan Ollama / harici sağlayıcı her klip için tekrar tekrar denenip
   işi dakikalarca dondurmasın diye 5 dakikalık geri çekilme (circuit breaker). */
const PROVIDER_BACKOFF_MS = 5 * 60 * 1000;
const providerBackoff = new Map();

function inBackoff(key) {
  const until = providerBackoff.get(key) || 0;
  if (until > Date.now()) return true;
  if (until) providerBackoff.delete(key);
  return false;
}

function markBackoff(key) {
  providerBackoff.set(key, Date.now() + PROVIDER_BACKOFF_MS);
}

function clearBackoff(key) {
  providerBackoff.delete(key);
}

async function generateClipMeta({
  clip,
  sourceName,
  language,
  settings,
  sourcePath,
  workDir,
  emit = () => {},
  accounts = [],
  campaignRules = null,
}) {
  if (settings?.metaAgentEnabled === false) return null;
  const timeoutMs = Math.max(8000, Number(settings?.metaAgentTimeoutMs) || 45000);

  // 1) Kayıtlı AI hesapları (kullanıcı sıralamasıyla)
  for (const account of accounts) {
    if (account.enabled === false) continue;
    const provider = String(account.provider || "").toLowerCase();
    if (!["gemini", "openai", "openrouter", "groq"].includes(provider)) continue;
    const backoffKey = `account:${account.id || account.name || provider}`;
    if (inBackoff(backoffKey)) continue;
    try {
      const meta = await generateExternal({ account, clip, sourceName, language, sourcePath, workDir, emit, settings, timeoutMs, campaignRules });
      clearBackoff(backoffKey);
      if (emit) emit({ type: "log", message: `AI metadata ajanı: ${account.name || provider} kullanıldı.` });
      return meta;
    } catch (error) {
      markBackoff(backoffKey);
      if (emit) emit({ type: "log", message: `${account.name || provider} atlandı (5 dk yerel ajan kullanılacak): ${String(error?.message || error).slice(0, 140)}` });
    }
  }

  // 2) Yerel Ollama (kuruluysa ve son denemede hata vermediyse)
  const ollamaKey = `ollama:${String(settings?.metaAgentUrl || "http://127.0.0.1:11434")}`;
  if (settings?.metaAgentProvider !== "embedded" && !inBackoff(ollamaKey)) {
    try {
      const meta = await generateOllama({ clip, sourceName, language, settings, sourcePath, workDir, emit, timeoutMs, campaignRules });
      clearBackoff(ollamaKey);
      return meta;
    } catch (error) {
      markBackoff(ollamaKey);
      if (emit) emit({ type: "log", message: `Ollama atlandı (5 dk boyunca yerel gömülü ajan kullanılacak): ${String(error?.message || error).slice(0, 140)}` });
    }
  }

  // 3) Gömülü ajan — her zaman çalışır, sıfır kurulum
  try {
    return await generateEmbeddedMeta({ clip, sourceName, language, settings, sourcePath, workDir, emit, campaignRules });
  } catch (error) {
    if (emit) emit({ type: "log", message: `Gömülü ajan hatası: ${String(error?.message || error).slice(0, 140)}` });
    return null;
  }
}

module.exports = {
  generateClipMeta,
  extractJson,
  normalizeTags,
  availableModels,
  extractFrames,
  generateEmbeddedMeta,
  _providerBackoff: providerBackoff,
};
