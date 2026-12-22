"use strict";

const fs = require("node:fs");
const path = require("node:path");
const tls = require("node:tls");

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function normalizePlatform(platform, url = "") {
  const raw = String(platform || "").toLowerCase();
  const u = String(url || "").toLowerCase();
  if (raw.includes("twitch") || u.includes("twitch.tv")) return "twitch";
  if (raw.includes("kick") || u.includes("kick.com")) return "kick";
  if (raw.includes("youtube") || u.includes("youtube.com") || u.includes("youtu.be")) return "youtube";
  return raw || "unknown";
}

function channelFromUrl(url, platform) {
  try {
    const u = new URL(String(url || ""));
    const parts = u.pathname.split("/").filter(Boolean);
    if (platform === "twitch") return (parts[0] || "").replace(/^@/, "").toLowerCase();
    if (platform === "kick") return (parts[0] || "").replace(/^@/, "").toLowerCase();
    if (platform === "youtube") {
      if (parts[0] === "channel") return parts[1] || "";
      if (parts[0] === "@") return parts[1] || parts[0];
      return parts[0] || "";
    }
    return parts[0] || "";
  } catch {
    return "";
  }
}

function normalizeText(text) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, 500);
}

function makePeakBuckets(messages, startMs) {
  const buckets = new Map();
  for (const msg of messages) {
    const t = Number(msg.t);
    if (!Number.isFinite(t)) continue;
    const sec = Math.max(0, (t - startMs) / 1000);
    const bucket = Math.floor(sec / 5) * 5;
    buckets.set(bucket, (buckets.get(bucket) || 0) + 1);
  }
  const counts = [...buckets.values()];
  const med = median(counts) || 0;
  const max = Math.max(1, ...counts, 0);
  const peaks = [];
  for (const [t, count] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    const score = med > 0 ? clamp((count - med) / Math.max(med * 2, 1), 0, 1) : clamp(count / max, 0, 1);
    if (score >= 0.6 && count >= 3) peaks.push({ t, score: Math.round(score * 1000) / 1000, count });
  }
  return peaks;
}

function extractChatRecords(input) {
  const out = [];
  const push = (t, user, text) => {
    const msg = normalizeText(text);
    if (!msg) return;
    let ts = Number(t);
    if (!Number.isFinite(ts)) {
      const parsed = Date.parse(String(t || ""));
      ts = Number.isFinite(parsed) ? parsed : NaN;
    }
    if (!Number.isFinite(ts)) return;
    if (ts > 0 && ts < 10_000_000_000) ts *= 1000; // seconds epoch
    out.push({ t: ts, user: String(user || "chat").slice(0, 80), text: msg });
  };

  const walk = (item) => {
    if (!item || typeof item !== "object") return;
    if (typeof item.text === "string" && (item.t || item.time || item.timestamp || item.time_in_seconds)) {
      push(item.t ?? item.time ?? item.timestamp ?? item.time_in_seconds, item.user || item.author?.name || item.author, item.text);
      return;
    }
    if (typeof item.message === "string" && (item.timestamp || item.time_in_seconds || item.time)) {
      push(item.timestamp ?? item.time_in_seconds ?? item.time, item.author?.name || item.user, item.message);
      return;
    }
    // yt-dlp live_chat replay shape
    const actions = item.replayChatItemAction?.actions || item.actions;
    if (Array.isArray(actions)) {
      for (const action of actions) {
        const msg = action?.addChatItemAction?.item?.liveChatTextMessageRenderer;
        if (!msg) continue;
        const runs = msg.message?.runs || [];
        const text = runs.map((r) => r.text || r.emoji?.emojiId || "").join("");
        const user = msg.authorName?.simpleText || "";
        const t = Number(msg.timestampUsec) / 1000;
        if (text) push(t, user, text);
      }
      return;
    }
    // simple runs shape
    if (item.message?.runs) {
      const text = item.message.runs.map((r) => r.text || "").join("");
      push(item.timestamp ?? item.time_in_seconds ?? item.time ?? item.timestampUsec / 1000, item.author?.name || item.author, text);
      return;
    }
    if (Array.isArray(item)) {
      for (const v of item) walk(v);
      return;
    }
    for (const value of Object.values(item)) {
      if (Array.isArray(value)) {
        for (const v of value) walk(v);
      }
    }
  };

  walk(input);
  out.sort((a, b) => a.t - b.t);
  return out;
}

