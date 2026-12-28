"use strict";

const { app, BrowserWindow, Menu, ipcMain, dialog, shell, protocol, clipboard } = require("electron");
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
const { rulesFromSettings, applyCampaignRules, checkClipRules, buildCaptionPackage, buildCaptionVariants } = require("./lib/campaign-rules");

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
  fs.writeFileSync(libraryFile(), JSON.stringify(list.slice(0, 120), null, 2), "utf8");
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

function writeSettings(next) {
  /* Arayüz daima tam ayar setini gönderir; bilinmeyen/eski anahtarlar dosyada kalmaz. */
  const merged = { ...DEFAULT_SETTINGS, ...next };
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(merged, null, 2), "utf8");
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
    const info = await yt.probe(url, { cookiesFromBrowser: readSettings().cookiesFromBrowser });
    return { ok: true, info };
  } catch (error) {
    return { ok: false, message: error.message };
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
        fs.writeFileSync(targetJson, JSON.stringify(target, null, 2), "utf8");
      }
    }
    return { ok: true, dir };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
});

ipcMain.handle("project:load", async (_e, dir) => {
  try {
    let summary = JSON.parse(fs.readFileSync(path.join(dir, "proje.json"), "utf8"));
    // Demo proje: kaynak yolu göreli/yer tutucu ise paket içi örnek videoya yönlendir.
    summary = resolveDemoSource(summary);
    const clipsDir = path.join(dir, "klipler");
    const clips = (summary.clips || []).map((clip) => {
      const output = path.join(clipsDir, clip.file);
      const thumb = path.join(clipsDir, clip.file.replace(/\.mp4$/i, ".jpg"));
      return {
        index: clip.index,
        start: clip.start,
        end: clip.end,
        duration: clip.duration,
        score: clip.score,
        agentScores: clip.agentScores || {},
        wps: clip.wps || 0,
        title: clip.title,
        description: clip.description || "",
        hashtags: clip.hashtags || [],
        tags: clip.tags || [],
        campaignRuleCheck: clip.campaignRuleCheck || null,
        altTitles: clip.altTitles || [],
        reasons: clip.reasons || [],
        output,
        thumb: fs.existsSync(thumb) ? thumb : null,
        subtitle: clip.srt && fs.existsSync(path.join(clipsDir, clip.srt)) ? path.join(clipsDir, clip.srt) : null,
        words: Array.isArray(clip.words) ? clip.words : [],
        sentences: Array.isArray(clip.sentences) ? clip.sentences : [],
        captions: clip.captions !== false,
        captionTiming: Number(clip.captionTiming) || 0,
        coverTime: Number.isFinite(Number(clip.coverTime)) ? Number(clip.coverTime) : null,
        edited: Boolean(clip.edited),
        sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
      };
    });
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

/* Kampanya kuralı ihlallerini tek tıkla düzelt: eksik başlık/açıklama/hashtag/etiket
   yeniden üretilir; süre aralığı dışındaki klipler gerekiyorsa kural aralığına kırpılır. */
ipcMain.handle("project:fixRules", async (_e, dir, index = null) => {
  try {
    const summaryPath = path.join(dir || "", "proje.json");
    if (!fs.existsSync(summaryPath)) return { ok: false, message: "Proje klasörü bulunamadı." };
    let summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    if (!Array.isArray(summary.clips) || !summary.clips.length) {
      return { ok: false, message: "Bu projede klip yok." };
    }
    const rules = rulesFromSettings({ ...(summary.settings || {}), campaignEnabled: true }, {
      ...(summary.campaignInfo || {}),
      ...(summary.campaign || {}),
    });
    if (!rules.enabled) return { ok: false, message: "Bu proje kampanya modunda değil." };

    const target = (index === null || index === undefined)
      ? summary.clips.filter((c) => !c.campaignRuleCheck?.ok || !checkClipRules(c, rules).ok)
      : summary.clips.filter((c) => Number(c.index) === Number(index));
    if (!target.length) return { ok: true, fixed: 0, clips: [], message: "Düzeltilecek kural ihlali yok." };

    const durationNotes = new Map();
    for (const clip of target) {
      const dur = Number(clip.duration ?? ((Number(clip.end) || 0) - (Number(clip.start) || 0)));
      if (rules.duration && (dur < rules.duration.min - 2 || dur > rules.duration.max + 2)) {
        const maxLen = Math.min(rules.duration.max - 0.5, (Number(summary.source?.duration) || Number(clip.end)) - Number(clip.start));
        const minLen = Math.max(5, rules.duration.min + 0.5);
        if (maxLen >= minLen) {
          const newDur = Math.max(minLen, Math.min(maxLen, dur));
          try {
            const res = await rerenderClip({
              projectDir: dir,
              clipIndex: clip.index,
              edit: { end: Number((Number(clip.start) + newDur).toFixed(2)) },
            });
            if (!res.ok) durationNotes.set(clip.index, `Süre kırpılamadı: ${res.message || "bilinmeyen hata"}`);
          } catch (error) {
            durationNotes.set(clip.index, `Süre kırpılamadı: ${error.message || String(error)}`);
          }
        } else {
          durationNotes.set(clip.index, "Kaynak süresi kural aralığına uymuyor.");
        }
      }
    }

    summary = JSON.parse(fs.readFileSync(summaryPath, "utf8"));
    const targetIndexes = new Set(target.map((c) => Number(c.index)));
    for (const clip of summary.clips) {
      if (!targetIndexes.has(Number(clip.index))) continue;
      applyCampaignRules(clip, rules);
      const extra = durationNotes.get(Number(clip.index));
      if (extra) {
        clip.campaignRuleCheck.notes = [...(clip.campaignRuleCheck.notes || []), extra];
        clip.campaignRuleCheck.ok = clip.campaignRuleCheck.notes.length === 0;
      }
    }
    summary.updatedAt = new Date().toISOString();
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf8");

    const clipsDir = path.join(dir, "klipler");
    const clips = summary.clips.map((clip) => {
      const output = path.join(clipsDir, clip.file);
      const thumb = path.join(clipsDir, clip.file.replace(/\.mp4$/i, ".jpg"));
      return {
        index: clip.index,
        start: clip.start,
        end: clip.end,
        duration: clip.duration,
        score: clip.score,
        agentScores: clip.agentScores || {},
        wps: clip.wps || 0,
        title: clip.title,
        description: clip.description || "",
        hashtags: clip.hashtags || [],
        tags: clip.tags || [],
        campaignRuleCheck: clip.campaignRuleCheck || null,
        altTitles: clip.altTitles || [],
        reasons: clip.reasons || [],
        output,
        thumb: fs.existsSync(thumb) ? thumb : null,
        subtitle: clip.srt && fs.existsSync(path.join(clipsDir, clip.srt)) ? path.join(clipsDir, clip.srt) : null,
        words: Array.isArray(clip.words) ? clip.words : [],
        sentences: Array.isArray(clip.sentences) ? clip.sentences : [],
        captions: clip.captions !== false,
        captionTiming: Number(clip.captionTiming) || 0,
        coverTime: Number.isFinite(Number(clip.coverTime)) ? Number(clip.coverTime) : null,
        edited: Boolean(clip.edited),
        sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
      };
    });
    const okCount = clips.filter((c) => c.campaignRuleCheck?.ok).length;
    return {
      ok: true,
      fixed: target.length,
      okCount,
      clips,
      message: `${target.length} klip için kurallar uygulandı (${okCount}/${clips.length} uygun).`,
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
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf8");
    const okCount = summary.clips.filter((c) => c.campaignRuleCheck?.ok).length;
    return {
      ok: true,
      rules,
      clips: summary.clips.map((clip) => {
        const clipsDir = path.join(dir, "klipler");
        const output = path.join(clipsDir, clip.file);
        const thumb = path.join(clipsDir, clip.file.replace(/\.mp4$/i, ".jpg"));
        return {
          ...clip,
          output,
          thumb: fs.existsSync(thumb) ? thumb : null,
          subtitle: clip.srt && fs.existsSync(path.join(clipsDir, clip.srt)) ? path.join(clipsDir, clip.srt) : null,
          sizeBytes: fs.existsSync(output) ? fs.statSync(output).size : 0,
        };
      }),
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
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf8");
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
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf8");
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
  lastRun = startPipeline({
    payload: payload || {},
    settings: readSettings(),
    emit,
    onFinish: () => {
      if (lastRun) lastRun.running = false;
    },
  });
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
    info = await ytdlp.probe(url, { cookiesFromBrowser: settings.cookiesFromBrowser });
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

ipcMain.handle("campaigns:load", async () => {
  const store = campaigns.readStore(userDataDir());
  return {
    ok: true,
    updatedAt: store.updatedAt,
    campaigns: campaigns.filterAndSort(store.campaigns, {}, store.source),
    source: store.source || {},
    changeLog: (store.changeLog || []).slice(0, 200),
    historyDays: Object.keys(store.history || {}).length ? Object.values(store.history).reduce((m, list) => Math.max(m, list.length), 0) : 0,
  };
});

ipcMain.handle("campaigns:refresh", async (_e, options) => {
  /* Filtreler renderer tarafında uygulanır; tüm kayıtlar döndürülür ki filtre sıfırlanınca liste kaybolmasın. */
  return campaigns.refresh(userDataDir(), {
    pages: Number(options?.pages) || 4,
    mode: String(options?.mode || "clipping"),
  });
});

ipcMain.handle("campaigns:changes", async () => campaigns.changeFeed(userDataDir()));

ipcMain.handle("campaigns:detail", async (_e, id) => {
  const result = await campaigns.fetchCampaignDetail(id);
  if (!result.ok) return result;
  const campaign = campaigns.mergeDetail(userDataDir(), result.detail.id, result.detail);
  return { ok: true, detail: result.detail, campaign };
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

ipcMain.handle("data:stats", async () => dataStore.stats(userDataDir()));
ipcMain.handle("data:backup", async () => dataStore.backup(userDataDir()));
ipcMain.handle("data:restore", async (_e, file) => dataStore.restore(userDataDir(), file));
ipcMain.handle("data:open-folder", async () => shell.openPath(userDataDir()));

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
    if (prev.sourceType === "discover") {
      next.sourceType = prev.sourceType;
      next.sourceProvider = prev.sourceProvider || "contentrewards";
    }
    campaigns.writeStore(userDataDir(), fresh);
    const key = (c) => ({
      hashtags: (c.hashtags || []).join(" "),
      keywords: (c.keywords || []).join(", "),
      duration: c.duration ? `${c.duration.min}-${c.duration.max}` : "",
      description: String(c.description || "").slice(0, 180),
    });
    const before = key(prev);
    const after = key(next);
    const changes = Object.keys(before).filter((k) => before[k] !== after[k]);
    if (changes.length) {
      campaigns.addChangeLogEntries(userDataDir(), [{
        at: new Date().toISOString(),
        kind: "changed",
        id: next.id,
        title: next.title || prev.title || "Kampanya",
        keys: changes,
      }]);
    }
    return {
      ok: true,
      campaign: next,
      changes,
      before,
      after,
      message: changes.length ? `Kurallar güncellendi: ${changes.join(", ")}` : "Kurallarda değişiklik yok.",
    };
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
  const modelsDir = path.join(res, "models");
  const pythonDir = app.isPackaged ? path.join(res, "python") : path.join(__dirname, "..", "python");
  const script = path.join(pythonDir, "download_model.py");
  const send = (event) => { if (win && !win.isDestroyed()) win.webContents.send("tool:event", event); };
  fs.mkdirSync(modelsDir, { recursive: true });
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(resolvePython(), ["-u", script, "--model", name, "--out", modelsDir], {
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
      });
    } catch (error) {
      resolve({ ok: false, message: error.message || String(error) });
      return;
    }
    let buffer = "";
    child.stdout?.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        const text = line.trim();
        if (!text) continue;
        let payload;
        try { payload = JSON.parse(text); } catch { payload = { type: "status", message: text }; }
        if (payload.type === "error") payload = { ...payload, type: "model-error" };
        send(payload);
      }
    });
    child.stderr?.on("data", (chunk) => send({ type: "status", message: chunk.toString("utf8").trim().slice(0, 200) }));
    child.on("error", (error) => resolve({ ok: false, message: error.message || String(error) }));
    child.on("close", (code) => {
      if (code === 0) {
        send({ type: "done", model: name });
        resolve({ ok: true, model: name });
      } else {
        send({ type: "model-error", message: `${name} modeli indirilemedi (kod ${code}).` });
        resolve({ ok: false, message: `${name} modeli indirilemedi.` });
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
  const modelFile = path.join(res, "models", "whisper-small", "model.bin");
  const modelOk = fs.existsSync(modelFile);
  const modelAvailability = {};
  for (const name of ["small", "medium", "large-v3-turbo", "large-v3"]) {
    modelAvailability[name] = fs.existsSync(path.join(res, "models", `whisper-${name}`, "model.bin"))
      || fs.existsSync(path.join(res, "models", name, "model.bin"));
  }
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
  };

});

/* ----------------------------------------------------------------- life */

Menu.setApplicationMenu(null);

app.whenReady().then(() => {
  registerMediaProtocol();
  createWindow();
  watcher.start({
    getSettings: readSettings,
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
});
