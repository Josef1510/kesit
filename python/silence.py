#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit - sessizlik / konuşma aralığı tespiti (WAV RMS)."""

import argparse
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import traceback
import wave

# Windows konsol kod sayfasina (cp1254 vb.) bagimli kalmadan UTF-8 ciktisi
for _stream in (sys.stdout, sys.stderr):
    try:
        if _stream is not None and hasattr(_stream, "reconfigure"):
            _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass



def emit(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def clamp(value, low, high):
    return max(low, min(high, value))


def dbfs_from_rms(rms, max_amp):
    if rms <= 0 or max_amp <= 0:
        return -120.0
    return 20.0 * math.log10(rms / max_amp)


def decode_via_ffmpeg(path):
    ffmpeg = os.environ.get("KESIT_FFMPEG") or "ffmpeg"
    if not shutil.which(ffmpeg) and not os.path.exists(ffmpeg):
        raise RuntimeError("ffmpeg bulunamadı (16-bit mono olmayan WAV için gerekli).")
    cmd = [
        ffmpeg,
        "-v", "error",
        "-i", path,
        "-f", "s16le",
        "-acodec", "pcm_s16le",
        "-ac", "1",
        "-ar", "16000",
        "-",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip() or "ffmpeg decode hatası"
        raise RuntimeError(err)
    return proc.stdout, 16000, 2


def read_pcm16_mono(path):
    """Return (pcm_bytes, sample_rate, sample_width, channels). Fallback to ffmpeg when needed."""
    try:
        with wave.open(path, "rb") as wf:
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            sample_rate = wf.getframerate()
            nframes = wf.getnframes()
            if channels == 1 and sample_width == 2 and sample_rate > 0:
                return wf.readframes(nframes), sample_rate, sample_width, 1
    except wave.Error:
        pass
    except Exception:
        # Any unexpected wave issue -> fall back to ffmpeg for robustness.
        pass

    pcm, sample_rate, sample_width = decode_via_ffmpeg(path)
    return pcm, sample_rate, sample_width, 1


def iter_rms_db(pcm, sample_width, window_frames):
    # Supports 16-bit PCM mono.
    max_amp = float((2 ** (8 * sample_width - 1)) - 1)
    if sample_width != 2:
        # Should not happen (we decode to s16le), but be safe.
        # Attempt to interpret as signed bytes/ints generically is not needed here.
        raise RuntimeError("Yalnızca 16-bit PCM destekleniyor.")
    total_samples = len(pcm) // sample_width
    if total_samples <= 0:
        return
    # Use struct.iter_unpack for efficiency/clarity.
    fmt = "<" + ("h" * window_frames)
    step_bytes = window_frames * sample_width
    for offset in range(0, total_samples * sample_width, step_bytes):
        chunk = pcm[offset:offset + step_bytes]
        if not chunk:
            break
        count = len(chunk) // sample_width
        if count <= 0:
            break
        if count < window_frames:
            # pad last chunk
            samples = struct.unpack("<" + ("h" * count), chunk)
            if not samples:
                break
            sum_sq = 0.0
            for s in samples:
                sum_sq += float(s) * float(s)
            rms = math.sqrt(sum_sq / float(count))
        else:
            samples = struct.unpack(fmt, chunk)
            sum_sq = 0.0
            for s in samples:
                sum_sq += float(s) * float(s)
            rms = math.sqrt(sum_sq / float(window_frames))
        yield dbfs_from_rms(rms, max_amp)


def merge_intervals(intervals):
    if not intervals:
        return []
    merged = [list(intervals[0])]
    for start, end in intervals[1:]:
        last = merged[-1]
        if start <= last[1]:
            last[1] = max(last[1], end)
        else:
            merged.append([start, end])
    return [{"start": round(s, 3), "end": round(e, 3)} for s, e in merged]


def complement_intervals(intervals, duration):
    # intervals must be sorted, non-overlapping, clamped to duration.
    speech = []
    cursor = 0.0
    for item in intervals:
        start = float(item["start"])
        end = float(item["end"])
        if start > cursor:
            speech.append({"start": round(cursor, 3), "end": round(min(start, duration), 3)})
        cursor = max(cursor, end)
        if cursor >= duration:
            break
    if cursor < duration:
        speech.append({"start": round(cursor, 3), "end": round(duration, 3)})
    # drop zero/negative
    return [s for s in speech if s["end"] - s["start"] > 0.0005]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--audio", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--threshold-db", type=float, default=-38.0)
    parser.add_argument("--min-duration", type=float, default=0.35)
    parser.add_argument("--padding", type=float, default=0.12)
    args = parser.parse_args()

    threshold_db = float(args.threshold_db)
    min_duration = max(0.0, float(args.min_duration))
    padding = max(0.0, float(args.padding))

    if not os.path.exists(args.audio):
        emit({"type": "log", "message": "Ses dosyası bulunamadı."})
        print(f"Ses dosyası bulunamadı: {args.audio}", file=sys.stderr)
        return 2

    try:
        pcm, sample_rate, sample_width, _channels = read_pcm16_mono(args.audio)
    except Exception as exc:  # noqa: BLE001
        emit({"type": "log", "message": "Ses dosyası okunamadı."})
        print(str(exc), file=sys.stderr)
        return 2

    total_samples = len(pcm) // max(1, sample_width)
    duration = float(total_samples) / float(sample_rate) if sample_rate > 0 else 0.0

    # Handle empty/zero-length audio robustly.
    if total_samples <= 0 or duration <= 0.0:
        payload = {"duration": 0.0, "silences": [], "speech": []}
        out_part = args.out + ".part"
        with open(out_part, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False)
        os.replace(out_part, args.out)
        emit({"type": "progress", "percent": 100})
        emit({"type": "status", "message": "Ses boş; sessizlik bulunamadı."})
        return 0

    window_ms = 20.0
    window_frames = max(1, int(sample_rate * (window_ms / 1000.0)))
    window_sec = window_frames / float(sample_rate)
    total_windows = max(1, int(math.ceil(total_samples / float(window_frames))))

    emit({"type": "status", "message": "Sessizlik taranıyor..."})

    raw_silences = []
    current_start = None
    last_percent = -1

    for index, level_db in enumerate(iter_rms_db(pcm, sample_width, window_frames)):
        t = index * window_sec
        is_silent = level_db < threshold_db
        if is_silent:
            if current_start is None:
                current_start = t
        else:
            if current_start is not None:
                raw_silences.append((current_start, t))
                current_start = None

        if index % 200 == 0:
            percent = min(99, int((index + 1) * 100 / total_windows))
            if percent != last_percent:
                last_percent = percent
                emit({"type": "progress", "percent": percent})

    if current_start is not None:
        raw_silences.append((current_start, duration))

    # Pad, clamp, filter, merge.
    padded = []
    for start, end in raw_silences:
        s = clamp(start - padding, 0.0, duration)
        e = clamp(end + padding, 0.0, duration)
        if e - s >= min_duration:
            padded.append((s, e))

    silences = merge_intervals(sorted(padded, key=lambda x: x[0]))
    # Ensure clamped/ordered (merge_intervals already did format)
    silences = [
        {"start": round(clamp(float(s["start"]), 0.0, duration), 3),
         "end": round(clamp(float(s["end"]), 0.0, duration), 3)}
        for s in silences
        if float(s["end"]) > float(s["start"])
    ]
    # Re-merge after clamp
    silences = merge_intervals([(s["start"], s["end"]) for s in silences])

    speech = complement_intervals(silences, round(duration, 3))
    # Clean tiny float drift and clamp
    speech = [
        {"start": round(clamp(float(s["start"]), 0.0, duration), 3),
         "end": round(clamp(float(s["end"]), 0.0, duration), 3)}
        for s in speech
        if float(s["end"]) - float(s["start"]) > 0.0005
    ]

    payload = {
        "duration": round(duration, 3),
        "silences": silences,
        "speech": speech,
    }

    out_part = args.out + ".part"
    with open(out_part, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)
    os.replace(out_part, args.out)

    emit({"type": "progress", "percent": 100})
    emit({"type": "status", "message": f"{len(silences)} sessizlik aralığı bulundu."})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        sys.exit(1)
