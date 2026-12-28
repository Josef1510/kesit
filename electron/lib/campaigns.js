"use strict";

/* Kesit Kampanya Keşfi — tamamen yerel, ücretsiz ve sınırsız.
   Yalnızca Content Rewards'ın herkese açık keşif/kampanya sayfalarını okur;
   giriş, API anahtarı, abonelik veya üçüncü taraf servis kullanmaz.
   Geçmiş anlık görüntüleri %APPDATA/Kesit/campaigns.json içinde saklar,
   böylece günlük yakma ve ivme metrikleri de yerel olarak hesaplanır. */

const fs = require("node:fs");
const path = require("node:path");

const DISCOVER_URL = "https://contentrewards.com/c/discover/clipping";
const DISCOVER_BASE = "https://contentrewards.com/c/discover";
const CAMPAIGN_URL = "https://contentrewards.com/c/campaigns/";
const PROFILE_URL = "https://contentrewards.com/c/";
const CDN_BASE = "https://crusercontent.com/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const STOPWORDS = new Set([
  "clipping", "campaign", "clip", "clips", "video", "videos", "viral", "payout", "cpm",
  "reward", "rewards", "content", "brand", "official", "live", "shorts", "short",
  "tiktok", "instagram", "youtube", "reels", "the", "and", "for", "with", "from",
  "your", "our", "new", "best", "top", "pool", "event", "series", "edition",
  "klipler", "kampanya", "video", "için", "ve", "ile", "bir", "the",
]);

const AUDIENCE_COUNTRIES = [
  "Tier 1", "USA", "US", "United States", "UK", "United Kingdom", "CA", "Canada",
  "AU", "Australia", "DE", "Germany", "FR", "France", "TR", "Turkey",
];

