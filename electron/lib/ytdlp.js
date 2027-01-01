"use strict";

const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const https = require("node:https");
const { spawn } = require("node:child_process");

const TOOL_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const TOOL_NAME = "yt-dlp.exe";

function toolsDir() {
  const base = app?.getPath ? app.getPath("userData") : path.join(process.env.APPDATA || process.cwd(), "Kesit");
  return path.join(base, "tools");
}

function bundledTool() {
  if (process.env.KESIT_YTDLP && fs.existsSync(process.env.KESIT_YTDLP)) return process.env.KESIT_YTDLP;
  const candidates = [];
  const exeDir = app?.getPath ? path.dirname(app.getPath("exe")) : path.dirname(process.execPath);
  const res = process.resourcesPath || path.join(exeDir, "resources");
  candidates.push(path.join(res, "tools", TOOL_NAME));
  candidates.push(path.join(res, TOOL_NAME));
  candidates.push(path.join(exeDir, "tools", TOOL_NAME));
  candidates.push(path.join(__dirname, "..", "..", "tools", TOOL_NAME));
  for (const c of candidates) {
    try { if (fs.existsSync(c) && fs.statSync(c).size > 1024 * 1024) return c; } catch {}
  }
  return null;
}

function toolPath() {
  const local = path.join(toolsDir(), TOOL_NAME);
  if (fs.existsSync(local)) return local;
  return bundledTool() || local;
}

function isInstalled() {
  return Boolean(bundledTool()) || fs.existsSync(path.join(toolsDir(), TOOL_NAME));
}

function install(onProgress) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(toolsDir(), { recursive: true });
    /* Güncellemeler her zaman kalıcı userData/tools altına iner; paket içindeki (geçici) sürüm ezilmez. */
    const target = path.join(toolsDir(), TOOL_NAME);
    const part = `${target}.part`;

    const follow = (url, depth = 0) => {
      if (depth > 6) {
        reject(new Error("Çok fazla yönlendirme."));
        return;
      }
      https
        .get(url, { headers: { "User-Agent": "Kesit/0.1" } }, (response) => {
          const status = response.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
            response.resume();
            follow(response.headers.location, depth + 1);
            return;
          }
          if (status !== 200) {
            response.resume();
            reject(new Error(`İndirme başarısız (HTTP ${status}).`));
            return;
          }

          const total = Number(response.headers["content-length"] || 0);
          let received = 0;
          const out = fs.createWriteStream(part);

          response.on("data", (chunk) => {
            received += chunk.length;
            if (total > 0) onProgress?.(received / total);
          });
          response.pipe(out);
          out.on("finish", () => {
            out.close(() => {
              try {
                fs.renameSync(part, target);
                resolve(target);
              } catch (error) {
                reject(error);
              }
            });
          });
          out.on("error", reject);
        })
        .on("error", reject);
    };

    follow(TOOL_URL);
  });
}

/* Windows'ta yt-dlp altında ffmpeg gibi alt süreçler kalmasın diye tüm süreç ağacını kapatır. */
function killTree(child) {
  if (!child || child.killed || !child.pid) return;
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

const STRIP_ANSI = /\u001b\[[0-9;]*m/g;

function run(args, { onLine, signal, timeoutMs = 0 } = {}) {
  return new Promise((resolve, reject) => {
    if (!isInstalled()) {
      reject(new Error("yt-dlp kurulu değil."));
      return;
    }

    const child = spawn(toolPath(), args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    let detachAbort = null;
    let timer = null;
    let settled = false;

    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (detachAbort && signal) signal.removeEventListener("abort", detachAbort);
    };

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout += text;
      if (stdout.length > 4 * 1024 * 1024) stdout = stdout.slice(-2 * 1024 * 1024);
      if (onLine) {
        for (const line of text.split(/\r?\n/)) if (line.trim()) onLine(line.trim().replace(STRIP_ANSI, ""));
      }
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderr += text;
      if (stderr.length > 30000) stderr = stderr.slice(-15000);
      if (onLine) {
        for (const line of text.split(/\r?\n/)) if (line.trim()) onLine(line.trim().replace(STRIP_ANSI, ""));
      }
    });

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`yt-dlp başlatılamadı: ${error.message}`));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (signal?.aborted) {
        const error = new Error("İptal edildi");
        error.cancelled = true;
        reject(error);
        return;
      }
      if (code !== 0) {
        reject(new Error(stderr.trim().split(/\r?\n/).slice(-8).join("\n") || `yt-dlp hatası (kod ${code})`));
        return;
      }
      resolve(stdout);
    });

    if (signal) {
      if (signal.aborted) {
        killTree(child);
      } else {
        detachAbort = () => killTree(child);
        signal.addEventListener("abort", detachAbort, { once: true });
      }
    }

    if (Number(timeoutMs) > 0) {
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        killTree(child);
        reject(new Error(`Zaman aşımı (${Math.round(timeoutMs / 1000)} sn): site yanıt vermedi.`));
      }, timeoutMs);
    }
  });
}

