"use strict";

/**
 * Kesit — Tam Video İndir (bağımsız kuyruk motoru).
 *
 * - Ana sayfa klip hattından ayrıdır; videoyu kesmez, seçilen klasöre kaydeder.
 * - Yalnızca kullanıcı tıkladığında başlar; otomatik tarama/yükleme yoktur.
 * - Tek seferde bir indirme çalışır; kuyruktaki diğerleri sırayla gelir.
 * - Ödeme/abonelik kilidini veya DRM şifrelemesini aşmaz.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { atomicWriteJson, readJson } = require("./storage-safe");

let electronApp = null;
try { electronApp = require("electron")?.app || null; } catch { /* düz Node */ }

const QUALITIES = ["best", "2160p", "1440p", "1080p", "720p", "480p", "audio"];
const CONTAINERS = ["mp4", "mkv", "original"];
const BROWSERS = ["none", "chrome", "edge", "firefox", "brave", "opera", "vivaldi", "chromium"];
const ACTIVE_STATUSES = new Set(["queued", "probing", "downloading", "processing"]);
const FINISHED_STATUSES = new Set(["done", "error", "cancelled"]);
const MEDIA_EXTS = new Set([".mp4", ".mkv", ".webm", ".mov", ".m4v", ".avi", ".ts", ".m4a", ".mp3", ".opus", ".ogg", ".flac"]);
const PROGRESS_PREFIX = "KESITDL|";
const MAX_ITEMS = 200;
const MAX_BATCH = 50;

const DEFAULT_PREFS = {
  saveDir: "",
  quality: "best",
  container: "mp4",
  cookiesFromBrowser: "none",
  cookiesFile: "",
  proxy: "",
  referer: "",
  allowPlaylist: false,
  playlistLimit: 25,
};

function cleanStr(value, max = 500) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function sanitizePrefs(patch = {}, base = DEFAULT_PREFS) {
  const src = patch && typeof patch === "object" ? patch : {};
  const prev = base || DEFAULT_PREFS;
  const merged = { ...prev };
  if (src.saveDir !== undefined) merged.saveDir = cleanStr(src.saveDir, 500);
  if (src.quality !== undefined && QUALITIES.includes(src.quality)) merged.quality = src.quality;
  if (src.container !== undefined && CONTAINERS.includes(src.container)) merged.container = src.container;
  if (src.cookiesFromBrowser !== undefined) {
    const b = String(src.cookiesFromBrowser || "none").toLowerCase();
    merged.cookiesFromBrowser = BROWSERS.includes(b) ? b : "none";
  }
  if (src.cookiesFile !== undefined) merged.cookiesFile = cleanStr(src.cookiesFile, 600);
  if (src.proxy !== undefined) merged.proxy = cleanStr(src.proxy, 300);
  if (src.referer !== undefined) merged.referer = cleanStr(src.referer, 600);
  if (src.allowPlaylist !== undefined) merged.allowPlaylist = Boolean(src.allowPlaylist);
  if (src.playlistLimit !== undefined) {
    const n = Math.round(Number(src.playlistLimit));
    merged.playlistLimit = Number.isFinite(n) ? Math.max(1, Math.min(100, n)) : 25;
  }
  return { ...DEFAULT_PREFS, ...merged };
}

function normalizeHttpUrl(value) {
  const text = String(value || "").trim();
  if (!text || /\s/.test(text) || !/^https?:\/\//i.test(text)) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function parseUrlList(input) {
  const rawList = Array.isArray(input) ? input : String(input || "").split(/\s+/);
  const urls = [];
  const invalid = [];
  const seen = new Set();
  for (const entry of rawList) {
    const text = String(entry || "").trim();
    if (!text) continue;
    const norm = normalizeHttpUrl(text);
    if (!norm) {
      invalid.push(text.slice(0, 120));
      continue;
    }
    if (seen.has(norm)) continue;
    seen.add(norm);
    urls.push(norm);
  }
  const overflow = Math.max(0, urls.length - MAX_BATCH);
  return { urls: urls.slice(0, MAX_BATCH), invalid, overflow };
}

function normalizeProxy(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/\s/.test(raw)) throw new Error("Proxy adresi boşluk içermemeli. Örnek: http://127.0.0.1:7890");
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  try {
    const u = new URL(candidate);
    if (!["http:", "https:", "socks4:", "socks5:", "socks5h:"].includes(u.protocol)) throw new Error("proto");
    if (!u.hostname) throw new Error("host");
    return candidate;
  } catch {
    throw new Error("Geçersiz proxy adresi. Örnek: http://127.0.0.1:7890 veya socks5://127.0.0.1:1080");
  }
}