const SOURCE_HOSTS = /(?:^|\.)(?:youtube\.com|youtu\.be|twitch\.tv|kick\.com|tiktok\.com|instagram\.com|facebook\.com|vimeo\.com|x\.com|rumble\.com|trovo\.live)$/i;

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function money(value) {
  const n = num(value, 0);
  if (!n) return "$0";
  if (n >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return `$${n.toFixed(n < 10 ? 2 : 0).replace(/\.00$/, "")}`;
}

function compact(value) {
  const n = num(value, 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return String(Math.round(n));
}

/* Content Rewards görselleri keşif listesinde tam URL, detayda göreli yol gelir. */
function cdnUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${CDN_BASE}${raw.replace(/^\/+/, "")}`;
}

function profileUrl(handle) {
  const clean = String(handle || "").trim().replace(/^@/, "");
  return clean ? `${PROFILE_URL}${encodeURIComponent(clean)}` : "";
}

function storeFile(userData) {
  return path.join(userData || "", "campaigns.json");
}

function readStore(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(userData), "utf8"));
    return {
      updatedAt: raw.updatedAt || null,
      campaigns: Array.isArray(raw.campaigns) ? raw.campaigns : [],
      history: raw.history && typeof raw.history === "object" ? raw.history : {},
      source: raw.source && typeof raw.source === "object" ? raw.source : {},
      changeLog: Array.isArray(raw.changeLog) ? raw.changeLog : [],
    };
  } catch {
    return { updatedAt: null, campaigns: [], history: {}, source: {}, changeLog: [] };
  }
}

/* Kaynağın kendi arayüzündeki metinlerini bozmadan yönlendirme kontrol
   karakterlerini (⁦⁩ vb.) ve kaynağın çift dolar kaçışını ($$2 → $2) çözer. */
function cleanSourceLabel(value) {
  return String(value || "")
    .replace(/[\u2066\u2067\u2068\u2069\u200E\u200F]/g, "")
    .replace(/^\$\$/, "$")
    .trim();
}

/* Kaynak kartındaki ödeme rozeti "$1.35/1K" biçimindedir. */
function rateChipLabel(raw) {
  const label = cleanSourceLabel(raw?.ratePer1kLabel || raw?.rateLabel);
  if (!label) return "";
  return /\/1K/i.test(label) ? label : `${label}/1K`;
}

function shortFundedAgo(value) {
  const head = String(value || "").split(":")[0].trim();
  return /^\d+(?:\.\d+)?[smhdwmo]$/i.test(head) ? head : "";
}

function sourceSnapshot(raw) {
  const keys = [
    "ratePer1kLabel", "budgetSpentLabel", "budgetTotalLabel", "progressPercentage",
    "fundedAgo", "coBrand", "group", "opensAt", "organizationProfileHandle",
    "organizationExperienceId", "payoutSortRaw", "availableBudgetRaw",
    "budgetSpentRaw", "budgetTotalRaw", "creatorCountRaw", "submissionCountRaw",
    "launchedAtMs", "category", "platforms", "type", "requiresApplication",
    "isVerified", "maxPayoutCents", "thumbnail", "avatar",
  ];
  const out = {};
  for (const key of keys) {
    if (raw && raw[key] !== undefined && raw[key] !== null) out[key] = raw[key];
  }
  return out;
}

/* Önceki kayıtla karşılaştırıp gerçek kural/fiyat değişimlerini çıkarır. */
function compareRules(prev, next) {
  if (!prev) return [];
  const fields = [
    ["description", "brief"],
    ["hashtags", "hashtag"],
    ["duration", "süre"],
    ["ratePer1k", "oran"],
    ["requiresApplication", "başvuru"],
    ["status", "durum"],
  ];
  const changes = [];
  for (const [key, label] of fields) {
    const a = Array.isArray(prev[key]) ? prev[key].join(" ") : prev[key];
    const b = Array.isArray(next[key]) ? next[key].join(" ") : next[key];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) changes.push(label);
  }
  const before = num(prev.budgetLeft, 0);
  const after = num(next.budgetLeft, 0);
  if (before > 0 && Math.abs(after - before) / before >= 0.1 && Math.abs(after - before) >= 100) {
    changes.push("bütçe");
  }
  return changes;
}

function writeStore(userData, store) {
  const file = storeFile(userData);
  if (!file || file === "campaigns.json") return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
}

/* Keşif sayfası her HTTP yanıtında initialResults içinde 2 sonuç sayfası
   (2 × 50 kampanya), initialConfiguration içinde kaynağın kategori ağacı ve
   Clipping/UGC sekmeleri, ayrıca nextPageHref ile sonraki sayfa bağlantısı verir. */
function parseInitialResults(decoded) {
  const marker = '"initialResults":';
  const at = String(decoded || "").indexOf(marker);
  if (at < 0) return [];
  const start = decoded.indexOf("[", at + marker.length);
  if (start < 0) return [];
  const end = balancedEnd(decoded, start, "[", "]");
  if (end < 0) return [];
  try {
    const parsed = JSON.parse(decoded.slice(start, end));
    return Array.isArray(parsed) ? parsed.filter((page) => page && Array.isArray(page.campaigns)) : [];
  } catch {
    return [];
  }
}

function parseInitialConfig(decoded) {
  const empty = { categories: [], modes: [] };
  const marker = '"initialConfiguration":';
  const at = String(decoded || "").indexOf(marker);
  if (at < 0) return empty;
  const start = decoded.indexOf("{", at + marker.length);
  if (start < 0) return empty;
  const end = balancedEnd(decoded, start, "{", "}");
  if (end < 0) return empty;
  try {
    const cfg = JSON.parse(decoded.slice(start, end));
    const categories = Array.isArray(cfg.categories)
      ? cfg.categories.filter((c) => c && c.id && c.label).map((c) => ({
        id: String(c.id), label: String(c.label), parent: c.parent ? String(c.parent) : null,
      }))
      : [];
    const modeList = Object.values(cfg).find((v) => Array.isArray(v)
      && v.some((x) => x && String(x.id) === "clipping" && x.label));
    const modes = Array.isArray(modeList)
      ? modeList.filter((x) => x && x.id && x.label).map((x) => ({ id: String(x.id), label: String(x.label) }))
      : [];
    return { categories, modes };
  } catch {
    return empty;
  }
}

function parseNextPageHref(decoded) {
  const m = /"nextPageHref":"([^"]+)"/.exec(String(decoded || ""));
  return m ? m[1] : "";
}

/* Next.js RSC yükü `self.__next_f.push([1,"..."])` içinde kaçışlı metin olarak gelir.
   JSON.parse ile string literal'i çözmek tüm kaçışları (\\", \\n, \\u0026) doğru çözer. */
function decodeRsc(html) {
  const matches = String(html || "").matchAll(/self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g);
  let out = "";
  for (const match of matches) {
    try { out += JSON.parse(match[1]); } catch { /* bozuk parçayı atla */ }
  }
  return out;
}

function balancedEnd(text, start, open, close) {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i += 1) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === open) depth += 1;
    if (c === close) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function extractFirstArray(text, marker) {
  const i = text.indexOf(marker);
  if (i < 0) return null;
  const start = i + marker.length - 1;
  const end = balancedEnd(text, start, "[", "]");
  if (end < 0) return null;
  try {
    const value = JSON.parse(text.slice(start, end));
    return Array.isArray(value) ? { value, end } : null;
  } catch {
    return null;
  }
}

function extractEnclosingObject(text, needle) {
  const at = text.indexOf(needle);
  if (at < 0) return null;
  /* Needle'ın içinde bulunduğu en yakın geçerli JSON nesnesini bul. */
  for (let i = at; i >= Math.max(0, at - 24000); i -= 1) {
    if (text[i] !== "{") continue;
    const end = balancedEnd(text, i, "{", "}");
    if (end < 0 || end < at) continue;
    try {
      const obj = JSON.parse(text.slice(i, end));
      if (obj && typeof obj === "object" && (obj.payouts || obj.description || obj.cpmMinRateCents !== undefined)) {
        return obj;
      }
    } catch { /* bir önceki '{' dene */ }
  }
  return null;
}

async function fetchText(url, timeoutMs = 16000) {
  const response = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/* -------------------------------------------------------- metrik ayrıştırma */

function parseRateFromText(text) {
  const str = String(text || "");
  const m = /\$\s*(\d+(?:[.,]\d+)?)\s*(?:\/|\s*per\s*)\s*1\s*k/i.exec(str)
    || /(\d+(?:[.,]\d+)?)\s*(?:\/|\s*per\s*)\s*1\s*k\s*(?:views|görüntülenme)?/i.exec(str)
    || /cpm\s*\$?\s*(\d+(?:[.,]\d+)?)/i.exec(str);
  if (!m) return 0;
  return num(String(m[1]).replace(",", "."), 0);
}

function parseRate(campaign) {
  const type = String(campaign.type || (num(campaign.payoutSortRaw, 0) > 0 ? "cpm" : "")).toLowerCase();
  if (type === "cpm" || num(campaign.payoutSortRaw, 0) > 0 || num(campaign.cpmMinRateCents, 0) > 0) {
    const direct = num(campaign.payoutSortRaw, 0);
    if (direct > 0) return direct;
    if (campaign.cpmMinRateCents) return num(campaign.cpmMinRateCents) / 100;
    const label = parseRateFromText(String(campaign.ratePer1kLabel || "").replace(/\$\$/g, "$"));
    if (label > 0) return label;
  }
  return parseRateFromText(campaign.description) || parseRateFromText(campaign.title) || num(campaign.rateCents, 0) / 100;
}

function parseDurationRange(text) {
  const m = /(\d{1,3})\s*(?:-|–|to|ile)\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds)/i.exec(String(text || ""));
  if (m) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (lo >= 5 && hi <= 300 && hi > lo) return { min: lo, max: hi };
  }
  return null;
}

function parseMoneyNear(text, keyword) {
  const re = new RegExp(`\\$\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:k\\b)?[^.\\n]{0,40}${keyword}|${keyword}[^.\\n]{0,40}\\$\\s*(\\d+(?:[.,]\\d+)?)`, "i");
  const m = re.exec(String(text || ""));
  if (!m) return 0;
  let val = num(String(m[1] || m[2] || "").replace(",", "."), 0);
  if (/\d\s*k\b/i.test(m[0]) && val > 0 && val < 100) val *= 1000;
  return val;
}

function normalizeCountry(raw) {
  const s = String(raw || "").trim();
  if (/^tier\s*1$/i.test(s)) return "Tier 1";
  if (/^u\.?s\.?a?$/i.test(s) || /united states/i.test(s)) return "US";
  if (/^u\.?k\.?$/i.test(s) || /united kingdom/i.test(s)) return "UK";
  if (/^c\.?a\.?$/i.test(s) || /canada/i.test(s)) return "CA";
  if (/^a\.?u\.?$/i.test(s) || /australia/i.test(s)) return "AU";
  if (/^d\.?e\.?$/i.test(s) || /germany/i.test(s)) return "DE";
  if (/^f\.?r\.?$/i.test(s) || /france/i.test(s)) return "FR";
  if (/^t\.?r\.?$/i.test(s) || /turkey|türkiye/i.test(s)) return "TR";
  return s.toUpperCase().slice(0, 16);
}

function parseAudience(text) {
  const str = String(text || "");
  const countryAlt = AUDIENCE_COUNTRIES.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const patterns = [
    new RegExp(`(\\d{1,3})\\s*%\\s*\\+?\\s*(?:of\\s+(?:views|audience)\\s+(?:from|in)\\s+)?(${countryAlt})\\b`, "i"),
    new RegExp(`(${countryAlt})\\b[^.\\n]{0,40}?(\\d{1,3})\\s*%`, "i"),
    new RegExp(`(?:at least|min(?:imum)?|en az)\\s*(\\d{1,3})\\s*%[^.\\n]{0,30}?(${countryAlt})\\b`, "i"),
  ];
  for (const re of patterns) {
    const m = re.exec(str);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const percent = Number.isFinite(a) && a <= 100 && a >= 1 ? a : b;
      const country = Number.isFinite(a) && a <= 100 && a >= 1 ? m[2] : m[1];
      if (percent >= 1 && percent <= 100) return { country: normalizeCountry(country), percent };
    }
  }
  return null;
}

function parseHashtags(text) {
  const out = [];
  for (const match of String(text || "").matchAll(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)) {
    const tag = `#${match[1]}`;
    if (!out.includes(tag)) out.push(tag);
  }
  return out.slice(0, 8);
}

