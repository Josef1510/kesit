"use strict";

/**
 * Kesit — Kampanya kural motoru (tamamen yerel).
 *
 * Konuşma/transkript olup olmasına bakmaz: sahne/görsel fallback ile üretilen
 * klipler dâhil HER klip için kampanya brief'inden zorunlu hashtag, anahtar
 * kelime, süre aralığı ve caption kurallarını uygular; başlık, açıklama,
 * etiket ve kural kontrolü üretir.
 */

const STOPWORDS = new Set([
  "clipping", "campaign", "clip", "clips", "video", "videos", "viral", "payout", "cpm",
  "reward", "rewards", "content", "brand", "official", "live", "shorts", "short",
  "tiktok", "instagram", "youtube", "reels", "the", "and", "for", "with", "from",
  "your", "our", "new", "best", "top", "pool", "event", "series", "edition", "views",
  "klipler", "kampanya", "için", "ve", "ile", "bir", "görüntülenme", "ödeme", "saniye",
  "caption", "include", "mention", "must", "required", "put", "use", "hashtag", "hashtags",
  "title", "tag", "tags", "submit", "post", "etiket", "açıklama", "zorunlu", "başlık",
  "paylaş", "seconds", "second", "sec", "sn", "minute", "minutes", "dakika", "approved",
]);

const RULE_LINE = /caption|include|mention|must|required|put|use|hashtag|title|tag|submit|post|etiket|açıklama|zorunlu|başlık|paylaş/i;

function clean(text) {
  return String(text || "").replace(/\s+/g, " ").replace(/[“”"']/g, '"').trim();
}

function keyOf(value) {
  return String(value || "").trim().toLocaleLowerCase("tr-TR").replace(/^#+/, "");
}

function normalizeTags(list, limit = 14) {
  const out = [];
  const seen = new Set();
  for (const raw of (Array.isArray(list) ? list : String(list || "").split(/[\s,;]+/))) {
    let tag = String(raw || "").trim();
    if (!tag) continue;
    if (!tag.startsWith("#")) tag = `#${tag}`;
    tag = "#" + tag.slice(1).replace(/[^\p{L}\p{N}_]/gu, "");
    const key = keyOf(tag);
    if (key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= limit) break;
  }
  return out;
}

function parseDuration(text) {
  const m = /(\d{1,3})\s*(?:-|–|to|ile)\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds)?\b/i.exec(String(text || ""));
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  if (lo >= 5 && hi <= 300 && hi > lo) return { min: lo, max: hi };
  return null;
}

/* Brief içindeki zorunlu hashtag, anahtar kelime, caption kuralı ve süreyi çıkarır. */
function parseBriefRules(text, fallback = {}) {
  const brief = String(text || "");
  const hashtags = normalizeTags(brief.match(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)?.map((t) => `#${t}`) || []);
  const keywords = [];
  let captionHint = "";

  const scrub = (s) => s
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g, " ")
    .replace(/\$\s*[\d.,\s]+/g, " ")
    .replace(/\b\d{1,3}\s*[-–]\s*\d{1,3}\s*(?:sn|saniye|sec|second|seconds)?\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:sn|saniye|sec|second|seconds|k|m|%)\b/gi, " ");

  for (const line of brief.split(/[\n.!?]+/)) {
    const s = clean(line);
    if (!s) continue;
    if (!captionHint && /caption\s*:/i.test(s)) {
      captionHint = scrub(s.replace(/^.*?caption\s*:\s*/i, "")).replace(/[“”"']/g, "").replace(/\s{2,}/g, " ").slice(0, 180).trim();
    }
    if (!RULE_LINE.test(s)) continue;
    for (const q of s.matchAll(/"([^"]{2,48})"/g)) {
      for (const word of q[1].split(/[\s,+&/]+/)) {
        const w = word.trim().toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]/gu, "");
        if (w.length >= 3 && !/\d/.test(w) && !STOPWORDS.has(w) && !keywords.includes(w)) keywords.push(w);
      }
    }
    if (/caption\s*:/i.test(s) || /include|mention|must|required|put|use|zorunlu|içer/i.test(s)) {
      for (const word of scrub(s).split(/[\s,+&/:;()]+/)) {
        const w = word.trim().toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]/gu, "");
        if (w.length >= 4 && w.length <= 26 && !/\d/.test(w) && !STOPWORDS.has(w) && !keywords.includes(w)) keywords.push(w);
      }
    }
  }

  const brandWords = String(fallback.brand || "").trim().toLocaleLowerCase("tr-TR")
    .split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  for (const w of brandWords) if (!keywords.includes(w)) keywords.push(w);
  for (const w of (Array.isArray(fallback.keywords) ? fallback.keywords : [])) {
    const k = keyOf(w);
    if (k.length >= 2 && !keywords.includes(k)) keywords.push(k);
  }
  for (const t of (Array.isArray(fallback.hashtags) ? fallback.hashtags : [])) {
    const tag = normalizeTags([t])[0];
    if (tag && !hashtags.includes(tag)) hashtags.push(tag);
  }

  return {
    hashtags: hashtags.slice(0, 12),
    keywords: keywords.slice(0, 10),
    duration: parseDuration(brief) || fallback.duration || null,
    captionHint,
  };
}

