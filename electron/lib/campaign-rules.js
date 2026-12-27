"use strict";

/**
 * Kesit — Kampanya kural motoru (tamamen yerel).
 *
 * Konuşma/transkript olup olmasına bakmaz: sahne/görsel fallback ile üretilen
 * klipler dâhil HER klip için seçili kampanyanın konusuna özgü başlık, açıklama,
 * etiket, hashtag, zorunlu kelime, süre aralığı ve caption kurallarını uygular.
 * Her klip farklı (bölüm 1 / bölüm 2 kopyası değil), kendi anına ve kampanya
 * brief'ine göre farklı metadata alır.
 */

const STOPWORDS = new Set([
  "clipping", "campaign", "clip", "clips", "video", "videos", "viral", "payout", "cpm",
  "reward", "rewards", "content", "brand", "official", "live", "shorts", "short",
  "tiktok", "instagram", "youtube", "reels", "the", "and", "for", "with", "from",
  "your", "our", "new", "best", "top", "pool", "event", "series", "edition", "views",
  "klipler", "kampanya", "için", "ve", "ile", "bir", "görüntülenme", "ödeme", "saniye",
  "caption", "include", "mention",
  "must", "required", "put", "use", "hashtag", "hashtags", "title", "tag", "tags",
  "submit", "post", "etiket", "açıklama", "zorunlu", "başlık", "paylaş", "seconds",
  "second", "sec", "sn", "minute", "minutes", "dakika", "approved",
  "bölüm", "en", "iyi", "kesit", "short", "algılanamadığı", "konuşma", "otomatik",
  "sahne", "görsel", "akışına", "göre", "seçildi", "uygun", "penceresi", "bulunamadı",
  "video", "oluşturuldu", "bu", "şu", "da", "de", "ki", "ne", "nasıl", "çok", "daha",
  "sonra", "önce", "şimdi", "bugün", "gerçekten", "sadece", "bence", "evet", "hayır",
  "yayın", "kanal", "abone", "beğen", "yorum", "izleyici", "izlenme", "paylaşım",
  "öne", "çıkan", "çarpıcı", "vurgulu", "kritik", "unutulmaz", "özet", "anları", "an", "kısa",
  "some", "make", "makes", "made", "this", "that", "these", "those", "brings", "bring", "into",
  "through", "they", "them", "their", "there", "when", "what", "which", "will", "would", "about",
  "more", "than", "then", "very", "just", "like", "only", "also", "over", "under", "after",
  "before", "while", "because", "its", "has", "have", "had", "are", "was", "were", "been",
  "being", "can", "could", "should", "may", "might", "not", "but", "of", "to", "as", "an",
  "is", "it", "be", "or", "do", "does", "did", "so", "if", "up", "out", "get", "got", "one",
  "two", "used", "using", "want", "needs", "need", "every", "each", "other", "another", "own",
]);