function urlsFrom(value, out = []) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^https?:\/\//i.test(trimmed) && !/\.(?:png|jpe?g|webp|gif|svg)(?:\?|$)/i.test(trimmed)) {
      if (!out.includes(trimmed)) out.push(trimmed);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) urlsFrom(item, out);
  } else if (value && typeof value === "object") {
    for (const key of ["url", "link", "postUrl", "videoUrl", "href", "sourceUrl", "embedUrl"]) {
      if (value[key]) urlsFrom(value[key], out);
    }
  }
  return out;
}

function extractSourceLinks(campaign, detail) {
  const out = [];
  urlsFrom(detail?.referenceMaterials, out);
  urlsFrom(campaign?.referenceMaterials, out);
  urlsFrom(detail?.description || campaign?.description, out);
  for (const clip of detail?.topClips || campaign?.topClips || []) {
    urlsFrom(clip?.videoUrl, out);
    urlsFrom(clip?.postUrl, out);
  }
  urlsFrom(detail?.referenceLinks, out);
  urlsFrom(campaign?.sourceLinks, out);
  /* Doğrudan MP4 ve video platformları önce; görseller ve sayfalar dışarı. */
  return out
    .filter((url) => {
      if (/\.(?:png|jpe?g|webp|gif|svg)(?:\?|$)/i.test(url)) return false;
      try {
        const u = new URL(url);
        return SOURCE_HOSTS.test(u.hostname)
          || /\.mp4(?:\?|$)/i.test(url)
          || /cdn\.contentrewards\.com$/i.test(u.hostname);
      } catch { return false; }
    })
    .sort((a, b) => {
      const rank = (u) => /\.mp4(?:\?|$)/i.test(u) ? 0
        : /youtube\.com|youtu\.be|twitch\.tv|kick\.com/i.test(u) ? 1 : 2;
      return rank(a) - rank(b);
    })
    .slice(0, 24);
}

function chartBurn(chartPoints, ratePer1k) {
  const points = Array.isArray(chartPoints) ? chartPoints.filter((p) => p && Number.isFinite(Number(p.totalViews))).slice(-8) : [];
  if (!points.length || !(ratePer1k > 0)) return { burn24h: null, burnAcceleration: null };
  const last = Number(points[points.length - 1].totalViews) || 0;
  const prev = points.length > 1 ? Number(points[points.length - 2].totalViews) || 0 : 0;
  const avg = points.length > 1
    ? points.slice(0, -1).reduce((s, p) => s + (Number(p.totalViews) || 0), 0) / (points.length - 1)
    : last;
  const burn24h = (last / 1000) * ratePer1k;
  return {
    burn24h,
    burnAcceleration: avg > 0 ? last / avg : null,
    prev24h: (prev / 1000) * ratePer1k,
  };
}

