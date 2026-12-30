"use strict";

/*
 * Kesit — ASS altyazı üretici.
 * Renkler ASS biçimindedir: &HAABBGGRR (AA = alfa, FF = tam saydam).
 */

const STYLES = {
  punch: {
    font: "Arial",
    size: 0.062,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0052,
    shadow: 0.0018,
    uppercase: true,
  },
  clean: {
    font: "Arial",
    size: 0.05,
    bold: 0,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0032,
    shadow: 0.0012,
    uppercase: false,
  },
  box: {
    font: "Arial",
    size: 0.049,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.001,
    shadow: 0,
    uppercase: true,
    box: "C0000000",
  },
  neon: {
    font: "Arial",
    size: 0.058,
    bold: -1,
    color: "6EFFC3",
    outline: "0B2A22",
    outlineWidth: 0.0042,
    shadow: 0.004,
    uppercase: true,
    glow: true,
  },
  karaoke: {
    font: "Arial",
    size: 0.058,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.005,
    shadow: 0.0015,
    uppercase: true,
    karaokeColor: "4DD8FF",
  },
  gold: {
    font: "Arial",
    size: 0.06,
    bold: -1,
    color: "3EC9F5",
    outline: "00122E",
    outlineWidth: 0.005,
    shadow: 0.0025,
    uppercase: true,
  },
  fire: {
    font: "Arial",
    size: 0.061,
    bold: -1,
    color: "3E8CFF",
    outline: "00123A",
    outlineWidth: 0.005,
    shadow: 0.0035,
    uppercase: true,
  },
  rainbow: {
    font: "Arial",
    size: 0.058,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0048,
    shadow: 0.002,
    uppercase: true,
    cycle: ["4D7CFF", "4DC3FF", "6EFFC3", "6EFF8A", "4DF0FF", "C36EFF"],
  },
  minimal: {
    font: "Arial",
    size: 0.042,
    bold: 0,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0026,
    shadow: 0.001,
    uppercase: false,
    opacity: 0.92,
  },
  gaming: {
    font: "Arial",
    size: 0.056,
    bold: -1,
    color: "4DF0FF",
    outline: "000000",
    outlineWidth: 0.006,
    shadow: 0.0015,
    uppercase: true,
  },
  podcast: {
    font: "Arial",
    size: 0.045,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0028,
    shadow: 0,
    uppercase: false,
    box: "98000000",
  },
  documentary: {
    font: "Arial",
    size: 0.044,
    bold: 0,
    color: "ECE7DB",
    outline: "000000",
    outlineWidth: 0.0026,
    shadow: 0.0014,
    uppercase: false,
    spacing: 0.6,
  },
  cinematic: {
    font: "Arial",
    size: 0.048,
    bold: 0,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0026,
    shadow: 0.0018,
    uppercase: true,
    spacing: 2.4,
  },
  blue: {
    font: "Arial",
    size: 0.058,
    bold: -1,
    color: "FFB36E",
    outline: "00152E",
    outlineWidth: 0.0048,
    shadow: 0.0018,
    uppercase: true,
  },
  yellow: {
    font: "Arial",
    size: 0.06,
    bold: -1,
    color: "4DD8FF",
    outline: "00201F",
    outlineWidth: 0.0048,
    shadow: 0.0018,
    uppercase: true,
  },
  red: {
    font: "Arial",
    size: 0.06,
    bold: -1,
    color: "4D4DFF",
    outline: "00120A",
    outlineWidth: 0.005,
    shadow: 0.002,
    uppercase: true,
  },
  electric: {
    font: "Arial",
    size: 0.057,
    bold: -1,
    color: "FFFF4D",
    outline: "00161C",
    outlineWidth: 0.0045,
    shadow: 0.004,
    uppercase: true,
    glow: true,
  },
  pop: {
    font: "Arial",
    size: 0.06,
    bold: -1,
    color: "FFFFFF",
    outline: "B34DFF",
    outlineWidth: 0.007,
    shadow: 0.002,
    uppercase: true,
  },
  typewriter: {
    font: "Arial",
    size: 0.046,
    bold: 0,
    color: "F2F2F2",
    outline: "000000",
    outlineWidth: 0.0026,
    shadow: 0.0012,
    uppercase: false,
    spacing: 1.4,
  },
  glitch: {
    font: "Arial",
    size: 0.058,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0048,
    shadow: 0.002,
    uppercase: true,
    cycle: ["4D4DFF", "FFFF4D", "FF4DFF", "4DFFFF"],
  },
  /* Profesyonel kısa video stilleri. */
  tiktok: {
    font: "Arial Black",
    size: 0.068,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0062,
    shadow: 0.0022,
    uppercase: true,
    spacing: 0.4,
  },
  "karaoke-pro": {
    font: "Arial Black",
    size: 0.062,
    bold: -1,
    color: "FFFFFF",
    outline: "07131A",
    outlineWidth: 0.0052,
    shadow: 0.0016,
    uppercase: true,
    karaokeColor: "FFE14D",
  },
  premium: {
    font: "Arial",
    size: 0.052,
    bold: -1,
    color: "FFFFFF",
    outline: "000000",
    outlineWidth: 0.0014,
    shadow: 0,
    uppercase: true,
    box: "B0000000",
    spacing: 0.8,
  },
  news: {
    font: "Arial",
    size: 0.046,
    bold: 0,
    color: "F2EFE8",
    outline: "000000",
    outlineWidth: 0.0028,
    shadow: 0.0014,
    uppercase: false,
    spacing: 0.6,
  },
};

