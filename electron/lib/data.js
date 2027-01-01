"use strict";

/**
 * Kesit — "Verilerim" paneli: yerel JSON kayıtlarının boyutu, yedeği,
 * geri yüklenmesi ve teslim geçmişinin CSV dışa aktarımı.
 * Tüm işlemler bu bilgisayarda yapılır; bulut veya hesap kullanılmaz.
 */

const fs = require("node:fs");
const path = require("node:path");
const { dialog } = require("electron");
const submissions = require("./submissions");

const FILES = [
  { name: "settings.json", label: "Ayarlar" },
  { name: "campaigns.json", label: "Kampanya kayıtları ve favoriler" },
  { name: "submissions.json", label: "Teslim geçmişi" },
  { name: "library.json", label: "Proje kitaplığı" },
  { name: "watchers.json", label: "Canlı izleme listesi" },
  { name: "accounts.json", label: "Opsiyonel hesaplar" },
];

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function dateSlug() {
  return new Date().toISOString().slice(0, 10);
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function stats(userData) {
  const files = FILES.map((entry) => {
    const file = path.join(userData || "", entry.name);
    let bytes = 0;
    let exists = false;
    let count = null;
    try {
      const st = fs.statSync(file);
      exists = st.isFile();
      bytes = exists ? st.size : 0;
      if (exists) {
        const data = readJsonSafe(file);
        if (Array.isArray(data)) count = data.length;
        else if (Array.isArray(data?.campaigns)) count = data.campaigns.length;
        else if (Array.isArray(data?.items)) count = data.items.length;
        else if (Array.isArray(data?.list)) count = data.list.length;
        else if (data && typeof data === "object") count = Object.keys(data).length;
      }
    } catch { /* dosya yok */ }
    return { ...entry, exists, bytes, count };
  });
  return {
    ok: true,
    dataDir: userData || "",
    files,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
  };
}

function snapshot(userData) {
  const { protectAccountRecord } = require("./storage-safe");
  const files = {};
  for (const entry of FILES) {
    const file = path.join(userData || "", entry.name);
    if (!fs.existsSync(file)) continue;
    const parsed = readJsonSafe(file);
    if (parsed === null) continue;
    if (entry.name === "accounts.json" && parsed && typeof parsed === "object") {
      /* Yedek dosyası düz metin API anahtarı içermesin; aynı bilgisayarda geri yüklenince çözülür. */
      const copy = { ...parsed };
      for (const kind of ["ai", "publish", "browser", "profiles"]) {
        if (Array.isArray(copy[kind])) copy[kind] = copy[kind].map((x) => protectAccountRecord(x));
      }
      files[entry.name] = copy;
    } else {
      files[entry.name] = parsed;
    }
  }
  return {
    app: "Kesit",
    format: "kesit-local-backup-v1",
    exportedAt: new Date().toISOString(),
    files,
  };
}

async function backup(userData) {
  const payload = snapshot(userData);
  const names = Object.keys(payload.files);
  if (!names.length) return { ok: false, message: "Yedeklenecek yerel kayıt bulunamadı." };
  const choice = await dialog.showSaveDialog({
    title: "Kesit — yerel veri yedeği",
    defaultPath: `kesit-yedek-${dateSlug()}.json`,
    filters: [{ name: "JSON yedeği", extensions: ["json"] }],
  });
  if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
  fs.mkdirSync(path.dirname(choice.filePath), { recursive: true });
  fs.writeFileSync(choice.filePath, JSON.stringify(payload, null, 2), "utf8");
  return { ok: true, file: choice.filePath, count: names.length, bytes: fs.statSync(choice.filePath).size };
}

async function restore(userData, targetFile) {
  let file = targetFile;
  if (!file) {
    const choice = await dialog.showOpenDialog({
      title: "Kesit — yedek geri yükle",
      properties: ["openFile"],
      filters: [{ name: "JSON yedeği", extensions: ["json"] }],
    });
    if (choice.canceled || !choice.filePaths?.[0]) return { ok: false, canceled: true };
    file = choice.filePaths[0];
  }
  let payload;
  try {
    payload = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return { ok: false, message: `Yedek okunamadı: ${error.message || String(error)}` };
  }
  if (!payload || typeof payload !== "object" || !payload.files || typeof payload.files !== "object"
    || payload.format && payload.format !== "kesit-local-backup-v1") {
    return { ok: false, message: "Geçerli bir Kesit yedeği seç." };
  }
  const allowed = new Set(FILES.map((f) => f.name));
  const entries = Object.entries(payload.files).filter(([name, value]) => allowed.has(name) && value !== undefined);
  if (!entries.length) return { ok: false, message: "Yedekte geri yüklenebilir kayıt yok." };

  /* Geri yüklemeden önce mevcut durumu yerel bir güvenlik klasörüne kopyala. */
  const backupDir = path.join(userData || "", "backups", stamp());
  fs.mkdirSync(backupDir, { recursive: true });
  for (const entry of FILES) {
    const src = path.join(userData || "", entry.name);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(backupDir, entry.name));
  }
  const { atomicWriteJson } = require("./storage-safe");
  for (const [name, value] of entries) {
    atomicWriteJson(path.join(userData || "", name), value, { backup: false });
  }
  return { ok: true, restored: entries.map(([name]) => name), backupDir, file };
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ").slice(0, 600)}"`;
}

async function exportCsv(userData) {
  const { items } = submissions.read(userData);
  const choice = await dialog.showSaveDialog({
    title: "Kesit — teslim geçmişini CSV olarak kaydet",
    defaultPath: `kesit-teslim-gecmisi-${dateSlug()}.csv`,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
  const header = ["Oluşturulma", "Durum", "Teslim tarihi", "Kampanya", "Yayıncı", "Bağlantı", "Klip", "Kurala uygun", "Proje klasörü", "Not"];
  const rows = items.map((x) => [
    x.createdAt || "",
    x.status === "teslim-edildi" ? "Teslim edildi" : "Hazır",
    x.submittedAt || "",
    x.campaignTitle || "",
    x.publisherName || "",
    x.campaignUrl || "",
    x.clipCount || 0,
    `${x.okCount || 0}/${x.clipCount || 0}`,
    x.projectDir || "",
    x.note || "",
  ]);
  const csv = "\ufeff" + [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
  fs.mkdirSync(path.dirname(choice.filePath), { recursive: true });
  fs.writeFileSync(choice.filePath, csv, "utf8");
  return { ok: true, file: choice.filePath, count: items.length };
}

function collectLogs(userData, extraLog = "") {
  const chunks = [];
  const candidates = [
    path.join(userData || "", "logs", "main.log"),
    path.join(userData || "", "main.log"),
    path.join(userData || "", "kesit.log"),
    path.join(userData || "", "error.log"),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        chunks.push(`--- ${path.basename(file)} ---\n` + fs.readFileSync(file, "utf8"));
      }
    } catch { /* log okunamadı */ }
  }
  if (extraLog) chunks.push(String(extraLog));
  return chunks.join("\n");
}

/**
 * Destek paketi: API anahtarı, kişisel yol ve özel metin içermeyen .zip.
 * opts.noDialog / opts.targetPath verilirse native kaydet penceresi açılmaz (test / otomasyon).
 */
async function supportPackage(userData, opts = {}) {
  const { buildSupportBundle } = require("./storage-safe");
  const settingsData = opts.settingsData || readJsonSafe(path.join(userData || "", "settings.json")) || {};
  const statsInfo = stats(userData);
  const { buffer, entries } = buildSupportBundle({
    userData,
    appVersion: opts.version || opts.appVersion || "0.9.9",
    versionInfo: { appVersion: opts.version || opts.appVersion || "0.9.9", electron: opts.electronVersion || process.versions.electron || "" },
    settingsData,
    statsData: { files: statsInfo.files.map((f) => ({ name: f.name, bytes: f.bytes, count: f.count })) },
    logText: collectLogs(userData, opts.logText || ""),
  });

  let target = opts.targetPath || "";
  if (!target && !opts.noDialog) {
    const choice = await dialog.showSaveDialog({
      title: "Kesit — destek paketi oluştur",
      defaultPath: `kesit-destek-paketi-${dateSlug()}.zip`,
      filters: [{ name: "ZIP arşivi", extensions: ["zip"] }],
    });
    if (choice.canceled || !choice.filePath) return { ok: false, canceled: true };
    target = choice.filePath;
  }
  if (!target) {
    const os = require("node:os");
    target = path.join(os.tmpdir(), `kesit-destek-paketi-${Date.now()}.zip`);
  }
  if (path.extname(target).toLowerCase() !== ".zip") target += ".zip";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
  return { ok: true, file: target, bytes: buffer.length, entries };
}

module.exports = { FILES, stats, snapshot, backup, restore, exportCsv, supportPackage };
