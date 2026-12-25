/* Seçilen kampanyayı Kesit'in yerel "Kampanya modu" ayarlarına çevirir.
   electron/lib/campaigns.js ve electron/lib/campaign-rules.js ile aynı kuralları uygular. */

const STOPWORDS = new Set([
  "clipping", "campaign", "clip", "clips", "video", "videos", "viral", "payout", "cpm",
  "reward", "rewards", "content", "brand", "official", "live", "shorts", "short",
  "tiktok", "instagram", "youtube", "reels", "the", "and", "for", "with", "from",
  "your", "our", "new", "best", "top", "pool", "event", "series", "edition", "views",
  "klipler", "kampanya", "için", "ve", "ile", "bir", "caption", "include", "mention",
  "must", "required", "put", "use", "hashtag", "hashtags", "title", "tag", "tags",
  "submit", "post", "etiket", "açıklama", "zorunlu", "başlık", "paylaş", "seconds",
  "second", "sec", "sn", "minute", "minutes", "dakika", "approved",
]);

function parseHashtags(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || "").matchAll(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)) {
    const tag = `#${m[1]}`;
    const key = tag.toLocaleLowerCase("tr-TR");
    if (!seen.has(key)) { seen.add(key); out.push(tag); }
  }
  return out.slice(0, 12);
}

function parseDuration(text) {
  const m = /(\d{1,3})\s*(?:-|–|to|ile)\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds)?\b/i.exec(String(text || ""));
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  return lo >= 5 && hi <= 300 && hi > lo ? { min: lo, max: hi } : null;
}

function parseBriefKeywords(description, brand) {
  const out = [];
  const add = (word) => {
    const w = String(word || "").trim().toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]/gu, "");
    if (w.length >= 3 && !/\d/.test(w) && !STOPWORDS.has(w) && !out.includes(w)) out.push(w);
  };
  const scrub = (s) => s
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g, " ")
    .replace(/\$\s*[\d.,\s]+/g, " ")
    .replace(/\b\d{1,3}\s*[-–]\s*\d{1,3}\s*(?:sn|saniye|sec|second|seconds)?\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:sn|saniye|sec|second|seconds|k|m|%)\b/gi, " ");
  for (const line of String(description || "").split(/[\n.!?]+/)) {
    if (!/caption|include|mention|must|required|put|use|hashtag|title|tag|etiket|açıklama|zorunlu|başlık/i.test(line)) continue;
    for (const q of line.matchAll(/"([^"]{2,48})"/g)) q[1].split(/[\s,+&/]+/).forEach(add);
    if (/caption\s*:|include|mention|must|required|put|use|zorunlu/i.test(line)) {
      scrub(line).split(/[\s,+&/:;()]+/).forEach(add);
    }
  }
  String(brand || "").split(/[^\p{L}\p{N}]+/u).forEach(add);
  return out.slice(0, 10);
}

export function campaignDestination(campaign, detail) {
  const c = campaign || {};
  const d = detail || {};
  const isAd = c.sourceType === "ad-link" || c.sourceProvider === "whop" || c.sourceProvider === "web" || c.sourceProvider === "metin";
  const brand = c.brand || c.organizationName || d.brand || d.organizationName || (isAd ? "Reklam veren" : "Content Rewards");
  const handle = c.organization || d.organization || "";
  const publisherUrl = c.organizationUrl || d.organizationUrl
    || (isAd ? (c.url || "") : (handle ? `https://contentrewards.com/c/${encodeURIComponent(handle)}` : ""));
  return {
    campaignUrl: c.url || c.submitUrl || (!isAd && c.id ? `https://contentrewards.com/c/campaigns/${c.id}` : ""),
    isAd,
    sourceProvider: c.sourceProvider || "contentrewards",
    publisherName: c.organizationName || d.organizationName || brand,
    publisherHandle: handle,
    publisherUrl,
    platforms: (d.platforms || []).length ? d.platforms : (c.platforms || []),
    brand,
    bannerUrl: d.bannerUrl || c.bannerUrl || c.thumbnail || "",
    avatarUrl: d.avatarUrl || c.avatarUrl || c.avatar || "",
    rateLabel: c.rateLabel || "",
  };
}

