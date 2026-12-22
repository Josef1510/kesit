"use strict";

/**
 * Kesit — yerel klip seçim motoru.
 *
 * Akış:
 *  1. Whisper kelimelerinden gerçek cümleler kurulur (noktalama + duraklama).
 *  2. Cümle sınırlarına oturmuş, hedef süreye yakın adaylar üretilir.
 *  3. Her aday 9 ajanla puanlanır; özellikler adaylar arasında normalize edilir,
 *     böylece "en iyi" adaylar 9-10, zayıflar 1-3 alır.
 *  4. Seçimde çakışma, konu benzerliği ve zaman yakınlığı elenir; klipler
 *     videoya yayılır. Her klip başlık, açıklama ve hashtag ile birlikte döner.
 *
 * Harici API yok, sınır yok.
 */

const AGENTS = [
  { id: "hook", name: "Hook", weight: 1.35 },
  { id: "tempo", name: "Tempo", weight: 0.8 },
  { id: "value", name: "Değer", weight: 1.1 },
  { id: "curiosity", name: "Merak", weight: 1.15 },
  { id: "emotion", name: "Duygu", weight: 1.0 },
  { id: "story", name: "Hikaye", weight: 1.15 },
  { id: "retention", name: "Tutma", weight: 1.15 },
  { id: "structure", name: "Yapı", weight: 1.05 },
  { id: "clarity", name: "Netlik", weight: 1.0 },
];

/* Ajan gerekçeleri — sonuç kartlarında ve oynatıcıda gösterilir. */
const AGENT_REASONS = {
  hook: "Güçlü açılış",
  tempo: "Akıcı tempo",
  value: "Bilgi dolu",
  curiosity: "Merak uyandırıyor",
  emotion: "Duygusal vurgu",
  story: "Tam bir hikâye",
  retention: "Sonuna kadar tutuyor",
  structure: "Baştan sona tamam",
  clarity: "Net ve temiz konuşma",
};

const KEYWORDS_TR = [
  "sır", "hata", "yanlış", "asla", "kimse", "herkes", "para", "kazan", "öğren",
  "taktik", "strateji", "formül", "sonuç", "problem", "çözüm", "neden", "nasıl",
  "niye", "nedir", "inanılmaz", "şok", "gerçek", "önemli", "ilk", "en iyi",
  "bedava", "ücretsiz", "hızlı", "kolay", "zor", "değiştir", "bırak", "başla",
  "sakın", "dikkat", "fark", "gizli", "sıfır", "milyon", "bin", "yıl", "gün",
  "hayat", "iş", "kariyer", "sağlık", "zaman", "alışkanlık", "ders", "hikaye",
  "başarı", "başarısız", "deneyim", "ipucu", "gerçekten", "kesinlikle", "ölüm",
  "kazanç", "yatırım", "satış", "müşteri", "büyüme", "kriz", "savaş", "barış",
];

const KEYWORDS_EN = [
  "secret", "mistake", "never", "everyone", "money", "learn", "how", "why",
  "best", "worst", "truth", "important", "fast", "easy", "free", "change",
  "stop", "start", "warning", "hidden", "million", "billion", "first", "story",
  "life", "success", "failure", "experience", "advice", "actually", "literally",
  "invest", "growth", "market", "customer", "crisis", "war", "peace", "health",
  "you", "your", "imagine", "nobody", "everybody", "problem", "solution",
];

const HOOK_STARTS = [
  "ama", "şimdi", "bak", "işte", "peki", "aslında", "mesela", "bir de", "yani",
  "şunu", "bunu", "düşün", "hayal et", "dur", "bekle", "look", "listen", "here",
  "but", "now", "imagine", "the truth", "here's", "what if", "did you know",
];

