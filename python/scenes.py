#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit - sahne geçişi (cut) tespiti (OpenCV + numpy)."""

import argparse
import json
import os
import sys
import traceback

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


def frame_strength(prev_gray, gray):
    # Mean absolute difference on downscaled grayscale, normalized to 0..1.
    diff = abs(prev_gray.astype("float32") - gray.astype("float32"))
    return float(diff.mean() / 255.0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--threshold", type=float, default=0.35)
    parser.add_argument("--min-gap", type=float, default=1.0)
    parser.add_argument("--fps", type=float, default=4.0)
    args = parser.parse_args()

    sample_fps = max(0.1, float(args.fps))
    threshold = clamp(float(args.threshold), 0.0, 1.0)
    min_gap = max(0.0, float(args.min_gap))

    try:
        import cv2
        import numpy as np  # noqa: F401
    except Exception as exc:  # noqa: BLE001
        emit({"type": "log", "message": "OpenCV/numpy kurulu değil. Kurulum: pip install opencv-python numpy"})
        print(str(exc), file=sys.stderr)
        return 3

    capture = cv2.VideoCapture(args.video)
    if not capture.isOpened():
        emit({"type": "log", "message": "Video açılamadı."})
        print(f"Video açılamadı: {args.video}", file=sys.stderr)
        return 2

    src_fps = capture.get(cv2.CAP_PROP_FPS) or 25.0
    frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if frame_count <= 0 or src_fps <= 0:
        capture.release()
        emit({"type": "log", "message": "Video süresi okunamadı."})
        print("Video süresi okunamadı.", file=sys.stderr)
        return 2

    duration = frame_count / float(src_fps)
    step = max(1, int(round(src_fps / sample_fps)))

    cuts = []
    prev_gray = None
    last_cut_t = -1e9
    frame_index = 0
    sampled = 0
    last_percent = -1

    emit({"type": "status", "message": "Sahneler taranıyor..."})

    while True:
        ok = capture.grab()
        if not ok:
            break

        if frame_index % step == 0:
            ok, frame = capture.retrieve()
            if ok and frame is not None:
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                gray = cv2.resize(gray, (160, 90), interpolation=cv2.INTER_AREA)
                timestamp = float(frame_index) / float(src_fps)

                if prev_gray is not None:
                    strength = frame_strength(prev_gray, gray)
                    if strength >= threshold and (timestamp - last_cut_t) >= min_gap:
                        cuts.append({"t": round(timestamp, 3), "strength": round(strength, 4)})
                        last_cut_t = timestamp
                prev_gray = gray
                sampled += 1

        frame_index += 1
        if frame_index % (step * 8) == 0:
            percent = min(99, int(frame_index * 100 / max(1, frame_count)))
            if percent != last_percent:
                last_percent = percent
                emit({"type": "progress", "percent": percent})

    capture.release()

    if sampled == 0:
        emit({"type": "log", "message": "Videodan kare okunamadı."})
        print("Videodan kare okunamadı.", file=sys.stderr)
        return 2

    payload = {
        "duration": round(float(duration), 3),
        "fps": round(float(sample_fps), 3),
        "cuts": cuts,
    }

    out_part = args.out + ".part"
    with open(out_part, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)
    os.replace(out_part, args.out)

    emit({"type": "progress", "percent": 100})
    emit({"type": "status", "message": f"{len(cuts)} sahne geçişi bulundu."})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        sys.exit(1)
