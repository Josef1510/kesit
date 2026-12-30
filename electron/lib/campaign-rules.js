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
const BANNED_CATEGORY_WORDS = new Set([
  "küfür", "kufur", "küfürler", "kufurler", "küfürlü", "kufurlu", "swearing", "profanity",
  "profanities", "cursing", "curse", "hakaret", "hakaretler", "argo", "sövgü", "sovgu",
  "offensive", "slurs", "words", "word", "kelime", "kelimeler", "kullanma", "kullanmayın",
  "yasaklı", "yasakli", "yasak", "banned", "forbidden", "avoid", "listesi", "list",
]);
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
    if (/\bno\b|yasak|avoid|do not/i.test(s)) continue;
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

  /* Reddetme Kalkanı 2.0 alanları */
  const explicitAspect = /(?:^|[^\d])(9:16|16:9|1:1|4:5)(?![\d:])/.exec(brief);
  let aspect = explicitAspect ? explicitAspect[1] : "";
  if (!aspect) {
    if (/dikey\s+format|vertical\s+(?:format|video|ratio)/i.test(brief)) aspect = "9:16";
    else if (/yatay\s+format|horizontal\s+(?:format|video|ratio)/i.test(brief)) aspect = "16:9";
  }

  let minDuration = null;
  let maxDuration = null;
  const minMatch = /(?:at\s+least|min(?:imum)?|en\s+az)\s*[:=]?\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds|s)?\b/i.exec(brief);
  if (minMatch) {
    const v = Number(minMatch[1]);
    if (v >= 1 && v <= 600) minDuration = v;
  }
  const maxMatch = /(?:up\s+to|max(?:imum)?|en\s+fazla|no\s+longer\s+than)\s*[:=]?\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds|s)?\b/i.exec(brief);
  if (maxMatch) {
    const v = Number(maxMatch[1]);
    if (v >= 1 && v <= 600) maxDuration = v;
  }

  const mentionScrubbed = brief
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ");
  const mentionAccounts = [];
  for (const m of mentionScrubbed.matchAll(/(?:^|[^A-Za-z0-9_@.])@([A-Za-z0-9_.]{2,30})/g)) {
    const h = String(m[1] || "").replace(/\.+$/, "");
    if (h.length >= 2 && !mentionAccounts.some((x) => x.toLocaleLowerCase("tr-TR") === h.toLocaleLowerCase("tr-TR"))) {
      mentionAccounts.push(h);
    }
  }

  const bannedWords = [];
  const addBanned = (raw) => {
    const t = String(raw || "")
      .replace(/^["'“”‘’\s]+|["'“”‘’\s.,;:!?]+$/g, "")
      .toLocaleLowerCase("tr-TR")
      .replace(/\s+/g, " ")
      .trim();
    if (t.length < 2 || t.length > 40 || /^\d+$/.test(t)) return;
    if (BANNED_CATEGORY_WORDS.has(t) || STOPWORDS.has(t)) return;
    if (/^(?:and|ve|or|veya|ile|the|bir)$/i.test(t)) return;
    if (!bannedWords.includes(t)) bannedWords.push(t);
  };
  for (const m of brief.matchAll(/(?:yasaklı\s*kelimeler|yasakli\s*kelimeler|yasaklılar|banned\s*words?|forbidden\s*words?)\s*[:=-]\s*([^\n.!?]+)/gi)) {
    for (const part of m[1].split(/[,;/|]|\s+(?:ve|and)\s+/i)) addBanned(part);
  }
  for (const line of brief.split(/[\n!?]+/)) {
    if (!/\bavoid\b|\bdo\s+not\s+use\b|\bforbidden\b|\byasaklı\b|\bbanned\b/i.test(line)) continue;
    const after = line.replace(/^.*?(?:\bavoid\b|\bdo\s+not\s+use\b|\bforbidden\b|\byasaklı\s*kelimeler\b|\bbanned\s*words?\b)\s*[:=-]?\s*/i, "");
    const quoted = [...after.matchAll(/"([^"]{2,40})"/g)];
    if (quoted.length) {
      for (const q of quoted) addBanned(q[1]);
    } else if (line.includes(":") || /yasaklı|banned|forbidden/i.test(line)) {
      for (const part of after.split(/[,;/|]|\s+(?:ve|and)\s+/i)) addBanned(part);
    }
  }

  const noSwearing = /no\s+swearing|no\s+profanity|no\s+cursing|without\s+swearing|swearing\s+(?:not\s+allowed|forbidden)|küfür\s*(?:yok|yasak|kullanılmaz|kullanma)|kufur\s*(?:yok|yasak)|küfürsüz|küfür\s+etme|argo\s*(?:yok|yasak)/i.test(brief);

  const negMusic = /no\s+music|müzik\s+yok|muzik\s+yok|müziksiz/i.test(brief);
  const requireMusic = !negMusic && /music\s+(?:is\s+)?required|required\s+music|müzik\s+zorunlu|muzik\s+zorunlu|müzik\s+ekle/i.test(brief);

  const negLogo = /no\s+logo|logo\s+yok|without\s+(?:a\s+)?logo|logosuz/i.test(brief);
  const requireLogo = !negLogo && /\blogo\b[^\n.]{0,30}\b(?:required|must|zorunlu|gerekli)\b|\b(?:required|must|zorunlu)\b[^\n.]{0,30}\blogo\b|logo\s+(?:ekle|kullan)/i.test(brief);

  const negWm = /no\s+watermark|watermark\s+(?:yok|free)|watermarks?\s+yasak|filigran\s+yok|filigransız/i.test(brief);
  const requireWatermark = !negWm && /watermark\s+(?:is\s+)?(?:required|zorunlu)|required\s+watermark|filigran\s+(?:zorunlu|gerekli)|(?:required|zorunlu)\s+filigran|filigran\s+ekle/i.test(brief);

  const negCta = /\bno\s+cta\b|cta\s+yok/i.test(brief);
  const requireCta = !negCta && (/\bcta\b/i.test(brief) || /call\s+to\s+action/i.test(brief));
  const ctaMatch = /\bcta\s*[:=-]\s*([^\n.!?]+)/i.exec(brief) || /call\s+to\s+action\s*[:"=-]?\s*"([^"]{2,80})"/i.exec(brief);
  const ctaText = ctaMatch
    ? clean(ctaMatch[1].replace(/https?:\/\/\S+/gi, " ").replace(/["“”]/g, "")).slice(0, 80).trim()
    : "";

  return {
    hashtags: finalHashtags,
    keywords: keywords.slice(0, 10),
    duration: parseDuration(brief) || fallback.duration || null,
    captionHint,
    /* Açık caption satırı yoksa zorunlu hashtag'lerden / markadan kalıp üret. */
    captionTemplate: captionTemplate || finalHashtags.slice(0, 3).join(" ")
      || String(fallback.brand || "").trim(),
    aspect,
    minDuration,
    maxDuration,
    mentionAccounts: mentionAccounts.slice(0, 6),
    bannedWords: bannedWords.slice(0, 12),
    noSwearing,
    requireMusic,
    requireLogo,
    requireWatermark,
    requireCta,
    ctaText,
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
    aspect: parsed.aspect || "",
    minDuration: parsed.minDuration || null,
    maxDuration: parsed.maxDuration || null,
    mentionAccounts: parsed.mentionAccounts || [],
    bannedWords: parsed.bannedWords || [],
    noSwearing: Boolean(parsed.noSwearing),
    requireMusic: Boolean(parsed.requireMusic),
    requireLogo: Boolean(parsed.requireLogo),
    requireWatermark: Boolean(parsed.requireWatermark),
    requireCta: Boolean(parsed.requireCta),
    ctaText: parsed.ctaText || "",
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

/* --- SHIELD_SHARED_START (campaign-helpers.js ile birebir aynı blok) --- */
const PROFANITY_WORDS = ["amk", "siktir", "sikeyim", "orospu", "yarrak", "boktan", "fuck", "fucking", "shit", "bullshit", "asshole"];
const MANUAL_FLAG_LABELS = {
  logo: "Logo görünürlüğünü ve marka yerleşimini gözle kontrol et",
  music: "Müzik lisansını ve ses dengesini kulakla kontrol et",
  watermark: "Filigran konumu ve okunabilirliğini gözle kontrol et",
  cta: "CTA metninin okunaklılığını ve süresini gözle kontrol et",
};

/* Türkçe büyük/küçük harf (I/İ/ı/i) sorunsuz tespit için önce toLocaleLowerCase("tr-TR"). */
const SHIELD_PLACEHOLDER_LOWER = /(?:en iyi )?bölüm\s*\d+|konuşma algılanamadığı için[^.!?\n]*|uygun konuşma penceresi bulunamadığı için[^.!?\n]*|sahne\s*\/\s*görsel akışına göre otomatik seçildi/gu;

function hasShieldPlaceholder(text) {
  const s = clean(text);
  if (!s) return false;
  SHIELD_PLACEHOLDER_LOWER.lastIndex = 0;
  return SHIELD_PLACEHOLDER_LOWER.test(s.toLocaleLowerCase("tr-TR"));
}

function stripShieldPlaceholder(text) {
  const original = String(text || "");
  if (!original) return "";
  const lower = original.toLocaleLowerCase("tr-TR");
  SHIELD_PLACEHOLDER_LOWER.lastIndex = 0;
  let out = "";
  let cursor = 0;
  for (const m of lower.matchAll(SHIELD_PLACEHOLDER_LOWER)) {
    out += original.slice(cursor, m.index);
    cursor = m.index + m[0].length;
  }
  out += original.slice(cursor);
  return clean(out)
    .replace(/(\s*[·|,;:—–-]\s*){2,}/g, " · ")
    .replace(/^\s*[·|,;:—–-]+\s*|\s*[·|,;:—–-]+\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function titleCaseShield(s) {
  return String(s || "").replace(/(^|\s)(\p{L})/gu, (_m, p1, c) => p1 + c.toLocaleUpperCase("tr-TR"));
}

function shieldSpeechText(clip) {
  const cleanPiece = (s) => stripShieldPlaceholder(s)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  let speech = cleanPiece(clip?.text || "");
  if (speech.split(/\s+/).length < 3 && Array.isArray(clip?.words) && clip.words.length) {
    speech = cleanPiece(clip.words.map((w) => clean(w?.word || w?.text || "")).filter(Boolean).join(" "));
  }
  if (!speech && Array.isArray(clip?.sentences) && clip.sentences.length) {
    speech = cleanPiece(clip.sentences.map((s) => clean(s?.text || "")).filter(Boolean).join(" "));
  }
  return speech;
}

function shieldMomentPhrase(clip) {
  const index = Math.max(1, Number(clip?.index) || 1);
  const speech = shieldSpeechText(clip);
  if (speech) {
    const sentences = speech.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
    const chosen = sentences.length ? sentences[(index - 1) % sentences.length] : speech;
    return chosen.split(/\s+/).slice(0, 8).join(" ").replace(/[.,;:!?·—–-]+$/, "").trim();
  }
  const vis = stripShieldPlaceholder(clip?.visualSummary || clip?.visual || "");
  if (vis) return vis.split(/\s+/).slice(0, 7).join(" ").replace(/[.,;:!?]+$/, "");
  if (Array.isArray(clip?.visualTags) && clip.visualTags.length) {
    return clip.visualTags.filter(Boolean).slice(0, 3).join(", ");
  }
  const angles = ["Öne çıkan an", "Çarpıcı sahne", "Kritik an", "Unutulmaz an", "Vurgulu an", "Gündem anı"];
  return angles[(index - 1) % angles.length];
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasRulePhrase(haystackLower, needle) {
  const n = clean(needle).toLocaleLowerCase("tr-TR");
  if (!n) return true;
  const body = escapeRegExp(n).replace(/\s+/g, "\\s+");
  const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, "u");
  return pattern.test(haystackLower);
}

function ratioValue(aspect) {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(aspect || "").trim());
  if (!m) return 0;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return b > 0 ? a / b : 0;
}

function fitShieldText(text, max) {
  const s = clean(text);
  if (!max || s.length <= max) return s;
  const cut = s.slice(0, Math.max(1, max - 1)).replace(/\s+\S*$/, "").trim();
  return (cut || s.slice(0, max)).replace(/[,;:\s·—–-]+$/, "");
}

function scrubBannedText(text, rules) {
  let s = clean(text);
  const terms = [...(Array.isArray(rules?.bannedWords) ? rules.bannedWords : [])];
  if (rules?.noSwearing) terms.push(...PROFANITY_WORDS);
  for (const term of terms) {
    const t = clean(term).toLocaleLowerCase("tr-TR");
    if (!t) continue;
    const body = escapeRegExp(t).replace(/\s+/g, "\\s+");
    const re = new RegExp(`(?:^|([^\\p{L}\\p{N}_]))${body}(?![\\p{L}\\p{N}_])`, "gu");
    const lower = s.toLocaleLowerCase("tr-TR");
    const spans = [];
    for (const m of lower.matchAll(re)) {
      const lead = m[1] ? m[1].length : 0;
      spans.push([m.index + lead, m.index + m[0].length]);
    }
    if (spans.length) {
      let out = "";
      let cursor = 0;
      for (const [a, b] of spans) {
        out += s.slice(cursor, a);
        cursor = b;
      }
      out += s.slice(cursor);
      s = out;
    }
  }
  return s
    .replace(/(\s*[·|,;—–-]\s*){2,}/g, " · ")
    .replace(/\s{2,}/g, " ")
    .replace(/^\s*[·|,;:—–-]+\s*|\s*[·|,;:—–-]+\s*$/g, "")
    .trim();
}

function shieldFallbackTitle(clip, rules) {
  const brand = clean(rules?.brand || rules?.title || "Kesit") || "Kesit";
  const phrase = titleCaseShield(shieldMomentPhrase(clip)) || "Öne çıkan an";
  const base = brand && !phrase.toLocaleLowerCase("tr-TR").includes(brand.toLocaleLowerCase("tr-TR"))
    ? `${brand} · ${phrase}`
    : phrase;
  return fitShieldText(clean(base), 90) || "Kesit · Öne çıkan an";
}

function checkClipRules(clip, rules) {
  if (!rules?.enabled) {
    return {
      enabled: false, ok: true, durationOk: null, hashtagsOk: true, keywordsOk: true,
      captionOk: true, captionTemplate: "", missingHashtags: [], missingKeywords: [],
      notes: [], score: null, verdict: "pass", verdictLabel: "Geçti", manualChecks: [],
      aspectOk: true, mentionsOk: true, missingMentions: [], bannedOk: true, bannedFound: [],
      logoOk: true, ctaOk: true, musicOk: true, watermarkOk: true, placeholderOk: true,
    };
  }
  const hashtagsRule = Array.isArray(rules.hashtags) ? rules.hashtags : [];
  const keywordsRule = Array.isArray(rules.keywords) ? rules.keywords : [];
  const tags = normalizeTags(clip?.hashtags || []);
  const tagKeys = new Set(tags.map(keyOf));
  const missingHashtags = hashtagsRule.filter((t) => !tagKeys.has(keyOf(t)));
  const text = `${clip?.title || ""} ${clip?.description || ""}`.toLocaleLowerCase("tr-TR");
  const missingKeywords = keywordsRule.filter((k) => !text.includes(String(k).toLocaleLowerCase("tr-TR")));
  const dur = Number(clip?.duration ?? ((Number(clip?.end) || 0) - (Number(clip?.start) || 0))) || 0;
  const minD = rules.duration && Number(rules.duration.min) > 0 ? Number(rules.duration.min)
    : (Number(rules.minDuration) > 0 ? Number(rules.minDuration) : null);
  const maxD = rules.duration && Number(rules.duration.max) > 0 ? Number(rules.duration.max)
    : (Number(rules.maxDuration) > 0 ? Number(rules.maxDuration) : null);
  let durationOk = null;
  if (minD !== null || maxD !== null) {
    const loOk = minD === null || dur >= Math.max(2, minD - 2);
    const hiOk = maxD === null || dur <= maxD + 2;
    durationOk = loOk && hiOk;
  }
  const captionTemplate = clean(rules.captionTemplate || "");
  const captionOk = !captionTemplate || text.includes(captionTemplate.toLocaleLowerCase("tr-TR"));

  const targetAspect = clean(rules.aspect || "");
  let aspectOk = true;
  if (targetAspect) {
    const cw = Number(clip?.width) || 0;
    const ch = Number(clip?.height) || 0;
    const targetRatio = ratioValue(targetAspect);
    if (cw > 0 && ch > 0 && targetRatio > 0) {
      aspectOk = Math.abs((cw / ch) - targetRatio) / targetRatio <= 0.06;
    } else if (String(clip?.aspect || "").trim()) {
      aspectOk = String(clip.aspect).trim() === targetAspect;
    }
  }

  const mentionRule = Array.isArray(rules.mentionAccounts) ? rules.mentionAccounts : [];
  const missingMentions = mentionRule.filter((h) => {
    const handle = String(h || "").trim().replace(/^@+/, "");
    return !handle || !hasRulePhrase(text, `@${handle}`);
  });
  const mentionsOk = missingMentions.length === 0;

  const bannedRule = Array.isArray(rules.bannedWords) ? rules.bannedWords : [];
  const activeBanned = rules.noSwearing ? [...bannedRule, ...PROFANITY_WORDS] : [...bannedRule];
  const bannedFound = [...new Set(activeBanned
    .map((w) => clean(w).toLocaleLowerCase("tr-TR"))
    .filter((w) => w && hasRulePhrase(text, w)))];
  const bannedOk = bannedFound.length === 0;

  const logoOk = rules.requireLogo ? Boolean(clip?.watermark || clip?.logoApplied) : true;
  const musicOk = rules.requireMusic ? Boolean(clip?.music || clip?.musicApplied) : true;
  const watermarkOk = rules.requireWatermark ? Boolean(clip?.watermark || clip?.watermarkApplied) : true;
  const ctaOk = (!rules.requireCta && !rules.ctaText)
    ? true
    : Boolean((rules.ctaText && text.includes(clean(rules.ctaText).toLocaleLowerCase("tr-TR")))
      || (clip?.overlayCta && clip?.ctaApplied !== false));

  const autoNotes = [];
  if (missingHashtags.length) autoNotes.push(`Eksik hashtag: ${missingHashtags.join(" ")}`);
  if (missingKeywords.length) autoNotes.push(`Eksik kelime: ${missingKeywords.slice(0, 4).join(", ")}`);
  if (!captionOk) autoNotes.push(`Eksik caption kalıbı: ${captionTemplate}`);
  if (durationOk === false) {
    const rangeLabel = rules.duration
      ? `${rules.duration.min}-${rules.duration.max}`
      : `${minD !== null ? minD : ""}-${maxD !== null ? maxD : ""}`;
    autoNotes.push(`Süre ${Math.round(dur)} sn; kural ${rangeLabel} sn`);
  }
  if (!aspectOk) autoNotes.push(`En-boy oranı ${targetAspect} olmalı`);
  if (!mentionsOk) autoNotes.push(`Eksik hesap etiketi: ${missingMentions.map((h) => `@${String(h).replace(/^@+/, "")}`).join(" ")}`);
  if (!bannedOk) autoNotes.push(`Yasaklı kelime: ${bannedFound.slice(0, 5).join(", ")}`);
  if (!logoOk) autoNotes.push("Logo zorunlu");
  if (!musicOk) autoNotes.push("Müzik zorunlu");
  if (!watermarkOk) autoNotes.push("Filigran zorunlu");
  if (!ctaOk) autoNotes.push("CTA (harekete geçirici metin) eksik");
  if (!clip?.title || !clip?.description) autoNotes.push("Başlık/açıklama eksik");
  const placeholderTitle = hasShieldPlaceholder(clip?.title);
  const placeholderDesc = hasShieldPlaceholder(clip?.description);
  if (placeholderTitle) autoNotes.push("Başlıkta 'Bölüm 1' / teknik placeholder kalıntısı var");
  if (placeholderDesc) autoNotes.push("Açıklamada teknik placeholder kalıntısı var");
  const placeholderOk = !placeholderTitle && !placeholderDesc;

  const manualChecks = [];
  const pushManual = (raw) => {
    const s = clean(raw);
    if (s && !manualChecks.includes(s)) manualChecks.push(s);
  };
  for (const m of (Array.isArray(rules.manualChecks) ? rules.manualChecks : [])) pushManual(m);
  for (const f of (Array.isArray(rules.manualFlags) ? rules.manualFlags : [])) pushManual(MANUAL_FLAG_LABELS[f] || f);

  let verdict = "pass";
  let verdictLabel = "Geçti";
  if (autoNotes.length) {
    verdict = "fail";
    verdictLabel = "Kaldı";
  } else if (manualChecks.length) {
    verdict = "review";
    verdictLabel = "Elle kontrol";
  }

  const partScore = (list, missing, weight) => {
    const total = (Array.isArray(list) ? list : []).length;
    if (!total) return weight;
    return (weight * Math.max(0, total - missing.length)) / total;
  };
  let score = (clip?.title && clip?.description ? 10 : (clip?.title || clip?.description ? 5 : 0))
    + partScore(hashtagsRule, missingHashtags, 20)
    + partScore(keywordsRule, missingKeywords, 15)
    + (captionOk ? 25 : 0)
    + (durationOk === null || durationOk ? 15 : 0)
    + (aspectOk ? 5 : 0)
    + (mentionsOk ? 5 : 0)
    + (bannedOk ? 5 : 0);
  for (const flagOk of [logoOk, ctaOk, musicOk, watermarkOk]) if (flagOk === false) score -= 10;
  if (!placeholderOk) score -= 12;
  score = Math.max(0, Math.min(100, Math.round(score)));
  if (verdict === "review") score = Math.min(score, 85);

  return {
    enabled: true,
    ok: verdict === "pass",
    durationOk,
    hashtagsOk: missingHashtags.length === 0,
    keywordsOk: missingKeywords.length === 0,
    captionOk,
    captionTemplate,
    missingHashtags,
    missingKeywords,
    notes: [...autoNotes, ...manualChecks],
    score,
    verdict,
    verdictLabel,
    manualChecks,
    aspectOk,
    mentionsOk,
    missingMentions: missingMentions.map((h) => `@${String(h).replace(/^@+/, "")}`),
    bannedOk,
    bannedFound,
    logoOk,
    ctaOk,
    musicOk,
    watermarkOk,
    placeholderOk,
  };
}

/* Metin tabanlı kural ihlallerini (başlık/açıklama/hashtag/etiket/kalıp/etiket hesap/
   yasaklı kelime) videoyu yeniden render etmeden onarır. Klibi yerinde değiştirir. */
function fixClipMetadata(clip, rules) {
  if (!clip || !rules?.enabled) return clip;
  const template = clean(rules.captionTemplate || "");
  const mentions = (Array.isArray(rules.mentionAccounts) ? rules.mentionAccounts : [])
    .map((h) => `@${String(h || "").trim().replace(/^@+/, "")}`)
    .filter((h) => h.length > 1);

  const rawTitleHadPlaceholder = hasShieldPlaceholder(clip.title);
  let title = fitShieldText(stripShieldPlaceholder(scrubBannedText(clip.title || "", rules)), 90);
  if (!title || rawTitleHadPlaceholder) {
    title = fitShieldText(scrubBannedText(shieldFallbackTitle(clip, rules), rules), 90) || "Kesit · Öne çıkan an";
  }

  const ctaPart = clean(rules.ctaText || "");
  let base = stripShieldPlaceholder(scrubBannedText(clip.description || "", rules));
  if (!base && rules) {
    const phrase = shieldMomentPhrase(clip);
    if (phrase) base = fitShieldText(phrase, 180);
  }
  if (template) {
    const idx = base.toLocaleLowerCase("tr-TR").indexOf(template.toLocaleLowerCase("tr-TR"));
    if (idx >= 0) {
      base = `${base.slice(0, idx)} ${base.slice(idx + template.length)}`
        .replace(/\s{2,}/g, " ")
        .replace(/^\s*—\s*/, "")
        .trim();
    }
  }
  const lowTitle = title.toLocaleLowerCase("tr-TR");
  const lowBase = base.toLocaleLowerCase("tr-TR");
  const needMentions = mentions.filter((h) => !lowTitle.includes(h.toLocaleLowerCase("tr-TR")) && !lowBase.includes(h.toLocaleLowerCase("tr-TR")));
  const needCta = ctaPart && !lowTitle.includes(ctaPart.toLocaleLowerCase("tr-TR")) && !lowBase.includes(ctaPart.toLocaleLowerCase("tr-TR")) ? ctaPart : "";
  const prefixLen = (template ? template.length + 3 : 0) + needMentions.join(" ").length + (needCta ? needCta.length + 3 : 0);
  const budget = Math.max(60, Math.min(480, 600 - prefixLen - 80));
  base = fitShieldText(base, budget);

  const parts = [];
  if (template) parts.push(template);
  if (base) parts.push(base);
  for (const h of needMentions) parts.push(h);
  if (needCta) parts.push(needCta);
  let description = parts.join(" · ").replace(/\s{2,}/g, " ").trim();

  const combinedLow = `${title} ${description}`.toLocaleLowerCase("tr-TR");
  const missingKw = (Array.isArray(rules.keywords) ? rules.keywords : [])
    .filter((k) => !combinedLow.includes(String(k).toLocaleLowerCase("tr-TR")));
  if (missingKw.length) {
    description = [description, missingKw.slice(0, 8).join(" · ")].filter(Boolean).join(" · ").trim();
  }

  const requiredTags = Array.isArray(rules.hashtags) ? rules.hashtags : [];
  const tagSet = new Set();
  for (const t of [...(Array.isArray(clip.tags) ? clip.tags : []), ...(Array.isArray(rules.keywords) ? rules.keywords : [])]) {
    const v = clean(t).replace(/^#+/, "").toLocaleLowerCase("tr-TR");
    if (v && !tagSet.has(v) && tagSet.size < 12) tagSet.add(v);
  }

  clip.title = title;
  clip.description = description || template || fitShieldText(scrubBannedText(buildDescFallbackText(clip, rules), rules), 400);
  clip.hashtags = normalizeTags([...requiredTags, ...(Array.isArray(clip.hashtags) ? clip.hashtags : [])], Math.max(12, requiredTags.length));
  clip.tags = [...tagSet];
  clip.campaignRuleCheck = checkClipRules(clip, rules);
  return clip;
}

function buildDescFallbackText(clip, rules) {
  const brand = clean(rules?.brand || rules?.title || "Kampanya");
  return `${brand} için öne çıkan an.`;
}

/* Kural ihlalini düzeltmek için metin + süre + bindirme planı üretir (saf fonksiyon). */
function planShieldFix(clip, rules, settings = {}) {
  const opts = settings || {};
  const input = clip || {};
  const safeRules = rules && rules.enabled ? rules : { ...(rules || {}), enabled: true };
  const fixed = fixClipMetadata({
    ...input,
    hashtags: Array.isArray(input.hashtags) ? [...input.hashtags] : [],
    tags: Array.isArray(input.tags) ? [...input.tags] : [],
  }, safeRules);
  const metadata = {
    title: fixed.title,
    description: fixed.description,
    hashtags: fixed.hashtags,
    tags: fixed.tags,
  };
  const before = checkClipRules(input, safeRules);
  const notes = [];
  const start = Number(input.start) || 0;
  const rawEnd = Number(input.end);
  const dur = Number(input.duration) > 0 ? Number(input.duration) : (Number.isFinite(rawEnd) ? Math.max(0, rawEnd - start) : 0);
  const end = start + dur;
  const sourceDur = Number(opts.sourceDuration) > 0 ? Number(opts.sourceDuration) : Infinity;
  const minD = safeRules.duration && Number(safeRules.duration.min) > 0 ? Number(safeRules.duration.min)
    : (Number(safeRules.minDuration) > 0 ? Number(safeRules.minDuration) : null);
  const maxD = safeRules.duration && Number(safeRules.duration.max) > 0 ? Number(safeRules.duration.max)
    : (Number(safeRules.maxDuration) > 0 ? Number(safeRules.maxDuration) : null);

  let durationEdit = null;
  if (before.durationOk === false) {
    if (maxD !== null && dur > maxD + 2) {
      const targetLen = Math.max(minD !== null ? minD + 0.5 : 5, maxD - 0.5);
      let s = start;
      if (s + targetLen > sourceDur) s = Math.max(0, sourceDur - targetLen);
      durationEdit = { start: Number(s.toFixed(2)), end: Number((s + targetLen).toFixed(2)) };
      notes.push(`Süre ${dur.toFixed(1)} sn; ${durationEdit.start}-${durationEdit.end} sn aralığına kırpılacak.`);
    } else if (minD !== null && dur < minD - 2) {
      const targetLen = minD + 0.5;
      let e = Math.min(sourceDur, end, start + targetLen);
      if (e - start < targetLen - 0.05) e = Math.min(sourceDur, start + targetLen);
      let s = start;
      if (e - s < targetLen - 0.05) s = Math.max(0, e - targetLen);
      durationEdit = { start: Number(s.toFixed(2)), end: Number(e.toFixed(2)) };
      notes.push(`Süre kurala ulaşması için ${durationEdit.start}-${durationEdit.end} sn aralığına genişletilecek.`);
    }
  }

  const edit = {};
  const ctaNeeded = Boolean(safeRules.requireCta || safeRules.ctaText);
  const ctaValue = clean(safeRules.ctaText || "") || "Detaylar için profili ziyaret et";
  if (ctaNeeded && opts.shieldOverlayCta !== false && (!input.overlayCta || input.ctaApplied === false)) {
    edit.overlayCta = ctaValue;
    edit.ctaApplied = true;
    notes.push("CTA metni videoya bindirilecek.");
  }
  if (safeRules.requireLogo && !(input.watermark || input.logoApplied)) {
    if (opts.logoFile) {
      edit.logoFile = opts.logoFile;
      edit.logoApplied = true;
      notes.push("Logo bindirilecek.");
    } else {
      notes.push("Logo zorunlu ancak logo dosyası seçili değil; Ayarlar'dan logo dosyası seçin.");
    }
  }
  if (safeRules.requireMusic && !(input.music || input.musicApplied)) {
    if (opts.musicFile) {
      edit.musicFile = opts.musicFile;
      edit.musicApplied = true;
      notes.push("Arka plan müziği eklenecek.");
    } else {
      notes.push("Müzik zorunlu ancak müzik dosyası seçili değil; Ayarlar'dan müzik dosyası seçin.");
    }
  }
  if (safeRules.requireWatermark && !(input.watermark || input.watermarkApplied) && !edit.logoFile) {
    if (opts.logoFile) {
      edit.logoFile = opts.logoFile;
      edit.watermarkApplied = true;
    } else {
      notes.push("Filigran zorunlu; filigran görseli seçili olmadığı için videoyu elle kontrol edin.");
    }
  }
  if (before.aspectOk === false && safeRules.aspect) {
    edit.aspect = safeRules.aspect;
    notes.push(`En-boy oranı ${safeRules.aspect} olarak yeniden çerçevelenecek.`);
  }

  if (before.captionOk === false || !before.hashtagsOk || !before.keywordsOk
    || !before.mentionsOk || !before.bannedOk || !input.title || !input.description) {
    notes.unshift("Başlık, açıklama, hashtag ve etiketler kurallara göre onarılacak.");
  }

  const renderNeeded = Boolean(durationEdit || Object.keys(edit).length > 0);
  if (renderNeeded) {
    edit.safeZone = opts.safeZone !== false;
    edit.safeZoneShiftCaptions = opts.safeZoneShiftCaptions !== false;
  }

  const simAspect = edit.aspect || input.aspect || "";
  const simRatio = ratioValue(simAspect);
  const simClip = {
    ...input,
    ...metadata,
    start: durationEdit ? durationEdit.start : input.start,
    end: durationEdit ? durationEdit.end : input.end,
    duration: durationEdit ? Number((durationEdit.end - durationEdit.start).toFixed(2)) : dur,
    overlayCta: edit.overlayCta !== undefined ? edit.overlayCta : input.overlayCta,
    ctaApplied: edit.ctaApplied !== undefined ? edit.ctaApplied : input.ctaApplied,
    logoApplied: Boolean(edit.logoApplied || input.logoApplied || edit.logoFile),
    watermark: Boolean(input.watermark || edit.logoFile),
    watermarkApplied: Boolean(input.watermarkApplied || edit.watermarkApplied || edit.logoFile),
    music: Boolean(input.music || edit.musicFile),
    musicApplied: Boolean(input.musicApplied || edit.musicFile),
    aspect: simAspect,
    width: edit.aspect && simRatio ? Math.round(1000 * simRatio) : input.width,
    height: edit.aspect && simRatio ? 1000 : input.height,
  };
  const projected = checkClipRules(simClip, safeRules);
  if (projected.manualChecks.length) {
    for (const m of projected.manualChecks) notes.push(`Elle kontrol: ${m}`);
  }

  return {
    metadata,
    durationEdit,
    edit,
    renderNeeded,
    notes,
    before,
    projected,
  };
}
/* --- SHIELD_SHARED_END --- */

/* Konuşma olup olmamasından bağımsız olarak klip metadata'sını seçili kampanyanın
   konusuna ve klibin kendi anına göre kesinleştirir. */
function applyCampaignRules(clip, rules) {
  if (!rules?.enabled) return clip;
  clip.title = buildTitle(clip, rules);
  clip.description = buildDescription(clip, rules);
  clip.hashtags = buildHashtags(clip, rules);
  clip.tags = buildTags(clip, rules);
  clip.title = fitShieldText(scrubBannedText(clip.title, rules), 90) || clip.title;
  clip.description = scrubBannedText(clip.description, rules);
  const lowerAll = () => `${clip.title} ${clip.description}`.toLocaleLowerCase("tr-TR");
  const addMentions = (Array.isArray(rules.mentionAccounts) ? rules.mentionAccounts : [])
    .map((h) => `@${String(h || "").trim().replace(/^@+/, "")}`)
    .filter((h) => h.length > 1 && !hasRulePhrase(lowerAll(), h));
  if (addMentions.length) clip.description = `${clip.description} ${addMentions.join(" ")}`.trim();
  const ctaText = clean(rules.ctaText || "");
  if (ctaText && !lowerAll().includes(ctaText.toLocaleLowerCase("tr-TR"))) {
    clip.description = `${clip.description} ${ctaText}`.trim();
  }
  if (rules.captionTemplate && !clip.description.toLocaleLowerCase("tr-TR").includes(clean(rules.captionTemplate).toLocaleLowerCase("tr-TR"))) {
    clip.description = `${clean(rules.captionTemplate)} ${clip.description}`.trim();
  }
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
  fixClipMetadata,
  planShieldFix,
  scrubBannedText,
  PROFANITY_WORDS,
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