const CTA_BAD = /(\[müzik\]|\[alkış\]|\[music\]|\[applause\]|abone ol|beğen|kanala|reklam|sponsor|subscribe|like and|smash that)/i;
const QUESTION_RE = /\b(neden|nasıl|niye|nedir|ne zaman|kim|why|how|what|when|who|which)\b/i;
const EMOTION_RE = /(inanılmaz|şok|korkunç|harika|muhteşem|berbat|komik|üzücü|sevindim|nefret|bayıldım|felaket|muazzam|çılgın|şaşırtıcı|imkansız|insane|unbelievable|awesome|horrible|terrifying|funny|sad|obsessed|amazing|crazy|terrible|shocking|love|hate|afraid|scared|angry|excited)/i;
const STORY_RE = /(hikaye|başladı|başladım|sonunda|bir gün|geçen yıl|geçen sene|hatırlıyorum|ilk kez|o zaman|bir anda|yıllar önce|story|started|finally|remember|one day|last year|years ago|the first time|suddenly|back then|grew up)/i;
const RETENTION_RE = /(sonuna kadar|izle|bekle|sır|sonuç|işte bu yüzden|bu yüzden|çünkü|fakat|ama|watch|until the end|stay|secret|because|the truth|that's why|here's|which means|turns out)/i;
const PAYOFF_RE = /(sonuç|sonunda|işte bu yüzden|bu yüzden|demek ki|yani|aslında|çözüm|kazandım|başardım|öğrendim|so that's|that's why|here's the|the point is|in the end|turns out|bottom line)/i;
const INTENSIFIER_RE = /(çok|aşırı|gerçekten|kesinlikle|asla|hiç|inanılmaz|absolutely|literally|insanely|extremely|totally|never|always|completely)/i;
const CURIOSITY_RE = /(neden|nasıl|niye|acaba|merak|sır|gizli|kimse|farkında|why|how|secret|hidden|nobody|wonder|guess|surprise|reason)/i;
const FILLER_RE = /^(um+|uh+|hmm+|erm+|hm+|ee+|eeh+|şey+|yani|işte|like|you know|i mean|sort of|kind of|basically|literally)$/i;
const CONNECTOR_RE = /^(and|but|so|well|okay|ok|yeah|right|now|then|also|because|which|that|it|they|he|she|we|you know|i mean|like|um|uh|hmm|ama|fakat|ve|yani|işte|peki|şimdi|sonra|çünkü|ki|hani|bak|şey|bir de|eee|ıı+)\b/i;
/* Başlıktan atılabilen bağlaç/ünlemler: özne zamirleri ("It", "That's") korunur */
const TITLE_LEAD_STRIP = /^(and|but|so|well|okay|ok|yeah|right|now|then|also|because|like|um|uh|hmm|ama|fakat|ve|yani|işte|peki|şimdi|sonra|çünkü|ki|hani|bak|şey|bir de|eee|ıı+)\b/i;
const TRAILING_BAD = /(\s+(and|or|but|with|of|to|in|on|for|from|that|which|who|because|if|as|at|by|the|a|an|is|are|was|were|be|been|very|he|she|they|them|him|her|his|their|we|us|you|i|this|these|those|its|ve|ile|için|ki|de|da|ama|fakat|veya|gibi|bir|çok))+$/i;
const LEAD_INTERJECTION = /^(look|listen|hey|well|okay|ok|alright|right|now|so|then|yeah|oh|ah|um+|uh+|hmm+|you know|i mean|bak|işte|peki|hani|yani|şey|eee|ıı+)\b[\s,;:!–—-]*/i;
const TRAILING_FILLER = /(\s+(and of course|and so on|and everything|you know|i mean|or something|or whatever|right|okay|ok|yeah|yani|işte|falan|filan|falan filan))+$/i;
const LEAD_FILLER = /^(bu videoda|bu video|bu bölümde|bu derste|bu seride|bugün|bugünkü videoda|arkadaşlar|millet|in this video|in today'?s video|today i(?:'m| am)?(?: going to| gonna)?|hey guys|what'?s up guys|so today|all right)\b[\s,:!–—-]*/i;

const STOP = new Set([
  "ve", "ama", "fakat", "için", "ile", "bir", "bu", "şu", "o", "da", "de", "ki", "mi", "mı", "mu", "mü",
  "ben", "sen", "biz", "siz", "onu", "bunu", "şunu", "çok", "daha", "en", "gibi", "var", "yok", "olan",
  "olarak", "değil", "ise", "ya", "veya", "çünkü", "sonra", "önce", "artık", "her", "şey", "bile",
  "kadar", "göre", "buna", "şuna", "böyle", "şöyle", "diyelim", "yani", "işte",
  "the", "a", "an", "and", "or", "but", "to", "of", "in", "it", "is", "you", "i", "we", "that", "this",
  "for", "on", "with", "was", "are", "be", "have", "has", "had", "so", "just", "like", "about", "because",
  "when", "they", "them", "their", "there", "then", "than", "what", "which", "who", "how", "why", "from",
  "will", "would", "could", "should", "been", "being", "very", "really", "also", "into", "over", "under",
  "again", "more", "most", "some", "such", "only", "own", "same", "too", "can", "may", "might", "must",
  "not", "yes", "heres", "here's", "thats", "that's", "dont", "don't", "your", "our", "its", "it's",
  "he", "she", "his", "her", "him", "they're", "we're", "i'm", "you're", "did", "do", "does", "doing",
  "get", "got", "go", "going", "went", "know", "think", "want", "need", "make", "made", "say", "said",
  "one", "two", "now", "today", "morning", "going", "people", "person", "thing", "things",
  "saying", "talking", "gonna", "wanna", "gotta", "stuff", "kind", "sort", "lot", "bit",
]);

const DISCOURSE = new Set([
  "mesela", "peki", "şimdi", "işte", "yani", "aslında", "özellikle", "kesinlikle", "gerçekten",
  "tabii", "elbette", "belki", "hatta", "sadece", "artık", "sonra", "ancak", "fakat", "ayrıca", "son",
  "basically", "literally", "actually", "maybe", "probably", "really", "honestly", "anyway",
  "however", "therefore", "because", "something", "anything", "everything", "nothing",
]);

/* Türkçe çekim ekleri: hashtag'e uygun olmayan gövde kalıpları */
const BAD_ENDING = /(eceğim|acağım|eceğiz|acağız|ecek|acak|dığım|diğim|duğum|düğüm|tığım|tiğim|ıyor|iyor|uyor|üyor|yoruz|yorsun|ırız|iriz|uruz|ürüz|arız|eriz|mış|miş|muş|müş|meye|maya|lama|leme|nın|nin|nun|nün|ndan|nden|dan|den|tan|ten|yla|yle|lar|ler|ını|ini|unu|ünü|dır|dir|dur|dür|da|de|ta|te|ki|im|ım|um|üm)$/;

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function normalize(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function countHits(text, list) {
  let hits = 0;
  for (const keyword of list) {
    if (text.includes(keyword)) hits += 1;
  }
  return hits;
}

/* /i bayraklı desenlerde gerçek eşleşme sayısını verir (capture grubu saymaz). */
function countMatches(text, pattern) {
  const matches = String(text || "").match(new RegExp(pattern.source, "gi"));
  return matches ? matches.length : 0;
}

function tokens(text) {
  return normalize(text)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function contentTokens(text) {
  return tokens(text).filter((word) => (
    word.length >= 4
    && !STOP.has(word)
    && !DISCOURSE.has(word)
    && !FILLER_RE.test(word)
  ));
}

function isProperNoun(rawWord) {
  const clean = String(rawWord || "").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  return clean.length >= 3 && /^[A-ZÇĞİÖŞÜ][\p{L}\-']+$/u.test(clean);
}

/**
 * Gerçek özel adları seçer: yalnızca cümle ortasında büyük harfle yazılan
 * kelimeleri ad sayar; cümle başındaki sıradan büyük harfleri (Peki, Mesela,
 * Son…) ve başka yerde küçük harfle geçen kelimeleri eler.
 */
function properNouns(text) {
  const rawWords = String(text || "").split(/\s+/).filter(Boolean);
  const proper = [];
  for (let i = 0; i < rawWords.length; i += 1) {
    const word = rawWords[i];
    const clean = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (!isProperNoun(clean)) continue;
    const key = normalize(clean);
    if (key.length < 3 || key.length > 22) continue;
    if (STOP.has(key) || DISCOURSE.has(key) || FILLER_RE.test(key)) continue;
    /* cümle başındaki büyük harf ad değildir */
    const prev = rawWords[i - 1] || "";
    const sentenceStart = i === 0 || /[.!?…]["'”’)\]]*$/.test(prev);
    if (sentenceStart) continue;
    proper.push(clean);
  }
  return [...new Set(proper)];
}

function fixSpacing(text) {
  return String(text || "")
    .replace(/\s+([,.;:!?…%])/g, "$1")
    .replace(/([,.;:!?…])(?=[^\s\d])/g, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractKeywords(text, limit = 5) {
  const clean = normalize(text).replace(/[^\p{L}\p{N}\s]/gu, " ");
  const words = clean
    .split(/\s+/)
    .filter((w) => w.length >= 5 && !STOP.has(w) && !DISCOURSE.has(w) && !BAD_ENDING.test(w) && !/^\d+$/.test(w));
  const freq = new Map();
  words.forEach((w, idx) => {
    const prev = freq.get(w) || { count: 0, first: idx };
    freq.set(w, { count: prev.count + 1, first: Math.min(prev.first, idx) });
  });
  const total = Math.max(1, words.length);
  const ranked = [...freq.entries()]
    .map(([w, info]) => {
      let score = info.count * 0.9;
      if (KEYWORDS_TR.includes(w) || KEYWORDS_EN.includes(w)) score += 2.2;
      if (w.length >= 7) score += 0.7;
      score += Math.max(0, 1 - info.first / total) * 1.4;
      return { w, score };
    })
    .sort((a, b) => b.score - a.score || b.w.length - a.w.length)
    .map((item) => item.w);

  if (ranked.length) return ranked.slice(0, limit);

  const fallback = clean
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w) && !DISCOURSE.has(w));
  return [...new Set(fallback)].slice(0, limit);
}

function sentenceCase(text, language) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lang = String(language || "").toLowerCase();
  const turkish = lang.startsWith("tr")
    || (!lang || lang.startsWith("auto") ? /[ığşçöüİĞŞÇÖÜ]/.test(clean) : false);
  const first = clean.charAt(0);
  const upper = turkish ? first.toLocaleUpperCase("tr-TR") : first.toUpperCase();
  return upper + clean.slice(1);
}

/* --------------------------------------------------------------- cümleler */

function pushSentence(target, words) {
  if (!words.length) return;
  const text = fixSpacing(words.map((w) => w.word || w.text || "").join(" "));
  const start = words[0].start;
  const end = words[words.length - 1].end;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
  const probs = words.map((w) => Number(w.probability)).filter((p) => Number.isFinite(p) && p > 0);
  target.push({
    start,
    end,
    text,
    words,
    wordCount: words.length,
    avgProb: probs.length ? probs.reduce((sum, p) => sum + p, 0) / probs.length : 0.8,
  });
}

function mergeTiny(sentences) {
  const out = [];
  for (const sentence of sentences) {
    const prev = out[out.length - 1];
    const tiny = sentence.wordCount <= 2 && sentence.end - sentence.start < 1.2;
    const shortPrev = prev && prev.wordCount <= 3;
    if (prev && (tiny || shortPrev) && sentence.start - prev.end < 1.6) {
      prev.end = Math.max(prev.end, sentence.end);
      prev.text = fixSpacing(`${prev.text} ${sentence.text}`);
      prev.wordCount += sentence.wordCount;
      prev.words = prev.words.concat(sentence.words);
      prev.avgProb = (prev.avgProb + sentence.avgProb) / 2;
      continue;
    }
    out.push({ ...sentence, words: [...sentence.words] });
  }
  return out;
}

/** Uzun, noktalamasız cümleleri en büyük duraklamadan böl. */
function splitLong(sentence, maxDuration) {
  if (sentence.end - sentence.start <= maxDuration) return [sentence];
  const words = sentence.words;
  if (!Array.isArray(words) || words.length < 6) return [sentence];
  let best = -1;
  let bestGap = 0;
  for (let i = 1; i < words.length; i += 1) {
    const gap = Math.max(0, Number(words[i].start) - Number(words[i - 1].end));
    if (gap < 0.12) continue;
    const pos = (words[i].start - sentence.start) / Math.max(0.01, sentence.end - sentence.start);
    if (pos < 0.25 || pos > 0.75) continue;
    const centrality = 1 - Math.abs(pos - 0.5);
    const score = gap * (0.6 + centrality);
    if (score > bestGap) {
      bestGap = score;
      best = i;
    }
  }
  /* Hiç duraklama yoksa (Whisper kelimeleri bitişik) ortadan böl */
  if (best <= 0 || best >= words.length - 1) {
    best = Math.round(words.length / 2);
  }
  const leftWords = words.slice(0, best);
  const rightWords = words.slice(best);
  if (!leftWords.length || !rightWords.length) return [sentence];
  const left = [];
  const right = [];
  pushSentence(left, leftWords);
  pushSentence(right, rightWords);
  if (!left.length || !right.length) return [sentence];
  return [
    ...splitLong(left[0], maxDuration),
    ...splitLong(right[0], maxDuration),
  ];
}

/**
 * Whisper kelimelerinden cümleler kurar.
 * Noktalama varsa orada, yoksa uzun duraklama + büyük harfte böler.
 */
function buildSentences(segments, allWords, maxDuration = 40) {
  const sourceWords = Array.isArray(allWords) && allWords.length
    ? allWords
    : (segments || []).flatMap((segment) => (
      Array.isArray(segment.words) && segment.words.length
        ? segment.words.map((w) => ({ ...w, word: w.word || w.text || "" }))
        : []
    ));

  if (!sourceWords.length) {
    /* Kelime zamanı yoksa segmentleri cümle kabul et */
    return (segments || [])
      .filter((segment) => Number.isFinite(segment.start) && Number.isFinite(segment.end) && segment.end > segment.start)
      .map((segment) => ({
        start: segment.start,
        end: segment.end,
        text: fixSpacing(segment.text || ""),
        words: [],
        wordCount: String(segment.text || "").trim().split(/\s+/).filter(Boolean).length,
        avgProb: 0.8,
      }))
      .filter((sentence) => sentence.text && sentence.wordCount > 0);
  }

  const usable = sourceWords
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && String(w.word || "").trim())
    .sort((a, b) => a.start - b.start);

  const sentences = [];
  let current = [];
  for (let i = 0; i < usable.length; i += 1) {
    const word = usable[i];
    const text = String(word.word || "").trim();
    const gap = current.length ? word.start - current[current.length - 1].end : 0;
    const startsUpper = /^["'“(\[]?[A-ZÇĞİÖŞÜ]/.test(text);
    const currentWordCount = current.length;

    /* uzun sessizlik + yeni cümle başlangıcı → böl */
    if (currentWordCount >= 3 && gap > 0.85 && startsUpper) {
      pushSentence(sentences, current);
      current = [];
    }

    current.push(word);
    if (/[.!?…]["'”’)\]]*$/.test(text)) {
      pushSentence(sentences, current);
      current = [];
    }
  }
  pushSentence(sentences, current);

  const merged = mergeTiny(sentences);
  const split = merged.flatMap((sentence) => splitLong(sentence, maxDuration));
  return split
    .filter((sentence) => sentence.wordCount >= 1 && sentence.text)
    .sort((a, b) => a.start - b.start);
}

/* ------------------------------------------------------------- özellikler */

function windowFeatures({ text, start, end, sentences, avgProb, docFreq, docCount, target, faceRatio, recordingDuration }) {
  const duration = Math.max(0.1, end - start);
  const t = normalize(text);
  const wordList = String(text).split(/\s+/).filter(Boolean);
  const wordCount = wordList.length;
  const wps = wordCount / duration;
  const content = contentTokens(text);
  const contentRatio = wordCount ? Math.min(1, content.length / wordCount) : 0;
  const firstSentence = sentences[0] || {};
  const firstText = normalize(firstSentence.text || "");
  const firstRaw = String(firstSentence.text || "").trim();

  const startClean = CONNECTOR_RE.test(firstRaw) ? 0 : 1;
  const firstQuestion = /\?/.test(firstSentence.text || "") ? 1 : 0;

  let startStrength = 0;
  if (QUESTION_RE.test(firstText)) startStrength += 0.25;
  if (/\d/.test(firstText)) startStrength += 0.2;
  if (/\b(you|your|sen|siz|senin)\b/i.test(firstText)) startStrength += 0.2;
  if (/(best|worst|never|always|secret|mistake|asla|hiç|en iyi|sır|hata)/i.test(firstText)) startStrength += 0.2;
  if (HOOK_STARTS.some((h) => firstText.startsWith(h))) startStrength += 0.15;
  startStrength = clamp01(startStrength);

  const numbers = (text.match(/\d+(?:[.,]\d+)?/g) || []).length;
  const questionMarks = (text.match(/\?/g) || []).length;
  const exclaims = (text.match(/!/g) || []).length;
  const youFocus = /\b(you|your|sen|siz)\b/i.test(t) ? 1 : 0;

  /* konu merkezliği: TF-IDF */
  let salience = 0;
  if (content.length && docCount > 0) {
    for (const token of new Set(content)) {
      const df = docFreq.get(token) || 0;
      const idf = Math.log((1 + docCount) / (1 + df)) + 1;
      salience += idf;
    }
    salience /= Math.sqrt(content.length);
  }

  const silence = (() => {
    /* kelime aralıklarından sessizlik oranı */
    let silent = 0;
    for (let i = 1; i < sentences.length; i += 1) {
      const gap = sentences[i].start - sentences[i - 1].end;
      if (gap > 0.9) silent += gap;
    }
    return Math.min(0.5, silent / duration);
  })();

  const fillerCount = wordList.filter((word) => FILLER_RE.test(word.replace(/[^\p{L}]/gu, ""))).length;
  const fillerRatio = wordCount ? fillerCount / wordCount : 0;

  let repeats = 0;
  for (let i = 1; i < wordList.length; i += 1) {
    if (normalize(wordList[i]) === normalize(wordList[i - 1])) repeats += 1;
  }
  const repeatRatio = wordCount ? repeats / wordCount : 0;

  const sentenceCount = sentences.length;
  const durationFit = (() => {
    const diff = Math.abs(duration - target) / target;
    if (diff <= 0.18) return 1;
    if (diff <= 0.4) return 1 - (diff - 0.18) / 0.22 * 0.6;
    return Math.max(0, 0.4 - (diff - 0.4) * 2);
  })();

  const sentenceFit = sentenceCount <= 1 ? 0.35
    : sentenceCount <= 6 ? 1
      : sentenceCount <= 9 ? 0.7
        : 0.4;

  const tempoFit = wps < 1 ? clamp01(wps / 1) * 0.5
    : wps <= 4.2 ? 1
      : wps <= 5.5 ? 0.65
        : 0.35;

  const recency = recordingDuration > 0 ? clamp01(start / recordingDuration) : 0;

  return {
    startClean,
    firstQuestion,
    startStrength,
    numbers,
    questionMarks,
    exclaims,
    youFocus,
    salience: Math.round(salience * 1000) / 1000,
    contentRatio,
    wps: Math.round(wps * 100) / 100,
    silence,
    fillerRatio,
    repeatRatio,
    sentenceCount,
    durationFit,
    sentenceFit,
    tempoFit,
    avgProb: clamp01((avgProb - 0.35) / 0.55),
    cta: CTA_BAD.test(text) ? 1 : 0,
    emotionHits: countMatches(t, EMOTION_RE),
    storyHits: STORY_RE.test(t) ? 1 : 0,
    pastMarkers: (t.match(/\b\p{L}+(dı|di|du|dü|tı|ti|tu|tü)\b/gu) || []).length,
    retentionHits: RETENTION_RE.test(t) ? 1 : 0,
    payoff: PAYOFF_RE.test(t) ? 1 : 0,
    intensifiers: INTENSIFIER_RE.test(t) ? 1 : 0,
    curiosityWords: countMatches(t, CURIOSITY_RE),
    strongWords: countHits(t, KEYWORDS_TR) + countHits(t, KEYWORDS_EN),
    faceRatio: Number.isFinite(faceRatio) ? faceRatio : 0,
    recency,
    hasFace: faceRatio > 0.15 ? 1 : 0,
    duration,
    wordCount,
  };
}

/* min-max normalizasyon: adaylar arasında karşılaştırma */
function candidateNormalizer(list) {
  const ranges = {};
  for (const feature of list) {
    for (const [key, value] of Object.entries(feature)) {
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      const range = ranges[key] || { min: value, max: value };
      if (value < range.min) range.min = value;
      if (value > range.max) range.max = value;
      ranges[key] = range;
    }
  }
  return (key, value) => {
    const range = ranges[key];
    if (!range) return clamp01(value);
    const span = range.max - range.min;
    if (span < 1e-6) return value > 0 ? 0.75 : 0.35;
    return clamp01((value - range.min) / span);
  };
}

/* tek pencere için sabit ölçekli normalizasyon (scoreWindow) */
function fixedNormalizer() {
  const scale = {
    numbers: 4,
    questionMarks: 2,
    exclaims: 3,
    youFocus: 1,
    salience: 6,
    contentRatio: 0.75,
    silence: 0.25,
    fillerRatio: 0.08,
    repeatRatio: 0.06,
    sentenceCount: 5,
    avgProb: 1,
    emotionHits: 2,
    storyHits: 1,
    pastMarkers: 5,
    retentionHits: 1,
    payoff: 1,
    intensifiers: 1,
    curiosityWords: 2,
    strongWords: 6,
    faceRatio: 1,
    recency: 1,
  };
  return (key, value) => (key === "startClean" || key === "firstQuestion" || key in scale
    ? clamp01(value / (scale[key] || 1))
    : clamp01(value));
}

function composeAgents(f, n) {
  const nz = (key) => n(key, f[key] || 0);
  const agents = {};

  agents.hook = 0.34 * f.startClean
    + 0.26 * f.startStrength
    + 0.2 * f.firstQuestion
    + 0.12 * nz("numbers")
    + 0.08 * nz("strongWords");

  agents.tempo = 0.6 * f.tempoFit
    + 0.25 * nz("contentRatio")
    + 0.15 * (1 - nz("silence"));

  agents.value = 0.4 * nz("salience")
    + 0.22 * nz("contentRatio")
    + 0.2 * nz("numbers")
    + 0.18 * nz("strongWords");

  agents.curiosity = 0.4 * nz("questionMarks")
    + 0.3 * nz("curiosityWords")
    + 0.15 * f.firstQuestion
    + 0.15 * nz("salience");

  agents.emotion = 0.45 * nz("emotionHits")
    + 0.3 * nz("exclaims")
    + 0.25 * nz("intensifiers");

  agents.story = 0.4 * nz("storyHits")
    + 0.28 * nz("pastMarkers")
    + 0.18 * nz("sentenceCount")
    + 0.14 * nz("salience");

  agents.retention = 0.28 * nz("payoff")
    + 0.2 * nz("retentionHits")
    + 0.18 * nz("contentRatio")
    + 0.16 * nz("hasFace")
    + 0.1 * nz("recency")
    + 0.08 * (1 - nz("fillerRatio"));

  agents.structure = 0.42 * f.durationFit
    + 0.3 * f.sentenceFit
    + 0.18 * f.startClean
    + 0.1 * (1 - nz("silence"));

  agents.clarity = 0.45 * nz("avgProb")
    + 0.3 * (1 - nz("fillerRatio"))
    + 0.25 * (1 - nz("repeatRatio"))
    - 0.7 * f.cta;

  const out = {};
  for (const agent of AGENTS) {
    out[agent.id] = Math.round(clamp01(agents[agent.id]) * 94 + 6) / 10; // 0.6 – 10.0
  }
  return out;
}

function totalFor(agents) {
  const maxWeight = AGENTS.reduce((sum, agent) => sum + agent.weight, 0);
  const total = AGENTS.reduce((sum, agent) => sum + (agents[agent.id] || 0) * agent.weight, 0);
  return Math.round((total / (maxWeight * 10)) * 1000) / 1000;
}

/* Tek pencereyi sabit ölçekle puanla (test ve dış kullanım). */
function scoreWindow(text, duration, wordCount) {
  const feature = windowFeatures({
    text,
    start: 0,
    end: Math.max(0.1, Number(duration) || 0.1),
    sentences: [{ text, start: 0, end: Math.max(0.1, Number(duration) || 0.1) }],
    avgProb: 0.85,
    docFreq: new Map(),
    docCount: 0,
    target: Math.max(10, Number(duration) || 0),
    faceRatio: 0,
    recordingDuration: 0,
  });
  feature.wordCount = Number(wordCount) || (String(text).trim().split(/\s+/).filter(Boolean).length);
  const agents = composeAgents(feature, fixedNormalizer());
  return { total: totalFor(agents), agents, wps: feature.wps };
}

/* ---------------------------------------------------------------- metinler */

function cleanTitleText(text) {
  let clean = fixSpacing(String(text || "").replace(/\[[^\]]*\]/g, " "));
  if (!clean) return "";
  for (let i = 0; i < 3; i += 1) {
    const next = clean
      .replace(/^[¿¡"'“”‘’(\[]*\s*/, "")
      .replace(LEAD_FILLER, "")
      .replace(LEAD_INTERJECTION, "")
      .replace(TITLE_LEAD_STRIP, "")
      .replace(/^(and\s+)?(that|this)\s+means,?\s*(in the first place,?\s*)?/i, "")
      .replace(/^(and\s+)?(also,?\s+)?we did this suggestion,?\s*/i, "")
      .replace(/^(and\s+)?(at|in) the end,?\s*/i, "")
      .replace(/^all these [^,]{1,48},\s*(all the [^,]{1,48},\s*)?/i, "")
      .replace(/^[ ,;:—–-]+/, "");
    const remaining = next.split(/\s+/).filter(Boolean);
    if (next && remaining.length >= 3) clean = next;
    else break;
  }
  return clean;
}

function titleScore(sentence) {
  const text = String(sentence?.text || "").trim();
  if (!text) return -10;
  const words = text.split(/\s+/).filter(Boolean);
  const t = normalize(text);
  const lower = text.toLocaleLowerCase("tr-TR");
  let score = 0;
  if (!CONNECTOR_RE.test(text)) score += 1.6;
  if (/\?/.test(text)) score += 1.1;
  if (/\d/.test(text)) score += 0.7;
  if (words.length >= 4 && words.length <= 9) score += 1.3;
  else if (words.length <= 12) score += 0.4;
  else score -= 0.6;
  if (words.length < 4) score -= 1.2;
  score += Math.min(1.6, (countHits(t, KEYWORDS_TR) + countHits(t, KEYWORDS_EN)) * 0.6);
  const contentWords = t
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word));
  if (contentWords.length < 2) score -= 1.4;
  if (/\b(you|your|sen|siz)\b/i.test(t)) score += 0.4;
  if (/\b(never|always|asla|hiç|best|worst|en iyi)\b/i.test(t)) score += 0.5;

  /* Belirsiz, dolgu ve tekrar eden açılışları cezalandır */
  if (/^(that means|this means|all these|all the|we did|i mean|you know|in the first place|bu demek|yani|işte|böyle|şey)\b/i.test(lower)) score -= 1.5;
  if (/\b(that means|in the first place|you know|i mean|kind of|sort of|or something|and so on)\b/i.test(lower)) score -= 0.8;
  if (/^to have\b/i.test(lower)) score -= 0.8;

  /* Somut iddia ve öneri cümleleri daha iyi başlık olur */
  if (/\b(must|should|need to|has to|have to|required|önemli|gerek|zorunda|meli|malı)\b/i.test(lower)) score += 0.6;

  /* Özel adlar (ülke, kişi, kurum) başlığı güçlendirir */
  const proper = properNouns(text);
  score += Math.min(0.9, proper.length * 0.3);

  /* Aynı kelimenin tekrarı başlığı zayıflatır */
  const tokens = lower
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word));
  if (tokens.length >= 5 && new Set(tokens).size / tokens.length < 0.68) score -= 0.9;

  return score;
}

function trimTrailing(text) {
  let out = String(text || "")
    .replace(TRAILING_FILLER, "")
    .replace(/[,;:\-–—\s]+$/g, "")
    .trim();
  for (let i = 0; i < 3; i += 1) {
    const next = out
      .replace(TRAILING_BAD, "")
      .replace(TRAILING_FILLER, "")
      .replace(/[,;:\-–—\s]+$/g, "")
      .trim();
    if (next === out || !next) break;
    out = next;
  }
  return out;
}

function makeTitle(text, language) {
  const clean = String(text || "").replace(/\[[^\]]+\]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "Kesit";

  /* İlk tam cümleyi al, baştaki bağlaç/dolgu kelimelerini temizle */
  const sentences = clean.split(/(?<=[.!?…])\s+/);
  const first = sentences[0] || clean;
  const wasQuestion = /\?/.test(first);
  const body = cleanTitleText(first.replace(/[.!?…]+$/g, ""));
  if (!body) return "Kesit";
  const bodyContent = body
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word.toLocaleLowerCase("tr-TR")));
  let source = body;
  if (bodyContent.length < 2) {
    /* Temizlikten sonra anlamsız bir kırıntı kaldıysa ham cümleye dön */
    const raw = fixSpacing(first.replace(/[.!?…]+$/g, "")).replace(/^[ ,;:—–-]+/, "").trim();
    const rawContent = raw
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((word) => word.length > 2 && !STOP.has(word.toLocaleLowerCase("tr-TR")));
    if (rawContent.length > bodyContent.length) source = raw;
  }

  let words = source.split(/\s+/).filter(Boolean);
  const cut = words.length > 9;
  if (cut) words = words.slice(0, 9);
  let title = trimTrailing(words.join(" "));
  if (!title) title = trimTrailing(body.split(/\s+/).slice(0, 9).join(" ")) || "Kesit";
  const droppedTail = cut || title !== words.join(" ");

  if (wasQuestion) {
    title = title.replace(/[?]+$/g, "");
    title = droppedTail ? `${title}…` : `${title}?`;
  } else if (droppedTail) {
    title += "…";
  }

  if (title.length > 72) {
    const short = title.slice(0, 72);
    title = `${trimTrailing(short.slice(0, short.lastIndexOf(" ") > 30 ? short.lastIndexOf(" ") : 69))}…`;
  }
  return sentenceCase(title, language);
}

