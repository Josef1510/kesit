"use strict";

/* Kesit — yerel teslim geçmişi. Otomatik yükleme/gönderim yapmaz;
   hazırlanan teslim kitlerini ve "teslim ettim" işaretlerini bu bilgisayarda saklar. */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function fileOf(userData) {
  return path.join(userData || "", "submissions.json");
}

function read(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(userData), "utf8"));
    return {
      updatedAt: raw.updatedAt || null,
      items: Array.isArray(raw.items) ? raw.items : [],
    };
  } catch {
    return { updatedAt: null, items: [] };
  }
}

function write(userData, store) {
  const file = fileOf(userData);
  if (!file || file === "submissions.json") return store;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
  return store;
}

function add(userData, payload = {}) {
  const store = read(userData);
  const projectDir = String(payload.projectDir || "").trim();
  const campaignId = String(payload.campaignId || "").trim();
  const id = payload.id || crypto.createHash("sha1")
    .update(`${projectDir}|${campaignId}|${payload.campaignUrl || ""}`).digest("hex").slice(0, 16);
  const existing = store.items.find((x) => x.id === id);
  const entry = {
    ...(existing || {}),
    id,
    campaignId,
    campaignTitle: String(payload.campaignTitle || existing?.campaignTitle || "Kampanya").slice(0, 180),
    campaignUrl: String(payload.campaignUrl || existing?.campaignUrl || ""),
    publisherName: String(payload.publisherName || existing?.publisherName || ""),
    publisherUrl: String(payload.publisherUrl || existing?.publisherUrl || ""),
    bannerUrl: String(payload.bannerUrl || existing?.bannerUrl || ""),
    avatarUrl: String(payload.avatarUrl || existing?.avatarUrl || ""),
    projectDir,
    clipCount: Number(payload.clipCount ?? existing?.clipCount ?? 0) || 0,
    okCount: Number(payload.okCount ?? existing?.okCount ?? 0) || 0,
    note: String(payload.note ?? existing?.note ?? "").slice(0, 500),
    status: existing?.status || "hazir",
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    submittedAt: existing?.submittedAt || null,
  };
  if (existing) {
    store.items = store.items.map((x) => (x.id === id ? entry : x));
  } else {
    store.items.unshift(entry);
  }
  store.items = store.items.slice(0, 300);
  write(userData, store);
  return { ok: true, item: entry, items: store.items };
}

function update(userData, id, patch = {}) {
  const store = read(userData);
  const found = store.items.find((x) => x.id === id);
  if (!found) return { ok: false, message: "Teslim kaydı bulunamadı." };
  const status = patch.status === "teslim-edildi" ? "teslim-edildi"
    : patch.status === "hazir" ? "hazir" : found.status;
  const next = {
    ...found,
    ...patch,
    id: found.id,
    status,
    note: String(patch.note ?? found.note ?? "").slice(0, 500),
    submittedAt: status === "teslim-edildi" ? (found.submittedAt || new Date().toISOString()) : null,
    updatedAt: new Date().toISOString(),
  };
  store.items = store.items.map((x) => (x.id === id ? next : x));
  write(userData, store);
  return { ok: true, item: next, items: store.items };
}

function remove(userData, id) {
  const store = read(userData);
  store.items = store.items.filter((x) => x.id !== id);
  write(userData, store);
  return { ok: true, items: store.items };
}

module.exports = { read, add, update, remove };