function normalizeCampaign(raw, previous, now = Date.now(), prevCampaign = null, context = {}) {
  const description = String(raw.description || "").slice(0, 6000);
  const title = String(raw.title || raw.name || "Kampanya").trim();
  const brand = String(raw.brand || raw.organizationName || "").trim();
  const ratePer1k = parseRate(raw);
  const budgetTotal = num(raw.budgetTotalRaw, num(raw.budgetCents, 0) / 100);
  const budgetSpent = num(raw.budgetSpentRaw, 0);
  const budgetLeft = Math.max(0, num(raw.availableBudgetRaw, budgetTotal - budgetSpent));
  const creatorCount = num(raw.creatorCountRaw, 0);
  const submissionCount = num(raw.submissionCountRaw, 0);
  const launchedAtMs = num(raw.launchedAtMs, 0);
  const daysLive = launchedAtMs ? clamp((now - launchedAtMs) / 86400000, 1, 3650) : 1;
  const burnRate = budgetSpent / daysLive;
  const burn24h = previous && Number.isFinite(Number(previous.spent))
    ? Math.max(0, budgetSpent - Number(previous.spent))
    : null;
  const burnAcceleration = burn24h !== null && burnRate > 0 ? burn24h / burnRate : null;
  const minPayout = raw.minPayoutCents
    ? num(raw.minPayoutCents) / 100
    : parseMoneyNear(description, "minimum|min\\.?");
  const maxPayout = raw.maxPayoutCents
    ? num(raw.maxPayoutCents) / 100
    : parseMoneyNear(description, "cap|up to|max(?:imum)?");
  const minViewsToPayout = ratePer1k > 0 && minPayout > 0 ? (minPayout / ratePer1k) * 1000 : null;
  const viewsLeft = ratePer1k > 0 ? (budgetLeft / ratePer1k) * 1000 : null;
  const earningsPerCreator = creatorCount > 0 ? budgetSpent / creatorCount : budgetSpent;
  const earningsLeftPerCreator = budgetLeft / Math.max(1, creatorCount);
  const daysLeft = burnRate > 0 ? Math.min(999, budgetLeft / burnRate) : 999;
  const audience = parseAudience(description);
  const duration = parseDurationRange(description);
  const platforms = Array.isArray(raw.platforms) ? raw.platforms.map((p) => String(p).toLowerCase()) : [];
  const url = raw.id ? `${CAMPAIGN_URL}${raw.id}` : "";
  const organization = String(raw.organizationProfileHandle || "").trim();
  const organizationName = String(raw.organizationName || brand || "").trim();

  return {
    id: String(raw.id || `${brand}-${title}`).slice(0, 120),
    url,
    submitUrl: url,
    title,
    brand,
    organization,
    organizationName,
    organizationId: String(raw.organizationId || "").trim(),
    organizationUrl: profileUrl(organization),
    category: String(raw.category || "").trim(),
    description,
    type: String(raw.type || "cpm"),
    ratePer1k,
    rateLabel: rateChipLabel(raw) || (ratePer1k > 0 ? `$${ratePer1k}/1K` : "—"),
    budgetTotal,
    budgetSpent,
    budgetLeft,
    creatorCount,
    submissionCount,
    requiresApplication: Boolean(raw.requiresApplication),
    isVerified: Boolean(raw.isVerified || raw.organizationVerified),
    launchedAtMs,
    daysLive: Math.round(daysLive),
    status: String(raw.status || "active"),
    thumbnail: cdnUrl(raw.bannerUrl || raw.thumbnail),
    avatar: cdnUrl(raw.logoUrl || raw.avatar),
    payouts: Array.isArray(raw.payouts) ? raw.payouts : [],
    platforms,
    burnRate,
    burn24h: burn24h !== null ? burn24h : (prevCampaign?.burn24h ?? null),
    burnAcceleration: burnAcceleration !== null ? burnAcceleration : (prevCampaign?.burnAcceleration ?? null),
    chartPoints: prevCampaign?.chartPoints || [],
    minPayout: minPayout || prevCampaign?.minPayout || null,
    maxPayout: maxPayout || prevCampaign?.maxPayout || null,
    minViewsToPayout,
    viewsLeft,
    earningsPerCreator,
    earningsLeftPerCreator,
    daysLeft,
    audience: audience || prevCampaign?.audience || null,
    duration: duration || prevCampaign?.duration || null,
    hashtags: parseHashtags(description).length ? parseHashtags(description) : (prevCampaign?.hashtags || []),
    sourceLinks: extractSourceLinks(raw).length ? extractSourceLinks(raw) : (prevCampaign?.sourceLinks || []),
    topClips: Array.isArray(raw.topClips) ? raw.topClips.slice(0, 12) : (prevCampaign?.topClips || []),
    referenceMaterials: Array.isArray(raw.referenceMaterials) ? raw.referenceMaterials : (prevCampaign?.referenceMaterials || []),
    active: submissionCount > 0 || daysLive < 7,
    favorite: Boolean(raw.favorite ?? prevCampaign?.favorite),
    sourceProvider: String(raw.sourceProvider || prevCampaign?.sourceProvider || "contentrewards"),
    sourceType: String(raw.sourceType || prevCampaign?.sourceType || "discover"),
    /* Kaynağın kendi arayüzündeki orijinal alanlar ve canlı durum. */
    sourceRateLabel: rateChipLabel(raw),
    sourceSpentLabel: cleanSourceLabel(raw.budgetSpentLabel) || "",
    sourceTotalLabel: cleanSourceLabel(raw.budgetTotalLabel) || "",
    sourceFundedAgo: shortFundedAgo(raw.fundedAgo) || "",
    sourceProgress: raw.progressPercentage !== undefined
      ? clamp(num(raw.progressPercentage, 0), 0, 100) : null,
    sourceMode: String(context.mode || raw.sourceMode || prevCampaign?.sourceMode || "clipping"),
    sourcePageIndex: Number.isFinite(Number(context.pageIndex))
      ? Number(context.pageIndex) : (prevCampaign?.sourcePageIndex ?? null),
    sourceRank: Number.isFinite(Number(context.rank)) ? Number(context.rank) : (prevCampaign?.sourceRank ?? null),
    sourceServingId: String(context.servingId || prevCampaign?.sourceServingId || ""),
    sourceFetchedAt: new Date(now).toISOString(),
    sourceRaw: sourceSnapshot(raw),
    liveStatus: "live",
    goneAt: null,
    isNew: !prevCampaign,
    changedKeys: [],
    historyCount: num(previous?.count, 0) + 1,
    firstSeenAt: prevCampaign?.firstSeenAt || new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };
}

/* ------------------------------------------------------------- filtre/skor */

const DEFAULT_FILTERS = {
  search: "",
  sort: "score",
  minRate: 0,
  maxMinViews: 0,
  minMaxPayout: 0,
  minViewsLeft: 0,
  minBurnRate: 0,
  maxBurnRate: 0,
  minBurn24h: 0,
  minAcceleration: 0,
  minDaysLeft: 0,
  country: "",
  audienceMaxPct: 0,
  noApplication: false,
  activeOnly: false,
  verifiedOnly: false,
  category: "",
  platform: "",
  mode: "",
  freshness: "",
  /* Kaldırılan kayıtlar IPC üzerinden renderer'a iletilir; "Canlı" görünümü
     varsayılanı arayüzde uygulanır ki "Kapananlar" filtresi çalışsın. */
  liveState: "",
};

function scoreCampaign(c) {
  const ratePart = clamp(c.ratePer1k / 3, 0, 1) * 22;
  const viewsPart = c.viewsLeft !== null ? clamp(Math.log10(Math.max(1, c.viewsLeft)) / 8, 0, 1) * 18 : 0;
  const burnPart = c.burn24h !== null
    ? clamp(c.burn24h / 150, 0, 1) * 16
    : clamp(c.burnRate / 300, 0, 1) * 10;
  const competitionPart = clamp(Math.log10(Math.max(1, c.earningsLeftPerCreator)) / 3, 0, 1) * 18;
  const longevityPart = c.burnRate > 0 ? clamp(c.daysLeft / 30, 0, 1) * 12 : 6;
  const bonus = (c.requiresApplication ? 0 : 3)
    + (c.isVerified ? 3 : 0)
    + (c.active ? 4 : 0);
  return Math.round(clamp(ratePart + viewsPart + burnPart + competitionPart + longevityPart + bonus, 0, 100));
}

