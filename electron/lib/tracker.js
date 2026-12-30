"use strict";

/**
 * Kesit — kampanya takip panosu ve kişisel kârlılık skoru (saf mantık).
 *
 * Aşamalar (yerel, sunucusuz):
 *   Keşif → Kuyrukta → Kesildi → Yüklendi → Ödeme bekleniyor → Ödendi / Reddedildi
 *
 * Eski `status` alanı ("hazir" / "teslim-edildi") Results sayfasındaki teslim
 * geçmişiyle uyum için korunur ve aşamayla senkron tutulur.
 */

const STAGES = [
  { id: "kesif", label: "Keşif", color: "#8b95a5", order: 0 },
  { id: "kuyrukta", label: "Kuyrukta", color: "#5b9dff", order: 1 },
  { id: "kesildi", label: "Kesildi", color: "#b388ff", order: 2 },
  { id: "yuklendi", label: "Yüklendi", color: "#38bdf8", order: 3 },
  { id: "odeme-bekliyor", label: "Ödeme bekleniyor", color: "#f5b544", order: 4 },
  { id: "odendi", label: "Ödendi", color: "#3ddc84", order: 5 },
  { id: "reddedildi", label: "Reddedildi", color: "#ff647c", order: 6 },
];

const STAGE_IDS = STAGES.map((s) => s.id);
const STAGE_LABELS = Object.fromEntries(STAGES.map((s) => [s.id, s.label]));

const POSTED_STAGES = new Set(["yuklendi", "odeme-bekliyor", "odendi", "reddedildi"]);
const APPROVED_STAGES = new Set(["yuklendi", "odeme-bekliyor", "odendi"]);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function foldTr(value) {
  return String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "");
}

const STAGE_ALIASES = {
  kesif: "kesif", discover: "kesif", discovery: "kesif", new: "kesif", yeni: "kesif",
  kuyrukta: "kuyrukta", kuyruk: "kuyrukta", queue: "kuyrukta", queued: "kuyrukta",
  planlandi: "kuyrukta", todo: "kuyrukta",
  kesildi: "kesildi", kesim: "kesildi", cut: "kesildi", edited: "kesildi",
  kurgulandi: "kesildi", kurgu: "kesildi", hazir: "kesildi", ready: "kesildi",
  yuklendi: "yuklendi", uploaded: "yuklendi", upload: "yuklendi", posted: "yuklendi",
  yayinda: "yuklendi", yayinlandi: "yuklendi", yayin: "yuklendi", live: "yuklendi",
  "teslim-edildi": "yuklendi", teslimedildi: "yuklendi", delivered: "yuklendi", gonderildi: "yuklendi",
  "odeme-bekliyor": "odeme-bekliyor", odemebekleniyor: "odeme-bekliyor", odemeBekliyor: "odeme-bekliyor",
  odemebekliyor: "odeme-bekliyor", beklemede: "odeme-bekliyor", pending: "odeme-bekliyor",
  paymentpending: "odeme-bekliyor", incelemede: "odeme-bekliyor", onaybekleniyor: "odeme-bekliyor",
  onaylandi: "odeme-bekliyor", approved: "odeme-bekliyor",
  odendi: "odendi", paid: "odendi", odemeyapildi: "odendi", odemealindi: "odendi",
  tamamlandi: "odendi", tamam: "odendi", completed: "odendi",
  reddedildi: "reddedildi", red: "reddedildi", rejected: "reddedildi", declined: "reddedildi",
  rededildi: "reddedildi", iptal: "reddedildi", cancelled: "reddedildi", hatali: "reddedildi",
};

function normalizeStage(value, fallback = "") {
  if (value === undefined || value === null || value === "") return fallback;
  const raw = String(value).trim();
  if (STAGE_IDS.includes(raw)) return raw;
  const foldedRaw = raw.toLocaleLowerCase("tr-TR").replace(/[ _]+/g, "-");
  if (STAGE_ALIASES[foldedRaw]) return STAGE_ALIASES[foldedRaw];
  const key = foldTr(raw);
  return STAGE_ALIASES[key] || fallback;
}

