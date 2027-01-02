"use strict";

/* Kanal izleme: yayın başladığında otomatik olarak kısa bir kayıt alıp hattı çalıştırır.
   Tarayıcı açık olmasa bile Electron ana süreci çalıştığı için kontrol sürer. */

const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const ytdlp = require("./ytdlp");

const CHECK_INTERVAL = 15000;
const file = () => path.join(app.getPath("userData"), "watchers.json");

function keyOf(url) {
  return crypto.createHash("sha1").update(String(url || "").trim().toLowerCase()).digest("hex").slice(0, 12);
}

function read() {
  try {
    const list = JSON.parse(fs.readFileSync(file(), "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list) {
  const { atomicWriteJson } = require("./storage-safe");
  atomicWriteJson(file(), list.slice(0, 80), { backup: true, maxBackups: 10 });
  return list;
}

function patch(id, changes) {
  const list = read().map((item) => (item.id === id ? { ...item, ...changes } : item));
  write(list);
  return list.find((item) => item.id === id) || null;
}

let hooks = null;
let timer = null;
const busy = new Set();

function emit(type, payload = {}) {
  if (hooks?.emit) hooks.emit({ type, ...payload });
}

async function checkOne(watcher, mode = "auto") {
  if (busy.has(watcher.id)) return null;
  busy.add(watcher.id);
  const now = Date.now();
  const settings = hooks?.getSettings?.() || {};
  try {
    patch(watcher.id, { status: "checking", error: "" });
    emit("check", { id: watcher.id, title: watcher.title });

    if (!ytdlp.isInstalled()) {
      emit("log", { id: watcher.id, message: "yt-dlp kuruluyor…" });
      await ytdlp.install((f) => emit("install", { id: watcher.id, percent: Math.round(f * 100) }));
    }

    const info = await ytdlp.probe(watcher.url, {
      cookiesFromBrowser: settings.cookiesFromBrowser,
      cookiesFile: settings.cookiesFile,
      proxy: settings.proxy,
      referer: settings.referer,
    });
    const live = Boolean(info.isLive);
    const cooldownMs = Math.max(1, Number(watcher.cooldownMinutes) || 10) * 60 * 1000;
    const lastLive = Number(watcher.lastLiveAt) || 0;
    const fresh = !lastLive || now - lastLive > cooldownMs;
    const intervalSec = Math.max(30, Number(watcher.intervalSec) || 300);

    const next = patch(watcher.id, {
      title: info.title || watcher.title,
      platform: info.platform || watcher.platform || null,
      live,
      status: live ? "live" : "offline",
      lastCheck: new Date(now).toISOString(),
      nextCheck: new Date(now + intervalSec * 1000).toISOString(),
      error: "",
    });

    emit("status", { id: watcher.id, item: next });
    if (live && mode === "grab") {
      const started = hooks?.onLive?.(next, info, true);
      patch(watcher.id, { lastLiveAt: new Date().toISOString() });
      return { live: true, started: Boolean(started) };
    }
    if (mode === "check") return { live, started: false };
    if (live && fresh && watcher.enabled !== false && hooks?.onLive) {
      emit("live", { id: watcher.id, title: next.title, url: next.url });
      const started = hooks.onLive(next, info, false);
      /* Başka bir iş sürüyorsa kayıt başlamadı; bekleme süresini başlatma ki
         bir sonraki kontrolde otomatik yakalama tekrar denensin. */
      if (started?.ok === false) {
        emit("log", { id: watcher.id, message: "Başka bir iş sürüyor; canlı kayıt sonraki kontrolde denenecek." });
        return { live: true, started: false };
      }
      patch(watcher.id, { lastLiveAt: new Date().toISOString() });
      return { live: true, started: true };
    }
    return { live, started: false };
  } catch (error) {
    const message = String(error.message || error).split(/\r?\n/)[0].slice(0, 220);
    const next = patch(watcher.id, {
      status: "error",
      error: message,
      lastCheck: new Date(now).toISOString(),
      nextCheck: new Date(now + 60 * 1000).toISOString(),
    });
    emit("error", { id: watcher.id, message, item: next });
    return { live: false, error: message };
  } finally {
    busy.delete(watcher.id);
  }
}

async function tick() {
  if (!hooks?.onLive) return;
  const settings = hooks.getSettings?.() || {};
  if (settings.watchEnabled === false) return;
  const now = Date.now();
  for (const watcher of read()) {
    if (watcher.enabled === false) continue;
    if (busy.has(watcher.id)) continue;
    const due = !watcher.nextCheck || Date.parse(watcher.nextCheck) <= now;
    if (!due) continue;
    await checkOne(watcher, "auto");
  }
}

function start(options) {
  hooks = options || null;
  if (timer) clearInterval(timer);
  timer = setInterval(tick, CHECK_INTERVAL);
  timer.unref?.();
  setTimeout(tick, 1200).unref?.();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
  hooks = null;
}

module.exports = {
  read,
  write,
  patch,
  add(list) {
    write(list);
    return list;
  },
  checkOne,
  start,
  stop,
  keyOf,
};