/* Kaynağın hiyerarşik kategori ağacında bir üst kategori seçildiğinde
   alt kategorilerdeki kampanyaları da kapsar. */
function categoryLabels(source, selected) {
  const cfg = Array.isArray(source?.categories) ? source.categories : [];
  const root = cfg.find((x) => x.label === selected || x.id === selected);
  if (!root) return null;
  const out = new Set([root.label]);
  const children = new Map();
  for (const node of cfg) {
    if (node.parent) children.set(node.parent, [...(children.get(node.parent) || []), node]);
  }
  const walk = (id) => {
    for (const child of children.get(id) || []) {
      if (!out.has(child.label)) { out.add(child.label); walk(child.id); }
    }
  };
  walk(root.id);
  return out;
}

function filterAndSort(campaigns, input = {}, source = {}) {
  const f = { ...DEFAULT_FILTERS, ...input };
  const q = String(f.search || "").trim().toLocaleLowerCase("tr-TR");
  const country = normalizeCountry(f.country);
  const audienceMax = num(f.audienceMaxPct, 0);
  const catLabels = f.category ? categoryLabels(source, f.category) : null;

  const list = (campaigns || []).filter((c) => {
    if (q && !`${c.title} ${c.brand} ${c.description} ${c.category}`.toLocaleLowerCase("tr-TR").includes(q)) return false;
    if (f.minRate && c.ratePer1k < num(f.minRate)) return false;
    if (f.maxMinViews && c.minViewsToPayout !== null && c.minViewsToPayout > num(f.maxMinViews)) return false;
    if (f.minMaxPayout && c.maxPayout !== null && c.maxPayout < num(f.minMaxPayout)) return false;
    if (f.minViewsLeft && (c.viewsLeft === null || c.viewsLeft < num(f.minViewsLeft))) return false;
    if (f.minBurnRate && c.burnRate < num(f.minBurnRate)) return false;
    if (f.maxBurnRate && c.burnRate > num(f.maxBurnRate)) return false;
    if (f.minBurn24h && (c.burn24h === null || c.burn24h < num(f.minBurn24h))) return false;
    if (f.minAcceleration && (c.burnAcceleration === null || c.burnAcceleration < num(f.minAcceleration))) return false;
    if (f.minDaysLeft && c.daysLeft < num(f.minDaysLeft)) return false;
    if (f.noApplication && c.requiresApplication) return false;
    if (f.activeOnly && !c.active) return false;
    if (f.verifiedOnly && !c.isVerified) return false;
    if (catLabels && !catLabels.has(c.category)) return false;
    if (f.category && !catLabels && c.category !== f.category) return false;
    if (f.platform && !(c.platforms || []).includes(String(f.platform).toLowerCase())) return false;
    if (f.mode && String(c.sourceMode || "clipping") !== f.mode) return false;
    if (f.liveState === "live" && c.liveStatus === "gone") return false;
    if (f.liveState === "gone" && c.liveStatus !== "gone") return false;
    if (f.freshness) {
      const hours = f.freshness === "24h" ? 24 : f.freshness === "7d" ? 168 : 0;
      if (hours && Date.now() - Date.parse(c.firstSeenAt || 0) > hours * 3600000) return false;
    }
    if (country && audienceMax > 0 && c.audience && c.audience.country === country && c.audience.percent > audienceMax) return false;
    return true;
  });

  const score = new Map(list.map((c) => [c.id, scoreCampaign(c)]));
  const sorters = {
    score: (a, b) => score.get(b.id) - score.get(a.id),
    rate: (a, b) => b.ratePer1k - a.ratePer1k,
    budget: (a, b) => b.budgetLeft - a.budgetLeft,
    burn: (a, b) => (b.burn24h ?? b.burnRate) - (a.burn24h ?? a.burnRate),
    views: (a, b) => (b.viewsLeft ?? 0) - (a.viewsLeft ?? 0),
    newest: (a, b) => b.launchedAtMs - a.launchedAtMs,
    fresh: (a, b) => Date.parse(b.firstSeenAt || 0) - Date.parse(a.firstSeenAt || 0) || b.launchedAtMs - a.launchedAtMs,
    source: (a, b) => (a.sourceRank ?? 1e9) - (b.sourceRank ?? 1e9),
  };
  return list.sort(sorters[f.sort] || sorters.score).map((c) => ({ ...c, score: score.get(c.id) }));
}

/* --------------------------------------------------------------- ağ işlemleri */

/* Her istekte initialResults içindeki tüm sonuç bloklarını (2 × 50) okur ve
   kaynağın nextPageHref zincirini izler; mod (clipping / ugc) ve sayfa sayısı
   kaynağın kendi yapısına göre çalışır. */
async function fetchDiscoverPages(options = {}) {
  const opts = typeof options === "number" ? { pages: options } : (options || {});
  const mode = /^[a-z0-9-]{1,30}$/i.test(String(opts.mode || "")) ? String(opts.mode).toLowerCase() : "clipping";
  const wanted = clamp(Math.round(num(opts.pages, 4)), 1, 20); /* 50'şer sonuç sayfası */
  const all = [];
  const seen = new Set();
  let scanned = 0;
  let requests = 0;
  let lastError = "";
  let config = { categories: [], modes: [] };
  let nextHref = "";
  let servingId = "";
  let url = mode === "clipping" ? DISCOVER_URL : `${DISCOVER_BASE}/${mode}`;

  while (scanned < wanted && requests < 12) {
    try {
      const decoded = decodeRsc(await fetchText(url));
      requests += 1;
      const cfg = parseInitialConfig(decoded);
      if (cfg.categories.length || cfg.modes.length) config = cfg;
      const href = parseNextPageHref(decoded);
      nextHref = href || nextHref;
      let added = 0;
      /* Önce kaynağın kendi sayfa blokları; eski işaretlemede ilk diziye düş. */
      const blocks = parseInitialResults(decoded);
      const items = blocks.length
        ? blocks.flatMap((block) => (block.campaigns || []).map((item) => ({
          item, pageIndex: block.pageIndex, servingId: block.servingId,
        })))
        : (extractFirstArray(decoded, '"campaigns":[')?.value || []).map((item) => ({ item, pageIndex: scanned }));
      for (const { item, pageIndex, servingId: sid } of items) {
        if (item && item.id && !seen.has(String(item.id))) {
          seen.add(String(item.id));
          all.push({
            ...item,
            _pageIndex: Number.isFinite(Number(pageIndex)) ? Number(pageIndex) : scanned,
            _servingId: String(sid || ""),
          });
          added += 1;
        }
      }
      scanned += Math.max(1, blocks.length);
      if (!added) break; /* Son sayfaya ulaşıldı. */
      const allowed = new RegExp(`^/c/discover/${mode}(?:\\?page=\\d+)?$`);
      if (scanned < wanted) {
        url = href && allowed.test(href)
          ? `https://contentrewards.com${href}`
          : `${DISCOVER_BASE}/${mode}?page=${scanned}`;
      }
    } catch (error) {
      lastError = error.message || String(error);
      break;
    }
  }

  for (const item of all) {
    if (!servingId && item._servingId) servingId = item._servingId;
  }
  return {
    raw: all, pages: scanned, requests, mode, config, nextHref, servingId,
    error: all.length ? "" : lastError,
  };
}