function statusForStage(stage) {
  return POSTED_STAGES.has(stage) ? "teslim-edildi" : "hazir";
}

/* "1,2K", "$1.234,56", "12.345", "45M" gibi değerleri sayıya çevirir. */
function parseNumber(value, opts = {}) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value === null || value === undefined) return 0;
  let s = String(value).trim();
  if (!s) return 0;
  s = s.replace(/\s|\u00a0/g, "").replace(/[$€₺£]/g, "").replace(/usd|eur|try|tl/gi, "");

  /* Sonek çarpanları (K / bin / M / milyon / B / milyar) */
  let multiplier = 1;
  const suffix = /(k|bin|m|mio|milyon|b|bn|mrd|milyar)$/i.exec(s);
  if (suffix) {
    const unit = suffix[1].toLowerCase();
    if (unit === "k" || unit === "bin") multiplier = 1e3;
    else if (unit === "m" || unit === "mio" || unit === "milyon") multiplier = 1e6;
    else multiplier = 1e9;
    s = s.slice(0, s.length - suffix[1].length);
  }

  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = s.split(",");
    if (parts.length > 2) {
      s = parts.join("");
    } else if (parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3 && multiplier === 1) {
      /* 12,345 gibi binlik ayracı; 1,5K zaten çarpanla ele alındı */
      s = parts.join("");
    } else {
      s = parts.join(".");
    }
  } else if (hasDot) {
    const parts = s.split(".");
    if (parts.length > 2) {
      s = parts.join("");
    } else if (!opts.money && parts[1].length === 3 && parts[0].length <= 3 && multiplier === 1) {
      /* Görüntülenmede "12.345" tipik TR binlik yazımıdır */
      s = parts.join("");
    }
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return n * multiplier;
}

function parseIntCount(value) {
  return Math.max(0, Math.round(parseNumber(value)));
}

function parseMoney(value) {
  return Math.round(parseNumber(value, { money: true }) * 100) / 100;
}

function inferPlatform(url) {
  const u = String(url || "").toLowerCase();
  if (u.includes("tiktok.com")) return "tiktok";
  if (u.includes("instagram.com")) return "instagram";
  if (u.includes("youtube.com") || u.includes("youtu.be")) return "youtube";
  if (u.includes("facebook.com") || u.includes("fb.watch")) return "facebook";
  return "";
}

function normalizePostUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "").toLowerCase();
}

function stageFromLegacy(item = {}) {
  const explicit = normalizeStage(item.stage, "");
  if (explicit) return explicit;
  if (item.status === "teslim-edildi") return "yuklendi";
  if (item.postUrl) return "yuklendi";
  return "kuyrukta";
}

function normalizeItem(item = {}, nowIso = new Date().toISOString()) {
  const stage = stageFromLegacy(item);
  const views = parseIntCount(item.views);
  const payout = parseMoney(item.payout);
  const postUrl = String(item.postUrl || "").trim();
  const history = Array.isArray(item.stageHistory) && item.stageHistory.length
    ? item.stageHistory.slice(-40)
    : [{ stage, at: item.updatedAt || item.createdAt || nowIso }];
  return {
    ...item,
    stage,
    status: statusForStage(stage),
    postUrl,
    platform: String(item.platform || inferPlatform(postUrl) || "").trim(),
    views,
    payout,
    paidAt: stage === "odendi" ? (item.paidAt || item.updatedAt || nowIso) : (item.paidAt || null),
    stageHistory: history,
    source: item.source || "manual",
    submittedAt: POSTED_STAGES.has(stage)
      ? (item.submittedAt || nowIso)
      : (item.status === "teslim-edildi" ? item.submittedAt || nowIso : null),
  };
}

