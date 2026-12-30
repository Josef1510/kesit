"use strict";

/* Kesit — yerel teslim geçmişi + kampanya takip panosu.
   Otomatik yükleme/gönderim yapmaz; hazırlanan teslim kitlerini, aşamaları,
   yayın bağlantılarını, görüntülenme ve ödemeleri yalnızca bu bilgisayarda saklar. */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { atomicWriteJson } = require("./storage-safe");
const tracker = require("./tracker");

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
  store.updatedAt = new Date().toISOString();
  atomicWriteJson(file, store, { backup: true, maxBackups: 10 });
  return store;
}

function makeId(projectDir, campaignId, extra = "") {
  return crypto.createHash("sha1")
    .update(`${projectDir}|${campaignId}|${extra}`).digest("hex").slice(0, 16);
}

function upsertInStore(store, payload = {}, nowIso = new Date().toISOString()) {
  const postUrlKey = tracker.normalizePostUrl(payload.postUrl || "");
  let existing = null;
  if (payload.id) existing = store.items.find((x) => x.id === payload.id) || null;
  if (!existing && postUrlKey) {
    existing = store.items.find((x) => tracker.normalizePostUrl(x.postUrl) === postUrlKey) || null;
  }

  let id;
  if (existing) id = existing.id;
  else if (payload.id) id = String(payload.id);
  else if (payload.dedupeKey || payload.projectDir) {
    id = makeId(payload.projectDir || "", payload.campaignId || "", postUrlKey || payload.campaignUrl || "");
  } else {
    id = `sub-${crypto.randomBytes(8).toString("hex")}`;
  }

  const base = existing
    ? existing
    : {
      id,
      status: "hazir",
      stage: undefined,
      campaignId: "",
      campaignTitle: "Kampanya",
      campaignUrl: "",
      publisherName: "",
      publisherUrl: "",
      bannerUrl: "",
      avatarUrl: "",
      projectDir: "",
      clipCount: 0,
      okCount: 0,
      note: "",
      views: 0,
      payout: 0,
      createdAt: nowIso,
      submittedAt: null,
      source: payload.source || "manual",
    };

  const merged = {
    ...base,
    ...payload,
    id,
    campaignId: String(payload.campaignId !== undefined ? payload.campaignId : base.campaignId || "").trim(),
    campaignTitle: String(payload.campaignTitle || base.campaignTitle || "Kampanya").slice(0, 180),
    campaignUrl: String(payload.campaignUrl !== undefined ? payload.campaignUrl : base.campaignUrl || ""),
    publisherName: String(payload.publisherName !== undefined ? payload.publisherName : base.publisherName || ""),
    publisherUrl: String(payload.publisherUrl !== undefined ? payload.publisherUrl : base.publisherUrl || ""),
    bannerUrl: String(payload.bannerUrl !== undefined ? payload.bannerUrl : base.bannerUrl || ""),
    avatarUrl: String(payload.avatarUrl !== undefined ? payload.avatarUrl : base.avatarUrl || ""),
    projectDir: String(payload.projectDir !== undefined ? payload.projectDir : base.projectDir || ""),
    clipCount: Number(payload.clipCount ?? base.clipCount ?? 0) || 0,
    okCount: Number(payload.okCount ?? base.okCount ?? 0) || 0,
    note: String(payload.note !== undefined ? payload.note : base.note || "").slice(0, 500),
    source: payload.source || base.source || "manual",
    createdAt: base.createdAt || nowIso,
  };
  /* Yeni kartta varsayılan aşama: postUrl varsa Yüklendi, yoksa Kuyrukta. */
  if (!existing && !payload.stage && !payload.status) {
    merged.stage = tracker.normalizePostUrl(merged.postUrl) ? "yuklendi" : "kuyrukta";
  }
  const next = tracker.applyPatch(base, merged, nowIso);
  next.id = id;
  next.createdAt = base.createdAt || nowIso;

  if (existing) store.items = store.items.map((x) => (x.id === id ? next : x));
  else store.items.unshift(next);
  store.items = store.items.slice(0, 600);
  return { item: next, created: !existing };
}

