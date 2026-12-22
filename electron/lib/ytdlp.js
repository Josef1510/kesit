"use strict";

const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const https = require("node:https");
const { spawn } = require("node:child_process");

const TOOL_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const TOOL_NAME = "yt-dlp.exe";

function toolsDir() {
  return path.join(app.getPath("userData"), "tools");
}

function bundledTool() {
  if (process.env.KESIT_YTDLP && fs.existsSync(process.env.KESIT_YTDLP)) return process.env.KESIT_YTDLP;
  const candidates = [];
  const res = process.resourcesPath || path.join(path.dirname(app.getPath("exe")), "resources");
  candidates.push(path.join(res, "tools", TOOL_NAME));
  candidates.push(path.join(res, TOOL_NAME));
  candidates.push(path.join(path.dirname(app.getPath("exe")), "tools", TOOL_NAME));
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
    const target = toolPath();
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

function run(args, { onLine, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!isInstalled()) {
      reject(new Error("yt-dlp kurulu değil."));
      return;
    }

    const child = spawn(toolPath(), args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    let detachAbort = null;

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout += text;
      if (onLine) {
        for (const line of text.split(/\r?\n/)) if (line.trim()) onLine(line.trim());
      }
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderr += text;
      if (stderr.length > 30000) stderr = stderr.slice(-15000);
      if (onLine) {
        for (const line of text.split(/\r?\n/)) if (line.trim()) onLine(line.trim());
      }
    });

    child.on("error", (error) => {
      if (detachAbort && signal) signal.removeEventListener("abort", detachAbort);
      reject(new Error(`yt-dlp başlatılamadı: ${error.message}`));
    });
    child.on("close", (code) => {
      if (detachAbort && signal) signal.removeEventListener("abort", detachAbort);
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
        child.kill("SIGKILL");
      } else {
        detachAbort = () => child.kill("SIGKILL");
        signal.addEventListener("abort", detachAbort, { once: true });
      }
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

async function probe(url, { cookiesFromBrowser } = {}) {
  const args = ["--dump-single-json", "--no-warnings", "--no-playlist", "--skip-download", ...cookieArgs(cookiesFromBrowser), url];
  let output;
  try {
    output = await run(args);
  } catch (error) {
    throw new Error(friendlyError(error.message));
  }
  const data = parseInfo(output);
  const isLive = Boolean(data.is_live) || data.live_status === "is_live";
  return {
    url: data.webpage_url || url,
    title: data.title || "Video",
    duration: Number(data.duration) || 0,
    thumbnail: data.thumbnail || null,
    uploader: data.uploader || data.channel || null,
    extractor: data.extractor_key || data.extractor || null,
    platform: platformFor(data, url),
    isLive,
    liveStatus: data.live_status || (isLive ? "is_live" : "not_live"),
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

/* Giriş/çerez hatasını anlaşılır Türkçeye çevir. */
function friendlyError(message) {
  const text = String(message || "");
  if (/login required|sign in|log in|cookies|account|private video|age.?restricted|not available in your country|confirm your age/i.test(text)) {
    return `${text}\n\nİpucu: Bu içerik giriş veya çerez istiyor olabilir. Ayarlar → Gelişmiş bölümünden "Tarayıcı çerezleri" seçeneğini açıp tekrar dene.`;
  }
  return text;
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
  download,
  record,
  toolPath,
  version,
  platformFromUrl: (url) => platformFor(null, url),
};
