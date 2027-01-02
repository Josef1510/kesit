"use strict";

const { app, BrowserWindow, Menu, ipcMain, dialog, shell, protocol, clipboard, Notification } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { Readable } = require("node:stream");
const { startPipeline, cancelPipeline, rerenderClip, renderSceneClip, buildSrt } = require("./lib/pipeline");
const ytdlp = require("./lib/ytdlp");
const watcher = require("./lib/watcher");
const accountsStore = require("./lib/accounts");
const campaigns = require("./lib/campaigns");
const adLinks = require("./lib/ad-link");
const submissions = require("./lib/submissions");
const dataStore = require("./lib/data");
const { rulesFromSettings, applyCampaignRules, checkClipRules, fixClipMetadata, planShieldFix, buildCaptionPackage, buildCaptionVariants } = require("./lib/campaign-rules");
const { atomicWriteJson } = require("./lib/storage-safe");
const cleanup = require("./lib/cleanup");
const tracker = require("./lib/tracker");
const { createDownloader } = require("./lib/downloader");

const isDev = !!process.env.KESIT_DEV;
let win = null;
let lastRun = null;

/* ---------------------------------------------------------------- utils */

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");

const DEFAULT_SETTINGS = {
  model: "small",
  language: "tr",
  clipCount: 0,
  clipLength: 0,
  aspect: "9:16",
  resolution: "1080p",
  layout: "irl",
  camLayout: "top",
  signature: "off",
  captions: true,
  captionStyle: "punch",
  captionPosition: "bottom-center",
  captionSize: 1,
  captionOpacity: 1,
  captionTiming: 0,
  captionTarget: "",
  captionFont: "",
  captionColor: "",
  captionHighlight: "",
  captionShadow: true,
  coverTitle: false,
  coverTitleText: "",
  wordsPerLine: 4,
  exportPreset: "tiktok",
  exportQuality: "source",
  fileNameTemplate: "{platform}-{index}-{title}",
  lutFile: "",
  clipSpeed: 1,
  chatSignal: true,
  campaignEnabled: false,
  campaignBrief: "",
  campaignKeywords: "",
  campaignHashtags: "",
  safeZone: true,
  safeZoneShiftCaptions: true,
  shieldOverlayCta: true,
  overlayCta: "",
  notifyOnCampaignChange: true,
  cleanupMinSilence: 0.8,
  // Yerel, ücretsiz ve sınırsız AI metadata ajanı (Ollama)
  metaAgentEnabled: true,
  metaAgentProvider: "ollama",
  metaAgentUrl: "http://127.0.0.1:11434",
  metaAgentModel: "",
  metaAgentVisionModel: "",
  metaAgentFrames: 2,
  metaAgentTimeoutMs: 45000,
  faceFollow: true,
  reframe: "auto",
  spokenHook: false,
  look: "none",
  grain: 0,
  masterAudio: true,
  denoise: false,
  motion: "subtle",
  hookTitle: true,
  encoder: "auto",
  cacheTranscript: true,
  sceneDetect: true,
  sceneThreshold: 0.15,
  silenceTrim: true,
  silenceThresholdDb: -38,
  smartThumb: true,
  logoFile: "",
  logoPosition: "top-right",
  logoScale: 0.12,
  logoOpacity: 0.85,
  endCard: true,
  endCardText: "Kesit",
  endCardSeconds: 1.2,
  musicFile: "",
  musicVolume: 0.18,
  musicDucking: true,
  presets: [],
  mute: false,
  outputDir: "",
  theme: "dark",
  liveSeconds: 180,
  watchEnabled: true,
  watchInterval: 300,
  cookiesFromBrowser: "none",
  cookiesFile: "",
  proxy: "",
  referer: "",
  updateRepo: "",
  onboardingDone: false,
};

/* ------------------------------------------------------------- library */

const libraryFile = () => path.join(app.getPath("userData"), "library.json");

function readLibrary() {
  try {
    const list = JSON.parse(fs.readFileSync(libraryFile(), "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeLibrary(list) {
  fs.mkdirSync(path.dirname(libraryFile()), { recursive: true });
  atomicWriteJson(libraryFile(), list.slice(0, 120), { backup: true, maxBackups: 10 });
}

function addToLibrary(entry) {
  const list = readLibrary().filter((item) => item.dir !== entry.dir);
  list.unshift(entry);
  writeLibrary(list);
  return list;
}

function readSettings() {
  try {
    const raw = fs.readFileSync(settingsFile(), "utf8");
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/* Ana sayfa, probe, canlı kayıt ve izleme için ortak çerez/proxy/Referer seti.
   Ayarlar boşsa Tam Video İndir'de kaydedilmiş cookies.txt/proxy/Referer'a düşer. */
function downloadAuthFromSettings(base = readSettings()) {
  let dlPrefs = {};
  try { dlPrefs = getDownloader().getState().prefs || {}; } catch { /* henüz hazır değil */ }
  return {
    cookiesFromBrowser: base.cookiesFromBrowser || dlPrefs.cookiesFromBrowser || "none",
    cookiesFile: String(base.cookiesFile || dlPrefs.cookiesFile || "").trim(),
    proxy: String(base.proxy || dlPrefs.proxy || "").trim(),
    referer: String(base.referer || dlPrefs.referer || "").trim(),
  };
}

function writeSettings(next) {
  /* Arayüz daima tam ayar setini gönderir; bilinmeyen/eski anahtarlar dosyada kalmaz. */
  const merged = { ...DEFAULT_SETTINGS, ...next };
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  atomicWriteJson(settingsFile(), merged, { backup: true, maxBackups: 10 });
  return merged;
}

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mkv") return "video/x-matroska";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  return "application/octet-stream";
}

/* ------------------------------------------------------------- protocol */

protocol.registerSchemesAsPrivileged([
  {
    scheme: "kesit",
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
  },
]);

function registerMediaProtocol() {
  protocol.handle("kesit", async (request) => {
    try {
      const url = new URL(request.url);
      const file = decodeURIComponent(url.searchParams.get("p") || "");
      if (!file) return new Response("eksik yol", { status: 400 });

      const stat = await fs.promises.stat(file);
      const headers = {
        "Content-Type": mimeFor(file),
        "Accept-Ranges": "bytes",
      };

      const range = request.headers.get("range");
      if (range) {
        const match = /bytes=(\d*)-(\d*)/.exec(range);
        let start = match && match[1] ? parseInt(match[1], 10) : 0;
        let end = match && match[2] ? parseInt(match[2], 10) : stat.size - 1;
        if (Number.isNaN(start)) start = 0;
        if (Number.isNaN(end) || end >= stat.size) end = stat.size - 1;
        if (start > end) start = 0;
        headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
        headers["Content-Length"] = String(end - start + 1);
        const stream = fs.createReadStream(file, { start, end });
        return new Response(Readable.toWeb(stream), { status: 206, headers });
      }

      headers["Content-Length"] = String(stat.size);
      return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers });
    } catch {
      return new Response("bulunamadı", { status: 404 });
    }
  });
}

/* --------------------------------------------------------------- window */

function createWindow() {
  const iconPath = path.join(__dirname, "..", "build", "icon.png");
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 740,
    backgroundColor: "#090a0e",
    title: "Kesit",
    /* Windows'un beyaz başlık çubuğunu kaldır; yerine tema renginde overlay kullan. */
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#090a0e", symbolColor: "#d7d9e0", height: 34 },
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const showWindow = () => {
    if (win && !win.isDestroyed() && !win.isVisible()) win.show();
  };

  win.once("ready-to-show", showWindow);
  win.webContents.once("did-finish-load", showWindow);
  /* Bazı portable/sürücü kombinasyonlarında ready-to-show gelmez; pencere görünmez kalmasın. */
  const showFallback = setTimeout(showWindow, 4000);
  win.once("closed", () => clearTimeout(showFallback));

  if (isDev) {
    win.loadURL("http://127.0.0.1:5173");
  } else {
    win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

/* ------------------------------------------------------------------ ipc */

ipcMain.handle("app:info", () => ({
  version: app.getVersion(),
  platform: process.platform,
  dataDir: app.getPath("userData"),
  videosDir: app.getPath("videos"),
}));

ipcMain.handle("settings:load", () => readSettings());
ipcMain.handle("settings:save", (_e, next) => writeSettings(next || {}));

/* Hesaplar (AI / yayın / tarayıcı oturumu / yerel profil) — tamamen yerel. */
ipcMain.handle("accounts:list", () => accountsStore.read());
ipcMain.handle("accounts:save", (_e, kind, item) => {
  try {
    const saved = accountsStore.upsert(kind, item);
    /* Tarayıcı oturumu kaydedildiğinde yt-dlp çerezlerini otomatik kullan. */
    if (kind === "browser" && saved.browser) {
      const current = readSettings();
      writeSettings({ ...current, cookiesFromBrowser: saved.enabled === false ? "none" : saved.browser });
    }
    return { ok: true, item: saved };
  } catch (error) { return { ok: false, message: String(error?.message || error) }; }
});
ipcMain.handle("accounts:remove", (_e, kind, id) => {
  const data = accountsStore.remove(kind, id);
  if (kind === "browser" && !data.browser?.length) {
    writeSettings({ ...readSettings(), cookiesFromBrowser: "none" });
  }
  return { ok: true, data };
});
ipcMain.handle("accounts:active", (_e, id) => ({ ok: true, data: accountsStore.setActive(id) }));
ipcMain.handle("accounts:test", async (_e, account) => accountsStore.testAccount(account));
ipcMain.handle("accounts:validate", (_e, kind, item) => accountsStore.validateLocal(kind, item));

ipcMain.handle("dialog:video", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "Video seç",
    properties: ["openFile"],
    filters: [
      { name: "Video", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "mpg", "mpeg"] },
      { name: "Tüm dosyalar", extensions: ["*"] },
    ],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

ipcMain.handle("dialog:videos", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "Videoları seç (birden fazla)",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Video", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "mts", "mpg", "mpeg"] },
      { name: "Tüm dosyalar", extensions: ["*"] },
    ],
  });
  if (result.canceled) return [];
  return result.filePaths || [];
});

