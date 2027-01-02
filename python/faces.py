#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit — videoda yüz merkezi izleme (OpenCV Haar). Dikey kadraj için."""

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


def ascii_safe(path):
    """OpenCV'nin ONNX okuyucusu Windows'ta Türkçe karakterli yolu açamaz."""
    try:
        path.encode("ascii")
        return path
    except UnicodeEncodeError:
        pass
    import shutil
    import tempfile

    target_dir = os.path.join(tempfile.gettempdir(), "kesit-models")
    os.makedirs(target_dir, exist_ok=True)
    target = os.path.join(target_dir, os.path.basename(path))
    if not os.path.exists(target) or os.path.getsize(target) != os.path.getsize(path):
        shutil.copyfile(path, target)
    return target


def median(values):
    if not values:
        return 0.5
    values = sorted(values)
    mid = len(values) // 2
    if len(values) % 2:
        return values[mid]
    return (values[mid - 1] + values[mid]) / 2.0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--interval", type=float, default=0.75)
    args = parser.parse_args()

    try:
        import cv2
    except Exception as exc:  # noqa: BLE001
        emit({"type": "log", "message": "OpenCV kurulu değil. Kurulum: pip install opencv-python"})
        print(str(exc), file=sys.stderr)
        return 3

    capture = cv2.VideoCapture(args.video)
    if not capture.isOpened():
        emit({"type": "log", "message": "Video açılamadı."})
        return 2

    fps = capture.get(cv2.CAP_PROP_FPS) or 25.0
    frame_count = capture.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    if frame_count <= 0 or fps <= 0:
        capture.release()
        emit({"type": "log", "message": "Video süresi okunamadı."})
        return 2

    duration = frame_count / fps
    step = max(1, int(round(fps * max(0.25, args.interval))))

    # OpenCV 5: YuNet (ONNX). OpenCV 4: Haar yedeği.
    detector = None
    cascade = None
    model_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "face_detection_yunet_2023mar.onnx")

    if hasattr(cv2, "FaceDetectorYN_create") and os.path.exists(model_path):
        detector = cv2.FaceDetectorYN.create(ascii_safe(model_path), "", (320, 320), 0.6, 0.3, 50)
    elif hasattr(cv2, "CascadeClassifier"):
        cascade_path = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        cascade = cv2.CascadeClassifier(cascade_path)
        if cascade.empty():
            cascade = None

    if detector is None and cascade is None:
        capture.release()
        emit({"type": "log", "message": "Yüz modeli yüklenemedi (YuNet ONNX veya Haar bulunamadı)."})
        return 4

    samples = []
    frame_index = 0
    last_percent = -1

    while True:
        ok = capture.grab()
        if not ok:
            break

        if frame_index % step == 0:
            ok, frame = capture.retrieve()
            if ok and frame is not None:
                scale = 640.0 / max(1, frame.shape[1])
                small = cv2.resize(frame, (640, max(1, int(frame.shape[0] * scale))))
                gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
                gray = cv2.equalizeHist(gray)
                boxes = []
                if detector is not None:
                    detector.setInputSize((small.shape[1], small.shape[0]))
                    _, faces = detector.detect(small)
                    if faces is not None:
                        boxes = [(f[0], f[1], f[2], f[3]) for f in faces]
                else:
                    found = cascade.detectMultiScale(
                        gray,
                        scaleFactor=1.1,
                        minNeighbors=5,
                        minSize=(int(gray.shape[0] * 0.08), int(gray.shape[0] * 0.08)),
                    )
                    boxes = [(f[0], f[1], f[2], f[3]) for f in found]
                timestamp = float(frame_index / fps)
                if len(boxes) > 0:
                    fx, fy, fw, fh = max(boxes, key=lambda item: item[2] * item[3])
                    cx = float((fx + fw / 2.0) / float(small.shape[1]))
                    cy = float((fy + fh / 2.0) / float(small.shape[0]))
                    samples.append({
                        "t": round(timestamp, 3),
                        "cx": round(cx, 4),
                        "cy": round(cy, 4),
                        "fw": round(float(fw) / float(small.shape[1]), 4),
                    })
                else:
                    samples.append({"t": round(timestamp, 3), "cx": 0.5, "cy": 0.42, "fw": 0.0})

        frame_index += 1
        if frame_index % (step * 4) == 0 and duration > 0:
            percent = min(99, int(frame_index / frame_count * 100))
            if percent != last_percent:
                last_percent = percent
                emit({"type": "progress", "percent": percent})

    capture.release()

    # Yüz bulunamayan örnekleri komşularından doldur, sonra yumuşat
    known = [s["cx"] for s in samples if s["fw"] > 0]
    fallback = median(known) if known else 0.5
    for sample in samples:
        if sample["fw"] <= 0:
            sample["cx"] = fallback

    smoothed = []
    window = 4
    for index, sample in enumerate(samples):
        chunk = [s["cx"] for s in samples[max(0, index - window): index + window + 1]]
        smoothed.append({**sample, "cx": round(median(chunk), 4)})

    payload = {
        "fps": fps,
        "width": width,
        "height": height,
        "duration": duration,
        "samples": smoothed,
    }

    with open(args.out + ".part", "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, default=float)
    os.replace(args.out + ".part", args.out)

    emit({"type": "progress", "percent": 100})
    emit({"type": "status", "message": f"{len(smoothed)} karede yüz tarandı."})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        sys.exit(1)