async function fetchCampaignDetail(id) {
  const clean = String(id || "").trim();
  if (!/^[a-zA-Z0-9_-]{6,80}$/.test(clean)) {
    return { ok: false, message: "Geçersiz kampanya kimliği." };
  }
  try {
    const decoded = decodeRsc(await fetchText(`${CAMPAIGN_URL}${clean}`));
    const obj = extractEnclosingObject(decoded, '"payouts":');
    if (!obj) return { ok: false, message: "Kampanya detayı okunamadı." };
    const payouts = Array.isArray(obj.payouts) ? obj.payouts : [];
    const minPayouts = payouts.map((p) => num(p.minPayoutCents, 0)).filter((v) => v > 0);
    const maxPayouts = payouts.map((p) => num(p.maxPayoutCents, 0)).filter((v) => v > 0);
    const rates = payouts.map((p) => num(p.rateCents, 0)).filter((v) => v > 0);
    const metrics = obj.metrics || {};
    const topClips = Array.isArray(metrics.topClips) ? metrics.topClips.slice(0, 12) : [];
    const detail = {
      id: clean,
      url: `${CAMPAIGN_URL}${clean}`,
      title: String(obj.name || "").trim(),
      description: String(obj.description || "").slice(0, 8000),
      brand: String(obj.organizationName || "").trim(),
      organizationName: String(obj.organizationName || "").trim(),
      organization: String(obj.organizationProfileHandle || "").trim(),
      organizationUrl: profileUrl(obj.organizationProfileHandle),
      organizationId: String(obj.organizationId || "").trim(),
      isVerified: Boolean(obj.organizationVerified),
      bannerUrl: cdnUrl(obj.bannerUrl || obj.banner),
      avatarUrl: cdnUrl(obj.organizationLogoSrc || obj.organizationLogoUrl),
      platforms: Array.isArray(obj.platforms) ? obj.platforms.map((p) => String(p).toLowerCase()) : [],
      status: String(obj.status || "active"),
      requiresApplication: Boolean(obj.requiresApplication),
      budgetCents: num(obj.budgetCents, 0),
      cpmMinRateCents: num(obj.cpmMinRateCents, 0),
      cpmMaxRateCents: num(obj.cpmMaxRateCents, 0),
      minPayoutCents: minPayouts.length ? Math.min(...minPayouts) : num(obj.minPayoutCents, 0),
      maxPayoutCents: maxPayouts.length ? Math.max(...maxPayouts) : num(obj.maxPayoutCents, 0),
      rateCents: rates.length ? Math.max(...rates) : num(obj.primaryPayoutCents, 0),
      payouts,
      referenceMaterials: obj.referenceMaterials || [],
      topClips,
      chartPoints: Array.isArray(metrics.chartPoints) ? metrics.chartPoints.slice(-30) : [],
      metricsUpdatedAt: metrics.metricsUpdatedAt || null,
      totalViews: num(metrics.totalViews, 0),
      sourceLinks: extractSourceLinks({ description: obj.description }, {
        referenceMaterials: obj.referenceMaterials,
        topClips,
      }),
      briefCounts: obj.briefCounts || null,
    };
    return { ok: true, detail };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  }
}

function appendSnapshot(history, campaign, nowIso) {
  const key = campaign.id;
  const list = Array.isArray(history[key]) ? history[key] : [];
  const last = list[list.length - 1];
  const entry = {
    ts: nowIso,
    spent: campaign.budgetSpent,
    budgetLeft: campaign.budgetLeft,
    submissionCount: campaign.submissionCount,
    creatorCount: campaign.creatorCount,
  };
  if (last && last.spent === entry.spent && last.submissionCount === entry.submissionCount
    && Date.now() - Date.parse(last.ts) < 3600000) {
    return; /* Aynı saat içinde gereksiz yinelenen kayıt. */
  }
  list.push(entry);
  /* 60 günden eski ve 120 kayıttan fazlasını at. */
  const cutoff = Date.now() - 60 * 86400000;
  history[key] = list.filter((s) => Date.parse(s.ts) >= cutoff).slice(-120);
}