function bestTitleFor(sentences, language) {
  if (!sentences.length) return "Kesit";
  const candidates = sentences.slice(0, 4);
  const titles = candidates.map((sentence) => makeTitle(sentence.text, language));
  const wordCount = (text) => String(text || "").split(/\s+/).filter(Boolean).length;
  const contentCount = (text) => String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word))
    .length;

  /* En az 4 kelime ve 2 içerik kelimesi olan başlıklar tercih edilir */
  /* 4+ kelime ve yeterli içerik: kısa başlıklarda en az 3 içerik kelimesi */
  const viable = titles.map((title, i) => {
    const words = wordCount(title);
    const content = contentCount(candidates[i].text);
    if (words < 4) return false;
    return content >= 3 || (words >= 6 && content >= 2);
  });
  const hasViable = viable.some(Boolean);

  let bestIndex = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < candidates.length; i += 1) {
    if (hasViable && !viable[i]) continue;
    const score = titleScore(candidates[i]) - i * 0.35; // ilk cümle hafif avantajlı
    if (score > bestScore) {
      bestIndex = i;
      bestScore = score;
    }
  }
  if (bestIndex < 0) {
    /* Hepsi zayıfsa en çok içerik kelimesi taşıyan cümleyi kullan */
    bestIndex = candidates
      .map((sentence, i) => ({ i, score: contentCount(sentence.text) }))
      .sort((a, b) => b.score - a.score)[0].i;
  }
  return titles[bestIndex] || makeTitle(candidates[bestIndex].text, language);
}

