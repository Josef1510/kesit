"use strict";

/**
 * Kesit — herkese açık reklam/kampanya bağlantısı okuyucu (tamamen yerel).
 *
 * Whop, Content Rewards veya başka bir herkese açık tanıtım sayfası bağlantısı
 * verildiğinde sayfanın görünür metnini, başlığını, görsellerini ve kurallarını
 * okur; kampanya kaydına çevirir. Giriş, şifre, API anahtarı, özel panel veya
 * paywall aşmaz: sayfa herkese açık değilse açıkça bildirir.
 */

const crypto = require("node:crypto");
const campaigns = require("./campaigns");
const { parseBriefRules } = require("./campaign-rules");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
 hellip: "…", turkishlira: "₺", euro: "€", pound: "£", copy: "©",
};

function decodeEntities(text) {
  return String(text || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return " "; }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try { return String.fromCodePoint(Number(dec)); } catch { return " "; }
    })
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

function cleanText(text) {
  return decodeEntities(String(text || ""))
    .replace(/[\u200b-\u200f\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveUrl(base, value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw, base);
    return /^https?:\/\//i.test(u.href) ? u.href : "";
  } catch {
    return "";
  }
}

function isPublicHttpUrl(value) {
  let u;
  try { u = new URL(String(value || "").trim()); } catch { return false; }
  if (!/^https?:$/i.test(u.protocol) || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  return true;
}

function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return cleanText(m?.[1] ?? m?.[2] ?? m?.[3] ?? "");
}

function parseMeta(html) {
  const out = { title: "", description: "", image: "", siteName: "", icon: "", jsonLd: [] };
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (title) out.title = cleanText(title[1]);

  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const t = tag[0];
    const key = (attr(t, "property") || attr(t, "name") || "").toLowerCase();
    const value = attr(t, "content");
    if (!value) continue;
    if (key === "og:title" && !out.title) out.title = cleanText(value);
    else if (key === "og:description" || key === "description" || key === "twitter:description") {
      if (!out.description || key === "og:description") out.description = cleanText(value);
    } else if (key === "og:image" || key === "twitter:image" || key === "og:image:url") {
      if (!out.image) out.image = value;
    } else if (key === "og:site_name" || key === "application-name") {
      if (!out.siteName) out.siteName = cleanText(value);
    }
  }

  for (const link of html.matchAll(/<link\b[^>]*>/gi)) {
    const t = link[0];
    const rel = attr(t, "rel").toLowerCase();
    const href = attr(t, "href");
    if (!href) continue;
    if (!out.icon && /(?:icon|apple-touch-icon)/.test(rel)) out.icon = href;
  }

  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/application\/ld\+json/i.test(script[1])) continue;
    try {
      const data = JSON.parse(script[2].replace(/^\s*<!--|-->\s*$/g, "").trim());
      const flatten = Array.isArray(data) ? data : [data];
      for (const obj of flatten) if (obj && typeof obj === "object") out.jsonLd.push(obj);
    } catch { /* geçersiz JSON-LD yok sayılır */ }
  }
  return out;
}

function readableText(html) {
  const cleaned = String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<(?:br|p|div|li|h[1-6]|tr|section|article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const lines = decodeEntities(cleaned).split(/\r?\n/).map((l) => cleanText(l)).filter(Boolean);
  const unique = [];
  const seen = new Set();
  for (const line of lines) {
    if (line.length < 3) continue;
    const key = line.toLocaleLowerCase("tr-TR");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(line);
    if (unique.reduce((s, x) => s + x.length, 0) > 14000) break;
  }
  return unique.join("\n");
}

function providerOf(url) {
  const host = String(url || "").toLowerCase();
  if (host.includes("contentrewards.com")) return "contentrewards";
  if (host.includes("whop.com")) return "whop";
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "web"; }
}

function titleFromHost(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const name = host.split(".")[0];
    return name.charAt(0).toLocaleUpperCase("tr-TR") + name.slice(1) + " reklam/kampanya";
  } catch {
    return "Reklam / kampanya";
  }
}