function refresh(userData, options = {}) {
  const store = readStore(userData);
  return fetchDiscoverPages(options).then((fetched) => {
    if (fetched.error) {
      return {
        ok: false, message: `Kampanyalar alınamadı: ${fetched.error}`,
        campaigns: store.campaigns, source: store.source,
      };
    }
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const prevById = new Map(store.campaigns.map((c) => [c.id, c]));
    const seenIds = new Set();
    const newEntries = [];
    const changedEntries = [];

    for (let rank = 0; rank < fetched.raw.length; rank += 1) {
      const raw = fetched.raw[rank];
      const id = String(raw.id);
      seenIds.add(id);
      const prevCampaign = prevById.get(id);
      const prevSnap = Array.isArray(store.history[id]) ? store.history[id][store.history[id].length - 1] : null;
      const campaign = normalizeCampaign(raw, prevSnap, now, prevCampaign, {
        mode: fetched.mode,
        pageIndex: raw._pageIndex,
        servingId: raw._servingId || fetched.servingId,
        rank,
      });
      campaign.changedKeys = compareRules(prevCampaign, campaign);
      campaign.score = scoreCampaign(campaign);
      appendSnapshot(store.history, campaign, nowIso);
      prevById.set(id, campaign);
      if (!prevCampaign) {
        newEntries.push({ at: nowIso, kind: "new", id, title: campaign.title, keys: [] });
      } else if (campaign.changedKeys.length) {
        changedEntries.push({ at: nowIso, kind: "changed", id, title: campaign.title, keys: campaign.changedKeys });
      }
    }

    /* Aynı modda canlı listeden düşenler silinmez; "kaldırıldı" olarak işaretlenir
       ve 14 gün sonra temizlenir. Diğer modlar ve içe aktarılan bağlantılar korunur. */
    const goneEntries = [];
    for (const [id, campaign] of [...prevById.entries()]) {
      if (seenIds.has(id) || campaign.sourceType === "ad-link") continue;
      if (String(campaign.sourceMode || "clipping") !== fetched.mode) continue;
      if (campaign.liveStatus === "gone") {
        if (now - Date.parse(campaign.goneAt || campaign.updatedAt || 0) > 14 * 86400000) {
          prevById.delete(id);
        }
        continue;
      }
      campaign.liveStatus = "gone";
      campaign.goneAt = nowIso;
      campaign.isNew = false;
      campaign.changedKeys = [];
      goneEntries.push({ at: nowIso, kind: "gone", id, title: campaign.title, keys: [] });
    }

    store.campaigns = [...prevById.values()].slice(0, 800);
    store.updatedAt = nowIso;
    store.source = {
      ...(store.source || {}),
      modes: fetched.config.modes.length ? fetched.config.modes : (store.source?.modes || []),
      categories: fetched.config.categories.length ? fetched.config.categories : (store.source?.categories || []),
      configUpdatedAt: fetched.config.categories.length ? nowIso : (store.source?.configUpdatedAt || null),
      lastScan: {
        at: nowIso,
        mode: fetched.mode,
        requests: fetched.requests,
        pages: fetched.pages,
        fetched: fetched.raw.length,
        added: newEntries.length,
        changed: changedEntries.length,
        removed: goneEntries.length,
        nextHref: fetched.nextHref,
        servingId: fetched.servingId,
      },
    };
    store.changeLog = [
      ...newEntries.slice(-200), ...changedEntries.slice(-200), ...goneEntries.slice(-200),
      ...(store.changeLog || []),
    ].slice(0, 600);
    writeStore(userData, store);
    return {
      ok: true,
      count: store.campaigns.length,
      scannedPages: fetched.pages,
      requests: fetched.requests,
      mode: fetched.mode,
      updatedAt: nowIso,
      added: newEntries.length,
      changed: changedEntries.length,
      removed: goneEntries.length,
      newIds: newEntries.map((e) => e.id),
      changedIds: changedEntries.map((e) => e.id),
      removedIds: goneEntries.map((e) => e.id),
      source: store.source,
      changeLog: store.changeLog.slice(0, 200),
      campaigns: filterAndSort(store.campaigns, options.filters, store.source),
    };
  });
}

function addChangeLogEntries(userData, entries = []) {
  if (!entries.length) return [];
  const store = readStore(userData);
  store.changeLog = [...entries, ...(store.changeLog || [])].slice(0, 600);
  writeStore(userData, store);
  return store.changeLog;
}

/* Değişim takibi ve "yeni / kapanan kampanya akışı" için yerel özet. */
function changeFeed(userData) {
  const store = readStore(userData);
  const now = Date.now();
  const items = Array.isArray(store.changeLog) ? store.changeLog : [];
  const within = (ts, hours) => {
    const t = Date.parse(ts || 0);
    return Number.isFinite(t) && now - t <= hours * 3600000;
  };
  const count = (kind, hours) => items.filter((x) => x.kind === kind && within(x.at, hours)).length;
  return {
    ok: true,
    updatedAt: store.updatedAt,
    source: store.source,
    items: items.slice(0, 200),
    stats: {
      new24h: count("new", 24),
      new7d: count("new", 168),
      changed7d: count("changed", 168),
      gone7d: count("gone", 168),
      live: store.campaigns.filter((c) => c.liveStatus !== "gone").length,
      gone: store.campaigns.filter((c) => c.liveStatus === "gone").length,
    },
  };
}

async function importInput(userData, text) {
  const input = String(text || "").trim();
  if (!input) return { ok: false, message: "JSON veya kampanya bağlantısı gir." };
  const store = readStore(userData);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  let raws = [];

  if (input.startsWith("{") || input.startsWith("[")) {
    try {
      const parsed = JSON.parse(input);
      const arr = Array.isArray(parsed) ? parsed
        : Array.isArray(parsed.campaigns) ? parsed.campaigns
          : Array.isArray(parsed.initialResults) ? parsed.initialResults.flatMap((r) => r.campaigns || [])
            : [parsed];
      raws = arr.filter((item) => item && typeof item === "object" && (item.id || item.title || item.name));
    } catch (error) {
      return { ok: false, message: `JSON okunamadı: ${error.message}` };
    }
  } else {
    const urls = input.split(/[\s,;]+/).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s));
    for (const url of urls.slice(0, 20)) {
      const id = /\/campaigns\/([a-zA-Z0-9_-]{6,80})/.exec(url)?.[1];
      if (id) {
        const res = await fetchCampaignDetail(id);
        if (res.ok) raws.push({
          id,
          title: res.detail.title || `Kampanya ${id.slice(0, 8)}`,
          description: res.detail.description,
          brand: res.detail.brand,
          organizationName: res.detail.organizationName,
          organizationProfileHandle: res.detail.organization,
          organizationId: res.detail.organizationId,
          organizationVerified: res.detail.isVerified,
          bannerUrl: res.detail.bannerUrl,
          logoUrl: res.detail.avatarUrl,
          platforms: res.detail.platforms,
          status: res.detail.status,
          requiresApplication: res.detail.requiresApplication,
          budgetTotalRaw: res.detail.budgetCents / 100,
          availableBudgetRaw: res.detail.budgetCents / 100,
          payoutSortRaw: res.detail.rateCents / 100,
          maxPayoutCents: res.detail.maxPayoutCents,
          payouts: res.detail.payouts,
          referenceMaterials: res.detail.referenceMaterials,
          topClips: res.detail.topClips,
          sourceLinks: res.detail.sourceLinks || [],
        });
      }
    }
  }

  if (!raws.length) return { ok: false, message: "İçe aktarılacak kampanya bulunamadı." };
  const prevById = new Map(store.campaigns.map((c) => [c.id, c]));
  for (const raw of raws) {
    const id = String(raw.id || `${raw.brand || ""}-${raw.title || ""}`).slice(0, 120);
    const prevSnap = Array.isArray(store.history[id]) ? store.history[id][store.history[id].length - 1] : null;
    const campaign = normalizeCampaign({ ...raw, id }, prevSnap, now, prevById.get(id));
    campaign.score = scoreCampaign(campaign);
    appendSnapshot(store.history, campaign, nowIso);
    prevById.set(id, campaign);
  }
  store.campaigns = [...prevById.values()].slice(0, 400);
  store.updatedAt = nowIso;
  writeStore(userData, store);
  return { ok: true, count: raws.length, total: store.campaigns.length, campaigns: filterAndSort(store.campaigns, {}, store.source) };
}

