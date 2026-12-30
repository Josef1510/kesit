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
const {
  atomicWriteJson,
  protectAccountRecord,
  revealAccountRecord,
  isEncrypted,
  encryptionStatus,
} = require("./storage-safe");

let appRef = null;
try { appRef = require("electron").app; } catch {}

function accountsFile() {
  if (process.env.KESIT_USER_DATA_DIR) return path.join(process.env.KESIT_USER_DATA_DIR, "accounts.json");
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

const KINDS = ["ai", "publish", "browser", "profiles"];

function emptyData() {
  return { ai: [], publish: [], browser: [], profiles: [], activeProfileId: "" };
}

function normalize(raw, mapper) {
  const out = emptyData();
  if (!raw || typeof raw !== "object") return out;
  for (const kind of KINDS) {
    const arr = Array.isArray(raw[kind]) ? raw[kind] : [];
    out[kind] = mapper ? arr.map(mapper) : arr.map((x) => ({ ...x }));
  }
  out.activeProfileId = String(raw.activeProfileId || "");
  return out;
}

/* Diskteki kayıtta düz metin anahtar veya eski yerel fallback şifresi var mı? */
function needsMigration(raw) {
  const st = encryptionStatus();
  for (const kind of KINDS) {
    const arr = Array.isArray(raw?.[kind]) ? raw[kind] : [];
    for (const item of arr) {
      for (const field of ["apiKey", "token", "password", "cookie"]) {
        const val = item?.[field];
        if (typeof val !== "string" || !val) continue;
        if (!isEncrypted(val)) return true;
        if (st.available && val.startsWith("enc:v1l:")) return true;
      }
    }
  }
  return false;
}

function persist(data) {
  const protectedData = normalize(data || EMPTY, (item) => protectAccountRecord(item));
  atomicWriteJson(accountsFile(), protectedData, { backup: true, maxBackups: 10 });
  return data;
}

function read() {
  let raw = null;
  try {
    const text = fs.readFileSync(accountsFile(), "utf8");
    raw = text.trim() ? JSON.parse(text) : null;
  } catch {
    return emptyData();
  }
  if (!raw || typeof raw !== "object") return emptyData();
  const revealed = normalize(raw, (item) => revealAccountRecord(item));
  if (needsMigration(raw)) {
    try { persist(revealed); } catch { /* göç başarısızsa bellekte çözülmüş hâli kullanılır */ }
  }
  return revealed;
}

function write(data) {
  return persist(data);
}

function securityStatus() {
  const st = encryptionStatus();
  let encryptedSecrets = 0;
  let totalSecrets = 0;
  try {
    const raw = JSON.parse(fs.readFileSync(accountsFile(), "utf8"));
    for (const kind of KINDS) {
      for (const item of Array.isArray(raw?.[kind]) ? raw[kind] : []) {
        for (const field of ["apiKey", "token", "password", "cookie"]) {
          if (typeof item?.[field] === "string" && item[field]) {
            totalSecrets += 1;
            if (isEncrypted(item[field])) encryptedSecrets += 1;
          }
        }
      }
    }
  } catch { /* dosya yok */ }
  return {
    ...st,
    encryptedSecrets,
    totalSecrets,
    allEncrypted: totalSecrets === encryptedSecrets,
    label: st.available
      ? (process.platform === "win32" ? "Windows DPAPI ile şifreli" : "Sistem anahtarlığı ile şifreli")
      : "Yerel AES-256 şifreleme (sistem kasası kullanılamıyor)",
  };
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
  if (index >= 0) {
    const prev = data[kind][index];
    /* Boş bırakılan API anahtarı mevcut kaydı silmesin (clearApiKey:true açıkça isterse siler). */
    if (clean.clearApiKey === true) {
      clean.apiKey = "";
    } else if ((clean.apiKey === undefined || clean.apiKey === "") && prev.apiKey) {
      clean.apiKey = prev.apiKey;
    }
    for (const secretField of ["token", "password", "cookie"]) {
      if (clean[secretField] === "" && prev[secretField]) clean[secretField] = prev[secretField];
    }
    delete clean.clearApiKey;
    data[kind][index] = { ...prev, ...clean };
  } else {
    data[kind].push(clean);
  }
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
  accountsFile, securityStatus,
};
