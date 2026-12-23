/* Seçilen kampanyayı Kesit'in yerel "Kampanya modu" ayarlarına çevirir.
   electron/lib/campaigns.js içindeki settingsPatch ile aynı kuralları uygular. */

const STOPWORDS = new Set([
  "clipping", "campaign", "clip", "clips", "video", "videos", "viral", "payout", "cpm",
  "reward", "rewards", "content", "brand", "official", "live", "shorts", "short",
  "tiktok", "instagram", "youtube", "reels", "the", "and", "for", "with", "from",
  "your", "our", "new", "best", "top", "pool", "event", "series", "edition",
  "klipler", "kampanya", "için", "ve", "ile", "bir",
]);

function parseHashtags(text) {
  const out = [];
  for (const m of String(text || "").matchAll(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)) {
    const tag = `#${m[1]}`;
    if (!out.includes(tag)) out.push(tag);
  }
  return out.slice(0, 8);
}

function parseDuration(text) {
  const m = /(\d{1,3})\s*(?:-|–|to|ile)\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds)/i.exec(String(text || ""));
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  return lo >= 5 && hi <= 300 && hi > lo ? { min: lo, max: hi } : null;
}

export function campaignPatch(campaign, detail) {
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
  const hashtags = [
    ...parseHashtags(description),
    brand ? `#${brand.replace(/[^\p{L}\p{N}]/gu, "")}` : "",
  ].filter(Boolean).slice(0, 6);

  const patch = {
    campaignEnabled: true,
    campaignBrief: safeBrief,
    campaignKeywords: keywords.join(", "),
    campaignHashtags: hashtags.join(", "),
  };
  if (parseDuration(description)) patch.clipLength = 0;
  return patch;
}