function titleAlternatives(sentences, language, chosen, limit = 3) {
  const list = [];
  for (const sentence of (sentences || []).slice(0, 6)) {
    const title = makeTitle(sentence.text, language);
    if (!title || title === "Kesit" || title === chosen) continue;
    if (title.split(/\s+/).filter(Boolean).length < 4) continue;
    if (list.includes(title)) continue;
    list.push(title);
    if (list.length >= limit) break;
  }
  return list;
}

function keywordTopics(text, limit = 3) {
  const rankedProper = properNouns(text);
  const base = extractKeywords(text, limit + 2).map((word) => word.toLocaleLowerCase("tr-TR"));
  return [...new Set([...rankedProper, ...base])].slice(0, limit);
}

function makeDescription(clip, sourceName, title) {
  const seconds = Math.round(clip.duration || 0);
  const topics = keywordTopics(clip.text, 3);
  const topicText = topics.length ? topics.join(", ") : "öne çıkan an";
  const head = String(title || "").trim();
  const lead = /[.!?…]$/.test(head) ? head : `${head}.`;

  const supporting = (clip.sentences || [])
    .slice(1)
    .map((sentence) => String(sentence.text || "").trim())
    .find((text) => text && normalize(text) !== normalize(head) && text.split(/\s+/).length >= 4);
  const support = supporting ? ` ${trimTrailing(supporting.replace(/[.!?…]+$/g, ""))}.` : "";

  const source = sourceName ? ` Kaynak: ${sourceName}.` : "";
  const body = `${lead}${support} ${seconds} saniyelik dikey klip · konu: ${topicText}.${source}`;
  const clean = body.replace(/\s+/g, " ").trim();
  if (clean.length <= 300) return clean;
  return `${clean.slice(0, 297).replace(/[ ,;:.\-]+$/g, "")}…`;
}

