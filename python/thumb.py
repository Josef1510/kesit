#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit - videodan en iyi küçük resim (thumbnail) seçimi (OpenCV)."""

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


def score_frame(gray):
    # Sharpness: Laplacian variance.
    try:
        import cv2
    except Exception:
        raise
    lap = cv2.Laplacian(gray, cv2.CV_64F)
    sharpness = float(lap.var())

    # Brightness penalty: avoid near-black / near-white frames.
    mean_brightness = float(gray.mean()) / 255.0  # 0..1
    # penalty 0 at mid (0.5), up to 1 at extremes
    brightness_penalty = abs(mean_brightness - 0.5) * 2.0
    brightness_penalty = clamp(brightness_penalty, 0.0, 1.0)

    # Normalize sharpness into a gentle 0..1-ish range then penalize.
    # Typical Laplacian variance for reasonable frames is ~50-1000+; use soft cap.
    sharp_norm = sharpness / (sharpness + 200.0)
    score = sharp_norm * (1.0 - 0.65 * brightness_penalty)
    return float(score), float(sharpness), float(mean_brightness)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--count", type=int, default=5)
    parser.add_argument("--start-ratio", type=float, default=0.12)
    parser.add_argument("--end-ratio", type=float, default=0.85)
    args = parser.parse_args()

    count = max(1, int(args.count))
    start_ratio = clamp(float(args.start_ratio), 0.0, 1.0)
    end_ratio = clamp(float(args.end_ratio), 0.0, 1.0)
    if end_ratio < start_ratio:
        start_ratio, end_ratio = end_ratio, start_ratio
    if abs(end_ratio - start_ratio) < 1e-6:
        # degenerate range; widen around it
        start_ratio = clamp(start_ratio - 0.1, 0.0, 1.0)
        end_ratio = clamp(end_ratio + 0.1, 0.0, 1.0)
        if end_ratio < start_ratio:
            start_ratio, end_ratio = end_ratio, start_ratio

    try:
        import cv2
    except Exception as exc:  # noqa: BLE001
        emit({"type": "log", "message": "OpenCV kurulu değil. Kurulum: pip install opencv-python"})
        print(str(exc), file=sys.stderr)
        return 3

    capture = cv2.VideoCapture(args.video)
    if not capture.isOpened():
        emit({"type": "log", "message": "Video açılamadı."})
        print(f"Video açılamadı: {args.video}", file=sys.stderr)
        return 2

    fps = capture.get(cv2.CAP_PROP_FPS) or 25.0
    frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    if frame_count <= 0 or fps <= 0:
        capture.release()
        emit({"type": "log", "message": "Video süresi okunamadı."})
        print("Video süresi okunamadı.", file=sys.stderr)
        return 2

    duration = frame_count / float(fps)
    start_t = duration * start_ratio
    end_t = duration * end_ratio
    if count == 1:
        sample_times = [start_t + (end_t - start_t) / 2.0]
    else:
        span = end_t - start_t
        sample_times = [start_t + span * (i / float(count - 1)) for i in range(count)]

    emit({"type": "status", "message": "Küçük resim adayları değerlendiriliyor..."})

    best = None
    last_percent = -1
    for index, t in enumerate(sample_times):
        t = clamp(float(t), 0.0, max(0.0, duration - 0.001))
        frame_no = int(round(t * fps))
        frame_no = max(0, min(frame_count - 1, frame_no))
        capture.set(cv2.CAP_PROP_POS_FRAMES, frame_no)
        ok, frame = capture.read()
        if not ok or frame is None:
            # try a small forward nudge
            capture.set(cv2.CAP_PROP_POS_FRAMES, min(frame_count - 1, frame_no + 1))
            ok, frame = capture.read()
        if not ok or frame is None:
            emit({"type": "log", "message": f"Kare okunamadı (t={t:.2f}s)."})
            percent = min(99, int((index + 1) * 100 / len(sample_times)))
            if percent != last_percent:
                last_percent = percent
                emit({"type": "progress", "percent": percent})
            continue

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        score, sharpness, brightness = score_frame(gray)
        candidate = {
            "time": t,
            "score": score,
            "sharpness": sharpness,
            "brightness": brightness,
            "frame": frame,
            "width": int(frame.shape[1]),
            "height": int(frame.shape[0]),
        }
        if best is None or candidate["score"] > best["score"]:
            best = candidate

        percent = min(99, int((index + 1) * 100 / len(sample_times)))
        if percent != last_percent:
            last_percent = percent
            emit({"type": "progress", "percent": percent})

    capture.release()

    if best is None:
        emit({"type": "log", "message": "Videodan uygun kare seçilemedi."})
        print("Videodan uygun kare seçilemedi.", file=sys.stderr)
        return 2

    # Ensure output directory exists (defensive; Electron should provide it).
    out_dir = os.path.dirname(os.path.abspath(args.out))
    if out_dir and not os.path.exists(out_dir):
        os.makedirs(out_dir, exist_ok=True)

    root, ext = os.path.splitext(args.out)
    out_part = root + ".part" + (ext or ".jpg")
    ok = cv2.imwrite(out_part, best["frame"])
    if not ok:
        # Clean up failed partial file if present.
        try:
            if os.path.exists(out_part):
                os.remove(out_part)
        except OSError:
            pass
        emit({"type": "log", "message": "Küçük resim yazılamadı."})
        print(f"Küçük resim yazılamadı: {args.out}", file=sys.stderr)
        return 2
    os.replace(out_part, args.out)

    sidecar = {
        "file": args.out,
        "time": round(float(best["time"]), 3),
        "score": round(float(best["score"]), 6),
        "width": int(best["width"]),
        "height": int(best["height"]),
    }
    sidecar_path = args.out + ".json"
    sidecar_part = sidecar_path + ".part"
    with open(sidecar_part, "w", encoding="utf-8") as handle:
        json.dump(sidecar, handle, ensure_ascii=False)
    os.replace(sidecar_part, sidecar_path)

    emit({"type": "progress", "percent": 100})
    emit({"type": "status", "message": f"Küçük resim seçildi (t={sidecar['time']:.2f}s)."})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        sys.exit(1)

