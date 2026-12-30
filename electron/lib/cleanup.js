"use strict";

const path = require("node:path");
const { spawn } = require("node:child_process");

const FILLER_WORDS = ["eee", "ee", "şey", "sey", "yani", "hani", "hmm", "hm", "ıı", "ııı", "um", "uh"];

const DEFAULT_OPTIONS = {
  minSilence: 0.75,
  keepPad: 0.12,
  fillerPad: 0.03,
  minPiece: 0.2,
  fillers: [...FILLER_WORDS],
};

/* Anlamsal olarak belirsiz dolgular: kullanıcı elle açsın. */
const AMBIGUOUS_FILLERS = new Set(["şey", "sey", "yani", "hani"]);
const HOOK_KEYWORDS = ["neden", "asıl", "bak", "sır", "dikkat", "hiç", "şaşırtıcı", "gerçek"];

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function optionsOf(opts = {}) {
  return {
    minSilence: Math.max(0, num(opts.minSilence, DEFAULT_OPTIONS.minSilence)),
    keepPad: Math.max(0, num(opts.keepPad, DEFAULT_OPTIONS.keepPad)),
    fillerPad: Math.max(0, num(opts.fillerPad, DEFAULT_OPTIONS.fillerPad)),
    minPiece: Math.max(0, num(opts.minPiece, DEFAULT_OPTIONS.minPiece)),
    fillers: Array.isArray(opts.fillers) ? opts.fillers : DEFAULT_OPTIONS.fillers,
  };
}

function wordText(w) {
  if (w && typeof w === "object") return String(w.word ?? w.text ?? "");
  return String(w ?? "");
}

function normalizeWord(w) {
  return wordText(w).toLocaleLowerCase("tr-TR").replace(/[^\p{L}\p{N}]/gu, "");
}

function sortedValidWords(words) {
  return (Array.isArray(words) ? words : [])
    .map((w, wordIndex) => ({ wordIndex, raw: w, start: Number(w?.start), end: Number(w?.end) }))
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end))
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