function makeHashtags(text, language, limit = 10) {
  const keywords = [
    ...properNouns(text),
    ...extractKeywords(text, limit).filter((word) => !DISCOURSE.has(normalize(word))),
  ];
  const base = language === "tr"
    ? ["kesit", "shorts", "reels", "tiktok", "keşfet", "dikeyvideo"]
    : ["shorts", "reels", "tiktok", "viral", "fyp", "verticalvideo"];

  /* Konu etiketlerine yer bırak: her zaman 2-3 platform etiketi eklenir */
  const topicSlots = Math.max(3, limit - 3);
  const tags = [];
  const seen = new Set();
  const add = (raw) => {
    const tag = normalize(raw).replace(/[^\p{L}\p{N}]/gu, "");
    if (!tag || tag.length < 3 || tag.length > 24 || /^\d+$/.test(tag) || seen.has(tag)) return false;
    seen.add(tag);
    tags.push(`#${tag}`);
    return true;
  };

  for (const raw of keywords) {
    if (tags.length >= topicSlots) break;
    add(raw);
  }
  for (const raw of base) {
    if (tags.length >= limit) break;
    add(raw);
  }
  /* Boş kalan slotları kalan konu kelimeleriyle doldur */
  for (const raw of keywords) {
    if (tags.length >= limit) break;
    add(raw);
  }
  return tags;
}