async function version() {
  if (!isInstalled()) return null;
  try {
    const output = await run(["--version"]);
    return output.trim().split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

function parseInfo(output) {
  try {
    return JSON.parse(output);
  } catch {
    /* yt-dlp bazı sitelerde JSON'un başına/sonuna uyarı ekleyebiliyor */
  }

  const start = output.indexOf("{");
  const end = output.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(output.slice(start, end + 1));
    } catch {
      /* aşağıda anlaşılır hata döndürülür */
    }
  }

  throw new Error("Bağlantı bilgisi okunamadı. Bağlantıyı kontrol edip tekrar dene.");
}

async function probe(url, {
  cookiesFromBrowser,
  cookiesFile,
  proxy,
  referer,
  allowPlaylist = false,
  signal,
  timeoutMs = 45000,
} = {}) {
  const args = [
    "--dump-single-json",
    "--no-warnings",
    "--no-color",
    "--skip-download",
    ...(allowPlaylist ? ["--yes-playlist", "--flat-playlist", "--playlist-end", "50"] : ["--no-playlist"]),
    ...authArgs({ cookiesFromBrowser, cookiesFile, proxy, referer }),
    url,
  ];
  let output;
  try {
    output = await run(args, { signal, timeoutMs });
  } catch (error) {
    if (error?.cancelled || signal?.aborted) throw error;
    const cls = classifyError(error.message);
    const wrapped = new Error(cls.message);
    wrapped.errorCode = cls.code;
    throw wrapped;
  }
  const data = parseInfo(output);
  const isLive = Boolean(data.is_live) || data.live_status === "is_live";
  const formats = Array.isArray(data.formats) ? data.formats : [];
  const heights = [...new Set(
    formats
      .filter((f) => Number(f?.height) > 0 && !f?.has_drm && String(f?.vcodec || "none") !== "none")
      .map((f) => Number(f.height))
  )].sort((a, b) => b - a).slice(0, 8);
  const hasDrm = Boolean(data.has_drm) || formats.some((f) => f?.has_drm === true);
  const isPlaylist = Array.isArray(data.entries);
  return {
    id: data.id || null,
    url: data.webpage_url || url,
    title: isPlaylist ? (data.title || "Oynatma listesi") : (data.title || "Video"),
    duration: Number(data.duration) || 0,
    thumbnail: data.thumbnail || null,
    uploader: data.uploader || data.channel || null,
    extractor: data.extractor_key || data.extractor || null,
    platform: platformFor(data, url),
    isLive,
    liveStatus: data.live_status || (isLive ? "is_live" : "not_live"),
    width: Number(data.width) || 0,
    height: Number(data.height) || heights[0] || 0,
    ext: data.ext || null,
    availableHeights: heights,
    hasDrm,
    isPlaylist,
    entryCount: isPlaylist ? data.entries.length : 1,
    playlistTitle: isPlaylist ? (data.title || "Oynatma listesi") : null,
  };
}

const LIVE_FORMAT = "bv*[height<=1080]+ba/b[height<=1080]/b";

/* Tarayıcı çerezleri: TikTok, Instagram, Facebook gibi giriş isteyen yayınlar için. */
const COOKIE_BROWSERS = ["chrome", "edge", "firefox", "brave", "opera", "vivaldi", "chromium", "safari"];

function cookieArgs(cookiesFromBrowser) {
  const browser = String(cookiesFromBrowser || "").trim().toLowerCase();
  if (!browser || browser === "none" || !COOKIE_BROWSERS.includes(browser)) return [];
  return ["--cookies-from-browser", browser];
}

/* cookies.txt dosyası varsa o önceliklidir; yoksa tarayıcı çerezleri, proxy ve referer eklenir. */
function authArgs({ cookiesFromBrowser, cookiesFile, proxy, referer } = {}) {
  const args = [];
  const file = String(cookiesFile || "").trim();
  if (file) {
    args.push("--cookies", file);
  } else {
    args.push(...cookieArgs(cookiesFromBrowser));
  }
  const px = String(proxy || "").trim();
  if (px) args.push("--proxy", px);
  const ref = String(referer || "").trim();
  if (ref) args.push("--referer", ref);
  return args;
}