ipcMain.handle("dialog:folder", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "Çıktı klasörünü seç",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

/* Logo (görsel) veya müzik (ses) dosyası seçimi. */
ipcMain.handle("dialog:asset", async (_e, kind) => {
  const isAudio = kind === "audio";
  const isLut = kind === "lut";
  const result = await dialog.showOpenDialog(win, {
    title: isLut ? "LUT dosyası seç (.cube)" : isAudio ? "Müzik dosyası seç" : "Logo / filigran görseli seç",
    properties: ["openFile"],
    filters: isLut
      ? [
        { name: "LUT (.cube)", extensions: ["cube"] },
        { name: "Tüm dosyalar", extensions: ["*"] },
      ]
      : isAudio
        ? [
          { name: "Ses", extensions: ["mp3", "wav", "m4a", "aac", "ogg", "flac"] },
          { name: "Tüm dosyalar", extensions: ["*"] },
        ]
        : [
          { name: "Görsel", extensions: ["png", "jpg", "jpeg", "webp", "bmp"] },
          { name: "Tüm dosyalar", extensions: ["*"] },
        ],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

ipcMain.handle("source:probe", async (_e, file) => {
  const { probeSource } = require("./lib/media");
  return probeSource(file);
});

ipcMain.handle("link:status", async () => {
  const yt = require("./lib/ytdlp");
  return { installed: yt.isInstalled(), path: yt.toolPath() };
});

ipcMain.handle("link:install", async (_e, force) => {
  const yt = require("./lib/ytdlp");
  const send = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("tool:event", payload);
  };
  try {
    if (force || !yt.isInstalled()) {
      await yt.install((f) => send({ type: "progress", percent: Math.round(f * 100) }));
    }
    const version = await yt.version();
    send({ type: "done", version });
    return { ok: true, path: yt.toolPath(), version };
  } catch (error) {
    send({ type: "error", message: error.message });
    return { ok: false, message: error.message };
  }
});

ipcMain.handle("tool:version", async () => {
  const yt = require("./lib/ytdlp");
  if (!yt.isInstalled()) return { installed: false, version: null };
  return { installed: true, version: await yt.version() };
});

ipcMain.handle("link:probe", async (_e, url) => {
  const yt = require("./lib/ytdlp");
  if (!yt.isInstalled()) return { ok: false, needsInstall: true };
  try {
    const info = await yt.probe(url, downloadAuthFromSettings());
    return { ok: true, info };
  } catch (error) {
    return { ok: false, message: error.message };
  }
});

/* ------------------------------------------------------ Tam Video İndir
 * Ana sayfa klip hattından bağımsız, tam videoyu seçilen klasöre kaydeden kuyruk. */
let downloaderInstance = null;
function getDownloader() {
  if (!downloaderInstance) {
    downloaderInstance = createDownloader({
      userDataDir: app.getPath("userData"),
      defaultSaveDir: path.join(app.getPath("downloads"), "Kesit Videolar"),
      emit: (state) => {
        for (const w of BrowserWindow.getAllWindows()) {
          if (!w.isDestroyed()) w.webContents.send("download:event", state);
        }
      },
    });
  }
  return downloaderInstance;
}

ipcMain.handle("dl:state", () => getDownloader().getState());
ipcMain.handle("dl:prefs", (_e, patch) => getDownloader().savePrefs(patch || {}));
ipcMain.handle("dl:probe", (_e, input) => getDownloader().probeUrl(input || {}));
ipcMain.handle("dl:add", (_e, input) => getDownloader().add(input || {}));
ipcMain.handle("dl:start", () => getDownloader().start());
ipcMain.handle("dl:cancel", (_e, id) => getDownloader().cancel(String(id || "")));
ipcMain.handle("dl:cancelAll", () => getDownloader().cancelAll());
ipcMain.handle("dl:retry", (_e, id) => getDownloader().retry(String(id || "")));
ipcMain.handle("dl:remove", (_e, id) => getDownloader().remove(String(id || "")));
ipcMain.handle("dl:clearFinished", () => getDownloader().clearFinished());

ipcMain.handle("dl:installTool", async () => {
  const yt = require("./lib/ytdlp");
  try {
    await yt.install((f) => {
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send("tool:event", { type: "progress", percent: Math.round(f * 100) });
      }
    });
    const version = await yt.version();
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send("tool:event", { type: "done", version });
    }
    return { ok: true, version };
  } catch (error) {
    return { ok: false, message: String(error?.message || error) };
  }
});

ipcMain.handle("dl:pickFolder", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "Videoların kaydedileceği klasör",
    defaultPath: getDownloader().getState().effectiveSaveDir,
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: true, canceled: true };
  const dir = result.filePaths[0];
  getDownloader().savePrefs({ saveDir: dir });
  return { ok: true, dir };
});

ipcMain.handle("dl:pickCookies", async () => {
  const result = await dialog.showOpenDialog(win, {
    title: "cookies.txt dosyası seç (Netscape formatı)",
    properties: ["openFile"],
    filters: [
      { name: "Çerez dosyası", extensions: ["txt"] },
      { name: "Tüm dosyalar", extensions: ["*"] },
    ],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: true, canceled: true };
  const file = result.filePaths[0];
  getDownloader().savePrefs({ cookiesFile: file });
  return { ok: true, file };
});

ipcMain.handle("dl:openFolder", async (_e, dir) => {
  const target = String(dir || getDownloader().getState().effectiveSaveDir || "").trim();
  if (!target) return { ok: false, message: "Klasör belirtilmedi." };
  try {
    fs.mkdirSync(target, { recursive: true });
    const err = await shell.openPath(target);
    return err ? { ok: false, message: err } : { ok: true };
  } catch (error) {
    return { ok: false, message: String(error?.message || error) };
  }
});

ipcMain.handle("library:list", () => readLibrary());

ipcMain.handle("library:update", (_e, dir, patch) => {
  const list = readLibrary();
  const item = list.find((entry) => entry.dir === dir);
  if (!item) return { ok: false, list };
  const next = patch && typeof patch === "object" ? patch : {};
  if ("favorite" in next) item.favorite = Boolean(next.favorite);
  if ("tags" in next && Array.isArray(next.tags)) {
    item.tags = next.tags.map((tag) => String(tag || "").trim()).filter(Boolean).slice(0, 8);
  }
  writeLibrary(list);
  return { ok: true, item, list };
});

ipcMain.handle("library:delete", (_e, dir, removeFiles) => {
  const list = readLibrary().filter((item) => item.dir !== dir);
  writeLibrary(list);
  if (removeFiles && dir && fs.existsSync(path.join(dir, "proje.json"))) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* klasör silinemezse kayıt yine kaldırıldı */
    }
  }
  return list;
});