export function campaignPatch(campaign, detail) {
  const description = String(detail?.description || campaign?.description || "");
  const safeBrief = description
    .replace(/\$\s*\d[\d.,\s]*(?:-|–|to)\s*\$?\s*\d[\d.,\s]*(?:\/\s*1\s*k)?/gi, "")
    .replace(/\$\s*\d+(?:[.,]\d+)?\s*(?:\/|per)\s*1,?000\s*(?:verified\s*)?views?/gi, "")
    .replace(/\$\$?\s*\d+(?:[.,]\d+)?\s*\/\s*1\s*k\b/gi, "")
    .replace(/\b\d+[-–]\d+\s*(?:\/|\s*per\s*)?1\s*k\b/gi, "")
    .slice(0, 2200);
  const brand = String(campaign?.brand || campaign?.organizationName || "").trim();
  const tokens = `${campaign?.title || ""} ${brand}`
    .replace(/[^\p{L}\p{N}\s#]/gu, " ")
    .split(/\s+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 4 && !STOPWORDS.has(s));
  const keywords = [...new Set([
    ...parseBriefKeywords(description, brand),
    ...tokens,
  ])].slice(0, 10);
  const hashtags = [...new Set([
    ...parseHashtags(description),
    ...parseHashtags(campaign?.description || ""),
    brand ? `#${brand.replace(/[^\p{L}\p{N}]/gu, "")}` : "",
  ].filter(Boolean))].slice(0, 12);

  const patch = {
    campaignEnabled: true,
    campaignBrief: safeBrief,
    campaignKeywords: keywords.join(", "),
    campaignHashtags: hashtags.join(", "),
    campaignBrand: brand,
  };
  if (parseDuration(description)) patch.clipLength = 0;
  return patch;
}

export function campaignRulesFrom(campaign, detail) {
  const brief = String(detail?.description || campaign?.description || "");
  const brand = String(campaign?.organizationName || campaign?.brand || detail?.brand || "").trim();
  const seenTags = new Set();
  const hashtags = [...parseHashtags(brief), ...parseHashtags(campaign?.description || "")]
    .filter((t) => {
      const key = t.toLocaleLowerCase("tr-TR");
      if (seenTags.has(key)) return false;
      seenTags.add(key);
      return true;
    });
  const captionLine = brief.split(/[\n.!?]+/).map((s) => s.trim())
    .find((s) => /caption\s*:/i.test(s) || /zorunlu|hashtag|include|mention/i.test(s));
  const captionHint = captionLine
    ? captionLine.replace(/https?:\/\/\S+/gi, " ").replace(/[“”"']/g, "").replace(/\s{2,}/g, " ").slice(0, 180).trim()
    : "";
  return {
    brief,
    brand,
    hashtags: hashtags.slice(0, 12),
    keywords: parseBriefKeywords(brief, brand),
    duration: parseDuration(brief) || campaign?.duration || null,
    captionHint,
  };
}

/* electron/lib/campaign-rules.js checkClipRules ile aynı yerel kontrol (editörde canlı kullanılır). */
export function checkClipRules(clip, rules) {
  if (!rules?.enabled) return { enabled: false, ok: true, notes: [], missingHashtags: [], missingKeywords: [] };
  const keyOf = (v) => String(v || "").trim().toLocaleLowerCase("tr-TR").replace(/^#+/, "");
  const tags = (Array.isArray(clip?.hashtags) ? clip.hashtags : String(clip?.hashtags || "").split(/[\s,;]+/))
    .map((t) => "#" + String(t || "").trim().replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter((t) => t.length > 1);
  const tagKeys = new Set(tags.map(keyOf));
  const missingHashtags = (rules.hashtags || []).filter((t) => !tagKeys.has(keyOf(t)));
  const text = `${clip?.title || ""} ${clip?.description || ""}`.toLocaleLowerCase("tr-TR");
  const missingKeywords = (rules.keywords || []).filter((k) => !text.includes(String(k).toLocaleLowerCase("tr-TR")));
  const dur = Number(clip?.duration ?? ((Number(clip?.end) || 0) - (Number(clip?.start) || 0)));
  let durationOk = null;
  if (rules.duration) durationOk = dur >= Math.max(5, rules.duration.min - 2) && dur <= rules.duration.max + 2;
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

export function campaignInfoFrom(campaign, detail) {
  const dest = campaignDestination(campaign, detail);
  return {
    id: campaign?.id || "",
    title: campaign?.title || "",
    brand: dest.brand,
    organization: dest.publisherHandle,
    organizationName: dest.publisherName,
    organizationUrl: dest.publisherUrl,
    publisherName: dest.publisherName,
    publisherUrl: dest.publisherUrl,
    url: dest.campaignUrl,
    bannerUrl: dest.bannerUrl,
    avatarUrl: dest.avatarUrl,
    rateLabel: dest.rateLabel,
    platforms: dest.platforms,
    description: String(detail?.description || campaign?.description || "").slice(0, 2600),
    sourceProvider: dest.sourceProvider,
    sourceType: campaign?.sourceType || (dest.isAd ? "ad-link" : "discover"),
    duration: campaign?.duration || null,
  };
}