function applyPatch(item, patch = {}, nowIso = new Date().toISOString()) {
  const base = normalizeItem(item, nowIso);
  const next = { ...base, ...patch };

  let stage = base.stage;
  if (patch.stage !== undefined && patch.stage !== null && patch.stage !== "") {
    stage = normalizeStage(patch.stage, base.stage);
  } else if (patch.status !== undefined) {
    if (patch.status === "teslim-edildi" && !POSTED_STAGES.has(base.stage)) stage = "yuklendi";
    else if (patch.status === "hazir" && POSTED_STAGES.has(base.stage)) stage = "kesildi";
  }
  next.stage = STAGE_IDS.includes(stage) ? stage : base.stage;
  next.status = statusForStage(next.stage);

  if (patch.views !== undefined) next.views = parseIntCount(patch.views);
  else next.views = base.views;
  if (patch.payout !== undefined) next.payout = parseMoney(patch.payout);
  else next.payout = base.payout;

  next.postUrl = String(patch.postUrl !== undefined ? patch.postUrl : base.postUrl || "").trim();
  next.platform = String(
    patch.platform !== undefined && patch.platform !== "" ? patch.platform : (base.platform || inferPlatform(next.postUrl))
  ).trim();
  next.note = String(patch.note !== undefined ? patch.note : base.note || "").slice(0, 500);
  next.campaignTitle = String(patch.campaignTitle !== undefined ? patch.campaignTitle : base.campaignTitle || "Kampanya").slice(0, 180);
  next.campaignId = String(patch.campaignId !== undefined ? patch.campaignId : base.campaignId || "").trim();
  next.campaignUrl = String(patch.campaignUrl !== undefined ? patch.campaignUrl : base.campaignUrl || "");
  next.publisherName = String(patch.publisherName !== undefined ? patch.publisherName : base.publisherName || "").slice(0, 180);
  next.brand = String(patch.brand !== undefined ? patch.brand : base.brand || "").slice(0, 120);

  const history = Array.isArray(base.stageHistory) ? [...base.stageHistory] : [];
  if (next.stage !== base.stage) {
    history.push({ stage: next.stage, at: nowIso });
    next.stageHistory = history.slice(-40);
  }
  next.submittedAt = POSTED_STAGES.has(next.stage) ? (base.submittedAt || nowIso) : null;
  next.paidAt = next.stage === "odendi"
    ? (patch.paidAt || base.paidAt || nowIso)
    : (patch.paidAt !== undefined ? patch.paidAt : null);
  next.updatedAt = nowIso;
  return next;
}

/* ------------------------------------------------------------- CSV ayrıştır */

const HEADER_ALIASES = {
  campaignTitle: ["kampanya", "kampanyaadi", "kampanyabaslik", "kampanyaismi", "campaign", "campaigntitle", "campaignname", "marka", "brand", "title", "baslik"],
  campaignId: ["kampanyaid", "campaignid", "cid"],
  postUrl: ["link", "url", "posturl", "postlink", "paylasimlinki", "yayinlinki", "videolink", "videourl", "baglanti", "contenturl", "video"],
  views: ["views", "view", "goruntulenme", "goruntulenmesayisi", "izlenme", "izlenmesayisi", "gosterim", "impressions", "viewcount"],
  payout: ["payout", "odeme", "odemetutari", "tutar", "kazanc", "kazanilan", "earnings", "amount", "revenue", "payment", "price", "ucret", "gelir"],
  stage: ["stage", "asama", "status", "durum", "state"],
  platform: ["platform", "sosyalmedya", "kanal", "site"],
  note: ["not", "note", "notes", "aciklama", "notlar"],
};

const ALIAS_LOOKUP = (() => {
  const map = new Map();
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const a of aliases) map.set(a, field);
  }
  return map;
})();

function splitCsvLineAware(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

function detectDelimiter(firstLine) {
  const counts = { ";": 0, ",": 0, "\t": 0, "|": 0 };
  let inQuotes = false;
  for (const ch of String(firstLine || "")) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && counts[ch] !== undefined) counts[ch] += 1;
  }
  let best = ";";
  let bestVal = -1;
  for (const d of [";", "\t", ",", "|"]) {
    if (counts[d] > bestVal) { bestVal = counts[d]; best = d; }
  }
  return bestVal > 0 ? best : (/\t/.test(firstLine) ? "\t" : ",");
}