/* ---------------------------------------------------------------- seçim */

function overlaps(a, b, pad = 0.35) {
  return a.start < b.end - pad && b.start < a.end - pad;
}

function topicKeys(text) {
  return new Set(contentTokens(text).slice(0, 18));
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const key of a) if (b.has(key)) hit += 1;
  return hit / (a.size + b.size - hit);
}

function buildCandidates(sentences, target, context) {
  const candidates = [];
  const relaxed = Boolean(context.relaxed);
  const minDuration = relaxed ? 1 : Math.max(8, target * 0.65);
  const shortMin = relaxed ? 0.9 : Math.max(3, target * 0.3);
  /* Kısa cümleli videolarda uzun hedefe (örn. 60-90 sn) ulaşabilmek için pencere sınırı süreye göre büyür. */
  const maxSentences = Math.max(9, Math.min(20, Math.ceil(target / 2)));
  const naturalMax = relaxed
    ? Math.max(target * 1.28, Number(context.span) || target * 1.28)
    : target * 1.28;
  const maxDuration = context.maxDuration
    ? Math.min(naturalMax, Number(context.maxDuration))
    : naturalMax;

  for (let i = 0; i < sentences.length; i += 1) {
    let end = sentences[i].start;
    const group = [];
    for (let j = i; j < sentences.length && j - i < maxSentences; j += 1) {
      group.push(sentences[j]);
      end = sentences[j].end;
      const duration = end - sentences[i].start;
      if (duration > maxDuration) break;
      if (duration < shortMin) continue;

      const text = group.map((sentence) => sentence.text).join(" ");
      const wordCount = group.reduce((sum, sentence) => sum + sentence.wordCount, 0);
      const avgProb = group.reduce((sum, sentence) => sum + sentence.avgProb, 0) / group.length;
      const faceRatio = context.faceRatio ? context.faceRatio(sentences[i].start, end) : 0;
      const features = windowFeatures({
        text,
        start: sentences[i].start,
        end,
        sentences: group,
        avgProb,
        docFreq: context.docFreq,
        docCount: context.docCount,
        target,
        faceRatio,
        recordingDuration: context.recordingDuration,
      });
      candidates.push({
        start: sentences[i].start,
        end,
        text,
        duration,
        wordCount,
        short: duration < minDuration,
        sentences: [...group],
        features,
        keys: topicKeys(text),
      });
    }
  }
  return candidates;
}

