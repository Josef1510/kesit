"use strict";

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function normalizeSegments(input, { min = 0, max = Infinity, minDuration = 0.5, maxSegments = 80, preserveOrder = false } = {}) {
  const list = Array.isArray(input) ? input : [];
  if (preserveOrder) {
    const ordered = [];
    for (const item of list) {
      const start = clamp(Number(item?.start), min, max);
      const end = clamp(Number(item?.end), min, max);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < Math.max(0.05, minDuration)) continue;
      ordered.push({ start, end });
      if (ordered.length >= maxSegments) break;
    }
    return ordered;
  }
  const out = [];
  for (const item of list) {
    const start = clamp(Number(item?.start), min, max);
    const end = clamp(Number(item?.end), min, max);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 0.05) continue;
    out.push({ start, end });
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const seg of out) {
    const prev = merged[merged.length - 1];
    /* Bölme ile oluşan bitişik parçaları birleştirme; sadece gerçek çakışmaları birleştir. */
    if (prev && seg.start < prev.end - 1e-6) prev.end = Math.max(prev.end, seg.end);
    else merged.push({ ...seg });
  }
  const cleaned = merged
    .map((seg) => ({ start: clamp(seg.start, min, max), end: clamp(seg.end, min, max) }))
    .filter((seg) => seg.end - seg.start >= minDuration)
    .slice(0, maxSegments);
  return cleaned;
}

function segmentsDuration(segments) {
  return (Array.isArray(segments) ? segments : []).reduce((sum, s) => sum + Math.max(0, (Number(s.end) || 0) - (Number(s.start) || 0)), 0);
}

function mapSourceToOutput(segments, time) {
  let offset = 0;
  for (const seg of segments || []) {
    const start = Number(seg.start) || 0;
    const end = Number(seg.end) || 0;
    if (time < start - 0.02) return null;
    if (time <= end + 0.02) return offset + (clamp(time, start, end) - start);
    offset += Math.max(0, end - start);
  }
  return null;
}

function remapWords(words, segments, speed = 1) {
  const out = [];
  let offset = 0;
  for (const seg of segments || []) {
    const start = Number(seg.start) || 0;
    const end = Number(seg.end) || 0;
    for (const w of Array.isArray(words) ? words : []) {
      const ws = Number(w.start);
      const we = Number(w.end);
      if (!Number.isFinite(ws) || !Number.isFinite(we)) continue;
      if (we <= start + 0.02 || ws >= end - 0.02) continue;
      const cs = Math.max(start, ws);
      const ce = Math.min(end, we);
      if (ce - cs < 0.02) continue;
      out.push({
        ...w,
        start: offset + (cs - start) / speed,
        end: offset + (ce - start) / speed,
      });
    }
    offset += Math.max(0, (end - start) / speed);
  }
  return out;
}

function remapSentences(sentences, segments, speed = 1) {
  const out = [];
  let offset = 0;
  for (const seg of segments || []) {
    const start = Number(seg.start) || 0;
    const end = Number(seg.end) || 0;
    for (const s of Array.isArray(sentences) ? sentences : []) {
      const ss = Number(s.start);
      const se = Number(s.end);
      if (!Number.isFinite(ss) || !Number.isFinite(se)) continue;
      if (se <= start || ss >= end) continue;
      const cs = Math.max(start, ss);
      const ce = Math.min(end, se);
      if (ce - cs < 0.05) continue;
      out.push({ ...s, start: offset + (cs - start) / speed, end: offset + (ce - start) / speed });
    }
    offset += Math.max(0, (end - start) / speed);
  }
  return out;
}

function splitSegmentAt(segments, time, minDuration = 0.35) {
  const list = normalizeSegments(segments, { min: 0, max: Infinity, minDuration: 0.05 });
  const t = Number(time);
  if (!Number.isFinite(t)) return list;
  const out = [];
  let did = false;
  for (const seg of list) {
    if (!did && t > seg.start + minDuration && t < seg.end - minDuration) {
      out.push({ start: seg.start, end: t }, { start: t, end: seg.end });
      did = true;
    } else {
      out.push({ ...seg });
    }
  }
  return did ? normalizeSegments(out, { min: 0, max: Infinity, minDuration: 0.05 }) : list;
}

function removeSegmentAt(segments, time) {
  const list = normalizeSegments(segments, { min: 0, max: Infinity, minDuration: 0.05 });
  if (list.length <= 1) return list;
  const t = Number(time);
  return list.filter((seg) => !(t >= seg.start - 0.01 && t <= seg.end + 0.01));
}

function keepOnlySegmentAt(segments, time) {
  const list = normalizeSegments(segments, { min: 0, max: Infinity, minDuration: 0.05 });
  const t = Number(time);
  const found = list.find((seg) => t >= seg.start - 0.01 && t <= seg.end + 0.01);
  return found ? [found] : list.slice(0, 1);
}

module.exports = {
  normalizeSegments,
  segmentsDuration,
  mapSourceToOutput,
  remapWords,
  remapSentences,
  splitSegmentAt,
  removeSegmentAt,
  keepOnlySegmentAt,
};