function normalizeReferer(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const norm = normalizeHttpUrl(raw);
  if (!norm) throw new Error("Referer başlığı geçerli bir http:// veya https:// adresi olmalı.");
  return norm;
}

function normalizeAuthOptions(opts = {}) {
  const proxy = normalizeProxy(opts.proxy);
  const referer = normalizeReferer(opts.referer);
  const cookiesFile = cleanStr(opts.cookiesFile, 600);
  if (cookiesFile) {
    let ok = false;
    try { ok = fs.existsSync(cookiesFile) && fs.statSync(cookiesFile).isFile(); } catch {}
    if (!ok) throw new Error(`cookies.txt dosyası bulunamadı: ${cookiesFile}`);
  }
  const b = String(opts.cookiesFromBrowser || "none").toLowerCase();
  return {
    cookiesFromBrowser: BROWSERS.includes(b) ? b : "none",
    cookiesFile,
    proxy,
    referer,
  };
}

const HEIGHT_MAP = { "2160p": 2160, "1440p": 1440, "1080p": 1080, "720p": 720, "480p": 480 };

function buildFormatSelector(quality = "best", container = "mp4") {
  if (quality === "audio") {
    return {
      format: "ba/b",
      extraArgs: ["-x", "--audio-format", "mp3", "--audio-quality", "0"],
      mergeFormat: "",
    };
  }
  const height = HEIGHT_MAP[quality] || 0;
  const preferMp4 = container === "mp4";
  let format = "bv*+ba/b";
  if (height && preferMp4) {
    format = `bv*[height<=${height}][ext=mp4]+ba[ext=m4a]/bv*[height<=${height}]+ba/b[height<=${height}]/b`;
  } else if (height) {
    format = `bv*[height<=${height}]+ba/b[height<=${height}]/b`;
  } else if (preferMp4) {
    format = "bv*[ext=mp4][vcodec^=avc1]+ba[ext=m4a]/bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b";
  }
  const mergeFormat = container === "mkv" ? "mkv" : container === "mp4" ? "mp4" : "";
  return { format, extraArgs: [], mergeFormat };
}

function buildDownloadArgs(item, { ffmpegArgs = [], authArgsFn = null } = {}) {
  const { format, extraArgs, mergeFormat } = buildFormatSelector(item.quality, item.container);
  const cookiesBrowserArgs = (() => {
    if (item.cookiesFile) return ["--cookies", item.cookiesFile];
    const b = String(item.cookiesFromBrowser || "none").toLowerCase();
    return BROWSERS.includes(b) && b !== "none" ? ["--cookies-from-browser", b] : [];
  })();
  const netArgs = typeof authArgsFn === "function"
    ? authArgsFn(item)
    : [
      ...cookiesBrowserArgs,
      ...(item.proxy ? ["--proxy", item.proxy] : []),
      ...(item.referer ? ["--referer", item.referer] : []),
    ];

  return [
    "--no-simulate",
    "--no-warnings",
    "--no-color",
    "--newline",
    "--continue",
    "--windows-filenames",
    "-f", format,
    ...extraArgs,
    ...(mergeFormat ? ["--merge-output-format", mergeFormat] : []),
    ...ffmpegArgs,
    ...(item.allowPlaylist
      ? ["--yes-playlist", "--playlist-end", String(Math.max(1, Math.min(100, Number(item.playlistLimit) || 25)))]
      : ["--no-playlist"]),
    ...netArgs,
    "--progress-template", `download:${PROGRESS_PREFIX}%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s`,
    "--print", "after_move:filepath",
    "-P", item.saveDir,
    "-o", "%(title).120B [%(id)s].%(ext)s",
    item.url,
  ];
}