function add(userData, payload = {}) {
  const store = read(userData);
  const projectDir = String(payload.projectDir || "").trim();
  const campaignId = String(payload.campaignId || "").trim();
  const id = payload.id || makeId(projectDir, campaignId, payload.campaignUrl || "");
  const existing = store.items.find((x) => x.id === id) || null;
  const body = {
    ...(existing || {}),
    ...payload,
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
    status: payload.status || payload.stage ? undefined : (existing?.status || "hazir"),
    createdAt: existing?.createdAt || new Date().toISOString(),
    submittedAt: existing?.submittedAt || null,
    source: payload.source || existing?.source || "pipeline",
  };
  if (body.status === undefined) delete body.status;
  const nowIso = new Date().toISOString();
  const next = tracker.applyPatch(existing || { ...body, stage: payload.stage || "kesildi" }, body, nowIso);
  next.id = id;
  next.createdAt = body.createdAt;
  if (existing) store.items = store.items.map((x) => (x.id === id ? next : x));
  else store.items.unshift(next);
  store.items = store.items.slice(0, 600);
  write(userData, store);
  return { ok: true, item: next, items: store.items };
}

function update(userData, id, patch = {}) {
  const store = read(userData);
  const found = store.items.find((x) => x.id === id);
  if (!found) return { ok: false, message: "Teslim kaydı bulunamadı." };
  const next = tracker.applyPatch(found, patch || {});
  next.id = found.id;
  next.createdAt = found.createdAt;
  store.items = store.items.map((x) => (x.id === id ? next : x));
  write(userData, store);
  return { ok: true, item: next, items: store.items };
}

function upsertCard(userData, payload = {}) {
  const store = read(userData);
  const { item, created } = upsertInStore(store, payload);
  write(userData, store);
  return { ok: true, created, item, items: store.items, summary: tracker.personalSummary(store.items) };
}

function importCsv(userData, text) {
  const rows = tracker.parseTrackerCsv(text);
  if (!rows.length) {
    return { ok: false, message: "CSV'de içe aktarılacak satır bulunamadı. Başlıklar: Kampanya; Link; Görüntülenme; Ödeme; Aşama", imported: 0, created: 0, updated: 0 };
  }
  const store = read(userData);
  let created = 0;
  let updated = 0;
  for (const row of rows) {
    const payload = { ...row, source: "csv" };
    if (!payload.stage) delete payload.stage;
    const res = upsertInStore(store, payload);
    if (res.created) created += 1;
    else updated += 1;
  }
  write(userData, store);
  return {
    ok: true,
    imported: rows.length,
    created,
    updated,
    total: store.items.length,
    items: store.items,
    summary: tracker.personalSummary(store.items),
    message: `${created} yeni kart eklendi, ${updated} mevcut kart güncellendi.`,
  };
}

function remove(userData, id) {
  const store = read(userData);
  store.items = store.items.filter((x) => x.id !== id);
  write(userData, store);
  return { ok: true, items: store.items };
}

function board(userData) {
  const store = read(userData);
  const items = store.items.map((i) => tracker.normalizeItem(i));
  const summary = tracker.personalSummary(items);
  const stages = tracker.STAGES.map((s) => ({
    ...s,
    count: summary.byStage[s.id] || 0,
  }));
  const columns = stages.map((s) => ({
    ...s,
    items: items.filter((i) => i.stage === s.id),
  }));
  return {
    ok: true,
    updatedAt: store.updatedAt,
    items,
    stages,
    stageList: tracker.STAGE_IDS,
    columns,
    summary,
  };
}

module.exports = {
  STAGES: tracker.STAGES,
  STAGE_IDS: tracker.STAGE_IDS,
  read, write, add, update, remove,
  upsertCard, importCsv, board,
  personalSummary: tracker.personalSummary,
  scoreUserCampaign: tracker.scoreUserCampaign,
  parseTrackerCsv: tracker.parseTrackerCsv,
};