function ffmpegLocationArgs() {
  try {
    const { FFMPEG } = require("./media");
    if (FFMPEG && path.isAbsolute(FFMPEG) && fs.existsSync(FFMPEG)) {
      return ["--ffmpeg-location", path.dirname(FFMPEG)];
    }
  } catch { /* ffmpeg konumu bulunamazsa yt-dlp PATH'i dener */ }
  return [];
}

/* Platform tanıma: yt-dlp çıktısındaki extractor adı ve alan adına göre. */
const PLATFORMS = [
  { id: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"], keys: ["youtube"] },
  { id: "twitch", name: "Twitch", hosts: ["twitch.tv"], keys: ["twitch"] },
  { id: "kick", name: "Kick", hosts: ["kick.com"], keys: ["kick"] },
  { id: "tiktok", name: "TikTok", hosts: ["tiktok.com"], keys: ["tiktok"] },
  { id: "instagram", name: "Instagram", hosts: ["instagram.com"], keys: ["instagram"] },
  { id: "facebook", name: "Facebook", hosts: ["facebook.com", "fb.watch"], keys: ["facebook"] },
  { id: "x", name: "X", hosts: ["x.com", "twitter.com"], keys: ["twitter"] },
  { id: "trovo", name: "Trovo", hosts: ["trovo.live"], keys: ["trovo"] },
  { id: "nimo", name: "Nimo", hosts: ["nimo.tv"], keys: ["nimo"] },
  { id: "bigo", name: "Bigo", hosts: ["bigo.tv"], keys: ["bigo"] },
  { id: "vimeo", name: "Vimeo", hosts: ["vimeo.com"], keys: ["vimeo"] },
  { id: "rumble", name: "Rumble", hosts: ["rumble.com"], keys: ["rumble"] },
  { id: "bilibili", name: "Bilibili", hosts: ["bilibili.com", "b23.tv"], keys: ["bilibili"] },
  { id: "dlive", name: "DLive", hosts: ["dlive.tv"], keys: ["dlive"] },
  { id: "chzzk", name: "Chzzk", hosts: ["chzzk.naver.com"], keys: ["chzzk"] },
  { id: "soop", name: "SOOP", hosts: ["sooplive.com", "afreecatv.com"], keys: ["soop", "afreeca"] },
  { id: "twitcasting", name: "TwitCasting", hosts: ["twitcasting.tv"], keys: ["twitcasting"] },
  { id: "linkedin", name: "LinkedIn", hosts: ["linkedin.com"], keys: ["linkedin"] },
  { id: "reddit", name: "Reddit", hosts: ["reddit.com", "redd.it"], keys: ["reddit"] },
];

function hostOf(url) {
  try {
    return new URL(String(url || "")).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function platformFor(info, url) {
  const key = String(info?.extractor_key || info?.extractor || "").toLowerCase();
  const host = hostOf(info?.webpage_url || info?.url || url);
  const found = PLATFORMS.find((platform) => (
    platform.hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))
    || platform.keys.some((name) => key.startsWith(name))
  ));
  if (found) return { id: found.id, name: found.name };
  const fallback = host.replace(/^www\./, "");
  return { id: "other", name: fallback || "Bağlantı" };
}

/* Hata metnini makine okur kod + anlaşılır Türkçe açıklamaya çevirir. */
function classifyError(message) {
  const raw = String(message || "").replace(STRIP_ANSI, "");
  const text = raw.trim();
  const lastLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-3).join(" ").slice(0, 320);
  const wrap = (code, trMessage) => ({ code, message: `${trMessage}${lastLines ? `\nTeknik detay: ${lastLines}` : ""}` });

  if (/widevine|playready|fairplay|drm protected|protected by drm|has_drm|encrypted.*drm/i.test(text)) {
    return wrap("drm", "Bu video DRM şifrelemesiyle korunuyor (Netflix/Widevine vb.). DRM koruması indiricilerle aşılamaz.");
  }
  if (/unsupported url/i.test(text)) {
    return wrap("unsupported_url", "Bu sayfa özel bir oynatıcı veya üyelik sistemi kullanıyor; yt-dlp bağlantıyı çözemedi. Herkese açık video sayfası veya doğrudan .mp4 / .m3u8 linki deneyebilirsin.");
  }
  if (/failed to decrypt|dpapi|app-bound|could not copy.*cookies|database is locked|unable to open.*cookies/i.test(text)) {
    return wrap("cookie_decrypt", "Tarayıcı çerezleri okunamadı (Chrome şifreleme kısıtı veya tarayıcı kilitli). Firefox/Edge seç veya Gelişmiş ayarlardan cookies.txt dosyası yükle.");
  }
  if (/age.?restricted|confirm your age|confirm you're not a bot|sign in to confirm/i.test(text)) {
    return wrap("age_gate", "Site yaş doğrulaması veya bot kontrolü istiyor. Tarayıcı çerezlerini aç (tercihen Firefox/Edge) veya cookies.txt kullan.");
  }
  if (/http error 403|\b403\b.*forbidden|forbidden/i.test(text)) {
    return wrap("forbidden", "Sunucu erişimi reddetti (403). Linkin süresi dolmuş olabilir, çerez gerekebilir veya site Referer başlığı istiyor olabilir.");
  }
  if (/http error 401|\b401\b.*unauthorized/i.test(text)) {
    return wrap("unauthorized", "Oturum yetkisi reddedildi (401). Geçerli çerez seç veya tarayıcıda yeniden giriş yap.");
  }
  if (/members-only|subscribers? only|private video|login required|premium.*required|paid content/i.test(text)) {
    return wrap("login_required", "Bu içerik giriş veya ücretli üyelik gerektiriyor. Yalnızca kendi hesabının erişebildiği içerikler çerezle denenebilir; ödeme kilidi aşılamaz.");
  }
  if (/not available in your country|geo.?restrict|blocked in your country|unavailable in your region/i.test(text)) {
    return wrap("geo", "Video senin bölgen/ülken için kapalı. Erişim hakkın varsa Gelişmiş ayarlara kendi proxy adresini girebilirsin.");
  }
  if (/http error 404|\b404\b.*not found/i.test(text)) {
    return wrap("not_found", "Video bulunamadı (404). Silinmiş, gizliye alınmış veya linki hatalı olabilir.");
  }
  if (/requested format is not available|format.*not available/i.test(text)) {
    return wrap("format", "Seçtiğin kalite/format bu videoda mevcut değil. Kaliteyi 'En iyi' yapıp tekrar dene.");
  }
  if (/live event will begin|live stream is offline|is currently live/i.test(text) && /live event will begin|offline/i.test(text)) {
    return wrap("live_state", "Canlı yayın şu an indirilebilir durumda değil (henüz başlamamış veya yayın çevrimdışı).");
  }
  if (/zaman aşımı|timed out|etimedout|timeout/i.test(text)) {
    return wrap("timeout", "Site yanıt vermedi (zaman aşımı). İnternet bağlantısını kontrol et veya proxy gerekip gerekmediğine bak.");
  }
  const short = text && text.length <= 360 ? text : lastLines;
  return { code: "generic", message: short || "Video indirilemedi (bilinmeyen hata)." };
}