function numOr0(v) {
  const n = Number(String(v == null ? "" : v).trim());
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function parseProgressLine(line) {
  const text = String(line || "");
  if (!text.startsWith(PROGRESS_PREFIX)) return null;
  const parts = text.slice(PROGRESS_PREFIX.length).split("|");
  if (parts.length < 2) return null;
  const downloadedBytes = numOr0(parts[0]);
  const totalBytes = numOr0(parts[1]) || numOr0(parts[2]);
  const speed = numOr0(parts[3]);
  const eta = numOr0(parts[4]);
  const percent = totalBytes > 0 ? Math.max(0, Math.min(99.8, Math.round((downloadedBytes / totalBytes) * 1000) / 10)) : 0;
  return { downloadedBytes, totalBytes, speed, eta, percent };
}

function createDownloader(deps = {}) {
  const yt = deps.ytdlp || require("./ytdlp");
  const userDataDir = deps.userDataDir
    || (electronApp?.getPath ? electronApp.getPath("userData") : path.join(os.tmpdir(), "kesit-downloader"));
  const defaultSaveDir = deps.defaultSaveDir
    || (electronApp?.getPath ? path.join(electronApp.getPath("downloads"), "Kesit Videolar") : path.join(os.homedir(), "Downloads", "Kesit Videolar"));
  const emit = typeof deps.emit === "function" ? deps.emit : () => {};
  const storeFile = path.join(userDataDir, "downloads.json");

  const loaded = readJson(storeFile, null) || {};
  let prefs = sanitizePrefs(loaded.prefs || {}, DEFAULT_PREFS);
  let items = Array.isArray(loaded.items) ? loaded.items.filter((x) => x && typeof x === "object" && x.url).slice(0, MAX_ITEMS) : [];
  let seqCounter = items.reduce((m, i) => Math.max(m, Number(i.seq) || 0), 0) + 1;

  /* Uygulama önceki kapanışta aktif olanları yarım bırakmıştır; otomatik başlatma, kullanıcı isterse sürdürür. */
  for (const item of items) {
    item.seq = Number(item.seq) || 1;
    if (ACTIVE_STATUSES.has(item.status)) {
      item.status = "cancelled";
      item.stageLabel = "Yarıda kesildi";
      item.error = "Uygulama kapandığı için yarıda kaldı. 'Tekrar dene' ile kaldığı yerden devam edebilirsin.";
    }
    item.filePaths = Array.isArray(item.filePaths) ? item.filePaths : (item.filePath ? [item.filePath] : []);
  }

  let queueRunning = false;
  let activeId = null;
  let currentAbort = null;
  let emitTimer = null;
  let lastEmitAt = 0;
  const inflightProbes = new Map();

  function snapshot() {
    const list = items.slice(0, MAX_ITEMS).map((item) => ({ ...item }));
    return {
      items: list,
      prefs: { ...prefs },
      running: queueRunning,
      activeId,
      defaultSaveDir,
      effectiveSaveDir: prefs.saveDir || defaultSaveDir,
    };
  }

  function persist(backup = false) {
    try {
      atomicWriteJson(storeFile, { prefs, items: items.slice(0, MAX_ITEMS) }, { backup, maxBackups: 3 });
    } catch { /* disk yazım hatası indirmeyi düşürmemeli */ }
  }

  function emitNow() {
    if (emitTimer) { clearTimeout(emitTimer); emitTimer = null; }
    lastEmitAt = Date.now();
    try { emit(snapshot()); } catch { /* arayüz kapalı olabilir */ }
  }

  function scheduleEmit(throttleMs = 250) {
    const elapsed = Date.now() - lastEmitAt;
    if (elapsed >= throttleMs) {
      emitNow();
      return;
    }
    if (!emitTimer) {
      emitTimer = setTimeout(() => {
        emitTimer = null;
        emitNow();
      }, Math.max(20, throttleMs - elapsed));
    }
  }

  function findItem(id) {
    return items.find((item) => item.id === id) || null;
  }

  function isRemovedOrCancelled(item, signal) {
    return item.status === "cancelled" || !findItem(item.id) || Boolean(signal?.aborted);
  }

  function applyProbeInfo(item, info) {
    item.title = info.isPlaylist
      ? `${info.playlistTitle || info.title || "Oynatma listesi"} (oynatma listesi)`
      : (info.title || item.title || "Video");
    item.platform = info.platform?.name || item.platform || "Bağlantı";
    item.thumbnail = info.thumbnail || item.thumbnail || null;
    item.duration = Number(info.duration) || 0;
    item.videoId = info.id || item.videoId || "";
    item.availableHeights = Array.isArray(info.availableHeights) ? info.availableHeights : item.availableHeights || [];
    item.hasDrm = Boolean(info.hasDrm);
    item.isPlaylist = Boolean(info.isPlaylist || item.allowPlaylist);
    if (info.entryCount) item.entryCount = info.entryCount;
  }

  async function processOne(item, signal) {
    if (!yt.isInstalled()) {
      item.stageLabel = "Bağlantı indirici (yt-dlp) kuruluyor…";
      item.percent = 0;
      notifyProgress(item, 0, true);
      await yt.install((fraction) => {
        item.percent = Math.max(0, Math.min(10, Math.round(fraction * 10)));
        scheduleEmit(300);
      });
    }

    const dir = path.resolve(String(item.saveDir || defaultSaveDir).trim() || defaultSaveDir);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      const e = new Error(`Kayıt klasörü oluşturulamadı: ${dir} (${err.message})`);
      e.userMessage = e.message;
      throw e;
    }
    item.saveDir = dir;

    /* 1) Ön bilgi: başlık/kapak alınır, DRM ve bitmeyen canlı yayın engellenir. */
    item.status = "probing";
    item.stageLabel = "Video bilgileri okunuyor…";
    item.percent = 0;
    item.error = "";
    item.errorCode = "";
    persist(false);
    emitNow();

    const info = await yt.probe(item.url, {
      cookiesFromBrowser: item.cookiesFromBrowser,
      cookiesFile: item.cookiesFile,
      proxy: item.proxy,
      referer: item.referer,
      allowPlaylist: item.allowPlaylist,
      signal,
      timeoutMs: 60000,
    });
    if (isRemovedOrCancelled(item, signal)) return;
    applyProbeInfo(item, info);

    if (info.hasDrm) {
      const e = new Error("drm");
      e.userMessage = "Bu video DRM şifrelemesiyle korunuyor. DRM korumalı içerikler bu sistemle indirilemez.";
      throw e;
    }
    if (info.isLive) {
      const e = new Error("live");
      e.userMessage = "Bu bağlantı şu an canlı yayın; bitmeyen canlı yayın sonsuz iner. Yayın bitip kayıt (VOD) oluştuğunda buradan indirebilir veya Ana sayfa → Canlı yayın sekmesiyle anlık kayıt alabilirsin.";
      throw e;
    }

    /* 2) Tam video indirme */
    item.status = "downloading";
    item.stageLabel = "İndiriliyor";
    item.percent = 0;
    item.downloadedBytes = 0;
    item.totalBytes = 0;
    item.speed = 0;
    item.eta = 0;
    item.startedAt = new Date().toISOString();
    persist(false);
    emitNow();

    const ffmpegArgs = typeof deps.ffmpegArgs === "function" ? deps.ffmpegArgs() : (deps.ffmpegArgs || (yt.ffmpegLocationArgs ? yt.ffmpegLocationArgs() : []));
    const args = buildDownloadArgs(item, { ffmpegArgs, authArgsFn: yt.authArgs || null });

    const stdout = await yt.run(args, {
      signal,
      onLine: (line) => {
        if (item.status === "cancelled" || !findItem(item.id)) return;
        const prog = parseProgressLine(line);
        if (prog) {
          if (item.status === "processing" && item.percent < 99) {
            item.status = "downloading";
            item.stageLabel = "İndiriliyor";
          }
          item.downloadedBytes = prog.downloadedBytes;
          item.totalBytes = prog.totalBytes;
          item.speed = prog.speed;
          item.eta = prog.eta;
          if (item.status !== "processing") item.percent = prog.percent;
          scheduleEmit(250);
          return;
        }
        if (/\[Merger\]|Merging formats|▶|\[ExtractAudio\]|\[VideoRemuxer\]|\[VideoConvertor\]/i.test(line)) {
          item.status = "processing";
          item.percent = Math.max(item.percent || 0, 99);
          item.stageLabel = /ExtractAudio/i.test(line) ? "MP3 olarak dönüştürülüyor…" : "Dosya birleştiriliyor / hazırlanıyor…";
          scheduleEmit(250);
        }
      },
    });

    if (isRemovedOrCancelled(item, signal)) return;

    /* 3) Çıktı dosyalarını doğrula */
    const resolvedDir = path.resolve(dir);
    const insideDir = (p) => {
      try {
        const rp = path.resolve(p);
        return rp === resolvedDir || rp.startsWith(resolvedDir + path.sep);
      } catch {
        return false;
      }
    };
    const validFile = (p) => {
      try {
        return insideDir(p) && fs.existsSync(p) && fs.statSync(p).isFile() && !/\.(part|ytdl|tmp)$/i.test(p);
      } catch {
        return false;
      }
    };

    const found = new Set();
    for (const raw of String(stdout || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (line && !line.startsWith(PROGRESS_PREFIX) && path.isAbsolute(line) && validFile(line)) found.add(line);
    }

    if (!found.size) {
      const startedMs = item.startedAt ? Date.parse(item.startedAt) : Date.now();
      const names = fs.readdirSync(dir).filter((name) => {
        if (!MEDIA_EXTS.has(path.extname(name).toLowerCase())) return false;
        if (item.videoId && !item.allowPlaylist) return name.includes(`[${item.videoId}]`);
        try { return fs.statSync(path.join(dir, name)).mtimeMs >= startedMs - 15000; } catch { return false; }
      });
      for (const name of names) {
        const full = path.join(dir, name);
        if (validFile(full)) found.add(full);
      }
    }

    if (!found.size) {
      const e = new Error("outfile missing");
      e.userMessage = "İndirme tamamlandı görünüyor ama çıktı dosyası klasörde bulunamadı. Kayıt klasörünü kontrol et.";
      throw e;
    }

    const filePaths = [...found];
    let totalSize = 0;
    for (const p of filePaths) {
      try { totalSize += fs.statSync(p).size; } catch {}
    }
    item.filePaths = filePaths;
    item.filePath = filePaths[0];
    item.fileCount = filePaths.length;
    item.fileSize = totalSize || fs.statSync(filePaths[0]).size;
    item.status = "done";
    item.percent = 100;
    item.speed = 0;
    item.eta = 0;
    item.stageLabel = filePaths.length > 1 ? `${filePaths.length} video indirildi` : "Tamamlandı";
    item.finishedAt = new Date().toISOString();
    persist(false);
    emitNow();
  }

  function notifyProgress() {
    scheduleEmit(250);
  }

  async function loop() {
    try {
      while (true) {
        const next = items
          .filter((item) => item.status === "queued")
          .sort((a, b) => a.seq - b.seq)[0];
        if (!next) break;

        activeId = next.id;
        currentAbort = new AbortController();
        const signal = currentAbort.signal;

        try {
          await processOne(next, signal);
          if (next.status !== "done") {
            next.status = "cancelled";
            next.stageLabel = "İptal edildi";
            next.error = "";
            next.finishedAt = new Date().toISOString();
          }
        } catch (err) {
          if (next.status === "cancelled" || signal.aborted || err?.cancelled) {
            next.status = "cancelled";
            next.stageLabel = "İptal edildi";
            next.error = "";
            next.finishedAt = new Date().toISOString();
          } else {
            const cls = err?.errorCode
              ? { code: err.errorCode, message: err.userMessage || err.message }
              : err?.userMessage
                ? { code: "preflight", message: err.userMessage }
                : (yt.classifyError ? yt.classifyError(err?.message || String(err)) : { code: "generic", message: String(err?.message || err) });
            next.status = "error";
            next.stageLabel = "Hata";
            next.errorCode = cls.code;
            next.error = cls.message;
            next.finishedAt = new Date().toISOString();
          }
          next.speed = 0;
          next.eta = 0;
        } finally {
          persist(false);
          emitNow();
          activeId = null;
          currentAbort = null;
        }
      }
    } finally {
      queueRunning = false;
      activeId = null;
      currentAbort = null;
      persist(false);
      emitNow();
    }
  }

  function startQueue() {
    if (queueRunning) return { ok: true, started: false, running: true };
    const hasQueued = items.some((item) => item.status === "queued");
    if (!hasQueued) return { ok: true, started: false, running: false, message: "Kuyrukta bekleyen video yok." };
    queueRunning = true;
    emitNow();
    setImmediate(() => { loop(); });
    return { ok: true, started: true, running: true };
  }

  return {
    getState() {
      return { ok: true, ...snapshot() };
    },

    savePrefs(patch) {
      const next = { ...prefs, ...(patch || {}) };
      if (next.proxy !== undefined) {
        try { next.proxy = normalizeProxy(next.proxy); } catch (err) { return { ok: false, message: err.message }; }
      }
      if (next.referer !== undefined) {
        try { next.referer = normalizeReferer(next.referer); } catch (err) { return { ok: false, message: err.message }; }
      }
      prefs = sanitizePrefs(next, prefs);
      persist(true);
      emitNow();
      return { ok: true, prefs: { ...prefs }, state: snapshot() };
    },

    async probeUrl(input = {}) {
      const url = normalizeHttpUrl(input.url);
      if (!url) return { ok: false, message: "Geçerli bir http:// veya https:// bağlantısı gir." };
      if (!yt.isInstalled()) {
        return { ok: false, needsInstall: true, message: "Bağlantı indirici (yt-dlp) kurulu değil. Önce kur." };
      }
      let auth;
      try {
        auth = normalizeAuthOptions(input);
      } catch (err) {
        return { ok: false, message: err.message };
      }
      const allowPlaylist = Boolean(input.allowPlaylist);
      try {
        const info = await yt.probe(url, { ...auth, allowPlaylist, timeoutMs: 60000 });
        const platformName = typeof info.platform === "string" ? info.platform : (info.platform?.name || info.extractor || "Video");
        return { ok: true, info: { ...info, platform: platformName, url } };
      } catch (err) {
        if (err?.cancelled) return { ok: false, cancelled: true, message: "Analiz iptal edildi." };
        if (err?.errorCode) return { ok: false, message: err.userMessage || err.message, errorCode: err.errorCode };
        const cls = yt.classifyError ? yt.classifyError(err?.message || String(err)) : { code: "generic", message: err.message };
        return { ok: false, message: cls.message, errorCode: cls.code };
      }
    },

    add(input = {}) {
      const parsed = parseUrlList(input.urls);
      const options = input.options || {};
      let auth;
      try {
        auth = normalizeAuthOptions(options);
      } catch (err) {
        return { ok: false, message: err.message, rejected: parsed.invalid };
      }
      const quality = QUALITIES.includes(options.quality) ? options.quality : prefs.quality;
      const container = CONTAINERS.includes(options.container) ? options.container : prefs.container;
      const allowPlaylist = options.allowPlaylist !== undefined ? Boolean(options.allowPlaylist) : prefs.allowPlaylist;
      const playlistLimit = Math.max(1, Math.min(100, Number(options.playlistLimit) || prefs.playlistLimit || 25));
      const saveDir = cleanStr(options.saveDir || prefs.saveDir || defaultSaveDir, 500);
      if (!saveDir || /[<>|"]/.test(saveDir)) {
        return { ok: false, message: "Geçerli bir kayıt klasörü seç.", rejected: parsed.invalid };
      }

      const existingActive = new Set(
        items.filter((item) => ACTIVE_STATUSES.has(item.status)).map((item) => normalizeHttpUrl(item.url) || item.url)
      );
      const duplicates = [];
      const added = [];
      for (const url of parsed.urls) {
        if (existingActive.has(url)) {
          duplicates.push(url);
          continue;
        }
        existingActive.add(url);
        let host = url;
        try { host = new URL(url).hostname.replace(/^www\./, ""); } catch {}
        const item = {
          id: `dl-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          seq: seqCounter++,
          url,
          title: "Bağlantı çözümleniyor…",
          platform: host,
          thumbnail: null,
          duration: 0,
          videoId: "",
          quality,
          container,
          saveDir,
          ...auth,
          allowPlaylist,
          playlistLimit,
          status: "queued",
          percent: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          speed: 0,
          eta: 0,
          stageLabel: "Sırada",
          filePath: "",
          filePaths: [],
          fileCount: 0,
          fileSize: 0,
          error: "",
          errorCode: "",
          addedAt: new Date().toISOString(),
        };
        items.unshift(item);
        added.push(item);
      }

      if (!added.length && !duplicates.length) {
        return {
          ok: false,
          message: parsed.invalid.length
            ? `Geçerli bağlantı bulunamadı (${parsed.invalid.length} satır http/https ile başlamıyor).`
            : "Geçerli bir bağlantı gir.",
          rejected: parsed.invalid,
          state: snapshot(),
        };
      }

      persist(true);
      const result = {
        ok: true,
        addedCount: added.length,
        rejected: parsed.invalid,
        overflow: parsed.overflow,
        duplicatesCount: duplicates.length,
        message: added.length
          ? `${added.length} video kuyruğa eklendi${duplicates.length ? ` (${duplicates.length} tanesi zaten kuyrukta olduğu için atlandı)` : ""}.`
          : "Bağlantılar zaten kuyrukta.",
      };
      if (input.startNow !== false && added.length) {
        emitNow();
        startQueue();
      } else {
        emitNow();
      }
      return { ...result, state: snapshot() };
    },

    start() {
      return { ...startQueue(), state: snapshot() };
    },

    cancel(id) {
      const item = findItem(id);
      if (!item) return { ok: false, message: "Kayıt bulunamadı." };
      if (FINISHED_STATUSES.has(item.status)) return { ok: true, state: snapshot() };
      item.status = "cancelled";
      item.stageLabel = "İptal ediliyor…";
      if (id !== activeId) {
        item.stageLabel = "İptal edildi";
        item.finishedAt = new Date().toISOString();
      }
      persist(false);
      emitNow();
      if (id === activeId && currentAbort) {
        currentAbort.abort();
      }
      return { ok: true, state: snapshot() };
    },

    cancelAll() {
      let changed = false;
      for (const item of items) {
        if (item.status === "queued") {
          item.status = "cancelled";
          item.stageLabel = "İptal edildi";
          item.finishedAt = new Date().toISOString();
          changed = true;
        }
      }
      if (activeId && currentAbort) {
        const active = findItem(activeId);
        if (active) {
          active.status = "cancelled";
          active.stageLabel = "İptal ediliyor…";
        }
        currentAbort.abort();
        changed = true;
      }
      persist(false);
      emitNow();
      return { ok: true, changed, state: snapshot() };
    },

    retry(id) {
      const item = findItem(id);
      if (!item) return { ok: false, message: "Kayıt bulunamadı." };
      if (ACTIVE_STATUSES.has(item.status)) return { ok: false, message: "Bu öğe zaten işlemde." };
      item.status = "queued";
      item.seq = seqCounter++;
      item.percent = 0;
      item.downloadedBytes = 0;
      item.totalBytes = 0;
      item.speed = 0;
      item.eta = 0;
      item.error = "";
      item.errorCode = "";
      item.stageLabel = "Sırada";
      item.finishedAt = null;
      persist(true);
      emitNow();
      const startRes = startQueue();
      return { ok: true, state: snapshot(), start: startRes };
    },

    remove(id) {
      const item = findItem(id);
      if (!item) return { ok: true, state: snapshot() };
      if (id === activeId && currentAbort) currentAbort.abort();
      items = items.filter((entry) => entry.id !== id);
      persist(false);
      emitNow();
      return { ok: true, state: snapshot() };
    },

    clearFinished() {
      items = items.filter((item) => !FINISHED_STATUSES.has(item.status));
      persist(false);
      emitNow();
      return { ok: true, state: snapshot() };
    },

    setSaveDir(saveDir) {
      const dir = cleanStr(saveDir, 500);
      if (!dir) return this.savePrefs({ saveDir: "" });
      return this.savePrefs({ saveDir: dir });
    },

    shutdown() {
      this.cancelAll();
      if (emitTimer) { clearTimeout(emitTimer); emitTimer = null; }
    },
  };
}

module.exports = {
  createDownloader,
  parseUrlList,
  normalizeHttpUrl,
  normalizeProxy,
  normalizeReferer,
  normalizeAuthOptions,
  buildFormatSelector,
  buildDownloadArgs,
  parseProgressLine,
  sanitizePrefs,
  QUALITIES,
  CONTAINERS,
  DEFAULT_PREFS,
};