function platformCopy(kind, clip, sourceUrl, account) {
  const title = String(clip.title || "").trim();
  const description = String(clip.description || "").trim();
  const tags = (clip.hashtags || []).filter(Boolean);
  const cta = "Devamı profilde.";
  const accountLine = account
    ? `Hesap: ${account.name || account.platform}${account.handle ? ` (${account.handle})` : ""}${account.notes ? ` · ${account.notes}` : ""}`
    : "";
  const withAccount = (lines) => [...lines, ...(accountLine ? ["", accountLine] : [])];
  if (kind === "tiktok") {
    return withAccount([title.slice(0, 90), "", description, "", tags.slice(0, 6).join(" "), "", cta])
      .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  if (kind === "shorts") {
    return withAccount([
      title.slice(0, 100),
      "",
      description,
      "",
      tags.slice(0, 8).join(" "),
      "",
      cta,
      sourceUrl ? `Kaynak: ${sourceUrl}` : "",
    ]).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  if (kind === "reels") {
    return withAccount([title, "", description, "", tags.slice(0, 10).join(" "), "", cta])
      .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return withAccount([title, "", description, "", tags.join(" "), "", sourceUrl ? `Kaynak: ${sourceUrl}` : "", cta])
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* Projenin kampanya bağlamı + uygulamanın güncel ayarlarıyla kuralları üretir.
   Kullanıcı kampanya brief'ini / zorunlu kelimeleri değiştirdiğinde mevcut proje de
   güncel kuralları kullanır; kampanya dışı eski projelere kural zorlamaz. */
function liveRulesFor(summary, settings = readSettings()) {
  const hasCampaign = Boolean(summary?.campaign?.enabled || summary?.settings?.campaignEnabled);
  return rulesFromSettings({
    ...(summary?.settings || {}),
    ...(hasCampaign ? settings : {}),
    campaignEnabled: hasCampaign && Boolean(settings?.campaignEnabled || summary?.campaign?.enabled),
  }, { ...(summary?.campaignInfo || {}), ...(summary?.campaign || {}) });
}

ipcMain.handle("project:kit", async (_e, dir) => {
  try {
    if (!dir || !fs.existsSync(path.join(dir, "proje.json"))) {
      return { ok: false, message: "Proje klasörü bulunamadı." };
    }
    const summary = JSON.parse(fs.readFileSync(path.join(dir, "proje.json"), "utf8"));
    const clips = Array.isArray(summary.clips) ? summary.clips : [];
    if (!clips.length) return { ok: false, message: "Bu projede klip yok." };

    const folder = path.join(dir, "yayin");
    fs.mkdirSync(folder, { recursive: true });
    const sourceUrl = summary.source?.url || "";
    const publishAccounts = accountsStore.list("publish");
    const accountFor = (platform) => publishAccounts.find((a) => a.platform === platform && a.enabled !== false) || null;
    fs.writeFileSync(
      path.join(folder, "hesaplar.txt"),
      ["Kesit — kayıtlı yayın hesapları", "", ...(publishAccounts.length
        ? publishAccounts.map((a) => `${a.platform} · ${a.name || "—"} · ${a.handle || "—"}${a.notes ? ` · ${a.notes}` : ""}`)
        : ["(Hesap eklenmedi — Hesaplar sayfasından ekleyebilirsin.)"])].join("\n") + "\n",
      "utf8"
    );
    const lines = [
      "Kesit yayın kiti",
      `Kaynak: ${summary.source?.name || "—"}${sourceUrl ? ` (${sourceUrl})` : ""}`,
      `Tarih: ${new Date(summary.createdAt || Date.now()).toLocaleString("tr-TR")}`,
      "",
      "Klipler:",
    ];

    const camp = summary.campaign;
    const kitRules = liveRulesFor(summary);

    for (const clip of clips) {
      const base = `klip-${String(clip.index).padStart(2, "0")}`;
      for (const kind of ["tiktok", "shorts", "reels", "genel"]) {
        const platform = kind === "shorts" ? "youtube" : kind === "reels" ? "instagram" : kind === "genel" ? "other" : "tiktok";
        fs.writeFileSync(path.join(folder, `${base}-${kind}.txt`), `${platformCopy(kind, clip, sourceUrl, accountFor(platform))}\n`, "utf8");
      }
      const altTitles = Array.isArray(clip.altTitles) ? clip.altTitles.filter(Boolean) : [];
      fs.writeFileSync(
        path.join(folder, `${base}-basliklar.txt`),
        [`${clip.title || ""}`, ...altTitles].join("\n") + "\n",
        "utf8"
      );
      if (kitRules?.enabled) {
        const pkg = buildCaptionPackage(clip, kitRules, "genel");
        const platforms = ["genel", "tiktok", "reels", "shorts", "x"].map((p) => buildCaptionPackage(clip, kitRules, p));
        fs.writeFileSync(path.join(folder, `${base}-yayin-metni.txt`), [
          "KESİT — NE YAZMALIYIM? (HAZIR KOPYA PAKETİ)",
          `Klip: ${base}.mp4 · ${Math.round(Number(clip.duration) || 0)} sn`,
          `Kampanya: ${kitRules.title || kitRules.brand || "—"}`,
          `Zorunlu caption kalıbı: ${kitRules.captionTemplate || "—"}`,
          `Zorunlu hashtag'ler: ${kitRules.hashtags.join(" ") || "—"}`,
          `Anahtar kelimeler: ${kitRules.keywords.join(", ") || "—"}`,
          kitRules.duration ? `Süre kuralı: ${kitRules.duration.min}-${kitRules.duration.max} sn` : "",
          `Hedef bağlantı: ${kitRules.url || "—"}`,
          `Kural kontrolü: ${pkg.check.ok ? "UYGUN" : pkg.check.notes.join(" | ")}`,
          "",
          "GENEL / HAZIR METİN (yapıştırılabilir)",
          pkg.text,
          "",
          `Etiketler: ${(pkg.tags || []).join(", ") || "—"}`,
          "",
          "PLATFORMA GÖRE VARYANTLAR",
          ...platforms.flatMap((v) => [
            `--- ${v.label} (başlık ${v.title.length}/${v.limits.title}, açıklama ${v.description.length}/${v.limits.description}, hashtag ${v.hashtags.length}/${v.limits.hashtags}) ---`,
            v.text,
            "",
          ]),
        ].filter((line) => line !== undefined).join("\n") + "\n", "utf8");
      }
      lines.push(
        `${String(clip.index).padStart(2, "0")}. ${base}.mp4 · ${Math.round(Number(clip.duration) || 0)} sn · ${clip.title || ""}`
      );
    }
    lines.push(
      "",
      "Her klip için platforma hazır metinler: klip-XX-tiktok.txt, -shorts.txt, -reels.txt, -genel.txt",
      "Her klip için 'Ne yazmalıyım?' paketi: klip-XX-yayin-metni.txt",
      "Alternatif başlıklar: klip-XX-basliklar.txt",
      "Hesaplar: hesaplar.txt",
      "Altyazılar: klipler/klip-XX.srt"
    );
    if (kitRules?.enabled) {
      const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csvRows = [
        ["Klip", "Süre_sn", "Durum", "Eksikler", "Başlık", "Açıklama", "Hashtag", "Etiket", "Caption_kalıbı", "Hedef_bağlantı"],
        ...clips.map((clip) => {
          const pkg = buildCaptionPackage(clip, kitRules, "genel");
          return [
            `klip-${String(clip.index).padStart(2, "0")}.mp4`,
            Math.round(Number(clip.duration) || 0),
            pkg.check.ok ? "UYGUN" : "KONTROL",
            (pkg.check.notes || []).join(" | "),
            pkg.title,
            pkg.description,
            pkg.hashtags.join(" "),
            (pkg.tags || []).join(", "),
            kitRules.captionTemplate || "",
            kitRules.url || "",
          ];
        }),
      ];
      fs.writeFileSync(path.join(folder, "KAMPANYA-UYGUNLUK.csv"),
        "\ufeff" + csvRows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n", "utf8");
      const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
      const htmlRows = clips.map((clip) => {
        const pkg = buildCaptionPackage(clip, kitRules, "genel");
        return `<tr class="${pkg.check.ok ? "ok" : "warn"}">
          <td><b>klip-${String(clip.index).padStart(2, "0")}.mp4</b><br><small>${Math.round(Number(clip.duration) || 0)} sn</small></td>
          <td>${pkg.check.ok ? "✅ Uygun" : "⚠ " + esc((pkg.check.notes || []).join(" | "))}</td>
          <td><b>${esc(pkg.title)}</b><br><small>${esc(pkg.description)}</small></td>
          <td>${esc(pkg.hashtags.join(" "))}<br><small>Etiket: ${esc((pkg.tags || []).join(", "))}</small></td>
          <td><button type="button" onclick="copy(${JSON.stringify(pkg.text).replace(/</g, "\\u003c")},this)">Metni kopyala</button></td>
        </tr>`;
      }).join("\n");
      fs.writeFileSync(path.join(folder, "KAMPANYA-UYGUNLUK.html"), `<!doctype html><html lang="tr"><meta charset="utf-8">
<title>Kesit — Kampanya Uygunluk Raporu</title>
<style>body{font:14px/1.5 system-ui,sans-serif;background:#0f1117;color:#e8ebf2;margin:0;padding:28px}
h1{font-size:22px;margin:0 0 6px}small{color:#98a2b3}table{width:100%;border-collapse:collapse;margin-top:18px}
th,td{border:1px solid #2a3040;padding:12px;text-align:left;vertical-align:top}th{background:#191d28}
tr.ok td:nth-child(2){color:#5bd6a0}tr.warn td:nth-child(2){color:#ffb86b}
button{background:#5b7cfa;color:#fff;border:0;border-radius:6px;padding:6px 10px;cursor:pointer}
.meta{color:#98a2b3;margin-top:10px}</style>
<h1>Kesit — Kampanya Uygunluk Raporu</h1>
<div class="meta">${esc(kitRules.title || kitRules.brand || "Kampanya")} · ${esc(new Date().toLocaleString("tr-TR"))} · ${clips.length} klip</div>
<div class="meta">Zorunlu caption kalıbı: <b>${esc(kitRules.captionTemplate || "—")}</b> · Hashtag: ${esc(kitRules.hashtags.join(" ") || "—")}</div>
<table><thead><tr><th>Klip</th><th>Durum</th><th>Başlık / Açıklama</th><th>Hashtag / Etiket</th><th>Yayın</th></tr></thead><tbody>${htmlRows}</tbody></table>
<script>function copy(t,b){navigator.clipboard.writeText(t).then(()=>{b.textContent="Kopyalandı";setTimeout(()=>b.textContent="Metni kopyala",1500)})}</script></html>`, "utf8");
      lines.push("", "Kampanya uygunluk raporu: KAMPANYA-UYGUNLUK.csv, KAMPANYA-UYGUNLUK.html");
    }
    if (camp?.enabled) {
      const check = (clip) => {
        const c = clip.campaignRuleCheck || {};
        return [
          `klip-${String(clip.index).padStart(2, "0")}.mp4 · ${Math.round(Number(clip.duration) || 0)} sn · ${c.ok ? "KURALLARA UYGUN" : `KONTROL: ${(c.notes || []).join(" | ")}`}`,
          `  Başlık: ${clip.title || ""}`,
          `  Açıklama: ${clip.description || ""}`,
          `  Hashtag: ${(clip.hashtags || []).join(" ")}`,
          `  Etiket: ${(clip.tags || []).join(", ")}`,
        ].join("\n");
      };
      fs.writeFileSync(path.join(folder, "KAMPANYA-TESLIM.txt"), [
        "KESİT — KAMPANYA TESLİM KİTİ",
        "",
        `Kampanya: ${camp.title || camp.brand || "—"}`,
        `Marka / yayıncı: ${camp.publisherName || camp.brand || "—"}${camp.publisherUrl ? ` (${camp.publisherUrl})` : ""}`,
        `Kampanya sayfası (katılım / gönderim): ${camp.url || "—"}`,
        `Oran: ${camp.rateLabel || "—"} · Platformlar: ${(camp.platforms || []).join(", ") || "—"}`,
        kitRules.duration ? `Süre kuralı: ${kitRules.duration.min}-${kitRules.duration.max} sn` : "",
        `Zorunlu hashtag'ler: ${kitRules.hashtags.join(" ") || "—"}`,
        `Anahtar kelimeler: ${kitRules.keywords.join(", ") || "—"}`,
        kitRules.captionTemplate ? `Zorunlu caption kalıbı (birebir): ${kitRules.captionTemplate}` : "",
        "",
        "NE ZAMAN GÖNDERİLİR?",
        camp.sourceProvider && camp.sourceProvider !== "contentrewards"
          ? "Klipleri yukarıdaki reklam/kampanya bağlantısındaki güncel şartlara göre ilgili platformdan gönderin;"
          : "Klipleri Content Rewards'a giriş yaparak yukarıdaki kampanya sayfasından yükleyin;",
        "Kesit hesap bilgisi saklamaz ve otomatik yayın yapmaz. Kuralların son hâli için kampanya sayfasını kontrol edin.",
        "",
        "KLİPLER VE KURAL KONTROLÜ",
        ...clips.map(check),
      ].filter((line) => line !== "").join("\n") + "\n", "utf8");
      lines.push("", "Kampanya teslim kiti: KAMPANYA-TESLIM.txt");
      const okCount = clips.filter((c) => c.campaignRuleCheck?.ok).length;
      submissions.add(userDataDir(), {
        projectDir: dir,
        campaignId: camp.id || "",
        campaignTitle: camp.title || camp.brand || "Kampanya",
        campaignUrl: camp.url || "",
        publisherName: camp.publisherName || camp.brand || "",
        publisherUrl: camp.publisherUrl || "",
        bannerUrl: camp.bannerUrl || "",
        avatarUrl: camp.avatarUrl || "",
        clipCount: clips.length,
        okCount,
      });
    }
    fs.writeFileSync(path.join(folder, "README.txt"), `${lines.join("\n")}\n`, "utf8");
    return { ok: true, folder, count: clips.length };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

function safeExportName(value, max = 60) {
  const map = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  return String(value || "")
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (char) => map[char] || char)
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, max) || "klip";
}

ipcMain.handle("clips:export", async (_e, payload) => {
  const input = payload && !Array.isArray(payload) && typeof payload === "object" ? payload : { files: payload };
  const list = (Array.isArray(input.files) ? input.files : []).filter((file) => file && fs.existsSync(file));
  if (!list.length) return { ok: false, message: "Kaydedilecek klip bulunamadı." };

  const result = await dialog.showOpenDialog(win, {
    title: "Klipleri kaydet",
    buttonLabel: "Bu klasöre kaydet",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, cancelled: true };

  const folder = result.filePaths[0];
  const preset = safeExportName(input.preset || "genel", 24);
  const template = String(input.template || "{platform}-{index}-{title}").slice(0, 180);
  const projectSummary = input.projectDir && fs.existsSync(path.join(input.projectDir, "proje.json"))
    ? JSON.parse(fs.readFileSync(path.join(input.projectDir, "proje.json"), "utf8"))
    : null;
  const indexOfFile = (file) => {
    const match = path.basename(file).match(/(\d+)/);
    const byName = (projectSummary?.clips || []).find((clip) => clip.file === path.basename(file));
    return byName?.index || Number(match?.[1]) || 0;
  };
  const titleFor = (file) => {
    const clip = (projectSummary?.clips || []).find((item) => item.file === path.basename(file));
    return clip?.title || path.basename(file, path.extname(file));
  };
  const date = new Date().toISOString().slice(0, 10);
  const used = new Set();
  let count = 0;
  for (const file of list) {
    const index = indexOfFile(file);
    const raw = template
      .replace(/\{platform\}/g, preset)
      .replace(/\{index\}/g, String(index).padStart(2, "0"))
      .replace(/\{title\}/g, titleFor(file))
      .replace(/\{date\}/g, date)
      .replace(/\{source\}/g, projectSummary?.source?.name || "kesit");
    const base = safeExportName(raw);
    let name = base;
    let suffix = 2;
    while (used.has(name.toLowerCase())) name = `${base}-${suffix++}`;
    used.add(name.toLowerCase());
    try {
      fs.copyFileSync(file, path.join(folder, `${name}.mp4`));
      for (const ext of [".srt", ".jpg"]) {
        const sidecar = path.join(path.dirname(file), `${path.basename(file, path.extname(file))}${ext}`);
        if (fs.existsSync(sidecar)) fs.copyFileSync(sidecar, path.join(folder, `${name}${ext}`));
      }
      count += 1;
    } catch {
      /* tek dosya hatası diğerlerini durdurmaz */
    }
  }
  try {
    fs.writeFileSync(
      path.join(folder, "export-bilgi.txt"),
      [`Kesit export`, `Platform: ${preset}`, `Dosya şablonu: ${template}`, `Kalite: kaynak kalite korundu (yeniden kodlama yok)`, `Tarih: ${date}`, "", "Altyazı (.srt) ve kapak (.jpg) dosyaları aynı adla kopyalandı."].join("\n") + "\n",
      "utf8"
    );
  } catch {}
  return { ok: count > 0, count, folder };
});

let cpuSnapshot = null;

function cpuUsage() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    for (const value of Object.values(cpu.times)) total += value;
    idle += cpu.times.idle;
  }
  let percent = 0;
  if (cpuSnapshot) {
    const idleDiff = idle - cpuSnapshot.idle;
    const totalDiff = total - cpuSnapshot.total;
    if (totalDiff > 0) percent = Math.round((1 - idleDiff / totalDiff) * 100);
  }
  cpuSnapshot = { idle, total };
  return Math.max(0, Math.min(100, percent));
}

ipcMain.handle("sys:info", () => {
  const cpus = os.cpus();
  const total = os.totalmem();
  const free = os.freemem();
  return {
    cpuPercent: cpuUsage(),
    cpuModel: cpus[0]?.model?.trim() || "CPU",
    cpuCount: cpus.length,
    memUsedGb: (total - free) / 1024 ** 3,
    memTotalGb: total / 1024 ** 3,
    uptime: os.uptime(),
    platform: process.platform,
    arch: process.arch,
  };
});

function resolveDemoSource(summary) {
  if (!summary || !["__DEMO_SOURCE__", "__BUNDLED_DEMO__"].includes(summary?.source?.path)) return summary;
  const res = process.resourcesPath || path.join(path.dirname(app.getPath("exe")), "resources");
  const candidates = [
    path.join(res, "samples", "demo-kaynak.mp4"),
    path.join(__dirname, "..", "public", "samples", "demo-kaynak.mp4"),
    path.join(__dirname, "..", "dist", "samples", "demo-kaynak.mp4"),
  ];
  const demo = candidates.find((file) => fs.existsSync(file));
  return demo ? { ...summary, source: { ...(summary.source || {}), path: demo } } : summary;
}

ipcMain.handle("project:demo", async () => {
  const res = process.resourcesPath || path.join(path.dirname(app.getPath("exe")), "resources");
  const candidates = [
    path.join(res, "demo-project"),
    path.join(__dirname, "..", "dist", "demo-project"),
    path.join(__dirname, "..", "public", "demo-project"),
    path.join(res, "app.asar", "dist", "demo-project"),
  ];
  const sourceDir = candidates.find((dir) => dir && fs.existsSync(path.join(dir, "proje.json")));
  if (!sourceDir) return { ok: false, message: "Demo proje bulunamadı." };

  /* Demo projesi kullanıcı veri klasörüne kopyalanır; düzenleme/sahne klibi yazılabilir. */
  const dir = path.join(app.getPath("userData"), "projects", "kesit-demo");
  try {
    const targetJson = path.join(dir, "proje.json");
    if (!fs.existsSync(targetJson)) {
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      fs.cpSync(sourceDir, dir, { recursive: true });
    } else {
      const sourceJson = JSON.parse(fs.readFileSync(path.join(sourceDir, "proje.json"), "utf8"));
      const target = JSON.parse(fs.readFileSync(targetJson, "utf8"));
      if (!Array.isArray(target.analysis?.scenes) && Array.isArray(sourceJson.analysis?.scenes)) {
        target.analysis = { ...(target.analysis || {}), ...sourceJson.analysis };
        atomicWriteJson(targetJson, target);
      }
    }
    return { ok: true, dir };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

function mapProjectClip(dir, clip) {
  const clipsDir = path.join(dir, "klipler");
  const fileName = clip.file || `klip-${String(clip.index).padStart(2, "0")}.mp4`;
  const output = path.join(clipsDir, fileName);
  const thumb = path.join(clipsDir, fileName.replace(/\.mp4$/i, ".jpg"));
  return {
    index: clip.index,
    start: clip.start,
    end: clip.end,
    duration: clip.duration,
    score: clip.score,
    agentScores: clip.agentScores || {},
    wps: clip.wps || 0,
    text: clip.text || "",
    title: clip.title,
    description: clip.description || "",
    hashtags: clip.hashtags || [],
    tags: clip.tags || [],
    campaignRuleCheck: clip.campaignRuleCheck || null,
    altTitles: clip.altTitles || [],
    reasons: clip.reasons || [],
    output,
    file: fileName,
    thumb: fs.existsSync(thumb) ? thumb : null,
    subtitle: clip.srt && fs.existsSync(path.join(clipsDir, clip.srt)) ? path.join(clipsDir, clip.srt) : null,
    words: Array.isArray(clip.words) ? clip.words : [],
    sentences: Array.isArray(clip.sentences) ? clip.sentences : [],
    removedWords: Array.isArray(clip.removedWords) ? clip.removedWords : [],
    srt: clip.srt || null,
    thumbMeta: clip.thumbMeta || null,
    segments: Array.isArray(clip.segments) ? clip.segments : [],
    preserveSegmentOrder: Boolean(clip.preserveSegmentOrder),
    speed: Number(clip.speed) || 1,
    captions: clip.captions !== false,
    captionTiming: Number(clip.captionTiming) || 0,
    coverTime: Number.isFinite(Number(clip.coverTime)) ? Number(clip.coverTime) : null,
    coverTitle: Boolean(clip.coverTitle),
    coverTitleText: clip.coverTitleText || "",
    width: clip.width || null,
    height: clip.height || null,
    aspect: clip.aspect || "",
    watermark: Boolean(clip.watermark),
    music: Boolean(clip.music),
    logoApplied: Boolean(clip.logoApplied || clip.watermark),
    musicApplied: Boolean(clip.musicApplied || clip.music),
    watermarkApplied: Boolean(clip.watermarkApplied),
    normalizedAudio: Boolean(clip.normalizedAudio),
    overlayCta: clip.overlayCta || "",
    ctaApplied: clip.ctaApplied !== false,
    safeZone: Boolean(clip.safeZone),
    safeZoneShiftCaptions: clip.safeZoneShiftCaptions !== false,
    logoFile: clip.logoFile || "",
    musicFile: clip.musicFile || "",
    cleanupMeta: clip.cleanupMeta || null,
    edited: Boolean(clip.edited),
    sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : (Number(clip.sizeBytes) || 0),
  };
}

ipcMain.handle("project:load", async (_e, dir) => {
  try {
    let summary = JSON.parse(fs.readFileSync(path.join(dir, "proje.json"), "utf8"));
    // Demo proje: kaynak yolu göreli/yer tutucu ise paket içi örnek videoya yönlendir.
    summary = resolveDemoSource(summary);
    const clips = (summary.clips || []).map((clip) => mapProjectClip(dir, clip));
    return {
      ok: true,
      clips,
      agents: summary.agents || [],
      projectDir: dir,
      sourceName: summary.source?.name || path.basename(dir),
      sourcePath: summary.source?.path || "",
      sourceDuration: Number(summary.source?.duration) || 0,
      settings: summary.settings || {},
      campaignInfo: summary.campaign?.enabled || summary.campaignInfo ? {
        id: summary.campaignInfo?.id || summary.campaign?.id || "",
        title: summary.campaignInfo?.title || summary.campaign?.title || "",
        brand: summary.campaignInfo?.brand || summary.campaign?.brand || "",
        organization: summary.campaignInfo?.organization || "",
        organizationName: summary.campaignInfo?.organizationName || summary.campaign?.publisherName || "",
        organizationUrl: summary.campaignInfo?.organizationUrl || summary.campaign?.publisherUrl || "",
        publisherName: summary.campaignInfo?.publisherName || summary.campaign?.publisherName || "",
        publisherUrl: summary.campaignInfo?.publisherUrl || summary.campaign?.publisherUrl || "",
        url: summary.campaignInfo?.url || summary.campaign?.url || "",
        bannerUrl: summary.campaignInfo?.bannerUrl || summary.campaign?.bannerUrl || "",
        avatarUrl: summary.campaignInfo?.avatarUrl || summary.campaign?.avatarUrl || "",
        rateLabel: summary.campaignInfo?.rateLabel || summary.campaign?.rateLabel || "",
        platforms: summary.campaignInfo?.platforms || summary.campaign?.platforms || [],
        description: summary.campaignInfo?.description || "",
        duration: summary.campaignInfo?.duration || summary.campaign?.duration || null,
        hashtags: summary.campaignInfo?.hashtags || summary.campaign?.hashtags || [],
        keywords: summary.campaignInfo?.keywords || summary.campaign?.keywords || [],
        sourceProvider: summary.campaignInfo?.sourceProvider || summary.campaign?.sourceProvider || "",
        sourceType: summary.campaignInfo?.sourceType || summary.campaign?.sourceType || "",
      } : null,
    };
  } catch (error) {
    const message = /JSON/i.test(error.message || "")
      ? "Proje dosyası okunamadı (bozuk olabilir)."
      : error.message;
    return { ok: false, message };
  }
});

/* Editörde canlı kural kontrolü için projenin kampanya kurallarını döndürür. */
ipcMain.handle("project:rules", async (_e, dir) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!fs.existsSync(summaryPath)) return { ok: false, message: "Proje klasörü bulunamadı." };
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const rules = rulesFromSettings({
      ...(summary.settings || {}),
      campaignEnabled: Boolean(summary.campaign?.enabled || summary.settings?.campaignEnabled),
    }, { ...(summary.campaignInfo || {}), ...(summary.campaign || {}) });
    return { ok: true, rules, campaign: summary.campaign || null };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

/* Reddetme Kalkanı 2.0 — "Kurallara uygun düzelt":
   Metin/hashtag/mention/CTA onarımı (fixClipMetadata) + gerektiğinde süre kırpma,
   en-boy yeniden çerçeveleme, CTA/logo bindirme, güvenli alan ve -14 LUFS ses
   normalizasyonu (planShieldFix + rerenderClip). Video gerekmiyorsa sadece metin yazılır. */
ipcMain.handle("project:fixRules", async (_e, dir, index = null) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje klasörü bulunamadı." };
    const initial = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    if (!Array.isArray(initial.clips) || !initial.clips.length) {
      return { ok: false, message: "Bu projede klip yok." };
    }

    const settings = readSettings();
    const hasCampaign = Boolean(initial.campaign?.enabled || initial.settings?.campaignEnabled);
    const rules = rulesFromSettings({
      ...(initial.settings || {}),
      ...(hasCampaign ? settings : {}),
      campaignEnabled: true,
      campaignBrief: (hasCampaign && settings.campaignBrief) || initial.settings?.campaignBrief
        || initial.campaign?.description || initial.campaignInfo?.description || settings.campaignBrief || "",
    }, { ...(initial.campaignInfo || {}), ...(initial.campaign || {}) });
    rules.enabled = true;

    const single = index !== null && index !== undefined && index !== "";
    const targetIndexes = single
      ? initial.clips.filter((c) => Number(c.index) === Number(index)).map((c) => Number(c.index))
      : initial.clips.filter((c) => checkClipRules(c, rules).verdict !== "pass").map((c) => Number(c.index));

    if (!targetIndexes.length) {
      const clips = initial.clips.map((c) => mapProjectClip(dir, c));
      const passCount = clips.filter((c) => c.campaignRuleCheck?.verdict === "pass" || (!c.campaignRuleCheck && checkClipRules(c, rules).verdict === "pass")).length;
      return {
        ok: true,
        fixed: 0,
        okCount: clips.filter((c) => c.campaignRuleCheck?.ok).length,
        passCount,
        clips,
        failures: [],
        message: single ? "Bu klip zaten kuralları geçiyor." : "Düzeltilecek kural ihlali yok; klipler Geçti durumunda.",
      };
    }

    const send = (payload) => { if (win && !win.isDestroyed()) win.webContents.send("pipeline:event", payload); };
    let fixed = 0;
    const failures = [];

    for (const clipIndex of targetIndexes) {
      try {
        const current = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
        const pos = current.clips.findIndex((c) => Number(c.index) === Number(clipIndex));
        if (pos < 0) continue;
        const clip = current.clips[pos];
        const plan = planShieldFix(clip, rules, {
          ...settings,
          sourceDuration: Number(current.source?.duration) || 0,
        });

        if (plan.renderNeeded) {
          const res = await rerenderClip({
            projectDir: dir,
            clipIndex: clip.index,
            emit: send,
            edit: {
              ...(plan.durationEdit || {}),
              ...plan.edit,
              ...plan.metadata,
              preserveMeta: true,
              refreshRules: true,
              rulesOverride: rules,
            },
          });
          if (!res?.ok) throw new Error(res?.message || "Klip yeniden render edilemedi.");
          /* Son kontrolü kesin kurallarla yeniden yaz (logo/müzik dosyası yoksa kalan not korunur). */
          const after = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
          const afterPos = after.clips.findIndex((c) => Number(c.index) === Number(clipIndex));
          if (afterPos >= 0) {
            after.clips[afterPos].campaignRuleCheck = checkClipRules(after.clips[afterPos], rules);
            after.clips[afterPos].shieldFixNotes = plan.notes || [];
            after.updatedAt = new Date().toISOString();
            atomicWriteJson(summaryPath, after);
          }
        } else {
          const target = current.clips[pos];
          Object.assign(target, plan.metadata);
          target.campaignRuleCheck = checkClipRules(target, rules);
          target.shieldFixNotes = plan.notes || [];
          current.updatedAt = new Date().toISOString();
          atomicWriteJson(summaryPath, current);
        }
        fixed += 1;
      } catch (error) {
        failures.push({ index: clipIndex, message: String(error?.message || error) });
        /* Render başarısız olsa bile metin onarımını kaybetme. */
        try {
          const current = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
          const pos = current.clips.findIndex((c) => Number(c.index) === Number(clipIndex));
          if (pos >= 0) {
            const meta = fixClipMetadata({ ...current.clips[pos] }, rules);
            Object.assign(current.clips[pos], {
              title: meta.title,
              description: meta.description,
              hashtags: meta.hashtags,
              tags: meta.tags,
              campaignRuleCheck: checkClipRules({ ...current.clips[pos], ...meta }, rules),
            });
            current.updatedAt = new Date().toISOString();
            atomicWriteJson(summaryPath, current);
          }
        } catch { /* proje dosyası yazılamadı */ }
      }
    }

    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const clips = summary.clips.map((c) => mapProjectClip(dir, c));
    const okCount = clips.filter((c) => c.campaignRuleCheck?.ok).length;
    const passCount = clips.filter((c) => c.campaignRuleCheck?.verdict === "pass" || c.campaignRuleCheck?.ok).length;
    return {
      ok: true,
      fixed,
      okCount,
      passCount,
      clips,
      failures,
      message: failures.length
        ? `${fixed} klip düzeltildi, ${failures.length} klip video işleminde hata verdi (metinler onarıldı).`
        : `${fixed} klip kurallara göre düzeltildi (${passCount}/${clips.length} Geçti).`,
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

/* Türkçe dolgu & sessizlik kesici — önizleme (videoya dokunmaz, kör kesim yok). */
ipcMain.handle("clip:cleanupPreview", async (_e, dir, index, options) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje bulunamadı." };
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const clip = (summary.clips || []).find((c) => Number(c.index) === Number(index));
    if (!clip) return { ok: false, message: "Klip bulunamadı." };

    const settings = readSettings();
    const opts = {
      minSilence: Number(options?.minSilence) > 0 ? Number(options.minSilence) : (Number(settings.cleanupMinSilence) || 0.8),
      keepPad: options?.keepPad !== undefined ? Number(options.keepPad) : 0.12,
      fillerPad: options?.fillerPad !== undefined ? Number(options.fillerPad) : 0.03,
      minPiece: options?.minPiece !== undefined ? Number(options.minPiece) : 0.3,
    };
    const baseSegs = Array.isArray(clip.segments) && clip.segments.length
      ? clip.segments.map((s) => ({ start: Number(s.start), end: Number(s.end) }))
      : [{ start: Number(clip.start) || 0, end: Number(clip.end) || 0 }];
    const rangeStart = Math.min(...baseSegs.map((s) => s.start));
    const rangeEnd = Math.max(...baseSegs.map((s) => s.end));
    const words = (Array.isArray(clip.words) ? clip.words : []).filter((w) => Number(w.end) > rangeStart && Number(w.start) < rangeEnd);

    const found = cleanup.findCleanupCandidates({ words, start: rangeStart, end: rangeEnd, options: opts });
    const items = [];
    let lastEnd = -Infinity;
    for (const c of found.items) {
      if (c.start < lastEnd - 1e-6) continue;
      items.push({ ...c, id: `c${items.length}` });
      lastEnd = c.end;
    }

    const keptPreview = cleanup.computeKeptSegments(
      { start: rangeStart, end: rangeEnd },
      items,
      baseSegs,
      { ...opts, minPiece: 0.3 }
    );
    const keptWords = cleanup.keptSourceWords(words, keptPreview.segments);
    const hook = cleanup.suggestHook(keptWords);
    const baseDuration = baseSegs.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0);
    const defaultSelectedCount = items.filter((i) => i.enabled !== false).length;

    return {
      ok: true,
      items,
      fillers: items.filter((i) => i.kind === "filler"),
      silences: items.filter((i) => i.kind === "silence"),
      defaultSelectedCount,
      hook,
      options: opts,
      baseDuration: Math.round(baseDuration * 100) / 100,
      keptDuration: Math.round(keptPreview.keptDuration * 100) / 100,
      removableDuration: Math.round(keptPreview.removedDuration * 100) / 100,
      totalRemovable: keptPreview.removedDuration,
      message: `${items.length} aday bulundu (${defaultSelectedCount} öneri açık, ~${keptPreview.removedDuration.toFixed(1)} sn tasarruf).`,
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

/* Seçilen kesim adaylarını uygula + istenirse kancayı ilk 2,5 sn'ye taşı. */
ipcMain.handle("clip:cleanupApply", async (_e, dir, index, payload) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje bulunamadı." };
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const clip = (summary.clips || []).find((c) => Number(c.index) === Number(index));
    if (!clip) return { ok: false, message: "Klip bulunamadı." };

    const settings = readSettings();
    const opts = {
      minSilence: Number(payload?.options?.minSilence) > 0 ? Number(payload.options.minSilence) : (Number(settings.cleanupMinSilence) || 0.8),
      keepPad: payload?.options?.keepPad !== undefined ? Number(payload.options.keepPad) : 0.12,
      fillerPad: payload?.options?.fillerPad !== undefined ? Number(payload.options.fillerPad) : 0.03,
      minPiece: payload?.options?.minPiece !== undefined ? Number(payload.options.minPiece) : 0.3,
    };
    const baseSegs = Array.isArray(clip.segments) && clip.segments.length
      ? clip.segments.map((s) => ({ start: Number(s.start), end: Number(s.end) }))
      : [{ start: Number(clip.start) || 0, end: Number(clip.end) || 0 }];
    const rangeStart = Math.min(...baseSegs.map((s) => s.start));
    const rangeEnd = Math.max(...baseSegs.map((s) => s.end));

    const activeCuts = (Array.isArray(payload?.items) ? payload.items : [])
      .filter((i) => i && i.enabled !== false && Number(i.end) > Number(i.start))
      .map((i) => ({ start: Number(i.start), end: Number(i.end), enabled: true }));
    const kept = cleanup.computeKeptSegments({ start: rangeStart, end: rangeEnd }, activeCuts, baseSegs, { ...opts, minPiece: 0.3 });
    if (!kept.segments.length || kept.keptDuration < 0.5) {
      return { ok: false, message: "Bu kesimler uygulanırsa klipten geriye anlamlı bir parça kalmıyor. Bazı kesimleri kapatın." };
    }

    let finalSegs = kept.segments.map((s) => ({ ...s }));
    let preserveOrder = false;
    let boost = null;
    if (payload?.moveHook) {
      const rawHook = payload.hookStart;
      const hookStart = rawHook !== undefined && rawHook !== null && rawHook !== "" && Number.isFinite(Number(rawHook)) ? Number(rawHook) : null;
      const kw = cleanup.keptSourceWords(clip.words || [], kept.segments);
      boost = cleanup.applyHookBoost({ segments: kept.segments, words: kw, hookStart, hookSeconds: Number(payload.hookSeconds) || 2.5, minPiece: opts.minPiece });
      finalSegs = boost.segments;
      preserveOrder = Boolean(boost.moved);
    }

    if (kept.removedDuration < 0.05 && !preserveOrder) {
      return { ok: false, message: "Uygulanacak açık kesim seçilmedi ve kanca zaten başta. Listeden en az bir kesim açın." };
    }

    const segStart = Math.min(...finalSegs.map((s) => s.start));
    const segEnd = Math.max(...finalSegs.map((s) => s.end));
    const sourceWords = cleanup.keptSourceWords(clip.words || [], finalSegs);
    const sourceSentences = cleanup.keptSourceSentences(clip.sentences || [], finalSegs);
    const send = (event) => { if (win && !win.isDestroyed()) win.webContents.send("pipeline:event", event); };

    const res = await rerenderClip({
      projectDir: dir,
      clipIndex: index,
      emit: send,
      edit: {
        segments: finalSegs,
        preserveOrder,
        start: segStart,
        end: segEnd,
        words: sourceWords,
        sentences: sourceSentences,
        preserveMeta: true,
        refreshRules: true,
      },
    });
    if (!res?.ok) return { ok: false, message: res?.message || "Kesim uygulanamadı." };

    const fresh = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const pos = fresh.clips.findIndex((c) => Number(c.index) === Number(index));
    if (pos >= 0) {
      fresh.clips[pos].cleanupMeta = {
        removedDuration: Math.round(kept.removedDuration * 100) / 100,
        cutCount: activeCuts.length,
        movedHook: Boolean(boost?.moved),
        at: new Date().toISOString(),
      };
      fresh.updatedAt = new Date().toISOString();
      atomicWriteJson(summaryPath, fresh);
    }
    const updatedClip = pos >= 0 ? mapProjectClip(dir, fresh.clips[pos]) : res.clip;
    const movedNote = boost?.moved ? " Kanca ilk 2,5 sn'ye taşındı." : (payload?.moveHook && boost?.alreadyAtFront ? " Kanca zaten baştaydı." : "");
    return {
      ok: true,
      removedDuration: kept.removedDuration,
      keptDuration: kept.keptDuration,
      cutCount: activeCuts.length,
      movedHook: Boolean(boost?.moved),
      segments: updatedClip?.segments || finalSegs,
      clip: updatedClip,
      message: `${activeCuts.length} kesim uygulandı (~${kept.removedDuration.toFixed(1)} sn kısaldı, yeni süre ${(Number(updatedClip?.duration) || kept.keptDuration).toFixed(1)} sn).${movedNote}`,
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

/* Her klip için "Ne yazmalıyım?" hazır kopya paketi ve platform varyantları. */
ipcMain.handle("project:captions", async (_e, dir) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!fs.existsSync(summaryPath)) return { ok: false, message: "Proje klasörü bulunamadı." };
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const rules = liveRulesFor(summary);
    const clips = Array.isArray(summary.clips) ? summary.clips : [];
    return {
      ok: true,
      rules,
      packages: clips.map((clip) => ({
        index: Number(clip.index),
        variants: buildCaptionVariants(clip, rules),
      })),
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

/* Toplu metin yenileme: videoları yeniden render etmeden kampanya kurallarına göre
   tüm kliplerin başlık/açıklama/hashtag/etiketini güncel ayarlarla üretir. */
ipcMain.handle("project:refreshMeta", async (_e, dir) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!fs.existsSync(summaryPath)) return { ok: false, message: "Proje klasörü bulunamadı." };
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    if (!Array.isArray(summary.clips) || !summary.clips.length) {
      return { ok: false, message: "Bu projede klip yok." };
    }
    const settings = readSettings();
    const rules = liveRulesFor(summary, settings);
    if (!rules.enabled) return { ok: false, message: "Kampanya modu kapalı; önce Ayarlar'dan aç." };
    for (const clip of summary.clips) applyCampaignRules(clip, rules);
    summary.settings = { ...(summary.settings || {}), ...settings };
    summary.updatedAt = new Date().toISOString();
    atomicWriteJson(summaryPath, summary);
    const okCount = summary.clips.filter((c) => c.campaignRuleCheck?.ok).length;
    return {
      ok: true,
      rules,
      clips: summary.clips.map((clip) => mapProjectClip(dir, clip)),
      okCount,
      message: `${summary.clips.length} klip güncel kampanya kurallarıyla yenilendi (${okCount}/${summary.clips.length} uygun).`,
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("clip:rerender", async (_e, dir, index, edit) => {
  try {
    if (!dir || !fs.existsSync(path.join(dir, "proje.json"))) {
      return { ok: false, message: "Proje klasörü bulunamadı." };
    }
    const send = (payload) => {
      if (win && !win.isDestroyed()) win.webContents.send("pipeline:event", payload);
    };
    return await rerenderClip({ projectDir: dir, clipIndex: index, edit: edit || {}, emit: send });
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("clip:delete", async (_e, dir, index) => {
  try {
    const summaryPath = path.join(dir, "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje bulunamadı." };
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const clips = Array.isArray(summary.clips) ? summary.clips : [];
    const i = clips.findIndex((c) => Number(c.index) === Number(index));
    if (i < 0) return { ok: false, message: "Klip bulunamadı." };
    const [removed] = clips.splice(i, 1);
    const clipsDir = path.join(dir, "klipler");
    for (const name of [removed.file, removed.file?.replace(/\.mp4$/i, ".jpg"), removed.srt]) {
      if (!name) continue;
      const fp = path.join(clipsDir, name);
      try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch {}
    }
    summary.clips = clips;
    summary.updatedAt = new Date().toISOString();
    atomicWriteJson(summaryPath, summary);
    const list = readLibrary();
    const lib = list.find((it) => it.dir === dir);
    if (lib) { lib.clipCount = clips.length; lib.status = "ready"; writeLibrary(list); }
    return { ok: true, index: Number(index), clipCount: clips.length };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("clip:manual", async (_e, dir, payload) => {
  try {
    if (!dir || !fs.existsSync(path.join(dir, "proje.json"))) return { ok: false, message: "Proje bulunamadı." };
    const send = (event) => { if (win && !win.isDestroyed()) win.webContents.send("pipeline:event", event); };
    return await rerenderClip({ projectDir: dir, clipIndex: -1, edit: payload || {}, emit: send, createNew: true });
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("scene:list", async (_e, dir) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje bulunamadı." };
    const summary = resolveDemoSource(JSON.parse(fs.readFileSync(summaryPath, "utf8")));
    return {
      ok: true,
      scenes: Array.isArray(summary.analysis?.scenes) ? summary.analysis.scenes : [],
      sourcePath: summary.source?.path || "",
      sourceDuration: Number(summary.source?.duration) || 0,
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("scene:thumbs", async (_e, dir, ids) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje bulunamadı." };
    const summary = resolveDemoSource(JSON.parse(fs.readFileSync(summaryPath, "utf8")));
    const scenes = Array.isArray(summary.analysis?.scenes) ? summary.analysis.scenes : [];
    const sourcePath = summary.source?.path || "";
    if (!sourcePath || !fs.existsSync(sourcePath)) return { ok: false, message: "Kaynak video bulunamadı." };
    const { FFMPEG } = require("./lib/media");
    const { spawn } = require("node:child_process");
    const clipsDir = path.join(dir, "klipler");
    fs.mkdirSync(clipsDir, { recursive: true });
    const thumbs = {};
    for (const id of Array.isArray(ids) ? ids : []) {
      const scene = scenes.find((item) => Number(item.index) === Number(id));
      if (!scene) continue;
      const file = path.join(clipsDir, `sahne-${Number(scene.index)}.jpg`);
      await new Promise((resolve) => {
        let child;
        try {
          child = spawn(FFMPEG, [
            "-ss", Number(scene.start).toFixed(2),
            "-i", sourcePath,
            "-frames:v", "1",
            "-vf", "scale=360:-2",
            "-q:v", "4",
            "-y", file,
          ], { windowsHide: true });
          child.on("error", resolve);
          child.on("close", resolve);
        } catch {
          resolve();
        }
      });
      thumbs[Number(scene.index)] = fs.existsSync(file) ? file : null;
    }
    return { ok: true, thumbs };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("scene:render", async (_e, dir, sceneIds, options) => {
  try {
    if (!dir || !fs.existsSync(path.join(dir, "proje.json"))) return { ok: false, message: "Proje bulunamadı." };
    const send = (event) => { if (win && !win.isDestroyed()) win.webContents.send("pipeline:event", event); };
    return await renderSceneClip({
      projectDir: dir,
      sceneIds: Array.isArray(sceneIds) ? sceneIds : [],
      options: options || {},
      emit: send,
    });
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("project:bulkReplace", async (_e, dir, find, replace) => {
  try {
    const summaryPath = path.join(dir, "proje.json");
    if (!dir || !fs.existsSync(summaryPath)) return { ok: false, message: "Proje bulunamadı." };
    const needle = String(find || "").trim();
    if (!needle) return { ok: false, message: "Aranacak kelime boş olamaz." };
    const replacement = String(replace ?? "");
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const clips = Array.isArray(summary.clips) ? summary.clips : [];
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "gi");
    let changed = 0;
    let replacements = 0;

    const fix = (value) => {
      if (typeof value !== "string") return value;
      const matches = value.match(re) || [];
      if (!matches.length) return value;
      replacements += matches.length;
      changed += 1;
      re.lastIndex = 0;
      return value.replace(re, replacement);
    };

    for (const clip of clips) {
      if (Array.isArray(clip.words)) {
        clip.words = clip.words.map((word) => ({ ...word, word: fix(String(word.word || word.text || "")) }));
      }
      if (Array.isArray(clip.sentences)) {
        clip.sentences = clip.sentences.map((sentence) => ({ ...sentence, text: fix(String(sentence.text || "")) }));
      }
      clip.title = fix(String(clip.title || ""));
      clip.description = fix(String(clip.description || ""));
      if (Array.isArray(clip.altTitles)) clip.altTitles = clip.altTitles.map(fix);
      if (Array.isArray(clip.reasons)) clip.reasons = clip.reasons.map(fix);
      if (Array.isArray(clip.hashtags)) clip.hashtags = clip.hashtags.map(fix);
      if (Array.isArray(clip.tags)) clip.tags = clip.tags.map(fix);

      if (clip.srt) {
        const srtPath = path.join(dir, "klipler", clip.srt);
        if (fs.existsSync(srtPath)) {
          fs.writeFileSync(srtPath, buildSrt(clip, Number(clip.captionTiming) || 0, Number(clip.speed) || 1), "utf8");
        }
      }
    }

    if (summary.campaign?.enabled) {
      const rules = rulesFromSettings({ ...(summary.settings || {}), campaignEnabled: true }, {
        ...(summary.campaignInfo || {}),
        ...summary.campaign,
      });
      for (const clip of summary.clips) clip.campaignRuleCheck = checkClipRules(clip, rules);
    }
    summary.clips = clips;
    summary.updatedAt = new Date().toISOString();
    atomicWriteJson(summaryPath, summary);
    return { ok: true, changed, replacements, total: clips.length, clips };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("clipboard:read", () => clipboard.readText());

ipcMain.handle("clipboard:write", (_e, text) => {
  clipboard.writeText(String(text || ""));
  return true;
});

ipcMain.handle("shell:reveal", (_e, file) => {
  if (!file || !fs.existsSync(file)) return;
  if (fs.statSync(file).isDirectory()) shell.openPath(file);
  else shell.showItemInFolder(file);
});

ipcMain.handle("shell:open", (_e, file) => {
  if (file && fs.existsSync(file)) shell.openPath(file);
});

ipcMain.handle("shell:open-link", async (_e, url) => {
  try {
    const u = new URL(String(url || ""));
    if (!/^https?:$/.test(u.protocol)) return { ok: false };
    await shell.openExternal(u.toString());
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

function startRun(payload, origin = "manual") {
  if (lastRun && lastRun.running) {
    return { ok: false, message: "Zaten çalışan bir iş var. Önce durdurun." };
  }
  const currentSettings = readSettings();
  const runSettings = { ...currentSettings, ...downloadAuthFromSettings(currentSettings) };
  const emit = (event) => {
    if (event.type === "done") {
      addToLibrary({
        id: `p-${Date.now()}`,
        dir: event.projectDir,
        title: event.sourceName || path.basename(event.projectDir),
        sourceUrl: event.sourceUrl || null,
        clipCount: (event.clips || []).length,
        thumb: event.thumb || null,
        duration: event.duration || 0,
        date: new Date().toISOString(),
        status: "ready",
        origin,
        campaign: event.campaignInfo || null,
      });
    }
    if (win && !win.isDestroyed()) {
      win.webContents.send("pipeline:event", { ...event, origin });
    }
  };
  let runRef = null;
  runRef = startPipeline({
    payload: payload || {},
    settings: runSettings,
    emit,
    onFinish: () => {
      /* Yalnız bu işe ait bayrağı temizle; hızlı yeniden denemede yeni işi etkilemesin. */
      if (runRef) runRef.running = false;
      if (lastRun && lastRun === runRef) lastRun.running = false;
    },
  });
  lastRun = runRef;
  return { ok: true };
}

ipcMain.handle("pipeline:start", async (_e, payload) => startRun(payload || {}, "manual"));

ipcMain.handle("pipeline:cancel", () => {
  cancelPipeline();
  return { ok: true };
});

/* ------------------------------------------------------------- canlı izleme */

ipcMain.handle("watch:list", () => watcher.read());

ipcMain.handle("watch:add", async (_e, input) => {
  const url = String(input?.url || "").trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, message: "Geçerli bir kanal bağlantısı gir." };
  if (!ytdlp.isInstalled()) return { ok: false, message: "Önce Ayarlar'dan yt-dlp'yi kur." };

  const settings = readSettings();
  const list = watcher.read();
  const existing = list.find((item) => watcher.keyOf(item.url) === watcher.keyOf(url));
  if (existing) return { ok: false, message: "Bu kanal zaten izleme listesinde." };

  /* Yayın şu an kapalı olsa bile kanal izleme listesine eklenebilir. */
  let info = null;
  let probeError = "";
  try {
    info = await ytdlp.probe(url, downloadAuthFromSettings(settings));
  } catch (error) {
    probeError = String(error.message || error).split(/\r?\n/)[0].slice(0, 200);
  }

  let host = url;
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* zaten doğrulandı */ }
  const intervalSec = Math.max(30, Number(input.intervalSec || settings.watchInterval || 300));
  const item = {
    id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    url: info?.url || url,
    title: info?.uploader || info?.title || host,
    platform: info?.platform || ytdlp.platformFromUrl(url),
    intervalSec,
    seconds: Math.max(30, Math.min(900, Number(input.seconds || settings.liveSeconds || 180))),
    cooldownMinutes: Math.max(1, Number(input.cooldownMinutes || 10)),
    enabled: input.enabled !== false,
    status: info?.isLive ? "live" : "offline",
    live: Boolean(info?.isLive),
    lastCheck: new Date().toISOString(),
    nextCheck: new Date(Date.now() + intervalSec * 1000).toISOString(),
    lastLiveAt: null,
    error: probeError,
    createdAt: new Date().toISOString(),
  };
  return { ok: true, list: watcher.add([item, ...list]), item };
});

ipcMain.handle("watch:update", (_e, id, patch) => ({ ok: true, list: watcher.patch(id, patch || {}) ? watcher.read() : watcher.read() }));

ipcMain.handle("watch:remove", (_e, id) => ({ ok: true, list: watcher.write(watcher.read().filter((item) => item.id !== id)) }));

ipcMain.handle("watch:check", async (_e, id) => {
  const item = watcher.read().find((w) => w.id === id);
  if (!item) return { ok: false, message: "İzleme kaydı bulunamadı." };
  const result = await watcher.checkOne(item, "check");
  return { ok: true, result, list: watcher.read() };
});

ipcMain.handle("watch:grab", (_e, id) => {
  const item = watcher.read().find((w) => w.id === id);
  if (!item) return { ok: false, message: "İzleme kaydı bulunamadı." };
  const result = startRun({
    url: item.url,
    live: true,
    title: item.title,
    platform: item.platform,
    liveSeconds: item.seconds,
  }, "watch");
  if (result?.ok) watcher.patch(id, { lastLiveAt: new Date().toISOString() });
  return result;
});

ipcMain.handle("update:check", async (_e, repoInput) => {
  const repo = String(repoInput || readSettings().updateRepo || process.env.KESIT_UPDATE_REPO || "").trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return { ok: false, message: "GitHub repo adresi eksik. Ayarlar > Güncelleme alanına kullanıcı/repo gir." };
  }
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { "User-Agent": "Kesit-Updater", Accept: "application/vnd.github+json" },
    });
    if (!response.ok) throw new Error(`GitHub yanıtı: ${response.status}`);
    const data = await response.json();
    const asset = (data.assets || []).find((item) => /\.exe$/i.test(item.name)) || null;
    const current = String(app.getVersion() || "").replace(/^v/i, "");
    const latest = String(data.tag_name || "").replace(/^v/i, "");
    const newer = latest && current && latest.localeCompare(current, undefined, { numeric: true }) > 0;
    return {
      ok: true,
      current,
      latest,
      updateAvailable: Boolean(newer),
      publishedAt: data.published_at || null,
      notes: String(data.body || "").slice(0, 1200),
      page: data.html_url || `https://github.com/${repo}/releases`,
      asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size } : null,
    };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("update:open", async (_e, url) => {
  try {
    if (!/^https:\/\//i.test(String(url || ""))) return { ok: false, message: "Geçersiz bağlantı." };
    await shell.openExternal(url);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

const SUPPORT_URLS = new Set([
  "https://t.me/josef_1510",
  "https://www.instagram.com/josef_1510",
  "https://instagram.com/josef_1510",
]);

ipcMain.handle("support:open", async (_e, url) => {
  try {
    if (!SUPPORT_URLS.has(String(url || ""))) return { ok: false, message: "Geçersiz bağlantı." };
    await shell.openExternal(url);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

/* ------------------------------------------------------- kampanya keşfi */

const userDataDir = () => app.getPath("userData");

const CHANGE_KIND_LABELS = {
  rule: "kural değişti",
  budget: "bütçe değişti",
  rate: "oran değişti",
  payout: "ödeme koşulu değişti",
  closed: "kampanya kapandı",
  duration: "süre şartı değişti",
  hashtag: "hashtag şartı değişti",
};

function changeSummaryText(ch) {
  const kinds = Array.isArray(ch?.changeKinds) ? ch.changeKinds : [];
  const labels = kinds.map((k) => CHANGE_KIND_LABELS[k] || k).filter(Boolean);
  if (labels.length) return labels.slice(0, 3).join(", ");
  const keys = Array.isArray(ch?.keys) ? ch.keys : [];
  return keys.length ? keys.slice(0, 3).join(", ") : "Kampanya bilgisi güncellendi";
}

/* Yalnızca kullanıcı tıklamasıyla çalışan tarama/kontrol akışlarından çağrılır.
   Zamanlayıcı/timer içermez: yerel Electron Notification + arayüz toast olayı. */
function notifyCampaignChanges(changes) {
  const list = (Array.isArray(changes) ? changes : []).filter(Boolean);
  if (!list.length) return 0;
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) {
      try { w.webContents.send("campaigns:event", { type: "changes", changes: list.slice(0, 20), count: list.length, at: new Date().toISOString() }); } catch {}
    }
  }
  const settings = readSettings();
  let shown = 0;
  if (settings.notifyOnCampaignChange !== false) {
    try {
      if (Notification && typeof Notification.isSupported === "function" && Notification.isSupported()) {
        for (const ch of list.slice(0, 3)) {
          const n = new Notification({
            title: ch.changeKinds?.includes("closed") ? "Kesit — kampanya kapandı" : "Kesit — kampanya değişikliği",
            body: `${String(ch.title || "Kampanya").slice(0, 70)}: ${changeSummaryText(ch)}`,
            silent: false,
          });
          n.show();
          shown += 1;
        }
        if (list.length > 3) {
          const extra = new Notification({ title: "Kesit — kampanya değişiklikleri", body: `+${list.length - 3} kampanyada daha değişiklik var. Ayrıntılar Değişim Merkezi'nde.` });
          extra.show();
          shown += 1;
        }
      }
    } catch { /* sistem bildirimi desteklenmiyorsa UI toast yeterli */ }
  }
  return shown;
}

function enrichOneCampaign(c, store, subStore, watchSet) {
  const id = String(c?.id || "");
  const watched = watchSet.has(id);
  return {
    ...c,
    watched,
    burnEstimate: campaigns.computeBurnRate(store.history?.[id], c),
    userScore: tracker.scoreUserCampaign(subStore, c),
  };
}

function enrichCampaignPayload(payload, extraCampaigns = null) {
  const store = campaigns.readStore(userDataDir());
  const subStore = submissions.read(userDataDir());
  const watchedIds = Array.isArray(store.watched) ? store.watched.map(String) : [];
  const watchSet = new Set(watchedIds);
  const enrich = (c) => enrichOneCampaign(c, store, subStore, watchSet);
  const out = {
    ...payload,
    watched: watchedIds,
    watchedIds,
    watchedCount: watchedIds.length,
  };
  if (Array.isArray(payload?.campaigns)) out.campaigns = payload.campaigns.map(enrich);
  if (Array.isArray(extraCampaigns)) out.campaigns = extraCampaigns.map(enrich);
  if (payload?.campaign && typeof payload.campaign === "object") out.campaign = enrich(payload.campaign);
  return out;
}

function notifyFromRefreshResult(res) {
  try {
    if (!res?.ok) return;
    const feed = campaigns.changeFeed(userDataDir());
    const changedSet = new Set([...(res.changedIds || []), ...(res.removedIds || [])].map(String));
    const items = (feed.items || []).filter((e) => changedSet.has(String(e.id)) && e.kind !== "new").slice(0, 12);
    notifyCampaignChanges(items);
  } catch { /* bildirim hatası taramayı etkilemez */ }
}

ipcMain.handle("campaigns:load", async () => {
  const store = campaigns.readStore(userDataDir());
  const list = campaigns.filterAndSort(store.campaigns, {}, store.source, {
    history: store.history,
    watchedIds: store.watched,
    submissions: submissions.read(userDataDir()),
  });
  return enrichCampaignPayload({
    ok: true,
    updatedAt: store.updatedAt,
    campaigns: list,
    source: store.source || {},
    changeLog: (store.changeLog || []).slice(0, 200),
    historyDays: Object.keys(store.history || {}).length ? Object.values(store.history).reduce((m, l) => Math.max(m, l.length), 0) : 0,
  });
});

ipcMain.handle("campaigns:refresh", async (_e, options) => {
  /* Filtreler renderer tarafında uygulanır; tüm kayıtlar döndürülür ki filtre sıfırlanınca liste kaybolmasın. */
  const res = await campaigns.refresh(userDataDir(), {
    pages: Number(options?.pages) || 4,
    mode: String(options?.mode || "clipping"),
  });
  notifyFromRefreshResult(res);
  return enrichCampaignPayload(res);
});

ipcMain.handle("campaigns:watch", async (_e, id, value) => {
  const res = campaigns.setWatched(userDataDir(), id, value);
  const enriched = enrichCampaignPayload(res);
  const singleId = Array.isArray(id) ? "" : String(id || "");
  const card = singleId && Array.isArray(enriched.campaigns)
    ? enriched.campaigns.find((c) => String(c.id) === singleId) || null
    : null;
  return {
    ...enriched,
    isWatched: card ? Boolean(card.watched) : (typeof res.watched === "boolean" ? res.watched : undefined),
    campaign: card,
  };
});

ipcMain.handle("campaigns:checkWatched", async () => {
  try {
    const res = await campaigns.checkWatchedDetails(userDataDir(), { delayMs: 250 });
    notifyCampaignChanges(res.changes);
    const store = campaigns.readStore(userDataDir());
    const list = campaigns.filterAndSort(store.campaigns, {}, store.source, {
      history: store.history,
      watchedIds: store.watched,
      submissions: submissions.read(userDataDir()),
    });
    return enrichCampaignPayload({
      ...res,
      ok: true,
      updatedAt: store.updatedAt,
      changeLog: (store.changeLog || []).slice(0, 200),
      message: !res.requested
        ? "İzleme listesi boş. Kartlardan \"İzle\" ile kampanya ekleyebilirsin."
        : `${res.checked}/${res.requested} izlenen kampanya kontrol edildi: ${res.changedCount} değişiklik, ${res.failures.length} okunamayan.`,
    }, list);
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("campaigns:changes", async () => campaigns.changeFeed(userDataDir()));

ipcMain.handle("campaigns:detail", async (_e, id) => {
  const result = await campaigns.fetchCampaignDetail(id);
  if (!result.ok) return result;
  const campaign = campaigns.mergeDetail(userDataDir(), result.detail.id, result.detail);
  return enrichCampaignPayload({ ok: true, detail: result.detail, campaign });
});

ipcMain.handle("campaigns:import", async (_e, text) => campaigns.importInput(userDataDir(), text));

ipcMain.handle("campaigns:ad-link", async (_e, text) => adLinks.importAdLinks(userDataDir(), text));

ipcMain.handle("campaigns:favorite", async (_e, id, value) => {
  const store = campaigns.readStore(userDataDir());
  const found = store.campaigns.find((c) => c.id === id);
  if (!found) return { ok: false, message: "Kampanya bulunamadı." };
  found.favorite = Boolean(value);
  campaigns.writeStore(userDataDir(), store);
  return { ok: true, id: found.id, favorite: found.favorite };
});

ipcMain.handle("submissions:list", async () => submissions.read(userDataDir()));
ipcMain.handle("submissions:add", async (_e, payload) => submissions.add(userDataDir(), payload || {}));
ipcMain.handle("submissions:update", async (_e, id, patch) => submissions.update(userDataDir(), id, patch || {}));
ipcMain.handle("submissions:remove", async (_e, id) => submissions.remove(userDataDir(), id));
ipcMain.handle("submissions:csv", async () => dataStore.exportCsv(userDataDir()));
ipcMain.handle("submissions:board", async () => submissions.board(userDataDir()));
ipcMain.handle("submissions:upsert", async (_e, payload) => submissions.upsertCard(userDataDir(), payload || {}));
ipcMain.handle("submissions:importCsv", async (_e, text) => submissions.importCsv(userDataDir(), String(text || "")));

ipcMain.handle("data:stats", async () => ({ ...dataStore.stats(userDataDir()), security: accountsStore.securityStatus() }));
ipcMain.handle("data:backup", async () => dataStore.backup(userDataDir()));
ipcMain.handle("data:restore", async (_e, file) => dataStore.restore(userDataDir(), file));
ipcMain.handle("data:open-folder", async () => shell.openPath(userDataDir()));
ipcMain.handle("data:supportPackage", async (_e, opts) => {
  try {
    const r = await dataStore.supportPackage(userDataDir(), {
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron || "",
      ...(opts || {}),
      settingsData: readSettings(),
    });
    if (r?.ok && r.file && !opts?.noReveal) {
      try { shell.showItemInFolder(r.file); } catch {}
    }
    return r;
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("campaigns:clear", async () => campaigns.clear(userDataDir()));

ipcMain.handle("campaigns:reread", async (_e, id) => {
  try {
    const store = campaigns.readStore(userDataDir());
    const prev = store.campaigns.find((c) => c.id === id);
    if (!prev) return { ok: false, message: "Kampanya bulunamadı." };
    const target = prev.url && /^https?:\/\//i.test(prev.url) && prev.sourceType === "ad-link"
      ? prev.url
      : (!prev.sourceType || prev.sourceType === "discover") && id
        ? `https://contentrewards.com/c/campaigns/${id}` : "";
    if (!target) return { ok: false, message: "Bu kayıt için yeniden okunabilir herkese açık bağlantı yok." };
    const res = await adLinks.importAdLinks(userDataDir(), target);
    if (!res.ok) return res;
    const fresh = campaigns.readStore(userDataDir());
    const next = fresh.campaigns.find((c) => c.id === id) || fresh.campaigns.find((c) => c.id === res.campaigns?.[0]?.id);
    if (!next) return { ok: false, message: "Kurallar yeniden okunamadı." };
    next.favorite = Boolean(prev.favorite);
    next.watched = Boolean(prev.watched || (fresh.watched || []).map(String).includes(String(next.id)));
    if (prev.sourceType === "discover") {
      next.sourceType = prev.sourceType;
      next.sourceProvider = prev.sourceProvider || "contentrewards";
    }
    fresh.watched = Array.isArray(store.watched) ? store.watched : (fresh.watched || []);
    campaigns.writeStore(userDataDir(), fresh);

    const diff = campaigns.buildRuleDiff(prev, next);
    const key = (c) => ({
      hashtags: (c.hashtags || []).join(" "),
      keywords: (c.keywords || []).join(", "),
      duration: c.duration ? `${c.duration.min}-${c.duration.max}` : "",
      description: String(c.description || "").slice(0, 180),
    });
    const before = key(prev);
    const after = key(next);
    const changes = diff.fields.map((f) => f.label);
    if (diff.changed) {
      const nowIso = new Date().toISOString();
      const logEntry = {
        at: nowIso,
        kind: diff.changeKinds.includes("closed") ? "gone" : "changed",
        id: next.id,
        title: next.title || prev.title || "Kampanya",
        keys: changes,
        changeKinds: diff.changeKinds,
        beforeText: diff.beforeText.slice(0, 4000),
        afterText: diff.afterText.slice(0, 4000),
        rows: diff.rows.slice(0, 80),
      };
      campaigns.addChangeLogEntries(userDataDir(), [logEntry]);
      notifyCampaignChanges([{ id: next.id, title: logEntry.title, ...logEntry }]);
    }
    return enrichCampaignPayload({
      ok: true,
      campaign: next,
      changes,
      changeKinds: diff.changeKinds,
      before,
      after,
      diff,
      message: changes.length ? `Kurallar güncellendi: ${changes.slice(0, 4).join(", ")}${changes.length > 4 ? ` (+${changes.length - 4})` : ""}` : "Kurallarda değişiklik yok.",
    });
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("campaigns:start", async (_e, payload) => {
  const url = String(payload?.url || "").trim();
  const sourcePath = String(payload?.sourcePath || "").trim();
  if (!url && !sourcePath) return { ok: false, message: "Geçerli bir kaynak bağlantısı veya yerel video seç." };
  if (url && !/^https?:\/\//i.test(url)) return { ok: false, message: "Geçerli bir kaynak bağlantısı gir." };
  if (sourcePath && !fs.existsSync(sourcePath)) return { ok: false, message: "Seçilen yerel video bulunamadı." };
  return startRun({
    ...payload,
    campaignInfo: payload?.campaignInfo || null,
    ...(url ? { url } : { url: undefined }),
    ...(sourcePath ? { sourcePath } : {}),
    title: payload?.title || (sourcePath ? path.basename(sourcePath) : ""),
  }, "campaign");
});

const modelInstallRunning = new Set();

ipcMain.handle("model:install", async (_e, model) => {
  const { spawn } = require("node:child_process");
  const { resolvePython } = require("./lib/python");
  const name = String(model || "").trim().toLowerCase();
  if (!["medium", "large-v3-turbo", "large-v3", "small"].includes(name)) {
    return { ok: false, message: "Geçersiz model." };
  }
  const res = app.isPackaged
    ? process.resourcesPath || path.join(path.dirname(app.getPath("exe")), "resources")
    : path.join(__dirname, "..");
  /* Kalıcı konum: portable EXE'nin geçici resourcesPath'i kapanınca silinir, buraya kurulmaz. */
  const modelsDir = path.join(app.getPath("userData"), "models");
  const pythonDir = app.isPackaged ? path.join(res, "python") : path.join(__dirname, "..", "python");
  const script = path.join(pythonDir, "download_model.py");
  const send = (event) => {
    if (win && !win.isDestroyed()) win.webContents.send("tool:event", { scope: "model", model: name, ...event });
  };
  if (modelInstallRunning.has(name)) {
    return { ok: false, message: `${name} modeli zaten indiriliyor.` };
  }
  modelInstallRunning.add(name);
  fs.mkdirSync(modelsDir, { recursive: true });
  return new Promise((resolve) => {
    let child;
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      modelInstallRunning.delete(name);
      resolve(result);
    };
    try {
      child = spawn(resolvePython(), ["-u", script, "--model", name, "--out", modelsDir], {
        windowsHide: true,
        env: {
          ...process.env,
          PYTHONIOENCODING: "utf-8",
          PYTHONUTF8: "1",
          KESIT_USER_MODELS_DIR: modelsDir,
          KESIT_MODELS_DIR: path.join(res, "models"),
        },
      });
    } catch (error) {
      const message = error.message || String(error);
      send({ type: "error", message });
      finish({ ok: false, message });
      return;
    }
    let buffer = "";
    let lastMessage = "";
    let errorSent = false;
    child.stdout?.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        const text = line.trim();
        if (!text) continue;
        let payload;
        try { payload = JSON.parse(text); } catch { payload = { type: "status", message: text }; }
        if (payload.message) lastMessage = String(payload.message);
        if (payload.type === "error") {
          errorSent = true;
          send({ type: "error", message: lastMessage });
        } else if (payload.type === "status" || payload.type === "progress") {
          send({ type: "status", percent: payload.percent, message: payload.message });
        }
      }
    });
    child.stderr?.on("data", (chunk) => {
      const msg = chunk.toString("utf8").trim().slice(0, 200);
      if (msg) { lastMessage = msg; send({ type: "status", message: msg }); }
    });
    timer = setTimeout(() => {
      const message = `${name} modeli indirmesi 45 dakika içinde tamamlanamadı; işlem durduruldu.`;
      try {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
        killer.on("error", () => { try { child.kill("SIGKILL"); } catch {} });
      } catch { try { child.kill("SIGKILL"); } catch {} }
      if (!errorSent) send({ type: "error", message });
      finish({ ok: false, message });
    }, 45 * 60 * 1000);
    child.on("error", (error) => {
      const message = error.message || String(error);
      if (!errorSent) { errorSent = true; send({ type: "error", message }); }
      finish({ ok: false, message });
    });
    child.on("close", (code) => {
      if (settled) return;
      if (code === 0) {
        send({ type: "done", message: lastMessage || `${name} modeli hazır.` });
        finish({ ok: true, model: name, message: lastMessage || `${name} modeli hazır.` });
      } else {
        const message = lastMessage || `${name} modeli indirilemedi (kod ${code}).`;
        if (!errorSent) send({ type: "error", message });
        finish({ ok: false, message });
      }
    });
  });
});

ipcMain.handle("env:check", async () => {
  const { spawn } = require("node:child_process");
  const media = require("./lib/media");
  const { resolvePython } = require("./lib/python");
  const python = resolvePython();

  const runOnce = (cmd, args) =>
    new Promise((resolve) => {
      let out = "";
      let err = "";
      let child;
      try {
        child = spawn(cmd, args, { windowsHide: true });
      } catch (error) {
        resolve({ ok: false, error: String(error.message || error) });
        return;
      }
      child.stdout?.on("data", (d) => (out += d.toString()));
      child.stderr?.on("data", (d) => (err += d.toString()));
      child.on("error", (error) => resolve({ ok: false, error: String(error.message || error) }));
      child.on("close", (code) => resolve({ ok: code === 0, out: out.trim(), err: err.trim(), code }));
    });

  const pyFf = await runOnce(python, ["-c", "import faster_whisper; print('faster-whisper ok')"]);
  const pyCv = await runOnce(python, ["-c", "import cv2; print('opencv ok')"]);
  const ff = await runOnce(media.FFMPEG, ["-version"]);

  const res = app.isPackaged
    ? process.resourcesPath || path.join(path.dirname(app.getPath("exe")), "resources")
    : path.join(__dirname, "..");
  const userModelsDir = path.join(app.getPath("userData"), "models");
  const hasModelBin = (dir) => {
    try { return fs.existsSync(dir) && fs.statSync(dir).size > 1024 * 1024; } catch { return false; }
  };
  const hfCacheHasModel = (repos) => {
    const cacheRoots = [
      process.env.HF_HUB_CACHE,
      process.env.HUGGINGFACE_HUB_CACHE,
      path.join(app.getPath("home"), ".cache", "huggingface", "hub"),
    ].filter(Boolean);
    for (const root of cacheRoots) {
      for (const repo of repos) {
        const snaps = path.join(root, `models--${repo.replace(/\//g, "--")}`, "snapshots");
        try {
          for (const entry of fs.readdirSync(snaps)) {
            if (hasModelBin(path.join(snaps, entry, "model.bin"))) return true;
          }
        } catch { /* yok */ }
      }
    }
    return false;
  };
  const modelAvailability = {};
  for (const name of ["small", "medium", "large-v3-turbo", "large-v3"]) {
    const repos = name === "large-v3-turbo"
      ? ["mobiuslabsgmbh/faster-whisper-large-v3-turbo", "deepdml/faster-whisper-large-v3-turbo-ct2"]
      : [`Systran/faster-whisper-${name}`];
    modelAvailability[name] = [
      path.join(userModelsDir, `whisper-${name}`, "model.bin"),
      path.join(userModelsDir, name, "model.bin"),
      path.join(res, "models", `whisper-${name}`, "model.bin"),
      path.join(res, "models", name, "model.bin"),
    ].some(hasModelBin) || hfCacheHasModel(repos);
  }
  const modelOk = Object.values(modelAvailability).some(Boolean);
  const pythonOk = pyFf.ok && pyCv.ok;

  const missing = [
    pyFf.ok ? "" : "faster-whisper eksik",
    pyCv.ok ? "" : "OpenCV eksik",
    modelOk ? "" : "Whisper modeli eksik",
  ].filter(Boolean);

  return {
    python: {
      ok: pythonOk && modelOk,
      command: python,
      detail: pythonOk && modelOk
        ? "faster-whisper + OpenCV + yerel model hazır"
        : (missing.length ? missing.join(" · ") : (pyFf.err || pyFf.error || pyCv.err || pyCv.error || "bulunamadı").slice(0, 300)),
    },
    ffmpeg: { ok: ff.ok, detail: ff.ok ? (ff.out.split("\n")[0] || "hazır") : (ff.err || ff.error || "bulunamadı").slice(0, 300) },
    models: modelAvailability,
    modelsDir: userModelsDir,
  };

});

/* ----------------------------------------------------------------- life */

Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  registerMediaProtocol();
  createWindow();
  watcher.start({
    getSettings: () => ({ ...readSettings(), ...downloadAuthFromSettings() }),
    emit: (event) => {
      if (win && !win.isDestroyed()) win.webContents.send("watch:event", event);
    },
    onLive: (item, info, manual) => startRun({
      url: item.url || info.webpage_url,
      live: true,
      title: item.title || info.title,
      platform: item.platform || info.platform,
      liveSeconds: item.seconds || readSettings().liveSeconds,
    }, "watch"),
  });
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  try {
    cancelPipeline();
  } catch {
    /* yoksay */
  }
  try {
    downloaderInstance?.shutdown();
  } catch {
    /* yoksay */
  }
});