function parseChatFile(file) {
  try {
    if (!file || !fs.existsSync(file)) return { messages: [], peaks: [] };
    const raw = fs.readFileSync(file, "utf8");
    let items = [];
    const trimmed = raw.trim();
    if (!trimmed) return { messages: [], peaks: [] };
    if (trimmed.startsWith("[")) {
      try { items = JSON.parse(trimmed); } catch { items = []; }
    } else {
      // JSONL / ndjson
      items = trimmed.split(/\r?\n/).map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      }).filter(Boolean);
      // if yt-dlp emitted a single object per file
      if (!items.length) {
        try { items = [JSON.parse(trimmed)]; } catch { items = []; }
      }
    }
    const messages = extractChatRecords(items);
    const start = messages[0]?.t || Date.now();
    const peaks = makePeakBuckets(messages, start);
    // For parsed files with epoch timestamps, also provide relative peaks from first message.
    return { messages, peaks };
  } catch {
    return { messages: [], peaks: [] };
  }
}

function startChatCapture({ platform, url, channel, workDir } = {}) {
  const kind = normalizePlatform(platform, url);
  const chan = String(channel || channelFromUrl(url, kind) || "").replace(/^#/, "").trim().toLowerCase();
  const startMs = Date.now();
  const messages = [];
  let socket = null;
  let closed = false;
  let buffer = "";
  let pingTimer = null;

  const push = (msg) => {
    if (!msg || !msg.text) return;
    messages.push(msg);
    if (messages.length > 20000) messages.splice(0, messages.length - 20000);
  };

  const saveLog = () => {
    try {
      if (!workDir) return null;
      fs.mkdirSync(workDir, { recursive: true });
      const file = path.join(workDir, `chat-${kind || "live"}.jsonl`);
      fs.writeFileSync(file, messages.map((m) => JSON.stringify(m)).join("\n") + (messages.length ? "\n" : ""), "utf8");
      return file;
    } catch {
      return null;
    }
  };

  const stop = () => {
    if (closed) return { messages: messages.slice(), peaks: makePeakBuckets(messages, startMs), file: saveLog() };
    closed = true;
    try { if (pingTimer) clearInterval(pingTimer); } catch {}
    try { socket?.end?.(); } catch {}
    try { socket?.destroy?.(); } catch {}
    socket = null;
    return { messages: messages.slice(), peaks: makePeakBuckets(messages, startMs), file: saveLog() };
  };

  if (kind !== "twitch" || !chan) {
    return {
      supported: false,
      platform: kind,
      channel: chan,
      stop,
      peaks: () => makePeakBuckets(messages, startMs),
      messages: () => messages.slice(),
    };
  }

  try {
    socket = tls.connect({ host: "irc.chat.twitch.tv", port: 6697, servername: "irc.chat.twitch.tv" }, () => {
      try {
        const nick = `justinfan${Math.floor(10000 + Math.random() * 80000)}`;
        socket.write("CAP REQ :twitch.tv/tags twitch.tv/commands\r\n");
        socket.write("PASS oauth:anonymous\r\n");
        socket.write(`NICK ${nick}\r\n`);
        socket.write(`JOIN #${chan}\r\n`);
      } catch {}
    });

    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      buffer += String(chunk || "");
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, "");
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        if (line.startsWith("PING")) {
          try { socket.write(`PONG ${line.slice(5)}\r\n`); } catch {}
          continue;
        }
        // tags may prefix
        const m = line.match(/^(?:@([^\s]+)\s+)?:(\S+?)!\S+\s+PRIVMSG\s+#(\S+)\s+:(.*)$/);
        if (!m) continue;
        const tags = Object.fromEntries(String(m[1] || "").split(";").filter(Boolean).map((p) => {
          const i = p.indexOf("=");
          return i === -1 ? [p, ""] : [p.slice(0, i), p.slice(i + 1)];
        }));
        const user = tags["display-name"] || m[2] || "chat";
        const text = normalizeText(m[4]);
        if (text) push({ t: Date.now(), user, text });
      }
      if (buffer.length > 64_000) buffer = buffer.slice(-16_000);
    });
    socket.on("error", () => { /* sessiz: sohbet sinyali opsiyonel */ });
    socket.on("close", () => { closed = true; try { if (pingTimer) clearInterval(pingTimer); } catch {} });
    pingTimer = setInterval(() => {
      try { if (socket && !closed) socket.write("PING :kesit\r\n"); } catch {}
    }, 25000);
    if (typeof pingTimer.unref === "function") pingTimer.unref();
  } catch {
    // opsiyonel özellik; ana pipeline etkilenmez
  }

  return {
    supported: true,
    platform: kind,
    channel: chan,
    stop,
    peaks: () => makePeakBuckets(messages, startMs),
    messages: () => messages.slice(),
  };
}

module.exports = { startChatCapture, parseChatFile, makePeakBuckets, normalizePlatform };