function pickClips(segments, options = {}) {
  const target = Number(options.targetLength) || 30;
  const count = Math.max(1, Math.min(200, Number(options.count) || 5));
  const allWords = options.words || [];
  const sourceName = options.sourceName || "";
  const language = options.language || "tr";
  const recordingDuration = Number(options.recordingDuration) || 0;
  const faceRatio = typeof options.faceRatio === "function" ? options.faceRatio : null;
  const chatPeaks = Array.isArray(options.chatPeaks) ? options.chatPeaks : [];
  const campaignKeywords = Array.isArray(options.campaignKeywords)
    ? options.campaignKeywords.map((k) => String(k || "").trim().toLocaleLowerCase("tr-TR")).filter(Boolean)
    : [];

  /* Kaynağın kaba süresi: hedef süreyi ve cümle bölmeyi buna göre ayarla */
  const outline = Array.isArray(allWords) && allWords.length
    ? allWords
    : (segments || []).flatMap((segment) => (
      Array.isArray(segment.words) && segment.words.length ? segment.words : [{ start: segment.start, end: segment.end }]
    ));
  const starts = outline.map((word) => Number(word.start)).filter(Number.isFinite);
  const ends = outline.map((word) => Number(word.end)).filter(Number.isFinite);
  const roughSpan = starts.length && ends.length
    ? Math.max(1, Math.max(...ends) - Math.min(...starts))
    : 0;

  /* Kaynak, istenen toplam süreyi karşılamıyorsa hedefi paya göre küçült:
     kısa yayınlarda 3-5 klip çıksın, tek dev klip her şeyi kapmasın. */
  const minSpan = count * target * 0.9;
  const share = roughSpan / Math.max(1, count);
  const effectiveTarget = roughSpan > 0 && roughSpan < minSpan
    ? Math.max(8, Math.min(target, share * 1.15))
    : target;

  /* Uzun cümleleri etkin hedefe göre böl; dev cümleler aday üretimini kilitlemesin */
  const sentences = buildSentences(segments, allWords, Math.max(12, effectiveTarget * 1.15));
  if (!sentences.length) return [];

  const span = Math.max(1, sentences[sentences.length - 1].end - sentences[0].start);

  /* doküman frekansı → TF-IDF konu merkezliği */
  const docFreq = new Map();
  for (const sentence of sentences) {
    for (const token of new Set(contentTokens(sentence.text))) {
      docFreq.set(token, (docFreq.get(token) || 0) + 1);
    }
  }

  const context = {
    docFreq,
    docCount: sentences.length,
    recordingDuration,
    faceRatio,
  };
  let candidates = buildCandidates(sentences, effectiveTarget, context);
  if (!candidates.length) {
    candidates = buildCandidates(sentences, effectiveTarget, { ...context, relaxed: true, span });
  }
  if (!candidates.length) return [];

  const normalizeFeature = candidateNormalizer(candidates.map((candidate) => candidate.features));
  for (const candidate of candidates) {
    candidate.agentScores = composeAgents(candidate.features, normalizeFeature);
    candidate.score = totalFor(candidate.agentScores);
    candidate.wps = candidate.features.wps;
    /* Sohbet sinyali: sohbetin hızlandığı anları içeren adaylara küçük ek puan. */
    if (chatPeaks.length) {
      const hits = chatPeaks.filter((peak) => Number(peak.t) >= candidate.start && Number(peak.t) <= candidate.end).length;
      if (hits) candidate.score = Math.min(1, candidate.score + Math.min(0.12, hits * 0.04));
    }
    /* Kampanya modu: zorunlu kelimeleri içeren adaylara ek puan. */
    if (campaignKeywords.length) {
      const textLower = String(candidate.text || "").toLocaleLowerCase("tr-TR");
      const matched = campaignKeywords.filter((keyword) => textLower.includes(keyword)).length;
      if (matched) candidate.score = Math.min(1, candidate.score + Math.min(0.2, matched * 0.1));
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.start - b.start);

  const minStartGap = effectiveTarget * 0.55;
  const chosen = [];
  const fits = (candidate, relaxed) => {
    if (chosen.some((clip) => overlaps(clip, candidate))) return false;
    if (!relaxed && chosen.some((clip) => Math.abs(clip.start - candidate.start) < minStartGap)) return false;
    if (!relaxed && chosen.some((clip) => jaccard(clip.keys, candidate.keys) >= 0.42)) return false;
    return true;
  };

  for (const candidate of candidates) {
    if (chosen.length >= count) break;
    if (candidate.short) continue;
    if (fits(candidate, false)) chosen.push(candidate);
  }

  /* Yeterli değilse konu benzerliğini gevşet, komşuluğu koru */
  if (chosen.length < count) {
    for (const candidate of candidates) {
      if (chosen.length >= count) break;
      if (candidate.short || chosen.includes(candidate)) continue;
      const near = chosen.some((clip) => Math.abs(clip.start - candidate.start) < minStartGap * 0.75);
      if (near) continue;
      if (chosen.some((clip) => overlaps(clip, candidate))) continue;
      chosen.push(candidate);
    }
  }

  /* Son çare: komşuluğu gevşet, kısa ama tamamlanmış kuyruk kliplerine izin ver */
  if (chosen.length < count) {
    for (const candidate of candidates) {
      if (chosen.length >= count) break;
      if (chosen.includes(candidate)) continue;
      if (candidate.short && candidate.score < 0.32) continue;
      if (chosen.some((clip) => overlaps(clip, candidate))) continue;
      chosen.push(candidate);
    }
  }

  /* Açgözlü seçim uzun klipleri kapıp sayıyı düşürdüyse zaman çizelgesini
     eşit dilimlere böl: her dilimden en iyi, tamamlanmış adayı al. */
  if (chosen.length < count && span > 0) {
    const width = span / count;
    const slack = width * 0.4;
    const base = sentences[0].start;
    const slotPicks = [];
    for (let slot = 0; slot < count; slot += 1) {
      const lo = base + slot * width;
      const hi = base + (slot + 1) * width;
      const mid = (lo + hi) / 2;
      const pool = candidates.filter((candidate) => (
        (!candidate.short || candidate.score >= 0.3)
        && candidate.duration <= width * 1.6
        && candidate.duration <= span * 0.72
        && candidate.start < hi + slack
        && candidate.end > lo - slack
        && !slotPicks.some((pick) => overlaps(pick, candidate))
      ));
      const best = (pool.length ? pool : candidates.filter((candidate) => (
        (!candidate.short || candidate.score >= 0.3)
        && candidate.start < hi
        && candidate.end > lo
        && !slotPicks.some((pick) => overlaps(pick, candidate))
      )))
        .sort((a, b) => {
          const ac = Math.abs((a.start + a.end) / 2 - mid);
          const bc = Math.abs((b.start + b.end) / 2 - mid);
          const as = (a.start >= lo - 0.5 && a.end <= hi + slack) ? 1 : 0;
          const bs = (b.start >= lo - 0.5 && b.end <= hi + slack) ? 1 : 0;
          return (bs - as) || (b.score - a.score) || (ac - bc);
        })[0];
      if (best) slotPicks.push(best);
    }
    if (slotPicks.length > chosen.length) {
      chosen.length = 0;
      chosen.push(...slotPicks);
    }
  }

  chosen.sort((a, b) => a.start - b.start);
  /* Klipler üst üste binmesin: başlangıcı önceki bitişe çek, çok kısa kalanı at */
  const spaced = [];
  for (const clip of chosen) {
    const prev = spaced[spaced.length - 1];
    const start = prev ? Math.max(clip.start, prev.end) : clip.start;
    if (clip.end - start < 1) continue;
    spaced.push({ ...clip, start });
  }

  const usedTitles = new Set();
  const output = [];
  let cursor = 0;
  for (let index = 0; index < spaced.length; index += 1) {
    const clip = spaced[index];
    const start = Math.max(cursor, Math.max(0, clip.start - 0.12));
    const end = Math.max(start + 1, clip.end + 0.12);
    cursor = end;
    const words = allWords.filter((w) => w.end > start + 0.05 && w.start < end - 0.05);
    let title = bestTitleFor(clip.sentences, language) || `Klip ${index + 1}`;
    if (usedTitles.has(title)) {
      const alternative = (clip.sentences || [])
        .slice(1)
        .map((sentence) => makeTitle(sentence.text, language))
        .find((candidate) => (
          candidate
          && candidate !== "Kesit"
          && candidate.split(/\s+/).filter(Boolean).length >= 4
          && !usedTitles.has(candidate)
        ));
      if (alternative) {
        title = alternative;
      } else {
        let n = 2;
        while (usedTitles.has(`${title} (${n})`)) n += 1;
        title = `${title} (${n})`;
      }
    }
    usedTitles.add(title);

    const description = makeDescription(
      { ...clip, duration: end - start, sentences: clip.sentences },
      sourceName,
      title
    );
    const hashtags = makeHashtags(clip.text, language);
    const altTitles = titleAlternatives(clip.sentences, language, title);

    /* En güçlü ajanlardan 3 gerekçe */
    const reasons = AGENTS
      .map((agent) => ({ id: agent.id, score: clip.agentScores[agent.id] || 0, label: AGENT_REASONS[agent.id] }))
      .filter((item) => item.score >= 6)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((item) => item.label);

    output.push({
      index: index + 1,
      start,
      end,
      duration: end - start,
      score: Math.round(clip.score * 100) / 10,
      agentScores: clip.agentScores || {},
      wps: clip.wps || 0,
      text: clip.text,
      title,
      description,
      hashtags,
      altTitles,
      reasons,
      sentences: clip.sentences.map((sentence) => ({ start: sentence.start, end: sentence.end, text: sentence.text })),
      words,
    });
  }
  return output;
}

module.exports = {
  pickClips,
  scoreWindow,
  buildSentences,
  AGENTS,
  AGENT_REASONS,
  makeTitle,
  bestTitleFor,
  titleAlternatives,
  makeDescription,
  makeHashtags,
  extractKeywords,
};