function parseTrackerCsv(text) {
  const clean = String(text ?? "").replace(/^\uFEFF/, "");
  if (!clean.trim()) return [];
  const firstLine = clean.split(/\r?\n/)[0] || "";
  const delimiter = detectDelimiter(firstLine);
  const matrix = splitCsvLineAware(clean, delimiter);
  if (!matrix.length) return [];

  const firstMapped = matrix[0].map((c) => ALIAS_LOOKUP.get(foldTr(c)) || null);
  const hasHeader = firstMapped.filter(Boolean).length >= 1
    && matrix[0].some((c) => !/^[-+]?\d[\d.,]*$/.test(String(c).trim()));

  let columnMap = null;
  let dataRows = matrix;
  if (hasHeader) {
    columnMap = {};
    matrix[0].forEach((cell, idx) => {
      const field = ALIAS_LOOKUP.get(foldTr(cell));
      if (field && columnMap[field] === undefined) columnMap[field] = idx;
    });
    dataRows = matrix.slice(1);
  } else {
    /* Başlıksız yaygın düzen: kampanya; link; görüntülenme; ödeme; aşama (veya link; views; payout) */
    const width = matrix[0].length;
    columnMap = width <= 4 && /^https?:\/\//i.test(String(matrix[0][0]).trim())
      ? { postUrl: 0, views: 1, payout: 2, stage: 3 }
      : { campaignTitle: 0, postUrl: 1, views: 2, payout: 3, stage: 4, platform: 5, note: 6 };
  }

  const out = [];
  for (const row of dataRows) {
    const get = (field) => (columnMap[field] !== undefined ? String(row[columnMap[field]] ?? "").trim() : "");
    const campaignTitle = get("campaignTitle");
    const postUrl = get("postUrl");
    const viewsRaw = get("views");
    const payoutRaw = get("payout");
    const stageRaw = get("stage");
    const platform = get("platform");
    const note = get("note");
    const campaignId = get("campaignId");

    if (!campaignTitle && !postUrl && !viewsRaw && !payoutRaw && !note) continue;
    out.push({
      campaignId,
      campaignTitle,
      postUrl,
      views: parseIntCount(viewsRaw),
      payout: parseMoney(payoutRaw),
      stage: normalizeStage(stageRaw, ""),
      rawStage: stageRaw,
      platform: platform || inferPlatform(postUrl),
      note,
    });
  }
  return out;
}

/* --------------------------------------------------- kişisel skor ve özet */

function itemsOf(storeOrItems) {
  if (Array.isArray(storeOrItems)) return storeOrItems;
  if (storeOrItems && Array.isArray(storeOrItems.items)) return storeOrItems.items;
  return [];
}

