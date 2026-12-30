import React, { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../lib/icons.jsx";
import { checkClipRules, fixClipMetadata } from "../lib/campaign-helpers.js";
import "../editor.css";

function fmtSec(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0.00";
  return n.toFixed(2);
}

function fmtClock(seconds) {
  const n = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  const ms = Math.floor((n % 1) * 10);
  return `${m}:${String(s).padStart(2, "0")}.${ms}`;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function uniqSorted(nums) {
  return [...new Set(nums.filter((n) => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
}

function parseTags(value) {
  return String(value || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/* Yerel başlık önerileri — dış servis veya API anahtarı kullanmaz. */
function suggestTitles(title, words) {
  const base = String(title || "").replace(/\s+/g, " ").trim();
  const hookWord = String(words?.[0]?.word || words?.[0]?.text || "").trim();
  if (!base) return [];
  const clean = base.replace(/[.!?…]+$/u, "");
  return [
    `${clean} — sıradan görüntüden güçlü an`,
    `${hookWord ? `${hookWord.toLocaleUpperCase("tr")} — ` : ""}${clean}`,
    `${clean} · Kesit ile tek tıkla`,
  ].map((item) => item.slice(0, 100));
}

function normSegments(input, minBound, maxBound, fallbackStart, fallbackEnd, preserveOrder = false) {
  const raw = Array.isArray(input) && input.length ? input : [{ start: fallbackStart, end: fallbackEnd }];
  const segs = raw
    .map((s) => {
      const start = clamp(Number(s?.start), minBound, maxBound);
      const end = clamp(Number(s?.end), minBound, maxBound);
      return { start, end };
    })
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end - s.start >= 0.25);
  if (preserveOrder) {
    if (segs.length) return segs.map((s) => ({ ...s }));
  } else {
    segs.sort((a, b) => a.start - b.start || a.end - b.end);
  }
  const merged = [];
  for (const seg of segs) {
    const prev = merged[merged.length - 1];
    /* Bölme ile oluşan bitişik parçaları birleştirme; sadece gerçek çakışmaları birleştir. */
    if (prev && seg.start < prev.end - 1e-6) prev.end = Math.max(prev.end, seg.end);
    else merged.push({ ...seg });
  }
  if (!merged.length) {
    const s = clamp(Number(fallbackStart) || minBound, minBound, Math.max(minBound, maxBound - 0.5));
    const e = clamp(Number(fallbackEnd) || s + 1, s + 0.5, maxBound);
    return [{ start: s, end: Math.max(e, s + 0.5) }];
  }
  return merged;
}

function segmentsDuration(segs) {
  return (Array.isArray(segs) ? segs : []).reduce((sum, s) => sum + Math.max(0, (Number(s.end) || 0) - (Number(s.start) || 0)), 0);
}

function outputToSourceTime(segs, outTime, speed) {
  let remain = Math.max(0, Number(outTime) || 0) * Math.max(0.25, Number(speed) || 1);
  for (const seg of segs || []) {
    const dur = Math.max(0, (Number(seg.end) || 0) - (Number(seg.start) || 0));
    if (remain <= dur) return (Number(seg.start) || 0) + remain;
    remain -= dur;
  }
  const last = (segs || [])[Math.max(0, (segs || []).length - 1)];
  return last ? Number(last.end) || 0 : (segs?.[0]?.start || 0);
}

function sourceToOutputTime(segs, sourceTime, speed) {
  let offset = 0;
  const t = Number(sourceTime) || 0;
  for (const seg of segs || []) {
    const s = Number(seg.start) || 0;
    const e = Number(seg.end) || 0;
    if (t < s) return offset / Math.max(0.25, Number(speed) || 1);
    if (t <= e) return (offset + (t - s)) / Math.max(0.25, Number(speed) || 1);
    offset += Math.max(0, e - s);
  }
  return null;
}

function normalizeEdit(clip, minBound, maxBound) {
  const start = clamp(Number(clip?.start) || 0, minBound, maxBound);
  const end = clamp(Number(clip?.end) || start + (Number(clip?.duration) || 1), start + 0.5, maxBound);
  const words = Array.isArray(clip?.words) ? clip.words : [];
  const preserveSegmentOrder = Boolean(clip?.preserveSegmentOrder || clip?.preserveOrder);
  const segments = normSegments(clip?.segments, minBound, maxBound, start, end, preserveSegmentOrder);
  return {
    start: segments[0]?.start ?? start,
    end: segments[segments.length - 1]?.end ?? end,
    segments,
    preserveSegmentOrder,
    removedWords: uniqSorted((Array.isArray(clip?.removedWords) ? clip.removedWords : [])).filter((i) => i < words.length),
    captionTiming: clamp(Number.isFinite(clip?.captionTiming) ? clip.captionTiming : 0, -0.5, 0.5),
    captions: clip?.captions !== false,
    title: typeof clip?.title === "string" ? clip.title : "",
    description: typeof clip?.description === "string" ? clip.description : "",
    hashtagsText: (Array.isArray(clip?.hashtags) ? clip.hashtags : []).join(", "),
    tagsText: (Array.isArray(clip?.tags) ? clip.tags : []).join(", "),
    coverTime: Number.isFinite(Number(clip?.coverTime)) ? Number(clip.coverTime) : null,
    speed: clamp(Number(clip?.speed) || 1, 0.5, 2),
    coverTitleText: typeof clip?.coverTitleText === "string" ? clip.coverTitleText : "",
    overlayCta: typeof clip?.overlayCta === "string" ? clip.overlayCta : "",
    ctaApplied: clip?.ctaApplied !== false,
    safeZone: clip?.safeZone !== undefined ? Boolean(clip.safeZone) : true,
    safeZoneShiftCaptions: clip?.safeZoneShiftCaptions !== false,
    aspect: clip?.aspect || "",
  };
}

export default function Editor({ clip, projectDir, api, onBack, onDone, busy, setBusy, sourceDuration, rules, settings, onUpdateSettings }) {
  const videoRef = useRef(null);
  const timelineRef = useRef(null);
  const words = useMemo(() => (Array.isArray(clip?.words) ? clip.words : []), [clip]);
  const baseStart = Number(clip?.start) || 0;
  const baseEnd = Number(clip?.end) || (baseStart + (Number(clip?.duration) || 0));
  const isManual = Boolean(clip?._manual) || Number(clip?.index) < 0;
  const fullDur = Number(sourceDuration) > 0 ? Number(sourceDuration) : (isManual ? Math.max(baseEnd + 600, 3600) : baseEnd + 10);
  const minBound = isManual ? 0 : Math.max(0, baseStart - 10);
  const maxBound = isManual ? fullDur : Math.min(fullDur, baseEnd + 10);

  const [edit, setEdit] = useState(() => normalizeEdit(clip, minBound, maxBound));
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(Number(clip?.duration) || 0);
  const [search, setSearch] = useState("");
  const [replaceFrom, setReplaceFrom] = useState("");
  const [replaceTo, setReplaceTo] = useState("");
  const [replaceMsg, setReplaceMsg] = useState("");
  const [status, setStatus] = useState({ kind: "", text: "" });
  const [activeSeg, setActiveSeg] = useState(0);
  const [drag, setDrag] = useState(null); // { kind:'start'|'end'|'playhead', segIndex }
  const [zoom, setZoom] = useState(1);
  const [snapOn, setSnapOn] = useState(true);
  const [suggestions, setSuggestions] = useState([]);
  const [showSafeZone, setShowSafeZone] = useState(settings?.safeZone !== false);
  const historyRef = useRef([]);

  const applyEdit = (updater) => {
    setEdit((prevState) => {
      historyRef.current.push(prevState);
      if (historyRef.current.length > 60) historyRef.current.shift();
      const prev = prevState;
      const next = typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
      const segs = normSegments(next.segments || prev.segments, minBound, maxBound, next.start ?? prev.start, next.end ?? prev.end, Boolean(next.preserveSegmentOrder ?? prev.preserveSegmentOrder));
      next.segments = segs;
      next.start = segs[0].start;
      next.end = segs[segs.length - 1].end;
      return next;
    });
  };
  const undoEdit = () => {
    setStatus({ kind: "", text: "" });
    setEdit((prevState) => {
      const last = historyRef.current.pop();
      return last || prevState;
    });
  };

  useEffect(() => {
    setEdit(normalizeEdit(clip, minBound, maxBound));
    setCurrentTime(0);
    setVideoDuration(Number(clip?.duration) || 0);
    setStatus({ kind: "", text: "" });
    setReplaceMsg("");
    setSearch("");
    setReplaceFrom("");
    setReplaceTo("");
    setActiveSeg(0);
    historyRef.current = [];
  }, [clip?.index, clip?.output, minBound, maxBound]);

  const duration = Math.max(0, segmentsDuration(edit.segments) / Math.max(0.25, Number(edit.speed) || 1));

  /* Kampanya modunda düzenleme sırasında canlı kural kontrolü (yerel, anında). */
  const liveCheck = useMemo(() => (rules?.enabled
    ? checkClipRules({
      title: edit.title,
      description: edit.description,
      hashtags: parseTags(edit.hashtagsText),
      tags: parseTags(edit.tagsText),
      duration,
      start: edit.start,
      end: edit.end,
      overlayCta: edit.overlayCta,
      ctaApplied: edit.ctaApplied,
      logoApplied: Boolean(clip?.logoApplied || clip?.watermark),
      watermark: Boolean(clip?.watermark || clip?.logoApplied),
      music: Boolean(clip?.music || clip?.musicApplied),
      aspect: edit.aspect || clip?.aspect || "",
      width: clip?.width,
      height: clip?.height,
    }, { ...rules, enabled: true })
    : null), [rules, edit.title, edit.description, edit.hashtagsText, edit.tagsText, edit.overlayCta, edit.ctaApplied, edit.aspect, duration, edit.start, edit.end, clip]);

  const autoFixRules = () => {
    if (!rules) return;
    const fixed = fixClipMetadata({
      ...clip,
      title: edit.title,
      description: edit.description,
      hashtags: parseTags(edit.hashtagsText),
      tags: parseTags(edit.tagsText),
      duration,
      start: edit.start,
      end: edit.end,
      overlayCta: edit.overlayCta,
      ctaApplied: edit.ctaApplied,
    }, { ...rules, enabled: true });
    const overlayCta = edit.overlayCta || String(rules.ctaText || "");
    applyEdit({
      title: fixed.title,
      description: fixed.description,
      hashtagsText: (fixed.hashtags || []).join(", "),
      tagsText: (fixed.tags || []).join(", "),
      overlayCta,
      ctaApplied: overlayCta ? true : edit.ctaApplied,
    });
    setStatus({ kind: "ok", text: "Metin, hashtag, etiket, kalıp ve etiketler kurallara göre onarıldı; kaydetmek için yeniden render et." });
  };
  const removedCount = edit.removedWords.length;
  // Map current preview playback (existing rendered file) to source time using ORIGINAL clip segments/speed.
  const originalSegments = normSegments(clip?.segments, 0, Number.MAX_SAFE_INTEGER, baseStart, baseEnd, Boolean(clip?.preserveSegmentOrder || clip?.preserveOrder));
  const originalSpeed = Number(clip?.speed) || 1;
  const sourcePlayTime = outputToSourceTime(originalSegments, currentTime, originalSpeed);
  const absPlayTime = Number.isFinite(sourcePlayTime) ? sourcePlayTime : (baseStart + (Number(currentTime) || 0) * originalSpeed);

  useEffect(() => {
    const onKey = (event) => {
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = String(event.key || "").toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        undoEdit();
        return;
      }
      if (busy) return;
      if (key === "s") {
        event.preventDefault();
        splitAtPlayhead();
      } else if (key === "delete" || key === "backspace") {
        event.preventDefault();
        deleteActiveSegment();
      } else if (key === "arrowleft" || key === "arrowright") {
        event.preventDefault();
        const step = event.shiftKey ? 1 : 0.1;
        seekToSource(clamp(absPlayTime + (key === "arrowright" ? step : -step), 0, maxBound), false);
      } else if (key === " ") {
        event.preventDefault();
        const v = videoRef.current;
        if (!v) return;
        if (v.paused) v.play().catch(() => {});
        else v.pause();
      } else if (key === "k") {
        event.preventDefault();
        applyCover();
      } else if (key === "+" || key === "=") {
        setZoom((value) => Math.min(3, Number((value + 0.5).toFixed(1))));
      } else if (key === "-") {
        setZoom((value) => Math.max(1, Number((value - 0.5).toFixed(1))));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [absPlayTime, activeSeg, busy, duration, edit, maxBound]);

  const filteredWords = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr");
    const list = words.map((w, i) => ({ w, i }));
    if (!q) return list;
    return list.filter(({ w }) => String(w?.word || w?.text || "").toLocaleLowerCase("tr").includes(q));
  }, [words, search]);

  const setStart = (value) => {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return;
    applyEdit((prev) => {
      const segs = prev.segments.map((s, i) => i === 0 ? { ...s, start: clamp(raw, minBound, Math.min(s.end - 0.25, maxBound - 0.25)) } : s);
      return { ...prev, segments: segs };
    });
  };
  const setEnd = (value) => {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return;
    applyEdit((prev) => {
      const last = prev.segments.length - 1;
      const segs = prev.segments.map((s, i) => i === last ? { ...s, end: clamp(raw, Math.max(s.start + 0.25, minBound + 0.25), maxBound) } : s);
      return { ...prev, segments: segs };
    });
  };
  const resetRange = () => applyEdit((prev) => ({ ...prev, segments: [{ start: baseStart, end: baseEnd }] }));
  const setHereAsStart = () => setStart(absPlayTime);
  const setHereAsEnd = () => setEnd(absPlayTime);

  const seekToSource = (sourceTime, play = true) => {
    const v = videoRef.current;
    if (!v) return;
    const out = sourceToOutputTime(edit.segments, sourceTime, edit.speed);
    const target = out == null ? clamp((sourceTime - edit.start) / Math.max(0.25, Number(edit.speed) || 1), 0, Math.max(0, v.duration || duration || 0)) : clamp(out, 0, Math.max(0, v.duration || duration || 0));
    v.currentTime = target;
    if (play) v.play().catch(() => {});
  };

  const seekToWord = (word) => {
    if (!word) return;
    seekToSource(Number(word.start) || 0, true);
  };

  const toggleWord = (index) => {
    applyEdit((prev) => {
      const has = prev.removedWords.includes(index);
      const removedWords = has
        ? prev.removedWords.filter((i) => i !== index)
        : uniqSorted([...prev.removedWords, index]);
      return { ...prev, removedWords };
    });
  };

  const restoreWords = () => applyEdit((prev) => ({ ...prev, removedWords: [] }));

  const applyCover = () => {
    applyEdit((prev) => ({ ...prev, coverTime: Number(Number(currentTime).toFixed(2)) }));
    setStatus({ kind: "ok", text: `Kapak zamanı ayarlandı: ${fmtClock(currentTime)}. Kaydetmek için "Yeniden render" et.` });
  };

  const clearCover = () => {
    applyEdit((prev) => ({ ...prev, coverTime: null }));
    setStatus({ kind: "", text: "" });
  };

  const doReplace = () => {
    const from = String(replaceFrom || "");
    if (!from) {
      setReplaceMsg("Değiştirilecek metni yaz.");
      return;
    }
    let count = 0;
    const replaceIn = (text) => {
      const src = String(text || "");
      if (!src.includes(from)) return src;
      const parts = src.split(from);
      count += parts.length - 1;
      return parts.join(replaceTo);
    };
    applyEdit((prev) => ({
      ...prev,
      title: replaceIn(prev.title),
      description: replaceIn(prev.description),
      hashtagsText: replaceIn(prev.hashtagsText),
      tagsText: replaceIn(prev.tagsText),
    }));
    setReplaceMsg(count > 0 ? `${count} yerde değiştirildi.` : "Eşleşme bulunamadı.");
  };

  const splitAtPlayhead = () => {
    const t = absPlayTime;
    const can = edit.segments.some((seg) => t > seg.start + 0.35 && t < seg.end - 0.35);
    if (!can) {
      setStatus({ kind: "warn", text: "Bölmek için playhead’i bir parçanın ortasına getir." });
      return;
    }
    applyEdit((prev) => {
      const segs = [];
      let split = false;
      for (const seg of prev.segments) {
        if (!split && t > seg.start + 0.35 && t < seg.end - 0.35) {
          segs.push({ start: seg.start, end: Number(t.toFixed(3)) }, { start: Number(t.toFixed(3)), end: seg.end });
          split = true;
        } else segs.push({ ...seg });
      }
      return split ? { ...prev, segments: segs } : prev;
    });
    setStatus({ kind: "ok", text: "Bölündü. İstersen parçayı silebilirsin." });
  };

  function splitHappened(segs, t) {
    return (segs || []).some((seg) => t > seg.start + 0.35 && t < seg.end - 0.35);
  }

  const deleteActiveSegment = () => {
    applyEdit((prev) => {
      if (prev.segments.length <= 1) return prev;
      const t = absPlayTime;
      const idx = prev.segments.findIndex((s, i) => i === activeSeg || (t >= s.start - 0.02 && t <= s.end + 0.02));
      const del = idx >= 0 ? idx : 0;
      const segs = prev.segments.filter((_, i) => i !== del);
      return { ...prev, segments: segs.length ? segs : prev.segments };
    });
    setActiveSeg((i) => Math.max(0, i - 1));
  };

  const keepOnlyActive = () => {
    const t = absPlayTime;
    applyEdit((prev) => {
      const idx = prev.segments.findIndex((s, i) => i === activeSeg || (t >= s.start - 0.02 && t <= s.end + 0.02));
      const seg = prev.segments[idx] || prev.segments[0];
      return seg ? { ...prev, segments: [seg] } : prev;
    });
    setActiveSeg(0);
  };

  const timeFromClientX = (clientX) => {
    const el = timelineRef.current;
    if (!el) return minBound;
    const r = el.getBoundingClientRect();
    const ratio = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    return minBound + ratio * Math.max(0.5, maxBound - minBound);
  };

  const snapTime = (value) => {
    const t = Number(value);
    if (!snapOn || !Number.isFinite(t)) return t;
    const marks = [
      minBound, maxBound,
      ...edit.segments.flatMap((seg) => [seg.start, seg.end]),
      ...words.flatMap((word) => [Number(word.start), Number(word.end)]).filter(Number.isFinite),
    ];
    let best = t;
    let distance = 0.14;
    for (const mark of marks) {
      const diff = Math.abs(mark - t);
      if (diff < distance) {
        distance = diff;
        best = mark;
      }
    }
    return Number(best.toFixed(3));
  };

  useEffect(() => {
    if (!drag) return;
    const onMove = (e) => {
      const t = snapTime(timeFromClientX(e.clientX));
      if (drag.kind === "playhead") {
        seekToSource(t, false);
        return;
      }
      applyEdit((prev) => {
        const segs = prev.segments.map((s, i) => {
          if (i !== drag.segIndex) return s;
          const lo = prev.preserveSegmentOrder ? minBound : (prev.segments[i - 1]?.end ?? minBound);
          const hi = prev.preserveSegmentOrder ? maxBound : (prev.segments[i + 1]?.start ?? maxBound);
          if (drag.kind === "start") return { ...s, start: clamp(t, Math.min(lo, s.end - 0.25), s.end - 0.25) };
          if (drag.kind === "end") return { ...s, end: clamp(t, s.start + 0.25, Math.max(hi, s.start + 0.25)) };
          return s;
        });
        return { ...prev, segments: segs };
      });
    };
    const onUp = () => setDrag(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
  }, [drag, minBound, maxBound, edit.segments, edit.speed, snapOn, words]);

  const timelineWidth = Math.max(1, maxBound - minBound);
  const toPct = (t) => `${clamp(((Number(t) - minBound) / timelineWidth) * 100, 0, 100)}%`;

  const handleRender = async () => {
    const segs = normSegments(edit.segments, minBound, maxBound, edit.start, edit.end, Boolean(edit.preserveSegmentOrder));
    const outDur = segmentsDuration(segs) / Math.max(0.25, Number(edit.speed) || 1);
    if (!(outDur > 0.5)) {
      setStatus({ kind: "err", text: "Klip en az 0.5 saniye olmalı." });
      return;
    }
    setStatus({ kind: "", text: "" });
    try {
      if (setBusy) setBusy(true);
      const payload = {
        start: Number(segs[0].start),
        end: Number(segs[segs.length - 1].end),
        segments: segs,
        preserveOrder: Boolean(edit.preserveSegmentOrder),
        removedWords: edit.removedWords,
        captionTiming: Number(edit.captionTiming) || 0,
        captions: Boolean(edit.captions),
        title: String(edit.title || "").trim(),
        description: String(edit.description || "").trim(),
        hashtags: parseTags(edit.hashtagsText),
        tags: parseTags(edit.tagsText),
        coverTime: Number.isFinite(Number(edit.coverTime)) ? Number(edit.coverTime) : null,
        coverTitleText: String(edit.coverTitleText || "").trim(),
        speed: Number(edit.speed) || 1,
        overlayCta: String(edit.overlayCta || ""),
        ctaApplied: edit.overlayCta ? true : edit.ctaApplied !== false,
        safeZone: Boolean(edit.safeZone),
        safeZoneShiftCaptions: Boolean(edit.safeZoneShiftCaptions),
        ...(edit.aspect ? { aspect: edit.aspect } : {}),
      };
      const res = await api.rerenderClip(projectDir, clip.index, payload);
      if (!res?.ok) {
        setStatus({ kind: "err", text: res?.message || "Render başarısız." });
        return;
      }
      setStatus({ kind: "ok", text: "Klip yeniden render edildi." });
      if (onDone) onDone(res.clip);
    } catch (error) {
      setStatus({ kind: "err", text: error?.message || "Render başarısız." });
    } finally {
      if (setBusy) setBusy(false);
    }
  };

  const copyClip = async () => {
    const res = await api?.clipboardWrite?.(clip?.output || "");
    if (res === true || res?.ok) {
      setStatus({ kind: "ok", text: "Klip dosya yolu kopyalandı." });
    }
  };

  const hasClip = Boolean(clip?.output);
  const segCount = edit.segments.length;

  return (
    <div className="ed">
      <div className="ed-top">
        <button type="button" className="btn ghost" onClick={onBack} disabled={busy}>
          <Icon name="arrow-left" size={14} />
          <span>Geri</span>
        </button>
        <div className="ed-top-center">
          <p className="eyebrow">Klip düzenle</p>
          <h2 className="ed-title">{edit.title || "Klip"}</h2>
          <p className="ed-sub">CapCut benzeri basit timeline: parçayı böl, gereksiz kısmı sil, sonra yeniden render et.</p>
        </div>
        <div className="ed-top-actions">
          <button type="button" className="btn subtle" onClick={undoEdit} disabled={busy || !historyRef.current.length} title="Son değişikliği geri al (Ctrl+Z)">
            <Icon name="undo" size={14} />
            <span>Geri al</span>
          </button>
          {hasClip ? (
            <button type="button" className="btn subtle" onClick={copyClip} disabled={busy}>
              <Icon name="copy" size={14} />
              <span>Yolu kopyala</span>
            </button>
          ) : null}
          <button type="button" className={`btn primary ${busy ? "loading" : ""}`} onClick={handleRender} disabled={busy || !hasClip}>
            {busy ? <span className="spinner" /> : <Icon name="sparkle" size={14} />}
            <span>{busy ? "Render ediliyor…" : "Yeniden render et"}</span>
          </button>
        </div>
      </div>

      {status.text ? <p className={`ed-status ${status.kind}`}>{status.text}</p> : null}

      {liveCheck ? (
        <div className={`ed-rule-check ${liveCheck.verdict === "review" ? "review" : liveCheck.ok ? "ok" : "warn"}`}>
          <span className="ed-rule-check-head">
            <Icon name={liveCheck.ok ? "check" : "shield"} size={14} />
            <b>Kalkan: {liveCheck.verdictLabel || (liveCheck.ok ? "Geçti" : "Kaldı")}</b>
            {Number.isFinite(liveCheck.score) ? <span className="shield-score-pill">{Math.round(liveCheck.score)}/100</span> : null}
            <small>Canlı kontrol · {Math.round(duration)} sn</small>
          </span>
          {!liveCheck.ok || liveCheck.manualChecks?.length ? (
            <div className="ed-rule-check-body">
              <span>{liveCheck.notes.join(" · ")}</span>
              <button type="button" className="btn tiny primary" onClick={autoFixRules} disabled={busy}>
                <Icon name="shield" size={12} /> Kurallara uygun düzelt
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="ed-grid">
        <div className="ed-col ed-col-left">
          <div className="card ed-card ed-player-card">
            <div className="ed-player-wrap">
              {clip?.output ? (
                <video
                  ref={videoRef}
                  className="ed-video"
                  src={api.toFileUrl(clip.output)}
                  controls
                  playsInline
                  onLoadedMetadata={(event) => setVideoDuration(event.currentTarget.duration || 0)}
                  onTimeUpdate={(event) => {
                    const t = event.currentTarget.currentTime || 0;
                    setCurrentTime(t);
                    const srcT = outputToSourceTime(originalSegments, t, originalSpeed);
                    const idx = edit.segments.findIndex((s) => srcT >= s.start - 0.02 && srcT <= s.end + 0.02);
                    if (idx >= 0) setActiveSeg(idx);
                  }}
                />
              ) : (
                <div className="ed-no-video">Video bulunamadı</div>
              )}
              {showSafeZone ? (
                <div className="safe-zone-overlay editor-safe-zone" aria-hidden="true">
                  <span className="safe-zone-box" />
                  <span className="safe-zone-tag">Güvenli alan (üst %14 · alt %22 · sağ %14)</span>
                </div>
              ) : null}
            </div>
            <div className="ed-safe-zone-bar">
              <label>
                <input type="checkbox" checked={showSafeZone} onChange={(e) => setShowSafeZone(e.target.checked)} />
                <span>Önizlemede güvenli alan çerçevesi</span>
              </label>
              <label title="Yeniden render edildiğinde TikTok/Reels alt ve yan buton alanına taşmayacak şekilde altyazıları yukarı kaydırır">
                <input
                  type="checkbox"
                  checked={edit.safeZone}
                  onChange={(e) => applyEdit({ safeZone: e.target.checked, ...(e.target.checked ? {} : {}) })}
                />
                <span>Videoya uygula (yeniden render'da)</span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={edit.safeZoneShiftCaptions}
                  onChange={(e) => applyEdit({ safeZoneShiftCaptions: e.target.checked })}
                />
                <span>Altyazıyı yukarı kaydır</span>
              </label>
            </div>
            <div className="ed-player-meta">
              <span>Şu an: <b>{fmtClock(currentTime)}</b></span>
              <span>Kaynak: <b>{fmtClock(absPlayTime)}</b></span>
              <span>Çıkış: <b>{fmtClock(duration)}</b></span>
              <span>Parça: <b>{segCount}</b></span>
            </div>
          </div>

          <section className="card ed-card">
            <div className="ed-card-head">
              <div>
                <h3>Zaman çizelgesi</h3>
                <p className="ed-sub">Playhead’i sürükle; kenarlardan kırp. Kısayollar: <b>S</b> böl, <b>Del</b> sil, <b>Ctrl+Z</b> geri al, <b>←/→</b> kaydır, <b>Boşluk</b> oynat, <b>K</b> kapak.</p>
              </div>
              <div className="ed-range-actions">
                <button type="button" className="btn subtle tiny" onClick={splitAtPlayhead} disabled={busy}><Icon name="scissors" size={13} /> Böl</button>
                <button type="button" className="btn subtle tiny" onClick={deleteActiveSegment} disabled={busy || edit.segments.length <= 1}><Icon name="trash" size={13} /> Parçayı sil</button>
                <button type="button" className="btn ghost tiny" onClick={keepOnlyActive} disabled={busy || edit.segments.length <= 1}>Sadece bunu tut</button>
              </div>
            </div>

            <div className="ed-timeline-tools">
              <label className="ed-snap">
                <input
                  type="checkbox"
                  checked={snapOn}
                  onChange={(event) => setSnapOn(event.target.checked)}
                />
                <span>Kelime sınırlarına yapış</span>
              </label>
              <div className="ed-zoom">
                <button type="button" onClick={() => setZoom((value) => Math.max(1, Number((value - 0.5).toFixed(1))))} aria-label="Uzaklaştır">−</button>
                <span>{zoom.toFixed(1)}× zoom</span>
                <button type="button" onClick={() => setZoom((value) => Math.min(3, Number((value + 0.5).toFixed(1))))} aria-label="Yakınlaştır">+</button>
              </div>
            </div>

            <div className="ed-timeline-scroll">
              <div
                className="ed-timeline"
                ref={timelineRef}
                style={{ width: `${zoom * 100}%` }}
                onPointerDown={(e) => { if (e.target === e.currentTarget || e.target.classList.contains('ed-timeline-bg')) { setDrag({ kind: 'playhead', segIndex: -1 }); seekToSource(snapTime(timeFromClientX(e.clientX)), false); } }}
              >
                <div className="ed-timeline-bg" onPointerDown={(e) => { setDrag({ kind: 'playhead', segIndex: -1 }); seekToSource(snapTime(timeFromClientX(e.clientX)), false); }} />
                {edit.segments.map((seg, i) => (
                  <div
                    key={`${i}-${seg.start.toFixed(2)}`}
                    className={`ed-seg ${i === activeSeg ? "active" : ""}`}
                    style={{ left: toPct(seg.start), width: `calc(${toPct(seg.end)} - ${toPct(seg.start)})` }}
                    onPointerDown={(e) => { e.stopPropagation(); setActiveSeg(i); seekToSource(seg.start + 0.05, false); }}
                    title={`Parça ${i + 1}: ${fmtSec(seg.start)}s - ${fmtSec(seg.end)}s`}
                  >
                    {clip?.thumb ? (
                      <span
                        className="ed-seg-thumbs"
                        style={{ backgroundImage: `url(${api?.mediaUrl?.(clip.thumb) || ""})` }}
                      />
                    ) : null}
                    <span className="ed-seg-handle left" onPointerDown={(e) => { e.stopPropagation(); setActiveSeg(i); setDrag({ kind: 'start', segIndex: i }); }} />
                    <span className="ed-seg-label">#{i + 1} {fmtSec(seg.end - seg.start)}s</span>
                    <span className="ed-seg-handle right" onPointerDown={(e) => { e.stopPropagation(); setActiveSeg(i); setDrag({ kind: 'end', segIndex: i }); }} />
                  </div>
                ))}
                <div className="ed-playhead" style={{ left: toPct(absPlayTime) }}>
                  <span className="ed-playhead-knob" onPointerDown={(e) => { e.stopPropagation(); setDrag({ kind: 'playhead', segIndex: -1 }); }} />
                </div>
              </div>
            </div>
            <div className="ed-range-meta">
              <span>{fmtSec(minBound)}s</span>
              <span>Playhead: {fmtSec(absPlayTime)}s</span>
              <span>{fmtSec(maxBound)}s</span>
            </div>

            <div className="ed-range-head">
              <div>
                <h3>Hassas kırpma</h3>
                <p className="ed-sub">İlk/son parçanın sınırını sayı ile de ayarlayabilirsin.</p>
              </div>
              <span className="ed-range-pill">{fmtSec(duration)} sn</span>
            </div>

            <div className="ed-range-grid">
              <label className="ed-range-field">
                <span>Başlangıç</span>
                <input type="number" min={minBound} max={Math.max(minBound, edit.end - 0.5)} step="0.1" value={fmtSec(edit.start)} onChange={(event) => setStart(event.target.value)} />
              </label>
              <label className="ed-range-field">
                <span>Bitiş</span>
                <input type="number" min={Math.min(maxBound, edit.start + 0.5)} max={maxBound} step="0.1" value={fmtSec(edit.end)} onChange={(event) => setEnd(event.target.value)} />
              </label>
            </div>

            <div className="ed-range-sliders">
              <label className="ed-slider-row">
                <span>Başlangıç</span>
                <input type="range" min={minBound} max={maxBound} step="0.05" value={clamp(edit.start, minBound, maxBound)} onChange={(event) => setStart(event.target.value)} />
                <span className="ed-slider-val">{fmtSec(edit.start)}s</span>
              </label>
              <label className="ed-slider-row">
                <span>Bitiş</span>
                <input type="range" min={minBound} max={maxBound} step="0.05" value={clamp(edit.end, minBound, maxBound)} onChange={(event) => setEnd(event.target.value)} />
                <span className="ed-slider-val">{fmtSec(edit.end)}s</span>
              </label>
              <label className="ed-slider-row">
                <span>Hız</span>
                <input type="range" min="0.5" max="2" step="0.05" value={Number(edit.speed) || 1} onChange={(event) => applyEdit((prev) => ({ ...prev, speed: Number(event.target.value) }))} />
                <span className="ed-slider-val">{Number(edit.speed || 1).toFixed(2)}x</span>
              </label>
            </div>

            <div className="ed-range-actions">
              <button type="button" className="btn subtle" onClick={setHereAsStart} disabled={busy}>Başlangıcı buraya al</button>
              <button type="button" className="btn subtle" onClick={setHereAsEnd} disabled={busy}>Bitişi buraya al</button>
              <button type="button" className="btn ghost" onClick={resetRange} disabled={busy}>Sıfırla</button>
            </div>
          </section>
        </div>

        <div className="ed-col ed-col-right">
          <section className="card ed-card">
            <div className="ed-card-head">
              <div>
                <h3>Altyazı kelimeleri</h3>
                <p className="ed-sub">Kelimelere tıkla → videoda o ana git. Çöp kutusu → kelimeyi altyazıdan çıkar.</p>
              </div>
              {removedCount ? (
                <button type="button" className="btn ghost tiny" onClick={restoreWords} disabled={busy}>
                  <Icon name="refresh" size={13} /> {removedCount} kelimeyi geri al
                </button>
              ) : null}
            </div>

            {words.length ? (
              <>
                <div className="ed-search-row">
                  <input className="ed-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Kelime ara…" spellCheck={false} />
                  <span className="ed-word-count">{words.length - removedCount} / {words.length} kelime kalacak</span>
                </div>
                <div className="ed-words">
                  {filteredWords.map(({ w, i }) => {
                    const removed = edit.removedWords.includes(i);
                    const inSeg = edit.segments.some((s) => (Number(w.start) || 0) < s.end && (Number(w.end) || 0) > s.start);
                    return (
                      <span className={`ed-word ${removed ? "removed" : ""} ${!inSeg ? "out" : ""}`} key={`${i}-${w.start}`}>
                        <button type="button" className="ed-word-btn" onClick={() => seekToWord(w)} title={`${fmtSec(w.start)}s`}>
                          <small>{fmtClock(Math.max(0, (Number(w.start) || 0) - baseStart))}</small>
                          {String(w.word || w.text || "").trim()}
                        </button>
                        <button type="button" className="ed-word-x" onClick={() => toggleWord(i)} disabled={busy} title={removed ? "Geri ekle" : "Altyazıdan çıkar"} aria-label={removed ? "Geri ekle" : "Altyazıdan çıkar"}>
                          <Icon name={removed ? "plus" : "trash"} size={11} />
                        </button>
                      </span>
                    );
                  })}
                  {!filteredWords.length ? <p className="ed-empty">Eşleşen kelime yok.</p> : null}
                </div>
              </>
            ) : (
              <p className="ed-empty">Bu projede kelime zamanlaması kayıtlı değil. Manuel kliplerde kelime listesi olmayabilir.</p>
            )}

            <div className="ed-caption-row">
              <button type="button" role="switch" aria-checked={edit.captions} className={`switch small ${edit.captions ? "on" : ""}`} onClick={() => applyEdit((prev) => ({ ...prev, captions: !prev.captions }))} title="Altyazıyı videoya göm">
                <span className="knob" />
              </button>
              <span className="ed-caption-label">Altyazı gömülsün</span>
              <label className="ed-timing">
                <span>Zaman kayması</span>
                <input type="range" min="-0.5" max="0.5" step="0.05" value={edit.captionTiming} onChange={(event) => applyEdit((prev) => ({ ...prev, captionTiming: Number(event.target.value) }))} />
                <b>{edit.captionTiming > 0 ? "+" : ""}{Number(edit.captionTiming).toFixed(2)} sn</b>
              </label>
            </div>
          </section>

          <section className="card ed-card">
            <div className="ed-card-head">
              <div>
                <h3>Kapak / paylaşım</h3>
                <p className="ed-sub">Kapak anını seç, başlık ve hashtag’leri düzenle.</p>
              </div>
              <div className="ed-range-actions">
                <button type="button" className="btn subtle tiny" onClick={applyCover} disabled={busy}><Icon name="image" size={13} /> Kapağı buradan al</button>
                {edit.coverTime != null ? <button type="button" className="btn ghost tiny" onClick={clearCover} disabled={busy}>Kapağı sıfırla</button> : null}
              </div>
            </div>
            <p className="ed-sub" style={{ marginTop: 0 }}>Kapak: {edit.coverTime == null ? "otomatik" : `${fmtSec(edit.coverTime)} sn`}</p>
            <div className="ed-field">
              <label>Kapak metni</label>
              <input
                value={edit.coverTitleText}
                maxLength={48}
                placeholder="Boşsa klip başlığı kullanılır"
                onChange={(event) => applyEdit((prev) => ({ ...prev, coverTitleText: event.target.value }))}
              />
            </div>
            <div className="ed-field">
              <label>Başlık</label>
              <input value={edit.title} onChange={(event) => applyEdit((prev) => ({ ...prev, title: event.target.value }))} />
            </div>
            <div className="ed-suggest">
              <button
                type="button"
                className="btn ghost tiny"
                onClick={() => setSuggestions(suggestTitles(edit.title, words))}
                disabled={busy}
              >
                <Icon name="sparkle" size={13} /> Yerel başlık önerileri
              </button>
              {suggestions.length ? (
                <div className="ed-suggest-list">
                  {suggestions.map((item, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        applyEdit((prev) => ({ ...prev, title: item }));
                        setSuggestions([]);
                      }}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="ed-field">
              <label>Açıklama</label>
              <textarea rows={4} value={edit.description} onChange={(event) => applyEdit((prev) => ({ ...prev, description: event.target.value }))} />
            </div>
            <div className="ed-field">
              <label>Hashtag'ler (virgülle ayır)</label>
              <input value={edit.hashtagsText} onChange={(event) => applyEdit((prev) => ({ ...prev, hashtagsText: event.target.value }))} />
            </div>
            <div className="ed-field">
              <label>Etiketler / anahtar kelimeler (virgülle ayır)</label>
              <input value={edit.tagsText} onChange={(event) => applyEdit((prev) => ({ ...prev, tagsText: event.target.value }))} placeholder="örn. eclipse, cloudgirl, sahne" />
            </div>
            <div className="ed-field">
              <label>CTA bindirmesi (videoya yazılır)</label>
              <input
                value={edit.overlayCta}
                placeholder="Örn. Takip et · Link profilde"
                onChange={(event) => applyEdit((prev) => ({ ...prev, overlayCta: event.target.value, ctaApplied: Boolean(event.target.value) }))}
              />
            </div>
            <div className="ed-replace">
              <input placeholder="Bul…" value={replaceFrom} onChange={(event) => setReplaceFrom(event.target.value)} />
              <input placeholder="Değiştir…" value={replaceTo} onChange={(event) => setReplaceTo(event.target.value)} />
              <button type="button" className="btn subtle tiny" onClick={doReplace}>Değiştir</button>
            </div>
            {replaceMsg ? <p className="ed-replace-msg">{replaceMsg}</p> : null}
          </section>
        </div>
      </div>
    </div>
  );
}