function friendlyError(message) {
  return classifyError(message).message;
}

function clockSeconds(text) {
  const parts = String(text).split(":").map(Number);
  if (!parts.length || parts.some((value) => Number.isNaN(value))) return 0;
  return parts.reduce((total, value) => total * 60 + value, 0);
}

function pickDownloaded(workDir, stdout) {
  const printed = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && fs.existsSync(line));
  if (printed.length) return printed[printed.length - 1];

  const files = fs
    .readdirSync(workDir)
    .filter((name) => name.startsWith("kaynak.") && !name.endsWith(".part"))
    .map((name) => path.join(workDir, name));
  if (!files.length) throw new Error("İndirilen video dosyası bulunamadı.");
  return files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
}

/**
 * Canlı yayından anlık olarak N saniyelik bir bölüm kaydeder.
 * Yayın sürdükçe klipler bu kaydın içinden çıkarılır.
 */
async function record(url, workDir, { seconds = 180, cookiesFromBrowser, onProgress, onLine, signal } = {}) {
  fs.mkdirSync(workDir, { recursive: true });
  const template = path.join(workDir, "kaynak.%(ext)s");
  const total = Math.max(15, Math.round(Number(seconds) || 180));
  let highWater = -1;

  const report = (fraction) => {
    const safe = Math.max(0, Math.min(1, fraction));
    if (safe <= highWater) return;
    highWater = safe;
    onProgress?.(safe);
  };

  const attempt = (section, format, merge) =>
    run(
      [
        "-f",
        format,
        ...(merge ? ["--merge-output-format", "mp4"] : []),
        "--no-playlist",
        "--no-warnings",
        "--newline",
        ...cookieArgs(cookiesFromBrowser),
        "--download-sections",
        section,
        "--print",
        "after_move:filepath",
        "-o",
        template,
        url,
      ],
      {
        signal,
        onLine: (line) => {
          const ffmpegTime = /\btime=(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)/.exec(line);
          if (ffmpegTime) report(clockSeconds(ffmpegTime[1]) / total);
          const download = /\[download\]\s+([\d.]+)%/.exec(line);
          if (download) report(Number(download[1]) / 100);
          if (onLine) onLine(line);
        },
      }
    );

  /* Önce yayının son N saniyesi (DVR), olmazsa yayının ilk N saniyesi. */
  const attempts = [
    [`*-${total}`, LIVE_FORMAT, true],
    [`*0-${total}`, LIVE_FORMAT, true],
    [`*0-${total}`, "b/best", false],
  ];

  let stdout = null;
  let lastError = null;
  /* ffmpeg canlı kayıtta yüzde basmadığı için süreye göre ilerleme yayınla */
  const startedAt = Date.now();
  const ticker = setInterval(() => {
    report(((Date.now() - startedAt) / 1000) / total);
  }, 1000);
  try {
    for (let index = 0; index < attempts.length && !stdout; index += 1) {
      const [section, format, merge] = attempts[index];
      try {
        stdout = await attempt(section, format, merge);
      } catch (error) {
        if (signal?.aborted || error.cancelled) throw error;
        lastError = error;
        if (onLine) {
          onLine(index === 0 && attempts.length > 1
            ? `Son ${total} saniye alınamadı, yayının başından kaydediliyor: ${error.message.split(/\r?\n/)[0]}`
            : `Canlı kayıt tekrar deneniyor: ${error.message.split(/\r?\n/)[0]}`);
        }
        /* yarım kalan dosya sonraki denemeyi kilitlemesin */
        for (const name of fs.readdirSync(workDir)) {
          if (name.startsWith("kaynak.")) {
            try {
              fs.rmSync(path.join(workDir, name), { force: true });
            } catch {
              /* kilitliyse yine de devam et */
            }
          }
        }
      }
    }
  } finally {
    clearInterval(ticker);
  }
  if (!stdout) {
    const detail = (lastError?.message || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .pop();
    throw new Error(friendlyError(
      `Canlı yayın kaydedilemedi. Yayın sürüyor mu ve bağlantı herkese açık mı?${detail ? ` (${detail.slice(0, 160)})` : ""}`
    ));
  }

  const file = pickDownloaded(workDir, stdout);
  const size = fs.statSync(file).size;
  if (size < 1024 * 100) throw new Error("Canlı kayıt çok küçük kaldı. Yayın sürüyor mu?");

  /* kayıt genelde tam saniyesinde bitmez; fazlasını kırp */
  const trimmed = path.join(workDir, "kaynak-kirpik.mp4");
  const ffmpeg = process.env.KESIT_FFMPEG || (require("./media").FFMPEG) || "ffmpeg";
  await new Promise((resolve) => {
    const child = spawn(
      ffmpeg,
      ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-t", String(total), "-c", "copy", "-movflags", "+faststart", trimmed],
      { windowsHide: true }
    );
    child.on("error", () => resolve());
    child.on("close", (code) => resolve(code === 0 ? undefined : undefined));
  });

  if (fs.existsSync(trimmed) && fs.statSync(trimmed).size > 1024 * 100) {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* eski dosya silinemezse sorun değil */
    }
    return trimmed;
  }
  return file;
}

