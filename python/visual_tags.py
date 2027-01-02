#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit — gömülü görüntü analizi.

OpenCV varsa kullanılır; YOKSA saf Python + ffmpeg ile çalışır (ek kurulum gerekmez).
Video klibinin karelerinden içerik etiketleri üretir: aydınlık/karanlık,
sıcak/soğuk ton, canlı/soluk renk, kişi var, kalabalık, sade görüntü.
"""

import argparse
import json
import os
import subprocess
import sys
import traceback

# Windows konsol kod sayfasina (cp1254 vb.) bagimli kalmadan UTF-8 ciktisi
for _stream in (sys.stdout, sys.stderr):
    try:
        if _stream is not None and hasattr(_stream, "reconfigure"):
            _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


try:
    import cv2
    import numpy as np
    HAS_CV2 = True
except Exception:
    cv2 = None
    np = None
    HAS_CV2 = False


def analyze_cv(path):
    img = cv2.imread(path)
    if img is None:
        return None
    h, w = img.shape[:2]
    small = cv2.resize(img, (min(w, 320), min(h, 320)))

    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    bright = float(np.mean(hsv[:, :, 2]))
    sat = float(np.mean(hsv[:, :, 1]))

    b, g, r = [float(np.mean(small[:, :, i])) for i in range(3)]
    warm = r - b

    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    edges = float(np.mean(cv2.Canny(gray, 80, 160) > 0))

    faces = 0
    try:
        cascade_path = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
        cascade = cv2.CascadeClassifier(cascade_path)
        if not cascade.empty():
            found = cascade.detectMultiScale(gray, scaleFactor=1.2, minNeighbors=4, minSize=(24, 24))
            faces = len(found)
    except Exception:
        pass

    return {
        "brightness": round(bright, 2),
        "saturation": round(sat, 2),
        "warmth": round(warm, 2),
        "edgeDensity": round(edges, 4),
        "faces": int(faces),
        "width": int(w),
        "height": int(h),
        "meanRGB": [round(r, 1), round(g, 1), round(b, 1)],
    }


def analyze_raw(path, ffmpeg, width):
    """OpenCV yoksa: ffmpeg ile kareyi rgb24 olarak al, saf Python ile özetle."""
    try:
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-i", path,
             "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=25,
        )
    except Exception:
        return None
    raw = proc.stdout
    width = max(16, int(width or 480))
    if len(raw) < width * 3 * 2:
        return None
    height = len(raw) // (width * 3)
    total = width * height
    step = max(1, total // 4000)
    bright = sat = warm = 0.0
    rs = gs = bs = 0.0
    count = 0
    for idx in range(0, total, step):
        off = idx * 3
        r, g, b = raw[off], raw[off + 1], raw[off + 2]
        mx = max(r, g, b)
        mn = min(r, g, b)
        bright += mx
        sat += mx - mn
        warm += r - b
        rs += r
        gs += g
        bs += b
        count += 1
    if not count:
        return None

    edges = 0
    edge_count = 0
    y_step = max(1, height // 30)
    x_step = max(1, width // 80)
    for y in range(0, height, y_step):
        base = y * width * 3
        for x in range(0, width - 1, x_step):
            o = base + x * 3
            o2 = o + 3
            diff = (abs(raw[o] - raw[o2]) + abs(raw[o + 1] - raw[o2 + 1])
                    + abs(raw[o + 2] - raw[o2 + 2]))
            edge_count += 1
            if diff > 90:
                edges += 1

    return {
        "brightness": round(bright / count, 2),
        "saturation": round(sat / count, 2),
        "warmth": round((rs - bs) / count, 2),
        "edgeDensity": round(edges / max(1, edge_count), 4),
        "faces": 0,
        "width": width,
        "height": height,
        "meanRGB": [round(rs / count, 1), round(gs / count, 1), round(bs / count, 1)],
    }


def analyze_frame(path, ffmpeg="ffmpeg", width=480):
    if HAS_CV2:
        result = analyze_cv(path)
        if result is not None:
            return result
    return analyze_raw(path, ffmpeg, width)


def tags_from(stats):
    tags = []
    brightness = stats.get("brightness", 0)
    sat = stats.get("saturation", 0)
    warm = stats.get("warmth", 0)
    edges = stats.get("edgeDensity", 0)
    faces = stats.get("faces", 0)

    tags.append("aydınlık ortam" if brightness > 125 else "karanlık ortam")
    tags.append("canlı renkler" if sat > 90 else "soluk renkler")
    if warm > 12:
        tags.append("sıcak tonlar")
    elif warm < -12:
        tags.append("soğuk tonlar")
    else:
        tags.append("doğal tonlar")
    if edges > 0.16:
        tags.append("kalabalık/detaylı görüntü")
    elif edges < 0.06:
        tags.append("sade görüntü")
    if faces >= 2:
        tags.append("birden fazla kişi")
    elif faces == 1:
        tags.append("bir kişi görünüyor")
    return tags


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames", required=True, help="Virgülle ayrılmış kare yolları")
    parser.add_argument("--ffmpeg", default=os.environ.get("KESIT_FFMPEG", "ffmpeg"))
    parser.add_argument("--width", type=int, default=480)
    args = parser.parse_args()

    paths = [p for p in args.frames.split(",") if p]
    frames = []
    for p in paths:
        stats = analyze_frame(p, args.ffmpeg, args.width)
        if stats:
            stats["tags"] = tags_from(stats)
            frames.append(stats)

    if not frames:
        print(json.dumps({"type": "log", "message": "Görüntü analizi yapılamadı."}, ensure_ascii=False), flush=True)
        return 0

    avg = {}
    for key in ("brightness", "saturation", "warmth", "edgeDensity"):
        avg[key] = round(sum(f[key] for f in frames) / len(frames), 3)
    all_tags = []
    for f in frames:
        for tag in f["tags"]:
            if tag not in all_tags:
                all_tags.append(tag)
    avg["faces"] = max(f["faces"] for f in frames)

    out = {
        "frames": frames,
        "average": avg,
        "tags": all_tags,
        "summary": f"Görüntü analizi: {', '.join(all_tags)}.",
        "engine": "opencv+numpy" if HAS_CV2 else "ffmpeg+pure-python",
    }
    print(json.dumps(out, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