function mergeIntervals(list) {
  const out = [];
  for (const item of list) {
    const start = Number(item.start);
    const end = Number(item.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const prev = out[out.length - 1];
    if (prev && start <= prev.end + 1e-6) prev.end = Math.max(prev.end, end);
    else out.push({ start, end });
  }
  return out;
}

function sumIntervals(list) {
  return mergeIntervals(list).reduce((sum, item) => sum + (item.end - item.start), 0);
}

function detectFillers(words, opts = {}) {
  const { fillerPad, fillers } = optionsOf(opts);
  const fillerSet = new Set(fillers.map((f) => normalizeWord(f)).filter(Boolean));
  const candidates = [];

  for (const w of sortedValidWords(words)) {
    const norm = normalizeWord(w.raw);
    if (!fillerSet.has(norm)) continue;
    const start = Math.max(0, w.start - fillerPad);
    const end = w.end + fillerPad;
    if (end <= start) continue;
    const enabled = !AMBIGUOUS_FILLERS.has(norm);
    const raw = wordText(w.raw).trim();
    candidates.push({
      id: "",
      kind: "filler",
      wordIndex: w.wordIndex,
      word: raw,
      label: `"${raw}" dolgu kelimesi`,
      start,
      end,
      duration: end - start,
      enabled,
      defaultEnabled: enabled,
    });
  }

  /* Aynı kelime aralığı veya çakışan kesimler bir kez listelensin. */
  const out = [];
  let lastEnd = -Infinity;
  for (const c of candidates) {
    if (c.start < lastEnd - 1e-6) continue;
    c.id = `f${out.length}`;
    out.push(c);
    lastEnd = c.end;
  }
  return out;
}

function detectSilences(words, range, opts = {}) {
  const { minSilence, keepPad } = optionsOf(opts);
  const list = sortedValidWords(words);
  if (!list.length) return [];

  const rs = num(range?.start, 0);
  const re = num(range?.end, Math.max(...list.map((w) => w.end)));
  if (!(re > rs)) return [];

  const gaps = [];
  if (list[0].start - rs >= minSilence) {
    gaps.push([rs + keepPad, list[0].start - keepPad]);
  }
  for (let i = 1; i < list.length; i += 1) {
    if (list[i].start - list[i - 1].end >= minSilence) {
      gaps.push([list[i - 1].end + keepPad, list[i].start - keepPad]);
    }
  }
  const last = list[list.length - 1];
  if (re - last.end >= minSilence) {
    gaps.push([last.end + keepPad, re - keepPad]);
  }

  const out = [];
  let lastEnd = -Infinity;
  for (const [rawStart, rawEnd] of gaps) {
    const start = Math.max(rs, rawStart);
    const end = Math.min(re, rawEnd);
    if (end - start <= 1e-6) continue;
    if (start < lastEnd - 1e-6) continue;
    const duration = end - start;
    out.push({
      id: `s${out.length}`,
      kind: "silence",
      label: `Uzun sessizlik (${duration.toFixed(1).replace(".", ",")} sn)`,
      start,
      end,
      duration,
      enabled: true,
      defaultEnabled: true,
    });
    lastEnd = end;
  }
  return out;
}

function findCleanupCandidates({ words = [], start = 0, end = 0, options = {} } = {}) {
  const opts = optionsOf(options);
  const fillers = detectFillers(words, opts);
  const silences = detectSilences(words, { start, end }, opts);
  const items = [...fillers, ...silences].sort((a, b) => a.start - b.start || a.end - b.end);
  const enabled = items.filter((item) => item.enabled !== false);
  return {
    items,
    fillers,
    silences,
    defaultSelectedCount: enabled.length,
    totalRemovable: sumIntervals(enabled),
  };
}

function computeKeptSegments(range, cuts, baseSegments = null, opts = {}) {
  const { minPiece } = optionsOf(opts);
  let base = [];
  if (Array.isArray(baseSegments) && baseSegments.length) {
    const sorted = baseSegments
      .map((s) => ({ start: Number(s?.start), end: Number(s?.end) }))
      .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
      .sort((a, b) => a.start - b.start || a.end - b.end);
    for (const seg of sorted) {
      const prev = base[base.length - 1];
      /* Bitişik parçaları ayrı tut; sadece gerçek çakışmayı birleştir. */
      if (prev && seg.start < prev.end - 1e-6) prev.end = Math.max(prev.end, seg.end);
      else base.push({ ...seg });
    }
  } else {
    const s = num(range?.start, NaN);
    const e = num(range?.end, NaN);
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) base = [{ start: s, end: e }];
  }

  const active = mergeIntervals(
    (Array.isArray(cuts) ? cuts : [])
      .filter((c) => c && c.enabled !== false)
      .map((c) => ({ start: Number(c.start), end: Number(c.end) }))
  );

  const kept = [];
  for (const seg of base) {
    let cursor = seg.start;
    for (const cut of active) {
      if (cut.end <= cursor || cut.start >= seg.end) continue;
      const cs = Math.max(cursor, cut.start);
      const ce = Math.min(seg.end, cut.end);
      if (cs - cursor >= minPiece) kept.push({ start: cursor, end: cs });
      cursor = Math.max(cursor, ce);
    }
    if (seg.end - cursor >= minPiece) kept.push({ start: cursor, end: seg.end });
  }

  const baseDuration = base.reduce((sum, s) => sum + (s.end - s.start), 0);
  const keptDuration = kept.reduce((sum, s) => sum + (s.end - s.start), 0);
  return {
    segments: kept,
    removedDuration: Math.max(0, baseDuration - keptDuration),
    keptDuration,
  };
}

function hookCandidates(words) {
  const list = sortedValidWords(words);
  if (!list.length) return [];
  const enriched = list.map((w) => ({
    ...w,
    text: wordText(w.raw),
    norm: normalizeWord(w.raw),
  }));

  const groups = [];
  let current = [enriched[0]];
  for (let i = 1; i < enriched.length; i += 1) {
    const prev = enriched[i - 1];
    const w = enriched[i];
    if (w.start - prev.end >= 0.55 || /[.!?…]\s*$/u.test(prev.text)) {
      groups.push(current);
      current = [w];
    } else {
      current.push(w);
    }
  }
  groups.push(current);

  let candidates = groups
    .map((g) => ({ start: g[0].start, end: g[g.length - 1].end, words: g }))
    .filter((g) => g.words.length >= 3 && g.end - g.start >= 1.2);

  if (!candidates.length) {
    for (let i = 0; i < enriched.length; i += 1) {
      let j = i;
      while (j + 1 < enriched.length && (j - i + 1 < 3 || enriched[j + 1].end - enriched[i].start < 1.2)) j += 1;
      const g = enriched.slice(i, j + 1);
      if (g.length >= 3 && g[g.length - 1].end - g[0].start >= 1.2) {
        candidates.push({ start: g[0].start, end: g[g.length - 1].end, words: g });
      }
    }
  }
  return candidates;
}

