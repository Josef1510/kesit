"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

let appRef = null;
try { appRef = require("electron").app; } catch {}

function bundledTool(name) {
  const exe = process.platform === "win32" && !name.endsWith(".exe") ? `${name}.exe` : name;
  const candidates = [];
  if (process.env.KESIT_TOOLS_DIR) candidates.push(path.join(process.env.KESIT_TOOLS_DIR, exe));
  if (appRef) {
    const res = process.resourcesPath || path.join(path.dirname(appRef.getPath("exe")), "resources");
    candidates.push(path.join(res, "tools", exe));
    candidates.push(path.join(res, "bin", exe));
    candidates.push(path.join(path.dirname(appRef.getPath("exe")), "tools", exe));
  }
  candidates.push(path.join(__dirname, "..", "..", "tools", exe));
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch {}
  }
  return null;
}

const FFMPEG = process.env.KESIT_FFMPEG || bundledTool("ffmpeg") || "ffmpeg";
const FFPROBE = process.env.KESIT_FFPROBE || bundledTool("ffprobe") || "ffprobe";

/* Donanım kodlayıcılarını bir kez tespit et; yoksa CPU'ya dön. */
let encoderCache = null;

function bestEncoder() {
  if (encoderCache) return encoderCache;
  try {
    const result = spawnSync(FFMPEG, ["-hide_banner", "-encoders"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 8000,
    });
    const text = `${result.stdout || ""}\n${result.stderr || ""}`;
    const candidates = [
      { id: "nvenc", name: "NVIDIA NVENC", codec: "h264_nvenc", match: /\bh264_nvenc\b/ },
      { id: "qsv", name: "Intel Quick Sync", codec: "h264_qsv", match: /\bh264_qsv\b/ },
      { id: "amf", name: "AMD AMF", codec: "h264_amf", match: /\bh264_amf\b/ },
    ];
    const listed = candidates.filter((item) => item.match.test(text));

    /* Listede olması çalıştığı anlamına gelmez: kısa bir deneme kodlaması yap. */
    for (const item of listed) {
      const probe = spawnSync(
        FFMPEG,
        [
          "-hide_banner", "-loglevel", "error",
          "-f", "lavfi", "-i", "color=c=black:s=256x256:r=30:d=0.3",
          "-c:v", item.codec, "-f", "null", "-",
        ],
        { encoding: "utf8", windowsHide: true, timeout: 10000 }
      );
      if (probe.status === 0) {
        encoderCache = { id: item.id, name: item.name };
        return encoderCache;
      }
    }
    encoderCache = { id: "x264", name: "CPU (x264)" };
  } catch {
    encoderCache = { id: "x264", name: "CPU (x264)" };
  }
  return encoderCache;
}

function ffprobe(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      FFPROBE,
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
      { windowsHide: true }
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (err += d.toString()));
    child.on("error", (e) => reject(new Error(`ffprobe çalıştırılamadı: ${e.message}`)));
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffprobe hatası: ${err.slice(-500)}`));
      try {
        resolve(JSON.parse(out));
      } catch (e) {
        reject(new Error(`ffprobe çıktısı okunamadı: ${e.message}`));
      }
    });
  });
}

function rotationOf(stream) {
  const tagRotate = stream?.tags?.rotate;
  if (tagRotate !== undefined && tagRotate !== null && tagRotate !== "") {
    const n = Number(tagRotate);
    if (Number.isFinite(n)) return n;
  }
  const side = stream?.side_data_list || [];
  for (const item of side) {
    if (typeof item.rotation === "number") return item.rotation;
  }
  return 0;
}

async function probeSource(file) {
  const info = await ffprobe(file);
  const streams = info.streams || [];
  const video = streams.find((s) => s.codec_type === "video" && s.disposition?.attached_pic !== 1);
  if (!video) throw new Error("Bu dosyada video akışı bulunamadı.");

  const rotation = rotationOf(video);
  const rotated = Math.abs(rotation) % 180 === 90;
  const width = rotated ? Number(video.height) : Number(video.width);
  const height = rotated ? Number(video.width) : Number(video.height);
  const duration = Number(info.format?.duration || video.duration || 0);
  const hasAudio = streams.some((s) => s.codec_type === "audio");

  return {
    path: file,
    name: file.split(/[\\/]/).pop(),
    width,
    height,
    duration,
    rotation,
    hasAudio,
    fps: video.r_frame_rate || null,
    bitrate: Number(info.format?.bit_rate || 0),
    sizeBytes: Number(info.format?.size || 0),
  };
}

/**
 * ffmpeg çalıştırır, -progress çıktısını yüzdeye çevirir.
 * totalSeconds verilirse yüzde hesaplanır.
 */
function runFFmpeg(args, options = {}) {
  const { cwd, totalSeconds = 0, onProgress, onLine, signal } = options;

  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-nostdin", "-progress", "pipe:1", "-nostats", ...args], {
      cwd,
      windowsHide: true,
    });
    let detachAbort = null;

    if (signal) {
      if (signal.aborted) {
        child.kill("SIGKILL");
      } else {
        detachAbort = () => child.kill("SIGKILL");
        signal.addEventListener("abort", detachAbort, { once: true });
      }
    }

    let err = "";
    let buffer = "";

    child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        const idx = line.indexOf("=");
        if (idx === -1) continue;
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        if (key === "out_time_us" && totalSeconds > 0) {
          const seconds = Number(value) / 1e6;
          if (Number.isFinite(seconds) && onProgress) {
            onProgress(Math.max(0, Math.min(1, seconds / totalSeconds)));
          }
        }
      }
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      err += text;
      if (err.length > 40000) err = err.slice(-20000);
      if (onLine) {
        for (const line of text.split(/\r?\n/)) {
          if (line.trim()) onLine(line.trim());
        }
      }
    });

    child.on("error", (e) => {
      if (detachAbort && signal) signal.removeEventListener("abort", detachAbort);
      reject(new Error(`ffmpeg başlatılamadı: ${e.message}`));
    });
    child.on("close", (code) => {
      if (detachAbort && signal) signal.removeEventListener("abort", detachAbort);
      if (code === 0) return resolve({ ok: true });
      const tail = err.trim().split(/\r?\n/).slice(-12).join("\n");
      reject(new Error(`ffmpeg hatası (kod ${code}):\n${tail}`));
    });
  });
}

function fileExists(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function humanSize(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

module.exports = { FFMPEG, FFPROBE, ffprobe, probeSource, runFFmpeg, fileExists, humanSize, bestEncoder };
