"use strict";

/**
 * Kesit — güvenli yerel depolama yardımcıları.
 *
 * - Atomik JSON yazımı + sınırlı yedekleme (kayıt bozulmasına karşı)
 * - İşletim sistemi şifrelemesi (safeStorage / DPAPI) + yerel AES-GCM yedeği
 * - Destek paketi için ZIP üretimi ve metin maskeleme
 *
 * Harici paket yok; yalnızca Node stdlib. `electron` importsız veya düz `node`
 * altında da çalışacak şekilde korunur.
 */

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

const SECRET_FIELDS = ["apiKey", "token", "password", "cookie"];
const RETRY_CODES = new Set(["EPERM", "EBUSY", "EEXIST", "EACCES"]);
const MAX_LOG_CHARS = 120 * 1024;
const MAX_LOG_LINES = 400;

function randHex(len = 4) {
  return crypto.randomBytes(Math.max(1, Math.ceil(len / 2))).toString("hex").slice(0, len);
}

function sleepSync(ms = 20) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    /* Atomics.wait desteklenmiyorsa sessizce geç */
  }
}

function backupStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/* ------------------------------------------------------------ atomik yazım */

function makeBackup(filePath, maxBackups = 10) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath, path.extname(filePath)) || "veri";
  const backupDir = path.join(dir, "backups", base);
  fs.mkdirSync(backupDir, { recursive: true });

  const ext = path.extname(filePath) || ".json";
  let target = path.join(backupDir, `${base}-${backupStamp()}-${randHex(4)}${ext}`);
  for (let i = 0; i < 8 && fs.existsSync(target); i++) {
    target = path.join(backupDir, `${base}-${backupStamp()}-${randHex(4)}${ext}`);
  }
  fs.copyFileSync(filePath, target);

  const limit = Math.max(0, Number(maxBackups) || 0);
  if (limit > 0) {
    let files = [];
    try {
      files = fs.readdirSync(backupDir)
        .filter((name) => name.startsWith(`${base}-`) && name.endsWith(ext))
        .map((name) => ({ name, full: path.join(backupDir, name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch { /* yedek dizini okunamadı */ }
    while (files.length > limit) {
      const oldest = files.shift();
      try { fs.unlinkSync(oldest.full); } catch { /* zaten silinmiş */ }
    }
  }
  return target;
}

function atomicWriteJson(filePath, data, options = {}) {
  const content = JSON.stringify(data === undefined ? null : data, null, 2);
  const opts = options || {};
  const maxBackups = opts.maxBackups === undefined ? 10 : opts.maxBackups;

  let changed = true;
  try {
    if (fs.readFileSync(filePath, "utf8") === content) changed = false;
  } catch { /* dosya yok veya okunamadı */ }

  if (changed && opts.backup !== false) {
    try {
      if (fs.existsSync(filePath)) makeBackup(filePath, maxBackups);
    } catch { /* yedek hatası ana yazmayı engellemesin */ }
  }
  if (!changed) return filePath;

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const part = `${filePath}.${process.pid}.${Date.now()}.${randHex(6)}.part`;
  try {
    fs.writeFileSync(part, content, "utf8");
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        fs.renameSync(part, filePath);
        return filePath;
      } catch (error) {
        if (!RETRY_CODES.has(error?.code)) throw error;
        if (attempt === 5) throw error;
        sleepSync(20);
        /* Windows'ta hedef kilitliyse / çakışıyorsa kaldırıp yeniden dene */
        if (attempt >= 2) {
          try { fs.unlinkSync(filePath); } catch { /* yok veya kilitli */ }
        }
      }
    }
  } catch (error) {
    throw error;
  } finally {
    try { if (fs.existsSync(part)) fs.unlinkSync(part); } catch { /* part kaldırılamadı */ }
  }
  return filePath;
}

function readJson(filePath, fallback = null) {
  try {
    const text = fs.readFileSync(filePath, "utf8");
    if (!text.trim()) return fallback;
    const parsed = JSON.parse(text);
    return parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------- şifreleme */

let injectedSafeStorage = null;

function setSafeStorageForTests(ss) {
  injectedSafeStorage = ss && typeof ss.encryptString === "function" ? ss : null;
}

function getSafeStorage(ss) {
  if (ss && typeof ss === "object" && typeof ss.encryptString === "function") return ss;
  if (injectedSafeStorage) return injectedSafeStorage;
  try {
    const electron = require("electron");
    const candidate = electron && typeof electron === "object" ? electron.safeStorage : null;
    if (candidate && typeof candidate.encryptString === "function") return candidate;
  } catch { /* electron yok (düz node) */ }
  return null;
}

function encryptionStatus(ss) {
  const safe = getSafeStorage(ss);
  let available = false;
  if (safe) {
    try { available = Boolean(safe.isEncryptionAvailable && safe.isEncryptionAvailable()); }
    catch { available = false; }
  }
  const backend = available ? (process.platform === "win32" ? "dpapi" : "safeStorage") : "local-fallback";
  return { available, backend };
}

function localKey() {
  let username = "";
  try { username = os.userInfo().username; }
  catch { username = process.env.USERNAME || process.env.USER || ""; }
  return crypto.createHash("sha256")
    .update(`${username}|${os.hostname()}|kesit-local-v1`)
    .digest();
}

function encryptLocal(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", localKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1l:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

function decryptLocal(value) {
  const body = String(value).slice("enc:v1l:".length);
  const parts = body.split(":");
  if (parts.length === 1) {
    /* Tek parça IV|tag|ciphertext biçimi (eski/Alternatif üretim) */
    const raw = Buffer.from(body, "base64");
    if (raw.length < 29) return "";
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv("aes-256-gcm", localKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  }
  if (parts.length !== 3) return "";
  const iv = Buffer.from(parts[0], "base64");
  const tag = Buffer.from(parts[1], "base64");
  const ciphertext = Buffer.from(parts[2], "base64");
  if (iv.length !== 12 || tag.length !== 16) return "";
  const decipher = crypto.createDecipheriv("aes-256-gcm", localKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function encryptSecret(value, ss) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (!str) return "";
  if (str.startsWith("enc:")) return str;

  const safe = getSafeStorage(ss);
  if (safe) {
    try {
      if (typeof safe.isEncryptionAvailable !== "function" || safe.isEncryptionAvailable()) {
        const encrypted = safe.encryptString(str);
        if (encrypted !== undefined && encrypted !== null) {
          return `enc:v1:${Buffer.from(encrypted).toString("base64")}`;
        }
      }
    } catch { /* safeStorage başarısız → yerel fallback */ }
  }
  try {
    return encryptLocal(str);
  } catch {
    return "";
  }
}

function decryptSecret(value, ss) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (!str) return "";
  if (str.startsWith("enc:v1l:")) {
    try { return decryptLocal(str); } catch { return ""; }
  }
  if (str.startsWith("enc:v1:")) {
    const safe = getSafeStorage(ss);
    if (!safe) return "";
    const raw = Buffer.from(str.slice("enc:v1:".length), "base64");
    try {
      const out = safe.decryptString(raw);
      return typeof out === "string" ? out : String(out ?? "");
    } catch {
      /* Bazı sarmalayıcılar Buffer yerine UTF-8 string bekler */
      try {
        const out = safe.decryptString(raw.toString("utf8"));
        return typeof out === "string" ? out : String(out ?? "");
      } catch { return ""; }
    }
  }
  /* Şifrelenmemiş eski değer: olduğu gibi döndür (göç uyumu) */
  return str;
}

function isEncrypted(value) {
  return /^enc:v1[l]?:/.test(String(value || ""));
}

function protectAccountRecord(item, ss) {
  if (!item || typeof item !== "object") return { ...(item || {}) };
  const out = { ...item };
  for (const field of SECRET_FIELDS) {
    const val = out[field];
    if (typeof val === "string" && val) out[field] = encryptSecret(val, ss);
  }
  if (typeof out.apiKey === "string" && out.apiKey && isEncrypted(out.apiKey)) {
    out.apiKeyEnc = true;
  } else {
    delete out.apiKeyEnc;
  }
  return out;
}

function revealAccountRecord(item, ss) {
  if (!item || typeof item !== "object") return { ...(item || {}) };
  const out = { ...item };
  for (const field of SECRET_FIELDS) {
    const val = out[field];
    if (typeof val === "string" && val) out[field] = decryptSecret(val, ss);
  }
  delete out.apiKeyEnc;
  return out;
}

/* ------------------------------------------------------------------- ZIP */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTimeDate(d = new Date()) {
  const year = Math.max(1980, d.getFullYear());
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time: time & 0xffff, date: date & 0xffff };
}

function makeZip(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const { time, date } = dosTimeDate();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of list) {
    if (!entry) continue;
    const nameBuf = Buffer.from(String(entry.name || ""), "utf8");
    const dataBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data ?? ""), "utf8");
    const compressed = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 ad bayrağı (bit 11)
    local.writeUInt16LE(8, 8);      // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(list.length, 8);
  eocd.writeUInt16LE(list.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, cd, eocd]);
}

function readZip(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  const out = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return out;
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);

  for (let i = 0; i < count && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.slice(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.slice(start, start + compSize);
    try {
      out[name] = method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    } catch {
      out[name] = Buffer.alloc(0);
    }
  }
  return out;
}

/* ------------------------------------------------------------- maskeleme */

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function shannonEntropy(str) {
  if (!str) return 0;
  const counts = new Map();
  for (const ch of str) counts.set(ch, (counts.get(ch) || 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) {
    const p = n / str.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function redactText(text, homeDir) {
  let out = String(text ?? "");
  const lines = out.split(/\r?\n/);
  if (lines.length > MAX_LOG_LINES) out = lines.slice(-MAX_LOG_LINES).join("\n");
  if (out.length > MAX_LOG_CHARS) out = out.slice(-MAX_LOG_CHARS);

  const homes = new Set();
  const addHome = (dir) => {
    if (!dir) return;
    const clean = String(dir).replace(/[\\/]+$/, "");
    if (clean.length > 2) homes.add(clean);
  };
  addHome(homeDir);
  addHome(os.homedir());
  try { addHome(os.userInfo().homedir); } catch { /* yok */ }

  const usernames = new Set();
  for (const h of Array.from(homes)) {
    const base = path.basename(h);
    if (base && base.length >= 2) usernames.add(base);
  }
  try {
    const u = os.userInfo().username;
    if (u && u.length >= 2) usernames.add(u);
  } catch { /* yok */ }
  if (process.env.USERNAME && process.env.USERNAME.length >= 2) usernames.add(process.env.USERNAME);

  /* Önce tam kullanıcı yolları, sonra genel kalıplar */
  const sortedHomes = Array.from(homes).sort((a, b) => b.length - a.length);
  for (const home of sortedHomes) {
    const escaped = escapeRegExp(home);
    out = out.replace(new RegExp(escaped, "gi"), "<KULLANICI_YOLU>");
    out = out.replace(new RegExp(escapeRegExp(home.replace(/\\/g, "/")), "gi"), "<KULLANICI_YOLU>");
  }
  const replacePath = (re, token) => {
    out = out.replace(re, (m) => {
      const trimmed = m.replace(/[.,;:!?)\]]+$/g, "");
      return token + m.slice(trimmed.length);
    });
  };
  /* Tam kullanıcı yolları (alt klasör ve dosya adlarıyla birlikte) tek etikete iner. */
  replacePath(/[A-Za-z]:[\\/]+Users[\\/]+[^\s"'<>|]+/gi, "<KULLANICI_YOLU>");
  replacePath(/\/(?:Users|home)\/[^\s"'<>|]+/g, "<KULLANICI_YOLU>");
  replacePath(/<KULLANICI_YOLU>(?:[\\/]+[^\s"'<>|]+)+/g, "<KULLANICI_YOLU>");
  /* Diğer tam disk yolları (ör. D:\Projeler\gizli.mp4) — kişisel klasör/dosya adı sızmasın. */
  replacePath(/\b[A-Za-z]:\\[^\s"'<>|]+/g, "<DOSYA_YOLU>");

  /* E-posta adresleri */
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<E-POSTA>");

  /* Bilinen anahtar biçimleri */
  out = out.replace(/\bsk-[A-Za-z0-9_\-]{8,}\b/g, "<MASKELENDI>");
  out = out.replace(/\bAIza[0-9A-Za-z_\-]{20,}\b/g, "<MASKELENDI>");
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer <MASKELENDI>");

  /* apiKey=..., "token": "...", password=... */
  out = out.replace(
    /("?)(api[_-]?key|token|password|passwd|secret|cookie|oturum|anahtar)\1\s*[:=]\s*("?)([^"'\s,;&}\]]+)\3/gi,
    (_m, q, key) => `${q}${key}${q}=<MASKELENDI>`
  );

  /* 24+ karakterlik yüksek entropili gizli diziler */
  out = out.replace(/\b[A-Za-z0-9+/=_\-]{24,}\b/g, (token) => {
    if (token.includes("<MASKELENDI>") || /^enc:v1[l]?:/.test(token)) return token;
    const hasUpper = /[A-Z]/.test(token);
    const hasLower = /[a-z]/.test(token);
    const hasDigitOrSym = /[0-9+/=_\-]/.test(token);
    if (hasUpper && hasLower && hasDigitOrSym && shannonEntropy(token) >= 3.9) return "<MASKELENDI>";
    return token;
  });

  /* Kalan tekil kullanıcı adı geçişleri */
  for (const user of Array.from(usernames).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(user)}(?![A-Za-z0-9_])`, "gi"), "<KULLANICI_ADI>");
  }

  return out;
}

/* -------------------------------------------------------- destek paketi */

const SAFE_FILE_NAMES = [
  "settings.json", "campaigns.json", "submissions.json",
  "library.json", "watchers.json", "accounts.json",
];

const SENSITIVE_KEY = /(api[_-]?key|token|password|passwd|secret|cookie|account|hesap|profil|profile|output|dir|path|file|dosya|yol|klasor|klasör|email|e-posta|mail|brief|description|aciklama|açıklama|note|not|project|proje)/i;

function sanitizeValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) {
        out[key] = "[MASKELENDI]";
      } else {
        out[key] = sanitizeValue(val);
      }
    }
    return out;
  }
  if (typeof value === "string") return redactText(value);
  return value;
}

function safeSettings(settingsData) {
  const src = settingsData && typeof settingsData === "object" ? settingsData : {};
  const out = {};
  for (const [key, val] of Object.entries(src)) {
    if (SENSITIVE_KEY.test(key)) {
      out[key] = "[MASKELENDI]";
    } else {
      out[key] = sanitizeValue(val);
    }
  }
  return out;
}

function safeStats(statsData, userData) {
  let source = statsData;
  if (!source && userData) {
    const files = [];
    for (const name of SAFE_FILE_NAMES) {
      const full = path.join(userData, name);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        let count = null;
        try {
          const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
          if (Array.isArray(parsed)) count = parsed.length;
          else if (parsed && typeof parsed === "object") count = Object.keys(parsed).length;
        } catch { /* bozuk json */ }
        files.push({ name, bytes: st.size, count });
      } catch { /* dosya yok */ }
    }
    source = { files, totalBytes: files.reduce((sum, f) => sum + f.bytes, 0) };
  }
  const rawFiles = Array.isArray(source?.files) ? source.files : [];
  const files = rawFiles.map((f) => ({
    name: String(f?.name || "").replace(/[\\/]/g, "_").slice(0, 120),
    bytes: Number(f?.bytes) || 0,
    count: f?.count === undefined || f?.count === null ? null : Number(f.count) || 0,
  }));
  return {
    files,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
    fileCount: files.length,
  };
}

function supportSystemInfo(versionInfo) {
  let cpuModel = "unknown";
  try { cpuModel = String(os.cpus()?.[0]?.model || "unknown"); } catch { /* yok */ }
  let electronVersion = "";
  try { electronVersion = String(process.versions?.electron || ""); } catch { /* yok */ }
  return {
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    node: process.version,
    electron: String(versionInfo?.electron || electronVersion || "unknown"),
    cpuModel,
    ramGB: Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10,
    encryptionStatus: encryptionStatus(),
  };
}

function buildSupportBundle(options = {}) {
  const opts = options || {};
  const userData = opts.userData || "";
  const versionInfo = opts.versionInfo || {};
  const appVersion = String(opts.appVersion || versionInfo.appVersion || "unknown");

  const summary = {
    app: "Kesit",
    version: appVersion,
    createdAt: new Date().toISOString(),
    system: supportSystemInfo(versionInfo),
  };
  const zipEntries = [
    { name: "ozet.json", data: JSON.stringify(summary, null, 2) },
    { name: "ayarlar-guvenli.json", data: JSON.stringify(safeSettings(opts.settingsData), null, 2) },
    { name: "istatistik.json", data: JSON.stringify(safeStats(opts.statsData, userData), null, 2) },
    { name: "log-son.txt", data: redactText(opts.logText || "") },
  ];
  return {
    buffer: makeZip(zipEntries),
    entries: zipEntries.map((e) => e.name),
  };
}

module.exports = {
  atomicWriteJson,
  readJson,
  getSafeStorage,
  setSafeStorageForTests,
  encryptionStatus,
  encryptSecret,
  decryptSecret,
  isEncrypted,
  protectAccountRecord,
  revealAccountRecord,
  makeZip,
  readZip,
  redactText,
  buildSupportBundle,
};