function rulesFromSettings(settings = {}, info = {}) {
  const enabled = Boolean(settings.campaignEnabled);
  const brand = String(info.brand || info.organizationName || "").trim()
    || String(settings.campaignBrand || "").trim();
  const fallbackKeywords = String(settings.campaignKeywords || "").split(/[,\n;]/).map((s) => s.trim()).filter(Boolean);
  const fallbackHashtags = String(settings.campaignHashtags || "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  const briefText = String(settings.campaignBrief || info.description || "");
  const parsed = parseBriefRules(briefText, { brand, keywords: fallbackKeywords, hashtags: fallbackHashtags });
  const hashtags = normalizeTags([...parsed.hashtags, ...fallbackHashtags]).slice(0, 12);
  const keywords = [...new Set([...parsed.keywords, ...fallbackKeywords.map(keyOf)].filter(Boolean))].slice(0, 10);
  return {
    enabled,
    brand,
    brief: briefText,
    title: String(info.title || "").trim(),
    url: String(info.url || "").trim(),
    publisherName: String(info.publisherName || info.organizationName || brand).trim(),
    publisherUrl: String(info.publisherUrl || info.organizationUrl || "").trim(),
    platforms: Array.isArray(info.platforms) ? info.platforms : [],
    hashtags,
    keywords,
    duration: parsed.duration,
    captionHint: parsed.captionHint,
    targetLength: Number(settings.clipLength) || (parsed.duration
      ? Math.round((parsed.duration.min + parsed.duration.max) / 2) : 30),
  };
}

const PLACEHOLDER = /(?:en iyi bölüm|bölüm)\s*\d+|Konuşma algılanamadığı için sahne\/görsel akışına göre otomatik seçildi|Uygun konuşma penceresi bulunamadığı için sahne\/görsel akışına göre otomatik seçildi/gi;

function stripPlaceholder(text) {
  return clean(String(text || "").replace(PLACEHOLDER, " "))
    .replace(/[\s—–-]{2,}/g, " ")
    .replace(/^\s*[.,;:—–-]+\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function clipTextOf(clip) {
  /* Görsel/sessiz fallback kliplerinde text/sentences jenerik bölüm adıdır; konuşma kabul etmeyiz. */
  const visualOnly = Array.isArray(clip?.signals) && clip.signals.some((s) => s?.key === "visual");
  if (visualOnly) return "";
  return clean([
    clip?.text,
    ...(Array.isArray(clip?.words) ? clip.words.map((w) => w.word || w.text || "") : []),
    ...(Array.isArray(clip?.sentences) ? clip.sentences.map((s) => s.text || "") : []),
  ].join(" "));
}

function buildTitle(clip, rules) {
  const generated = stripPlaceholder(clip.title || "");
  const speech = stripPlaceholder(clipTextOf(clip));
  const placeholderText = stripPlaceholder(clip?.text);
  const generic = !generated
    || /^kesit\b|^\S+\s*—\s*bölüm/i.test(generated)
    || generated === speech
    || (Boolean(placeholderText) && generated === placeholderText);
  const subject = rules.captionHint
    ? stripPlaceholder(rules.captionHint.replace(/#\S+/g, "").replace(/[“”"'+]/g, " ")).split(/\s+/).slice(0, 5).join(" ")
    : (rules.keywords.slice(0, 3).join(" "));
  let title = generated;
  if (generic) {
    const fromSpeech = speech.split(/(?<=[.!?])\s+/)[0] || "";
    title = fromSpeech.length > 14 && !/—\s*$/.test(fromSpeech) ? fromSpeech
      : subject ? `${subject} · klip ${clip.index || 1}`
        : (rules.title || `${rules.brand || "Kampanya"} klip ${clip.index || 1}`);
  }
  if (rules.brand) {
    const b = rules.brand.toLocaleLowerCase("tr-TR");
    if (!title.toLocaleLowerCase("tr-TR").includes(b)) {
      const prefixed = `${rules.brand} — ${title}`;
      title = prefixed.length <= 90 ? prefixed : title;
    }
  }
  return title.length > 90 ? `${title.slice(0, 87).replace(/\s+\S*$/, "")}...` : title;
}

function buildDescription(clip, rules) {
  /* Ses/görsel fallback'ın teknik açıklamasını ve jenerik bölüm adını kampanya metnine taşımayalım. */
  let base = stripPlaceholder(clip.description || "");
  if (!base || base === stripPlaceholder(clipTextOf(clip))) {
    const speech = stripPlaceholder(clipTextOf(clip));
    base = speech && !/^kesit\b/i.test(speech) ? speech.slice(0, 220)
      : (rules.captionHint
        || rules.brief.split(/[\n.!?]+/).map(stripPlaceholder).find((s) => s.length > 24)
        || rules.title
        || "").slice(0, 220);
  }
  const parts = [base];
  const combined = () => `${parts.join(" ")}`.toLocaleLowerCase("tr-TR");
  const missing = rules.keywords.filter((k) => !combined().includes(k.toLocaleLowerCase("tr-TR")));
  if (missing.length) parts.push(missing.slice(0, 6).join(" · "));
  if (rules.captionHint) {
    const hintWords = rules.captionHint.toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/).filter((w) => w.length >= 4 && !STOPWORDS.has(w));
    const hits = hintWords.filter((w) => combined().includes(w)).length;
    if (hintWords.length && hits < Math.min(2, hintWords.length)) {
      parts.push(`Caption kuralı: ${rules.captionHint}`);
    }
  }
  if (rules.url && !parts.join(" ").includes(rules.url)) {
    parts.push(`Kampanya: ${rules.url}`);
  }
  return parts.join(" ").replace(/\s{2,}/g, " ").trim().slice(0, 620);
}

function buildTags(clip, rules) {
  const speechTokens = stripPlaceholder(clipTextOf(clip)).toLocaleLowerCase("tr-TR")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/).filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  const out = [];
  const seen = new Set();
  for (const raw of [...rules.keywords, ...speechTokens, ...(rules.hashtags || []).map((t) => t.replace(/^#/, ""))]) {
    const t = clean(raw).replace(/^#/, "").replace(/\s+/g, "").toLocaleLowerCase("tr-TR");
    if (t.length < 3 || t.length > 26 || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= 12) break;
  }
  return out;
}

function checkClipRules(clip, rules) {
  if (!rules?.enabled) return { enabled: false, ok: true, notes: [] };
  const tags = normalizeTags(clip?.hashtags || []);
  const tagKeys = new Set(tags.map(keyOf));
  const missingHashtags = rules.hashtags.filter((t) => !tagKeys.has(keyOf(t)));
  const text = `${clip?.title || ""} ${clip?.description || ""}`.toLocaleLowerCase("tr-TR");
  const missingKeywords = rules.keywords.filter((k) => !text.includes(k.toLocaleLowerCase("tr-TR")));
  const dur = Number(clip?.duration ?? ((Number(clip?.end) || 0) - (Number(clip?.start) || 0)));
  let durationOk = null;
  if (rules.duration) {
    durationOk = dur >= Math.max(5, rules.duration.min - 2) && dur <= rules.duration.max + 2;
  }
  const notes = [];
  if (missingHashtags.length) notes.push(`Eksik hashtag: ${missingHashtags.join(" ")}`);
  if (missingKeywords.length) notes.push(`Eksik kelime: ${missingKeywords.slice(0, 4).join(", ")}`);
  if (durationOk === false) notes.push(`Süre ${Math.round(dur)} sn; kural ${rules.duration.min}-${rules.duration.max} sn`);
  if (!clip?.title || !clip?.description) notes.push("Başlık/açıklama eksik");
  return {
    enabled: true,
    ok: notes.length === 0,
    durationOk,
    hashtagsOk: missingHashtags.length === 0,
    keywordsOk: missingKeywords.length === 0,
    missingHashtags,
    missingKeywords,
    notes,
  };
}

/* Konuşma olup olmamasından bağımsız olarak klip metadata'sını kurala göre kesinleştirir. */
function applyCampaignRules(clip, rules) {
  if (!rules?.enabled) return clip;
  clip.title = buildTitle(clip, rules);
  clip.description = buildDescription(clip, rules);
  clip.hashtags = normalizeTags([...rules.hashtags, ...(clip.hashtags || [])]).slice(0, 14);
  clip.tags = buildTags(clip, rules);
  clip.campaignRuleCheck = checkClipRules(clip, rules);
  return clip;
}

module.exports = {
  clean,
  normalizeTags,
  parseBriefRules,
  parseDuration,
  rulesFromSettings,
  checkClipRules,
  applyCampaignRules,
};