function brandTokens(value) {
  return String(value || "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !["kampanya", "campaign", "official", "resmi", "studio"].includes(t));
}

function summarizeMetrics(list) {
  const norm = list.map((i) => normalizeItem(i));
  const posted = norm.filter((i) => POSTED_STAGES.has(i.stage) || i.postUrl || i.views > 0 || i.payout > 0);
  const totalViews = posted.reduce((s, i) => s + (i.views || 0), 0);
  const totalPayout = Math.round(posted.reduce((s, i) => s + (i.payout || 0), 0) * 100) / 100;
  const paidItems = norm.filter((i) => i.stage === "odendi");
  const paidTotal = Math.round(paidItems.reduce((s, i) => s + (i.payout || 0), 0) * 100) / 100;
  const pendingItems = norm.filter((i) => i.stage === "odeme-bekliyor");
  const pendingTotal = Math.round(pendingItems.reduce((s, i) => s + (i.payout || 0), 0) * 100) / 100;
  const rejectedCount = norm.filter((i) => i.stage === "reddedildi").length;
  const approvedItems = norm.filter((i) => APPROVED_STAGES.has(i.stage) || (i.stage === "yuklendi"));
  const decided = approvedItems.length + rejectedCount;
  const approvalRate = decided > 0 ? approvedItems.length / decided : null;
  const realCpm = totalViews >= 100 && totalPayout > 0 ? (totalPayout / totalViews) * 1000 : null;
  const avgViews = posted.length ? totalViews / posted.length : 0;
  return {
    sampleSize: posted.length,
    approvedCount: approvedItems.length,
    rejectedCount,
    approvalRate,
    totalViews,
    totalPayout,
    paidTotal,
    pendingTotal,
    realCpm,
    avgViews,
  };
}

/* Gerçekleşen CPM, onay oranı ve aşama dağılımı özeti. */
function personalSummary(storeOrItems) {
  const items = itemsOf(storeOrItems).map((i) => normalizeItem(i));
  const m = summarizeMetrics(items);
  const byStage = {};
  for (const s of STAGES) byStage[s.id] = items.filter((i) => i.stage === s.id).length;
  const unpaidViews = items
    .filter((i) => i.stage === "yuklendi" && !i.payout && i.views > 0)
    .reduce((s, i) => s + i.views, 0);
  const estimatedRevenue = Math.round((m.totalPayout + (m.realCpm ? (unpaidViews * m.realCpm) / 1000 : 0)) * 100) / 100;
  return {
    total: items.length,
    byStage,
    postedCount: m.sampleSize,
    paidCount: byStage.odendi || 0,
    rejectedCount: m.rejectedCount,
    approvedCount: m.approvedCount,
    approvalRate: m.approvalRate,
    totalViews: m.totalViews,
    totalPayout: m.totalPayout,
    paidTotal: m.paidTotal,
    pendingTotal: m.pendingTotal,
    estimatedRevenue,
    realCpm: m.realCpm,
    avgViews: m.avgViews,
  };
}

function matchesBrand(item, campaign) {
  const brandA = foldTr(campaign?.organization || campaign?.brand || "");
  const brandB = foldTr(item.publisherName || item.brand || "");
  if (brandA && brandB && (brandA === brandB || (brandA.length >= 4 && brandB.includes(brandA)))) return true;
  const tokens = brandTokens(`${campaign?.brand || ""} ${campaign?.organization || ""} ${campaign?.title || ""}`);
  if (!tokens.length) return false;
  const hay = `${item.campaignTitle || ""} ${item.publisherName || ""} ${item.brand || ""}`.toLocaleLowerCase("tr-TR");
  return tokens.filter((t) => hay.includes(t)).length >= Math.min(2, tokens.length) || (tokens.length === 1 && hay.includes(tokens[0]));
}

/**
 * "Senin skorun": yalnızca kullanıcının kendi geçmiş görüntülenme/ödeme/onay
 * verisine dayanır. Veri yoksa score=null ve açıklayıcı etiket döner.
 */
function scoreUserCampaign(submissionsStore, campaign = {}) {
  const all = itemsOf(submissionsStore).map((i) => normalizeItem(i));
  const globalMetrics = summarizeMetrics(all);

  const exactItems = all.filter((i) => i.campaignId && String(i.campaignId) === String(campaign.id || "\0"));
  const brandItems = exactItems.length ? exactItems : all.filter((i) => matchesBrand(i, campaign));
  const localHasSignal = brandItems.some((i) => i.postUrl || i.views > 0 || i.payout > 0
    || POSTED_STAGES.has(i.stage));

  if (!localHasSignal) {
    return {
      score: null,
      label: "Henüz kişisel veri yok",
      scope: "none",
      sampleSize: 0,
      approvalRate: null,
      realCpm: null,
      avgViews: 0,
      totalViews: 0,
      totalPayout: 0,
      reasons: ["Bu kampanya/marka için henüz görüntülenme veya ödeme verin yok. Takip Panosu'na yayın linki ve ödeme girdikçe kişisel skorun hesaplanır."],
    };
  }

  const local = summarizeMetrics(brandItems);
  const scope = exactItems.length ? "exact" : "brand";
  const reasons = [];

  /* Küçük örneklemi küresel ortalamayla dengele (1 şanslı video 100 puan vermesin). */
  const weightLocal = clamp(local.sampleSize / 3, 0.25, 1);
  const globalApproval = globalMetrics.approvalRate !== null ? globalMetrics.approvalRate : 0.75;
  const effectiveApproval = local.approvalRate !== null
    ? weightLocal * local.approvalRate + (1 - weightLocal) * globalApproval
    : globalApproval;
  const approvalPart = clamp(effectiveApproval, 0, 1) * 35;

  let cpmPart = 15;
  let cpmToUse = local.realCpm;
  let cpmSource = "local";
  if (cpmToUse === null && globalMetrics.realCpm !== null && local.sampleSize < 3) {
    cpmToUse = globalMetrics.realCpm;
    cpmSource = "global";
  }
  if (cpmToUse !== null && numPositive(campaign.ratePer1k)) {
    const ratio = cpmToUse / campaign.ratePer1k;
    cpmPart = clamp(ratio / 1.25, 0, 1) * 30;
    reasons.push(`Gerçekleşen CPM $${cpmToUse.toFixed(2)} (ilan $${campaign.ratePer1k}/1K${cpmSource === "global" ? ", genel ortalama" : ""}).`);
  } else if (cpmToUse !== null) {
    cpmPart = clamp(cpmToUse / 2, 0, 1) * 25;
    reasons.push(`Kaydedilen ortalama kazanç $${cpmToUse.toFixed(2)} / 1K görüntülenme.`);
  } else {
    reasons.push("Henüz ödeme tutarı girilmedi; CPM yerine onay ve görüntülenme verisi kullanıldı.");
  }

  const minViews = numPositive(campaign.minViewsToPayout) || (campaign.minPayout > 0 && campaign.ratePer1k > 0 ? (campaign.minPayout / campaign.ratePer1k) * 1000 : 0);
  let viewsPart = 10;
  if (minViews > 0) {
    viewsPart = clamp(local.avgViews / minViews, 0, 1.25) / 1.25 * 20;
    if (local.avgViews >= minViews) reasons.push(`Ortalama görüntülenmen (${Math.round(local.avgViews).toLocaleString("tr-TR")}) ödeme eşiğini aşıyor.`);
    else reasons.push(`Ortalama görüntülenmen (${Math.round(local.avgViews).toLocaleString("tr-TR")}) ödeme eşiğinin altında (${Math.round(minViews).toLocaleString("tr-TR")}).`);
  } else if (local.avgViews > 0) {
    viewsPart = clamp(Math.log10(Math.max(1, local.avgViews)) / 5, 0, 1) * 20;
  }

  const volumePart = clamp(local.sampleSize / 5, 0, 1) * 15;
  const rawScore = approvalPart + cpmPart + viewsPart + volumePart;
  const score = Math.round(clamp(rawScore, 0, 100));

  if (local.approvalRate !== null) {
    reasons.push(`Onay oranın %${Math.round(local.approvalRate * 100)} (${local.approvedCount} uygun / ${local.rejectedCount} red).`);
  }

  return {
    score,
    label: "Senin skorun",
    scope,
    sampleSize: local.sampleSize,
    approvalRate: local.approvalRate,
    realCpm: local.realCpm,
    avgViews: local.avgViews,
    totalViews: local.totalViews,
    totalPayout: local.totalPayout,
    reasons,
  };
}

function numPositive(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

module.exports = {
  STAGES,
  STAGE_IDS,
  STAGE_LABELS,
  STAGE_ALIASES,
  POSTED_STAGES,
  APPROVED_STAGES,
  normalizeStage,
  statusForStage,
  normalizeItem,
  applyPatch,
  parseNumber,
  parseIntCount,
  parseMoney,
  inferPlatform,
  normalizePostUrl,
  parseTrackerCsv,
  personalSummary,
  scoreUserCampaign,
};