const RULE_LINE = /caption|include|mention|must|required|put|use|hashtag|title|tag|submit|post|etiket|açıklama|zorunlu|başlık|paylaş/i;
const PLACEHOLDER = /(?:en iyi bölüm|bölüm)\s*\d+|Konuşma algılanamadığı için sahne\/görsel akışına göre otomatik seçildi|Uygun konuşma penceresi bulunamadığı için sahne\/görsel akışına göre otomatik seçildi/gi;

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
function parseBriefRules(text, fallbackInput = {}) {
  const fallback = fallbackInput || {};
  const brief = String(text || "");
  const hashtags = normalizeTags(brief.match(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)?.map((t) => `#${t}`) || []);
  const keywords = [];
  let captionHint = "";
  let captionTemplate = "";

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
      const rawCaption = s.replace(/^.*?caption\s*:\s*/i, "");
      captionHint = scrub(rawCaption).replace(/[“”"']/g, "").replace(/\s{2,}/g, " ").slice(0, 180).trim();
      /* Birebir yapıştırılacak caption kalıbı: hashtag ve tırnaklı marka adı korunur,
         süre/ödeme/rakam gibi teknik kısımlar ayıklanır. */
      captionTemplate = clean(rawCaption
        .replace(/https?:\/\/\S+/gi, " ")
        .replace(/\$\s*[\d.,\s]+/g, " ")
        .replace(/\b\d{1,3}\s*[-–]\s*\d{1,3}\s*(?:sn|saniye|sec|second|seconds)?\b/gi, " ")
        .replace(/\b\d+(?:[.,]\d+)?\s*(?:sn|saniye|sec|second|seconds|k|m|%)\b/gi, " ")
        .replace(/\b(?:include|mention|must|required|caption)\b/gi, " ")
        .replace(/[“”]/g, '"')
        .replace(/\s{2,}/g, " ")).slice(0, 140).trim();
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

  const finalHashtags = hashtags.slice(0, 12);
  return {
    hashtags: finalHashtags,
    keywords: keywords.slice(0, 10),
    duration: parseDuration(brief) || fallback.duration || null,
    captionHint,
    /* Açık caption satırı yoksa zorunlu hashtag'lerden / markadan kalıp üret. */
    captionTemplate: captionTemplate || finalHashtags.slice(0, 3).join(" ")
      || String(fallback.brand || "").trim(),
  };
}

function rulesFromSettings(settingsInput = {}, infoInput = {}) {
  const settings = settingsInput || {};
  const info = infoInput || {};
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
    captionTemplate: parsed.captionTemplate,
    targetLength: Number(settings.clipLength) || (parsed.duration
      ? Math.round((parsed.duration.min + parsed.duration.max) / 2) : 30),
  };
}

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

/* --------------------- Kampanya konusuna göre klip metadata --------------------- */

function titleCase(s) {
  return String(s || "").replace(/(^|\s)(\p{L})/gu, (_m, p1, c) => p1 + c.toLocaleUpperCase("tr-TR"));
}

function fmtClock(seconds) {
  const n = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

function tokens(text, limit = 12) {
  const seen = new Set();
  const out = [];
  for (const raw of stripPlaceholder(text).toLocaleLowerCase("tr-TR")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g, "$1")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)) {
    if (raw.length < 4 || raw.length > 26 || /^\d+$/.test(raw) || STOPWORDS.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
    if (out.length >= limit) break;
  }
  return out;
}

/* Seçili kampanyanın brief'inden konu kelimeleri (sıralı, tekrarsız).
   Bileşik hashtag/anahtar kelimeleri (ör. CloudGirl) parçalamadan korur. */
function campaignTopics(rules) {
  if (!rules) return [];
  const brandKeys = new Set(tokens(rules.brand || "", 6));
  const cleanPhrase = (t) => t.length >= 4 && !brandKeys.has(t) && !STOPWORDS.has(t)
    /* "CliprAgency" gibi marka adının bitişik yazılmış hâlini konu kelimesi saymayalım. */
    && !(brandKeys.size > 1 && [...brandKeys].every((b) => t.includes(b)));
  const tagPhrases = (rules.hashtags || []).map((t) => keyOf(t)).filter(cleanPhrase);
  const keywordPhrases = (rules.keywords || []).map((k) => keyOf(k)).filter(cleanPhrase);
  const extra = tokens([
    rules.captionHint || "",
    rules.title || "",
    rules.brief || "",
  ].join(" "), 16).filter((t) => !brandKeys.has(t) && !STOPWORDS.has(t)
    && ![...tagPhrases, ...keywordPhrases].some((p) => p.includes(t)));
  return [...new Set([...tagPhrases, ...extra, ...keywordPhrases])].slice(0, 12);
}

/* Klibin kendi anına ait ipuçları: konuşma, görsel etiket/özet, üretilen taslak metin. */
function clipSignals(clip) {
  const speech = clipTextOf(clip);
  const visualTags = Array.isArray(clip?.visualTags) ? clip.visualTags.filter(Boolean) : [];
  const visualSummary = stripPlaceholder(clip?.visualSummary || clip?.visual || "");
  const ownTokens = tokens([speech, visualSummary, visualTags.join(" "),
    stripPlaceholder(clip?.title || ""), stripPlaceholder(clip?.description || "")].join(" "), 12);
  return { speech, visualTags, visualSummary, ownTokens };
}

function angleFor(index) {
  return ["öne çıkan an", "çarpıcı sahne", "kısa özet", "vurgulu an", "kritik an", "unutulmaz an"]
    [(Math.max(1, Number(index) || 1) - 1) % 6];
}

function rotate(arr, offset) {
  if (!arr.length) return [];
  const start = ((offset % arr.length) + arr.length) % arr.length;
  return [...arr.slice(start), ...arr.slice(0, start)];
}

/* Her klip için kampanya + klibin kendi konusundan türetilen özgün özne. */
function subjectOf(clip, rules, index) {
  const sig = clipSignals(clip);
  const topics = campaignTopics(rules);
  const offset = Math.max(0, (Number(index) || 1) - 1);
  const rotated = rotate(topics.length ? topics : (rules.keywords || []), offset);

  let phrase = "";
  if (sig.speech) {
    const sentence = stripPlaceholder(sig.speech.split(/(?<=[.!?])\s+/)[0] || sig.speech);
    phrase = titleCase(sentence.split(/\s+/).slice(0, 9).join(" "));
  } else if (sig.visualSummary || sig.visualTags.length) {
    const vis = sig.visualTags.slice(0, 3).join(", ");
    phrase = vis ? `Görüntüde ${vis} öne çıkıyor` : titleCase(sig.visualSummary.split(/\s+/).slice(0, 8).join(" "));
  } else if (rotated.length) {
    phrase = titleCase(rotated.slice(0, 2).join(" "));
  } else {
    phrase = titleCase(rules.title || rules.brand || "Kampanya");
  }
  return {
    phrase,
    sig,
    topics,
    rotated,
    angle: angleFor(index),
    time: fmtClock(clip?.start),
  };
}

function buildTitle(clip, rules) {
  const index = Number(clip?.index) || 1;
  const subj = subjectOf(clip, rules, index);
  const brand = String(rules.brand || "").trim();
  const speechOrVisual = Boolean(subj.sig.speech || subj.sig.visualSummary || subj.sig.visualTags.length);
  let title = subj.phrase;
  if (!speechOrVisual && subj.rotated.length) {
    /* Konuşmasız kliplerde başlık kampanya konusundan ve klip açısından türetilir. */
    title = titleCase(subj.rotated.slice(0, 2).join(" "));
  }
  const brandLower = brand.toLocaleLowerCase("tr-TR");
  if (brand && !title.toLocaleLowerCase("tr-TR").includes(brandLower)) {
    const withBrand = `${brand} · ${title}`;
    title = withBrand.length <= 90 ? withBrand : `${brand} — ${subj.rotated[0] || subj.angle}`;
  }
  /* Aynı kampanyadaki kliplerin birbirinin kopyası olmaması için açı/zaman imzası. */
  if (!title.toLocaleLowerCase("tr-TR").includes(subj.angle)) {
    const withAngle = `${title} · ${subj.angle}`;
    if (withAngle.length <= 88) title = withAngle;
  }
  title = clean(title).slice(0, 90);
  return title || `${brand || "Kesit"} · ${subj.angle}`;
}

function buildDescription(clip, rules) {
  const index = Number(clip?.index) || 1;
  const subj = subjectOf(clip, rules, index);
  const parts = [];
  if (subj.sig.speech) {
    const sentence = stripPlaceholder(subj.sig.speech.split(/(?<=[.!?])\s+/).slice(0, 2).join(" "));
    if (sentence) parts.push(sentence.length > 200 ? `${sentence.slice(0, 197)}...` : sentence);
  } else if (subj.sig.visualSummary || subj.sig.visualTags.length) {
    const vis = subj.sig.visualTags.slice(0, 3).join(", ");
    parts.push(subj.sig.visualSummary
      ? `${subj.sig.visualSummary.slice(0, 180).replace(/[.!?]+$/, "")}.`
      : `Görüntüde ${vis} öne çıkıyor.`);
    if (rules.title || rules.brand) parts.push(`${rules.title || rules.brand} klibi · ${subj.angle} (${subj.time}).`);
  } else {
    const topic = subj.rotated.slice(0, 3).join(" · ");
    parts.push(`${titleCase(topic || rules.captionHint || rules.title || rules.brand)} — ${subj.angle} (${subj.time}).`);
    if (rules.title && rules.title !== topic) parts.push(`${rules.title} için kısa klip.`);
  }
  const combined = () => parts.join(" ").toLocaleLowerCase("tr-TR");
  const template = clean(rules.captionTemplate || "");
  if (template && !combined().includes(template.toLocaleLowerCase("tr-TR"))) {
    /* Kampanya brief'indeki zorunlu caption kalıbı her klibin açıklamasında birebir durur. */
    parts.unshift(template);
  } else if (!template && rules.captionHint) {
    const hintTokens = tokens(rules.captionHint, 6);
    const hits = hintTokens.filter((t) => combined().includes(t)).length;
    if (hintTokens.length && hits === 0) {
      parts.push(titleCase(rules.captionHint));
    }
  }
  const missing = rules.keywords.filter((k) => !combined().includes(k.toLocaleLowerCase("tr-TR")));
  if (missing.length) parts.push(missing.slice(0, 6).join(" · "));
  if (rules.url && !parts.join(" ").includes(rules.url)) parts.push(`Kampanya: ${rules.url}`);
  return parts.join(" ").replace(/\s{2,}/g, " ").trim().slice(0, 620);
}

function buildHashtags(clip, rules) {
  const index = Number(clip?.index) || 1;
  const subj = subjectOf(clip, rules, index);
  const raw = [
    ...(rules.hashtags || []),
    ...subj.sig.ownTokens.slice(0, 4),
    ...rotate(subj.topics.length ? subj.topics : (rules.keywords || []), index - 1).slice(0, 4),
    ...(clip?.hashtags || []),
    "#kesit", "#shorts", "#reels",
  ];
  return normalizeTags(raw, 12);
}

function buildTags(clip, rules) {
  const index = Number(clip?.index) || 1;
  const subj = subjectOf(clip, rules, index);
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const t = clean(raw).replace(/^#/, "").replace(/\s+/g, "").toLocaleLowerCase("tr-TR");
    if (t.length < 3 || t.length > 26 || seen.has(t)) return;
    seen.add(t);
    out.push(t);
  };
  for (const k of [...(rules.keywords || []), ...subj.sig.ownTokens.slice(0, 4),
    ...subj.rotated.slice(0, 4), ...(subj.sig.visualTags || [])]) add(k);
  return out.slice(0, 12);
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
  const captionTemplate = clean(rules.captionTemplate || "");
  const captionOk = !captionTemplate || text.includes(captionTemplate.toLocaleLowerCase("tr-TR"));
  const notes = [];
  if (missingHashtags.length) notes.push(`Eksik hashtag: ${missingHashtags.join(" ")}`);
  if (missingKeywords.length) notes.push(`Eksik kelime: ${missingKeywords.slice(0, 4).join(", ")}`);
  if (!captionOk) notes.push(`Eksik caption kalıbı: ${captionTemplate}`);
  if (durationOk === false) notes.push(`Süre ${Math.round(dur)} sn; kural ${rules.duration.min}-${rules.duration.max} sn`);
  if (!clip?.title || !clip?.description) notes.push("Başlık/açıklama eksik");
  return {
    enabled: true,
    ok: notes.length === 0,
    durationOk,
    hashtagsOk: missingHashtags.length === 0,
    keywordsOk: missingKeywords.length === 0,
    captionOk,
    captionTemplate,
    missingHashtags,
    missingKeywords,
    notes,
  };
}

/* Konuşma olup olmamasından bağımsız olarak klip metadata'sını seçili kampanyanın
   konusuna ve klibin kendi anına göre kesinleştirir. */
function applyCampaignRules(clip, rules) {
  if (!rules?.enabled) return clip;
  clip.title = buildTitle(clip, rules);
  clip.description = buildDescription(clip, rules);
  clip.hashtags = buildHashtags(clip, rules);
  clip.tags = buildTags(clip, rules);
  clip.campaignRuleCheck = checkClipRules(clip, rules);
  return clip;
}

/* --------------------- Hazır yayın metni / platform paketleri --------------------- */

const PLATFORM_LIMITS = {
  genel: { label: "Genel / Hazır metin", title: 90, description: 620, hashtags: 12 },
  tiktok: { label: "TikTok", title: 150, description: 2200, hashtags: 12 },
  reels: { label: "Instagram Reels", title: 125, description: 2200, hashtags: 12 },
  shorts: { label: "YouTube Shorts", title: 100, description: 5000, hashtags: 15 },
  x: { label: "X / Twitter", title: 100, description: 280, hashtags: 6 },
};

function fitText(text, max) {
  const s = clean(text);
  if (s.length <= max) return s;
  const cut = s.slice(0, Math.max(1, max - 1)).replace(/\s+\S*$/, "").trim();
  return (cut || s.slice(0, max)).replace(/[,;:\s]+$/, "");
}

/* Tek klip için yapıştırılabilir başlık + açıklama + hashtag + etiket paketi.
   Zorunlu hashtag'ler ve brief'teki caption kalıbı her platformda korunur. */
function buildCaptionPackage(clip, rules, platform = "genel") {
  const limit = PLATFORM_LIMITS[platform] || PLATFORM_LIMITS.genel;
  const template = clean(rules?.captionTemplate || "");
  const required = normalizeTags(rules?.hashtags || [], limit.hashtags);
  const hashtags = normalizeTags([...required, ...(clip?.hashtags || [])], limit.hashtags);
  let description = clean(clip?.description || "");
  if (template && !description.toLocaleLowerCase("tr-TR").includes(template.toLocaleLowerCase("tr-TR"))) {
    description = `${template} — ${description}`.trim();
  }
  if (platform === "x" && description.length > limit.description) {
    const must = clean([template, ...(rules?.keywords || []).slice(0, 3), rules?.url || ""].filter(Boolean).join(" "));
    if (must.length <= limit.description) {
      const rest = fitText(description, Math.max(0, limit.description - must.length - 2));
      description = fitText(rest ? `${must} · ${rest}` : must, limit.description);
    } else {
      description = fitText(must, limit.description);
    }
  }
  description = fitText(description, limit.description);
  const title = fitText(clean(clip?.title || ""), limit.title);
  const tags = Array.isArray(clip?.tags) ? clip.tags.filter(Boolean) : [];
  const text = [title, "", description, "", hashtags.join(" ")]
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    platform,
    label: limit.label,
    title,
    description,
    hashtags,
    tags,
    captionTemplate: template,
    campaignUrl: clean(rules?.url || ""),
    text,
    limits: limit,
    check: checkClipRules({ ...clip, title, description, hashtags }, rules),
  };
}

function buildCaptionVariants(clip, rules, platforms = Object.keys(PLATFORM_LIMITS)) {
  return platforms.map((p) => buildCaptionPackage(clip, rules, p));
}

module.exports = {
  clean,
  normalizeTags,
  parseBriefRules,
  parseDuration,
  rulesFromSettings,
  checkClipRules,
  applyCampaignRules,
  campaignTopics,
  buildTitle,
  buildDescription,
  buildHashtags,
  buildTags,
  PLATFORM_LIMITS,
  buildCaptionPackage,
  buildCaptionVariants,
  fitText,
};