/* Bağlantıdan okunan görünür metin + meta bilgisinden kampanya kaydı üretir. */
function buildAdCampaign({ url = "", title = "", description = "", brand = "", banner = "", avatar = "", sourceLinks = [] }) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const sourceType = "ad-link";
  const sourceProvider = providerOf(url || "metin");
  const cleanDescription = String(description || "").slice(0, 8000);
  const rules = parseBriefRules(cleanDescription, { brand });
  const id = `ad-${crypto.createHash("sha1").update(url || cleanDescription.slice(0, 400)).digest("hex").slice(0, 16)}`;
  const owner = String(brand || "").trim();
  const host = url ? (() => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } })() : "";
  const publisherName = owner || host || "Reklam veren";
  return {
    id,
    url,
    submitUrl: url,
    title: String(title || "").trim().slice(0, 160) || (url ? titleFromHost(url) : cleanDescription.split(/[\n.!?]/)[0]?.slice(0, 120) || "Reklam metni"),
    brand: owner,
    organization: "",
    organizationName: publisherName,
    organizationId: "",
    organizationUrl: url,
    publisherName,
    publisherUrl: url,
    category: sourceProvider === "whop" ? "Whop" : sourceProvider === "contentrewards" ? "Content Rewards" : "Reklam bağlantısı",
    description: cleanDescription,
    type: "ad",
    ratePer1k: 0,
    rateLabel: "—",
    budgetTotal: 0,
    budgetSpent: 0,
    budgetLeft: 0,
    creatorCount: 0,
    submissionCount: 0,
    requiresApplication: false,
    isVerified: false,
    launchedAtMs: now,
    daysLive: 1,
    status: "active",
    thumbnail: banner || "",
    avatar: avatar || "",
    payouts: [],
    platforms: [],
    burnRate: 0,
    burn24h: null,
    burnAcceleration: null,
    chartPoints: [],
    minPayout: null,
    maxPayout: null,
    minViewsToPayout: null,
    viewsLeft: null,
    earningsPerCreator: 0,
    earningsLeftPerCreator: 0,
    daysLeft: 999,
    audience: null,
    duration: rules.duration || campaigns.parseDurationRange(cleanDescription),
    hashtags: rules.hashtags.length ? rules.hashtags : campaigns.parseHashtags(cleanDescription),
    keywords: rules.keywords,
    captionHint: rules.captionHint,
    sourceLinks: sourceLinks.slice(0, 12),
    topClips: [],
    referenceMaterials: [],
    active: true,
    favorite: false,
    sourceProvider,
    sourceType,
    score: Math.min(100, 45 + rules.hashtags.length * 3 + rules.keywords.length * 2 + (rules.duration ? 8 : 0)),
    historyCount: 1,
    firstSeenAt: nowIso,
    updatedAt: nowIso,
  };
}