/* Detay sayfasından gelen ödeme/kaynak bilgisini yerel kayda işler. */
function mergeDetail(userData, id, detail) {
  const store = readStore(userData);
  const idx = store.campaigns.findIndex((c) => c.id === id);
  if (idx < 0 || !detail) return store.campaigns[idx] || null;
  const c = store.campaigns[idx];
  const rate = num(detail.rateCents, 0) / 100 || c.ratePer1k;
  const minPayout = num(detail.minPayoutCents, 0) / 100 || c.minPayout;
  const maxPayout = num(detail.maxPayoutCents, 0) / 100 || c.maxPayout;
  const chart = chartBurn(detail.chartPoints, rate || c.ratePer1k);
  const next = {
    ...c,
    url: detail.url || c.url,
    submitUrl: detail.url || c.submitUrl || c.url,
    brand: detail.brand || c.brand,
    organization: detail.organization || c.organization,
    organizationName: detail.organizationName || c.organizationName || c.brand,
    organizationId: detail.organizationId || c.organizationId,
    organizationUrl: detail.organizationUrl || c.organizationUrl,
    isVerified: Boolean(c.isVerified || detail.isVerified),
    thumbnail: detail.bannerUrl || c.thumbnail,
    avatar: detail.avatarUrl || c.avatar,
    platforms: (detail.platforms || []).length ? detail.platforms : c.platforms,
    status: detail.status || c.status,
    requiresApplication: Boolean(detail.requiresApplication ?? c.requiresApplication),
    payouts: (detail.payouts || []).length ? detail.payouts : c.payouts,
    description: String(detail.description || c.description).slice(0, 6000),
    ratePer1k: rate || c.ratePer1k,
    rateLabel: rate > 0 ? `$${rate}/1K` : c.rateLabel,
    minPayout: minPayout || null,
    maxPayout: maxPayout || null,
    minViewsToPayout: rate > 0 && minPayout > 0 ? (minPayout / rate) * 1000 : c.minViewsToPayout,
    burn24h: chart.burn24h !== null ? chart.burn24h : c.burn24h,
    burnAcceleration: chart.burnAcceleration !== null ? chart.burnAcceleration : c.burnAcceleration,
    chartPoints: (detail.chartPoints || []).slice(-14),
    sourceLinks: (detail.sourceLinks || []).length ? detail.sourceLinks : c.sourceLinks,
    audience: parseAudience(detail.description || c.description) || c.audience,
    duration: parseDurationRange(detail.description || c.description) || c.duration,
    hashtags: parseHashtags(detail.description || c.description).length
      ? parseHashtags(detail.description || c.description) : c.hashtags,
  };
  next.score = scoreCampaign(next);
  store.campaigns[idx] = next;
  writeStore(userData, store);
  return next;
}

function clear(userData) {
  writeStore(userData, { updatedAt: null, campaigns: [], history: {}, source: {}, changeLog: [] });
  return { ok: true };
}

/* Seçilen kampanyayı Kesit'in mevcut "Kampanya modu" ayarlarına çevirir. */
function settingsPatch(campaign, detail) {
  const description = String(detail?.description || campaign?.description || "");
  const safeBrief = description
    .replace(/\$\s*\d[\d.,\s]*(?:-|–|to)\s*\$?\s*\d[\d.,\s]*(?:\/\s*1\s*k)?/gi, "")
    .replace(/\$\s*\d+(?:[.,]\d+)?\s*(?:\/|per)\s*1,?000\s*(?:verified\s*)?views?/gi, "")
    .replace(/\$\$?\s*\d+(?:[.,]\d+)?\s*\/\s*1\s*k\b/gi, "")
    .replace(/\b\d+[-–]\d+\s*(?:\/|\s*per\s*)?1\s*k\b/gi, "")
    .slice(0, 2200);
  const brand = String(campaign?.brand || "").trim();
  const tokens = `${campaign?.title || ""} ${brand}`
    .replace(/[^\p{L}\p{N}\s#]/gu, " ")
    .split(/\s+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 4 && !STOPWORDS.has(s));
  const keywords = [...new Set([brand.toLowerCase(), ...tokens].filter(Boolean))].slice(0, 8);
  const hashtags = [...new Set([
    ...parseHashtags(description),
    brand ? `#${brand.replace(/[^\p{L}\p{N}]/gu, "")}` : "",
  ].filter(Boolean))].slice(0, 6);
  const duration = parseDurationRange(description);
  const patch = {
    campaignEnabled: true,
    campaignBrief: safeBrief,
    campaignKeywords: keywords.join(", "),
    campaignHashtags: hashtags.join(", "),
  };
  if (duration) patch.clipLength = 0; /* Brief'teki süre aralığı devreye girer. */
  return patch;
}

module.exports = {
  DISCOVER_URL,
  DEFAULT_FILTERS,
  fetchText,
  normalizeCampaign,
  parseHashtags,
  parseDurationRange,
  cdnUrl,
  profileUrl,
  readStore,
  writeStore,
  refresh,
  changeFeed,
  addChangeLogEntries,
  compareRules,
  categoryLabels,
  decodeRsc,
  parseInitialResults,
  parseInitialConfig,
  parseNextPageHref,
  fetchCampaignDetail,
  importInput,
  filterAndSort,
  scoreCampaign,
  settingsPatch,
  extractSourceLinks,
  mergeDetail,
  clear,
  money,
  compact,
};