async function download(url, workDir, { cookiesFromBrowser, onProgress, onLine, signal } = {}) {
  fs.mkdirSync(workDir, { recursive: true });
  const template = path.join(workDir, "kaynak.%(ext)s");

  let lastPercent = -1;
  let stdout;
  try {
    stdout = await run(
      [
        "-f",
        "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b[height<=1080]/b",
        "--merge-output-format",
        "mp4",
        "--no-playlist",
        "--no-warnings",
        "--newline",
        ...cookieArgs(cookiesFromBrowser),
        "--print",
        "after_move:filepath",
        "-o",
        template,
        url,
      ],
      {
        signal,
        onLine: (line) => {
          const match = /\[download\]\s+([\d.]+)%/.exec(line);
          if (match && onProgress) {
            const percent = Number(match[1]);
            if (Number.isFinite(percent) && Math.abs(percent - lastPercent) >= 1) {
              lastPercent = percent;
              onProgress(percent / 100);
            }
          }
          if (onLine) onLine(line);
        },
      }
    );
  } catch (error) {
    if (signal?.aborted || error.cancelled) throw error;
    throw new Error(friendlyError(error.message));
  }

  return pickDownloaded(workDir, stdout);
}

module.exports = {
  isInstalled,
  install,
  probe,
  run,
  download,
  record,
  toolPath,
  version,
  authArgs,
  ffmpegLocationArgs,
  classifyError,
  friendlyError,
  COOKIE_BROWSERS,
  platformFromUrl: (url) => platformFor(null, url),
};