async function fetchAdPage(url) {
  if (!isPublicHttpUrl(url)) {
    throw new Error("Yalnızca herkese açık http/https bağlantıları okunur; yerel/özel ağ adresleri veya giriş isteyen sayfalar desteklenmez.");
  }
  let html;
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(18000),
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("Bu sayfa herkese açık değil veya giriş/paywall istiyor. Kesit giriş yapmaz; herkese açık bir reklam/kampanya bağlantısı ver.");
    }
    if (!response.ok) throw new Error(`Sayfa okunamadı: HTTP ${response.status}`);
    html = (await response.text()).slice(0, 900000);
  } catch (error) {
    if (error.message && /giriş\/paywall|herkese açık/.test(error.message)) throw error;
    throw new Error(`Bağlantı okunamadı: ${error.message || String(error)}`);
  }

  const meta = parseMeta(html);
  const text = readableText(html);
  if (/^(?:sign in to continue|log in to view|join to access|giriş yaparak devam et)\b/i.test(text.slice(0, 120)) || text.length < 120) {
    throw new Error("Bu sayfanın içeriği herkese açık görünmüyor (giriş veya üyelik duvarı olabilir). Kesit giriş yapmaz; açık bir bağlantı veya brief metni yapıştır.");
  }

  const ld = meta.jsonLd.find((o) => o && (o.name || o.headline || o.description)) || {};
  const jsonImage = typeof ld.image === "string" ? ld.image : Array.isArray(ld.image) ? ld.image[0] : ld.image?.url;
  const title = cleanText(meta.title || ld.headline || ld.name || titleFromHost(url));
  const description = [meta.description, text].filter(Boolean).join("\n\n").slice(0, 8000);
  const brand = cleanText(meta.siteName || ld.brand?.name || ld.publisher?.name || ld.organization?.name || "");
  const banner = resolveUrl(url, meta.image || jsonImage || "");
  const avatar = resolveUrl(url, meta.icon || "");

  const sourceLinks = [...text.matchAll(/https?:\/\/[^\s<>"')\]]{8,220}/g)]
    .map((m) => m[0].replace(/[.,;]+$/, ""))
    .filter((u) => /^https?:\/\//i.test(u))
    .filter((u, i, arr) => arr.indexOf(u) === i)
    .slice(0, 12);

  return buildAdCampaign({ url, title, description, brand, banner, avatar, sourceLinks });
}

function mergeCampaigns(userData, list) {
  const store = campaigns.readStore(userData);
  const byId = new Map(store.campaigns.map((c) => [c.id, c]));
  for (const item of list) {
    const prev = byId.get(item.id);
    byId.set(item.id, { ...item, favorite: item.favorite ?? prev?.favorite ?? false });
  }
  store.campaigns = [...byId.values()].slice(0, 400);
  store.updatedAt = new Date().toISOString();
  campaigns.writeStore(userData, store);
  return store.campaigns;
}

async function importAdLinks(userData, input) {
  const raw = String(input || "").trim();
  if (!raw) return { ok: false, message: "Bir reklam/kampanya bağlantısı veya brief metni yapıştır." };
  const allUrls = raw.split(/[\s,;]+/).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s));
  const imported = [];
  const errors = [];

  if (!allUrls.length) {
    if (raw.length < 24) return { ok: false, message: "Geçerli bir bağlantı veya en az 24 karakterlik kampanya/reklam metni gir." };
    imported.push(buildAdCampaign({ description: raw }));
  } else {
    for (const url of allUrls.slice(0, 12)) {
      if (!isPublicHttpUrl(url)) {
        errors.push("Yerel/özel ağ bağlantısı atlandı.");
        continue;
      }
      if (/\/c\/campaigns\/[a-zA-Z0-9_-]{6,80}/.test(url)) {
        /* Content Rewards kampanya bağlantısı: zengin RSC detayını doğrudan oku. */
        try {
          const res = await campaigns.importInput(userData, url);
          if (res.ok) {
            const store = campaigns.readStore(userData);
            const id = /\/campaigns\/([a-zA-Z0-9_-]{6,80})/.exec(url)[1];
            const found = store.campaigns.find((c) => c.id === id);
            if (found) imported.push({ ...found, sourceProvider: "contentrewards", sourceType: "ad-link", submitUrl: found.url });
          } else {
            errors.push(res.message || "Kampanya okunamadı");
          }
        } catch (error) {
          errors.push(error.message || String(error));
        }
      } else {
        try {
          imported.push(await fetchAdPage(url));
        } catch (error) {
          errors.push(error.message || String(error));
        }
      }
    }
  }

  if (!imported.length) return { ok: false, message: errors[0] || "Bağlantıdan kampanya kuralları okunamadı." };
  const campaignsList = mergeCampaigns(userData, imported);
  return {
    ok: true,
    count: imported.length,
    campaigns: imported,
    total: campaignsList.length,
    errors: errors.slice(0, 3),
  };
}

module.exports = {
  isPublicHttpUrl,
  fetchAdPage,
  buildAdCampaign,
  importAdLinks,
};
