#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit — yerel Türkçe transkripsiyon (faster-whisper)."""

import argparse
import json
import os
import sys
import traceback

MODEL_ALIASES = {
    "small": ["small"],
    "medium": ["medium"],
    "large-v3": ["large-v3"],
    "large-v3-turbo": [
        "large-v3-turbo",
        "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
        "deepdml/faster-whisper-large-v3-turbo-ct2",
        "large-v3",
    ],
}


def bundled_model_path(requested):
    """Paketlenmiş Whisper modelini bulur; yoksa None döner."""
    base = os.environ.get("KESIT_MODELS_DIR") or os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "models")
    )
    name = str(requested or "small").strip().lower()
    candidates = [name, "whisper-" + name]
    if name.startswith("large"):
        candidates.append("whisper-small")
    for candidate in candidates:
        folder = os.path.join(base, candidate)
        if os.path.isfile(os.path.join(folder, "model.bin")):
            return folder
    fallback = os.path.join(base, "whisper-small")
    if os.path.isfile(os.path.join(fallback, "model.bin")):
        return fallback
    return None


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--audio", required=True)
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default="tr")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    if not os.path.exists(args.audio):
        emit({"type": "log", "message": "Ses dosyası bulunamadı."})
        return 2

    try:
        from faster_whisper import WhisperModel
    except Exception as exc:  # noqa: BLE001
        emit({"type": "log", "message": "faster-whisper kurulu değil. Kurulum: pip install faster-whisper"})
        print(str(exc), file=sys.stderr)
        return 3

    device = "cpu"
    compute_type = "int8"
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            device = "cuda"
            compute_type = "float16"
    except Exception:
        pass

    model = None
    last_error = None
    names = list(MODEL_ALIASES.get(args.model, [args.model]))
    local_model = bundled_model_path(args.model)
    if local_model:
        names = [local_model] + [n for n in names if n != local_model]
        label = os.path.basename(local_model)
        emit({"type": "status", "message": "Yerel model bulundu: " + label})
        requested = str(args.model or "small").strip().lower()
        if requested not in ("small", label.replace("whisper-", "")) and label.endswith("small"):
            emit({
                "type": "status",
                "message": "İstenen model pakette yok; çevrimdışı small modeli kullanılıyor.",
            })
    for name in names:
        try:
            label = os.path.basename(name) if isinstance(name, str) and os.path.isabs(name) else name
            emit({"type": "status", "message": f"Model yükleniyor: {label} ({device}/{compute_type})"})
            model = WhisperModel(name, device=device, compute_type=compute_type)
            break
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            emit({"type": "status", "message": f"Model {name} yüklenemedi, sıradaki deneniyor..."})

    if model is None:
        emit({"type": "log", "message": f"Model yüklenemedi: {last_error}"})
        return 4

    language = None if args.language in ("auto", "", None) else args.language
    emit({"type": "status", "message": "Konuşma yazıya çevriliyor…"})

    segments_iter, info = model.transcribe(
        args.audio,
        language=language,
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
        condition_on_previous_text=False,
        temperature=0.0,
    )

    total = float(getattr(info, "duration", 0) or 0)
    segments = []
    words = []
    last_percent = -1

    for segment in segments_iter:
        seg_words = []
        for word in segment.words or []:
            item = {
                "start": round(float(word.start), 3),
                "end": round(float(word.end), 3),
                "word": (word.word or "").strip(),
                "probability": round(float(getattr(word, "probability", 0) or 0), 3),
            }
            if item["word"]:
                seg_words.append(item)
                words.append(item)

        text = (segment.text or "").strip()
        segments.append(
            {
                "start": round(float(segment.start), 3),
                "end": round(float(segment.end), 3),
                "text": text,
                "words": seg_words,
            }
        )

        if total > 0:
            percent = min(99, max(0, int(float(segment.end) / total * 100)))
            if percent != last_percent:
                last_percent = percent
                emit({"type": "progress", "percent": percent})

    payload = {
        "language": getattr(info, "language", args.language),
        "language_probability": round(float(getattr(info, "language_probability", 0) or 0), 3),
        "duration": total,
        "segments": segments,
        "words": words,
    }

    with open(args.out + ".part", "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, default=float)
    os.replace(args.out + ".part", args.out)

    emit({"type": "progress", "percent": 100})
    emit({"type": "status", "message": f"Transkript hazır: {len(segments)} cümle."})
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:  # noqa: BLE001
        traceback.print_exc()
        sys.exit(1)