function suggestHook(words) {
  const candidates = hookCandidates(words);
  if (!candidates.length) return null;
  const strong = candidates.find((c) => c.words.some((w) => HOOK_KEYWORDS.includes(w.norm)));
  const chosen = strong || candidates[0];
  const label = chosen.words.map((w) => w.text).filter(Boolean).join(" ").trim();
  return {
    start: chosen.start,
    end: Math.min(chosen.start + 2.5, chosen.end),
    fullEnd: chosen.end,
    text: label,
    strong: Boolean(strong),
  };
}

function mergeTinyAdjacent(pieces, minPiece) {
  const out = [];
  for (const p of pieces) {
    const prev = out[out.length - 1];
    if (
      prev
      && Math.abs(prev.end - p.start) <= 1e-6
      && (prev.end - prev.start < minPiece || p.end - p.start < minPiece)
    ) {
      prev.start = Math.min(prev.start, p.start);
      prev.end = Math.max(prev.end, p.end);
    } else {
      out.push({ ...p });
    }
  }
  return out;
}

function applyHookBoost({ segments = [], words = [], hookStart = null, hookSeconds = 2.5, minPiece: minPieceOpt } = {}) {
  const minPiece = Math.max(0.05, num(minPieceOpt, DEFAULT_OPTIONS.minPiece));
  const minKeepPiece = Math.max(0.25, minPiece);
  const base = (Array.isArray(segments) ? segments : [])
    .map((s) => ({ start: Number(s?.start), end: Number(s?.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const unchanged = {
    segments: base.map((s) => ({ ...s })),
    moved: null,
    movedDuration: 0,
    alreadyAtFront: false,
  };
  if (!base.length) return unchanged;

  const firstStart = base[0].start;
  const maxEnd = Math.max(...base.map((s) => s.end));
  const seconds = Math.max(0, num(hookSeconds, 2.5));

  let hStart = hookStart === null || hookStart === undefined || hookStart === "" ? NaN : num(hookStart, NaN);
  if (!Number.isFinite(hStart)) {
    const candidates = hookCandidates(words);
    const strong = candidates.find((c) => c.words.some((w) => HOOK_KEYWORDS.includes(w.norm)));
    const chosen = strong || candidates[0] || null;
    if (!chosen) return unchanged;
    hStart = chosen.start;
  }

  if (hStart <= firstStart + 0.05) {
    return { ...unchanged, alreadyAtFront: true };
  }
  if (hStart >= maxEnd) return unchanged;

  const hEnd = Math.min(hStart + seconds, maxEnd);
  const hookPieces = [];
  const restPieces = [];
  for (const seg of base) {
    const cs = Math.max(seg.start, hStart);
    const ce = Math.min(seg.end, hEnd);
    if (ce > cs + 1e-6) hookPieces.push({ start: cs, end: ce });
    if (seg.start < hStart) restPieces.push({ start: seg.start, end: Math.min(seg.end, hStart) });
    if (seg.end > hEnd) restPieces.push({ start: Math.max(seg.start, hEnd), end: seg.end });
  }
  if (!hookPieces.length) return unchanged;

  const label = sortedValidWords(words)
    .filter((w) => w.end > hStart && w.start < hEnd)
    .map((w) => wordText(w.raw).trim())
    .filter(Boolean)
    .join(" ");

  /* Kanca sınırında bölününce tek başına kalan 0,25 sn altı yetim parçalar
     render'da (minDuration) düşürülür ve ses/SRT kayması yaratır; burada eliyoruz. */
  const cleanPieces = (pieces) => {
    const merged = mergeTinyAdjacent(pieces, minPiece);
    const filtered = merged.filter((p) => p.end - p.start >= minKeepPiece - 1e-6);
    return filtered.length ? filtered : merged.filter((p) => p.end - p.start >= 0.1 - 1e-6);
  };
  const finalSegments = [
    ...cleanPieces(hookPieces),
    ...cleanPieces(restPieces),
  ];
  const movedDuration = hookPieces.reduce((sum, s) => sum + (s.end - s.start), 0);
  return {
    segments: finalSegments,
    moved: { start: hStart, end: hEnd, label },
    movedDuration,
    alreadyAtFront: false,
  };
}

function overlaps(seg, item, startPad = 0.02, endPad = 0.02) {
  const cs = Math.max(seg.start, item.start);
  const ce = Math.min(seg.end, item.end);
  return ce - cs >= 0.02 && item.end > seg.start + startPad && item.start < seg.end - endPad;
}

function keptSourceWords(words, segments) {
  const list = (Array.isArray(words) ? words : []).map((w, index) => ({ index, w }));
  const segs = (Array.isArray(segments) ? segments : [])
    .map((s) => ({ start: Number(s?.start), end: Number(s?.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
  const seen = new Set();
  const out = [];
  for (const seg of segs) {
    for (const { index, w } of list) {
      if (seen.has(index)) continue;
      const ws = Number(w?.start);
      const we = Number(w?.end);
      if (!Number.isFinite(ws) || !Number.isFinite(we)) continue;
      if (!overlaps(seg, { start: ws, end: we })) continue;
      seen.add(index);
      out.push({ ...w, start: Math.max(seg.start, ws), end: Math.min(seg.end, we) });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

function keptSourceSentences(sentences, segments) {
  const list = (Array.isArray(sentences) ? sentences : []).map((s, index) => ({ index, s }));
  const segs = (Array.isArray(segments) ? segments : [])
    .map((s) => ({ start: Number(s?.start), end: Number(s?.end) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start);
  const seen = new Set();
  const out = [];
  for (const seg of segs) {
    for (const { index, s } of list) {
      if (seen.has(index)) continue;
      const ss = Number(s?.start);
      const se = Number(s?.end);
      if (!Number.isFinite(ss) || !Number.isFinite(se)) continue;
      const cs = Math.max(seg.start, ss);
      const ce = Math.min(seg.end, se);
      if (ce - cs < 0.05) continue;
      if (!overlaps(seg, { start: ss, end: se }, 0, 0)) continue;
      seen.add(index);
      out.push({ ...s, start: cs, end: ce });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

function parseSilencedetect(stderr, offset = 0, duration = Infinity) {
  const shift = num(offset, 0);
  const cap = num(duration, Infinity);
  const out = [];
  let pending = null;

  for (const line of String(stderr ?? "").split(/\r?\n/)) {
    const startMatch = line.match(/silence_start:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
    const endMatch = line.match(/silence_end:\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
    if (startMatch) {
      const t = Number(startMatch[1]);
      pending = Number.isFinite(t) ? t : null;
    }
    if (endMatch) {
      const e = Number(endMatch[1]);
      if (pending !== null && Number.isFinite(e)) {
        const start = Math.max(0, pending + shift);
        const end = Math.min(cap, e + shift);
        if (end > start) out.push({ start, end });
      }
      pending = null;
    }
  }
  /* Eşleşmeyen son silence_start yoksayılır. */
  return out;
}

function ffmpegPath() {
  try {
    const { FFMPEG } = require("./media");
    if (FFMPEG) return FFMPEG;
  } catch {}
  return path.join(__dirname, "..", "..", "tools", "ffmpeg.exe");
}

async function detectSilencesFfmpeg(filePath, { start = 0, duration, noiseDb = -38, minSilence = 0.75, signal } = {}) {
  const ffmpeg = ffmpegPath();
  const ss = num(start, 0);
  const len = num(duration, NaN);
  const args = ["-hide_banner", "-nostdin", "-ss", String(ss)];
  if (Number.isFinite(len)) args.push("-t", String(len));
  args.push(
    "-i", filePath,
    "-af", `silencedetect=noise=${noiseDb}dB:d=${minSilence}`,
    "-f", "null", "-"
  );

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(ffmpeg, args, { windowsHide: true });
    } catch (e) {
      return reject(new Error(`ffmpeg başlatılamadı: ${e.message}`));
    }

    let stderr = "";
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const onAbort = () => {
      try { child.kill("SIGKILL"); } catch {}
      fail(new Error("Sessizlik analizi iptal edildi."));
    };
    if (signal) {
      if (signal.aborted) {
        try { child.kill("SIGKILL"); } catch {}
        return fail(new Error("Sessizlik analizi iptal edildi."));
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 40000) stderr = stderr.slice(-20000);
    });
    child.on("error", (e) => {
      if (signal) signal.removeEventListener("abort", onAbort);
      fail(new Error(`ffmpeg başlatılamadı: ${e.message}`));
    });
    child.on("close", (code) => {
      if (signal) signal.removeEventListener("abort", onAbort);
      if (settled) return;
      if (code !== 0) return fail(new Error(`ffmpeg hatası (kod ${code}):\n${stderr.trim().split(/\r?\n/).slice(-10).join("\n")}`));
      settled = true;
      const cap = Number.isFinite(len) ? ss + len : Infinity;
      resolve(parseSilencedetect(stderr, ss, cap));
    });
  });
}

module.exports = {
  FILLER_WORDS,
  DEFAULT_OPTIONS,
  normalizeWord,
  detectFillers,
  detectSilences,
  findCleanupCandidates,
  computeKeptSegments,
  applyHookBoost,
  suggestHook,
  keptSourceWords,
  keptSourceSentences,
  parseSilencedetect,
  detectSilencesFfmpeg,
};