/* TikTok / Reels dikey güvenli alan: üstte durum çubuğu, altta açıklama/menü,
   sağda etkileşim butonları. Altyazıyı yukarı kaydırmak için oranlar kullanılır. */
const SAFE_ZONE = { top: 0.14, bottom: 0.22, right: 0.14 };

const ALIGNMENTS = {
  "top-left": 7,
  "top-center": 8,
  "top-right": 9,
  "middle-left": 4,
  "middle-center": 5,
  "middle-right": 6,
  "bottom-left": 1,
  "bottom-center": 2,
  "bottom-right": 3,
};

function assTime(seconds) {
  const total = Math.max(0, seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = Math.floor(total % 60);
  const centis = Math.floor((total - Math.floor(total)) * 100);
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

function cleanText(text) {
  return String(text || "")
    .replace(/[{}]/g, "")
    .replace(/\\/g, "/")
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function upperFor(text, locale) {
  try {
    return text.toLocaleUpperCase(locale || "en-US");
  } catch {
    return text.toUpperCase();
  }
}

function alphaHex(opacity) {
  const value = Math.max(0, Math.min(1, opacity));
  const alpha = Math.round((1 - value) * 255);
  return alpha.toString(16).toUpperCase().padStart(2, "0");
}

function withAlpha(color, alpha) {
  return `&H${alpha}${color}`;
}

/** "#RRGGBB" rengini ASS'nin "BBGGRR" sırasına çevirir. */
function rgbToAss(hex) {
  const clean = String(hex || "").trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return `${clean.slice(4, 6)}${clean.slice(2, 4)}${clean.slice(0, 2)}`.toUpperCase();
}

function chunkWords(words, perLine) {
  const lines = [];
  for (let i = 0; i < words.length; i += perLine) {
    lines.push(words.slice(i, i + perLine));
  }
  return lines;
}

/* Açılış başlığını en fazla iki dengeli satıra böl. */
function hookLines(text, maxChars = 48) {
  const clean = String(text || "").replace(/\s+/g, " ").replace(/[…\.]+$/u, "").trim();
  if (!clean) return [];
  let value = clean;
  if (value.length > maxChars) value = `${value.slice(0, maxChars - 1).replace(/\s+\S*$/, "")}…`;
  const words = value.split(" ");
  if (words.length < 4 || value.length <= 24) return [value];
  let best = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const left = words.slice(0, i).join(" ").length;
    const right = words.slice(i).join(" ").length;
    const diff = Math.abs(left - right);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/**
 * Klip için ASS altyazı üretir. Zamanlar klip başlangıcına göre sıfırlanır.
 */
function buildAss(clip, options = {}) {
  const {
    width,
    height,
    styleName = "punch",
    wordsPerLine = 4,
    offsetSeconds = 0,
    locale = "tr-TR",
    position = "bottom-center",
    sizeScale = 1,
    opacity = 1,
    hookTitle = "",
    endCardText = "",
    endCardSeconds = 1.2,
    fontName = "",
    color = "",
    highlight = "",
    shadow: shadowOn = true,
    timeScale = 1,
    safeZone = false,
    safeZoneShiftCaptions = true,
    ctaText = "",
  } = options;

  const base = STYLES[styleName] || STYLES.punch;
  const style = { ...base };
  /* Kullanıcı özelleştirmeleri: yazı tipi, ana renk, karaoke vurgu rengi, gölge. */
  if (fontName) style.font = String(fontName).replace(/[,{}\\]/g, "").trim() || base.font;
  const customColor = rgbToAss(color);
  if (customColor) style.color = customColor;
  const customHighlight = rgbToAss(highlight);
  if (customHighlight && style.karaokeColor) style.karaokeColor = customHighlight;
  if (shadowOn === false) style.shadow = 0;
  const ts = Math.max(0.25, Math.min(4, Number(timeScale) || 1));
  const dur = Math.max(0.1, Number(clip.duration) || 0) * ts;
  const alignment = ALIGNMENTS[position] || 2;
  const isTop = position.startsWith("top");
  const isMiddle = position.startsWith("middle");

  const fontSize = Math.max(14, Math.round(height * style.size * clamp165(sizeScale)));
  const outline = Math.max(1, Math.round(height * style.outlineWidth));
  const shadow = Math.max(0, Math.round(height * style.shadow));
  const shift = Boolean(safeZone && safeZoneShiftCaptions);
  const marginV = isMiddle ? 0 : Math.round(height * (isTop
    ? (shift ? SAFE_ZONE.top + 0.02 : 0.075)
    : (shift ? SAFE_ZONE.bottom + 0.02 : 0.105)));
  const marginH = Math.round(width * 0.055);
  const marginL = marginH;
  const marginR = shift ? Math.round(width * (SAFE_ZONE.right + 0.02)) : marginH;
  const hookMarginV = Math.round(height * (shift ? SAFE_ZONE.top + 0.02 : 0.075));
  const ctaMarginL = Math.round(width * 0.08);
  const ctaMarginR = shift ? Math.round(width * (SAFE_ZONE.right + 0.04)) : Math.round(width * 0.08);
  const ctaMarginV = Math.round(height * (shift ? SAFE_ZONE.bottom + 0.11 : 0.19));
  const alpha = alphaHex((style.opacity ?? 1) * clamp165(opacity));
  const primary = withAlpha(style.color, alpha);
  const back = style.box ? `&H${style.box}` : `&H80000000`;

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${style.font},${fontSize},${primary},&H000000FF,${withAlpha(style.outline, "00")},${back},${style.bold},0,0,0,100,100,${style.spacing || 0},0,${style.box ? 3 : 1},${outline},${shadow},${alignment},${marginL},${marginR},${marginV},1`,
    `Style: Hook,Arial,${Math.max(18, Math.round(height * 0.061))},${primary},&H000000FF,${withAlpha("000000", "00")},&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(height * 0.0055))},${Math.max(1, Math.round(height * 0.002))},8,${marginL},${marginR},${hookMarginV},1`,
    `Style: Outro,Arial,${Math.max(20, Math.round(height * 0.07))},${primary},&H000000FF,${withAlpha("000000", "00")},&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(height * 0.007))},${Math.max(1, Math.round(height * 0.002))},5,${marginL},${marginR},0,1`,
    `Style: Cta,Arial,${Math.max(16, Math.round(height * 0.034))},&H00FFFFFF,&H000000FF,&H00181818,&HC0181818,-1,0,0,0,100,100,0,0,3,4,0,2,${ctaMarginL},${ctaMarginR},${ctaMarginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const hookText = hookLines(hookTitle);

  const words = (clip.words || [])
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end))
    .map((w) => ({
      text: cleanText(w.word),
      start: (w.start - clip.start) * ts + offsetSeconds,
      end: (w.end - clip.start) * ts + offsetSeconds,
    }))
    .filter((w) => w.text && w.end > 0 && w.start < dur + 0.5);

  const lines = chunkWords(words, Math.max(1, wordsPerLine));
  const events = [];

  if (hookText.length && dur > 2.4) {
    const hookEnd = Math.min(3.6, Math.max(2.2, dur - 0.3));
    events.push(`Dialogue: 2,${assTime(0.16)},${assTime(hookEnd)},Hook,,0,0,0,,{\\fad(180,340)\\fscx104\\fscy104\\t(0,220,\\fscx100\\fscy100)}${escapeAss(hookText.join("\\N"))}`);
  }

  const fade = `{\\fad(70,70)}`;
  const pop = "{\\fscx112\\fscy112\\t(0,90,\\fscx100\\fscy100)}";

  lines.forEach((line, lineIndex) => {
    const first = line[0];
    const last = line[line.length - 1];
    if (!first || !last) return;

    const color = style.cycle ? style.cycle[lineIndex % style.cycle.length] : null;

    if (style.karaokeColor) {
      // Kelime kelime vurgulama: her kelime için ayrı olay.
      line.forEach((word, index) => {
        const start = Math.max(0, word.start - 0.03);
        const next = line[index + 1];
        const end = Math.max(start + 0.18, next ? next.start : word.end + 0.25);
        const parts = line.map((item, itemIndex) => {
          let text = style.uppercase ? upperFor(item.text, locale) : item.text;
          text = escapeAss(text);
          if (itemIndex === index) {
            return `{\\c&H${alpha}${style.karaokeColor}&\\fscx108\\fscy108}${text}{\\c${withAlpha(style.color, alpha)}&\\fscx100\\fscy100}`;
          }
          return text;
        });
        events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${fade}${parts.join(" ")}`);
      });
      return;
    }

    const start = Math.max(0, first.start - 0.04);
    const end = Math.max(start + 0.3, last.end + 0.06);
    let text = line.map((w) => w.text).join(" ");
    if (style.uppercase) text = upperFor(text, locale);
    text = escapeAss(text);

    let fx = fade + pop;
    if (color) fx += `{\\c&H${alpha}${color}&}`;
    if (style.glow) fx += "{\\blur6}";

    events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Default,,0,0,0,,${fx}${text}`);
  });

  /* Kapanış yazısı: klibin son saniyelerinde ortada kısa bir başlık gösterilir. */
  const outroText = cleanText(endCardText || "");
  const outroSeconds = Math.max(0.5, Math.min(4, Number(endCardSeconds) || 1.2));
  if (outroText && dur > outroSeconds + 2.5) {
    const outroStart = Math.max(0, dur - outroSeconds);
    const outroEnd = dur;
    events.push(`Dialogue: 3,${assTime(outroStart)},${assTime(outroEnd)},Outro,,0,0,0,,{\\fad(260,240)}${escapeAss(outroText)}`);
  }

  const ctaClean = cleanText(ctaText || "").replace(/[{}\\]/g, " ").replace(/\s{2,}/g, " ").trim();
  if (ctaClean && dur > 1.2) {
    events.push(`Dialogue: 4,${assTime(0.3)},${assTime(Math.max(0.5, dur - 0.3))},Cta,,0,0,0,,{\\fad(180,220)}${escapeAss(ctaClean)}`);
  }

  return `${header.join("\n")}\n${events.join("\n")}\n`;
}

function clamp165(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0.5, Math.min(1.8, n));
}

function escapeAss(text) {
  return String(text ?? "").replace(/&/g, "＆").replace(/</g, "＜").replace(/>/g, "＞");
}

function targetSize(aspect, shortSide) {
  const [aw, ah] = String(aspect).split(":").map(Number);
  const ratio = aw / ah;
  if (ratio >= 1) {
    return { width: Math.round((shortSide * ratio) / 2) * 2, height: Math.round(shortSide / 2) * 2 };
  }
  return { width: Math.round(shortSide / 2) * 2, height: Math.round((shortSide / ratio) / 2) * 2 };
}

module.exports = { buildAss, targetSize, assTime, STYLES, SAFE_ZONE };
