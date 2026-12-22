"use strict";

/**
 * Kesit — hesap yönetimi (tamamen yerel).
 *
 * Dört hesap türü tutulur:
 *   ai      : Ollama / Gemini / OpenAI / OpenRouter / Groq gibi AI sağlayıcıları
 *   publish : TikTok / YouTube / Instagram / Facebook yayın hesapları
 *   browser : yt-dlp çerezi için tarayıcı oturum profilleri
 *   profiles: Kesit içi yerel kullanıcı profilleri (bulut yok)
 *
 * API anahtarları yalnızca %APPDATA%/Kesit/accounts.json içinde saklanır,
 * hiçbir yere gönderilmez (sağlayıcıya yapılan istekler dışında).
 */

const path = require("node:path");
const fs = require("node:fs");

let appRef = null;
try { appRef = require("electron").app; } catch {}

function accountsFile() {
  const base = appRef && typeof appRef.getPath === "function"
    ? appRef.getPath("userData")
    : path.join(process.env.TEMP || process.cwd(), "kesit-accounts");
  return path.join(base, "accounts.json");
}

const EMPTY = {
  ai: [],
  publish: [],
  browser: [],
  profiles: [],
  activeProfileId: "",
};

function read() {
  try {
    const raw = fs.readFileSync(accountsFile(), "utf8");
    const data = raw.trim() ? JSON.parse(raw) : null;
    if (!data || typeof data !== "object") return { ...EMPTY };
    return {
      ai: Array.isArray(data.ai) ? data.ai : [],
      publish: Array.isArray(data.publish) ? data.publish : [],
      browser: Array.isArray(data.browser) ? data.browser : [],
      profiles: Array.isArray(data.profiles) ? data.profiles : [],
      activeProfileId: String(data.activeProfileId || ""),
    };
  } catch {
    return { ...EMPTY };
  }
}

function write(data) {
  const file = accountsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.part`;
  fs.writeFileSync(part, JSON.stringify(data || EMPTY, null, 2), "utf8");
  fs.renameSync(part, file);
  return data;
}

function uid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function list(kind) {
  const data = read();
  return Array.isArray(data[kind]) ? data[kind] : [];
}

function upsert(kind, item) {
  if (!["ai", "publish", "browser", "profiles"].includes(kind)) throw new Error("Geçersiz hesap türü");
  const data = read();
  const clean = { ...(item || {}) };
  clean.id = clean.id || uid(kind);
  clean.createdAt = clean.createdAt || new Date().toISOString();
  const index = data[kind].findIndex((x) => x.id === clean.id);
  if (index >= 0) data[kind][index] = { ...data[kind][index], ...clean };
  else data[kind].push(clean);
  if (kind === "profiles" && !data.activeProfileId) data.activeProfileId = clean.id;
  write(data);
  return clean;
}

function remove(kind, id) {
  const data = read();
  data[kind] = data[kind].filter((x) => x.id !== id);
  if (kind === "profiles" && data.activeProfileId === id) {
    data.activeProfileId = data.profiles[0]?.id || "";
  }
  write(data);
  return data;
}

function setActive(id) {
  const data = read();
  if (!data.profiles.some((p) => p.id === id)) return data;
  data.activeProfileId = id;
  write(data);
  return data;
}

function activeProfile() {
  const data = read();
  return data.profiles.find((p) => p.id === data.activeProfileId) || data.profiles[0] || null;
}

/* ------------------------------- bağlantı testi ------------------------------- */

async function fetchJson(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = text; }
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function testAccount(account) {
  const provider = String(account?.provider || "ollama").toLowerCase();
  try {
    if (provider === "ollama") {
      const base = String(account.url || "http://127.0.0.1:11434").replace(/\/+$/, "");
      const r = await fetchJson(`${base}/api/tags`, {}, 5000);
      if (!r.ok) return { ok: false, message: `Ollama yanıt vermedi (HTTP ${r.status})` };
      const names = (r.body?.models || []).map((m) => m.name);
      return { ok: true, message: `Bağlı · ${names.length} model hazır`, models: names };
    }
    if (provider === "gemini") {
      const key = String(account.apiKey || "").trim();
      if (!key) return { ok: false, message: "API anahtarı boş" };
      const model = String(account.model || "gemini-2.0-flash").replace(/^models\//, "");
      const r = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}?key=${encodeURIComponent(key)}`, {}, 8000);
      if (!r.ok) return { ok: false, message: `Gemini reddetti (HTTP ${r.status})` };
      return { ok: true, message: `Bağlı · ${model}` };
    }
    if (["openai", "openrouter", "groq"].includes(provider)) {
      const key = String(account.apiKey || "").trim();
      if (!key) return { ok: false, message: "API anahtarı boş" };
      const hosts = {
        openai: "https://api.openai.com/v1",
        openrouter: "https://openrouter.ai/api/v1",
        groq: "https://api.groq.com/openai/v1",
      };
      const r = await fetchJson(`${hosts[provider]}/models`, {
        headers: { Authorization: `Bearer ${key}` },
      }, 8000);
      if (!r.ok) return { ok: false, message: `${provider} reddetti (HTTP ${r.status})` };
      const count = Array.isArray(r.body?.data) ? r.body.data.length : 0;
      return { ok: true, message: `Bağlı · ${count} model erişilebilir` };
    }
    if (provider === "local") {
      return { ok: true, message: "Gömülü ajan hazır (kurulum gerekmez)" };
    }
    return { ok: false, message: "Bilinmeyen sağlayıcı" };
  } catch (error) {
    return { ok: false, message: String(error?.message || error).slice(0, 180) };
  }
}

/* Yayın hesapları ve tarayıcı profilleri yerel doğrulama yapar (dış istek yok). */
function validateLocal(kind, item) {
  if (kind === "publish") {
    const platform = String(item?.platform || "").trim();
    if (!platform) return { ok: false, message: "Platform seçilmedi" };
    return { ok: true, message: "Hesap kaydedildi. Yükleme için klipler hazırlanır." };
  }
  if (kind === "browser") {
    if (!String(item?.browser || "").trim()) return { ok: false, message: "Tarayıcı seçilmedi" };
    return { ok: true, message: "Oturum profili kaydedildi." };
  }
  return { ok: true, message: "Kaydedildi." };
}

module.exports = {
  read, write, list, upsert, remove, setActive, activeProfile, testAccount, validateLocal,
  accountsFile,
};
