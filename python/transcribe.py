#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit — yerel Türkçe transkripsiyon (faster-whisper).

Model yükleme internete ve huggingface_hub'a bağlı değildir:
1) Kalıcı kullanıcı modelleri (KESIT_USER_MODELS_DIR -> userData/models)
2) Paketli modeller (KESIT_MODELS_DIR -> resources/models)
3) Yerel HuggingFace önbelleğindeki CTranslate2 snapshot klasörleri
Model klasör yolu doğrudan WhisperModel'e verilir; böylece huggingface_hub /
requests bağımlılığı hiç devreye girmez.
"""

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

# İsim -> HuggingFace repo kimliği (CT2 formatı olan depolar)
REPO_IDS = {
    "small": ["Systran/faster-whisper-small"],
    "medium": ["Systran/faster-whisper-medium"],
    "large-v3": ["Systran/faster-whisper-large-v3"],
    "large-v3-turbo": [
        "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
        "deepdml/faster-whisper-large-v3-turbo-ct2",
        "Systran/faster-whisper-large-v3-turbo",
    ],
}

# İstenen model bulunamazsa sırayla denenecek yerel yedekler
FALLBACK_NAMES = ["medium", "small"]


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def is_valid_ct2_dir(folder):
    if not folder or not os.path.isdir(folder):
        return False
    model_bin = os.path.join(folder, "model.bin")
    config = os.path.join(folder, "config.json")
    try:
        return os.path.isfile(model_bin) and os.path.getsize(model_bin) > 1024 * 1024 and os.path.isfile(config)
    except OSError:
        return False


def hf_cache_dirs():
    dirs = []
    for env_key in ("HF_HUB_CACHE", "HUGGINGFACE_HUB_CACHE"):
        val = os.environ.get(env_key)
        if val:
            dirs.append(val)
    hf_home = os.environ.get("HF_HOME")
    if hf_home:
        dirs.append(os.path.join(hf_home, "hub"))
    dirs.append(os.path.join(os.path.expanduser("~"), ".cache", "huggingface", "hub"))
    local_appdata = os.environ.get("LOCALAPPDATA")
    if local_appdata:
        dirs.append(os.path.join(local_appdata, "huggingface", "hub"))
    out = []
    seen = set()
    for d in dirs:
        full = os.path.abspath(d)
        low = full.lower()
        if low not in seen and os.path.isdir(full):
            seen.add(low)
            out.append(full)
    return out


def find_hf_snapshot(repo_id):
    """HF önbelleğinde model.bin + config.json içeren en güncel snapshot yolunu döndürür."""
    folder_name = "models--" + repo_id.replace("/", "--")
    best = None
    best_mtime = -1
    for cache_dir in hf_cache_dirs():
        root = os.path.join(cache_dir, folder_name, "snapshots")
        if not os.path.isdir(root):
            continue
        # refs/main varsa öncelikli
        candidates = []
        refs_main = os.path.join(cache_dir, folder_name, "refs", "main")
        if os.path.isfile(refs_main):
            try:
                with open(refs_main, "r", encoding="utf-8") as fh:
                    sha = fh.read().strip()
                if sha:
                    candidates.append(os.path.join(root, sha))
            except OSError:
                pass
        try:
            for entry in os.listdir(root):
                p = os.path.join(root, entry)
                if os.path.isdir(p):
                    candidates.append(p)
        except OSError:
            continue
        for path in candidates:
            if is_valid_ct2_dir(path):
                try:
                    mtime = os.path.getmtime(os.path.join(path, "model.bin"))
                except OSError:
                    mtime = 0
                if mtime >= best_mtime:
                    best = path
                    best_mtime = mtime
    return best


def local_model_dirs_for(name):
    """Belirli bir model adı için yalnızca o modele ait yerel klasörleri döndürür (small'a düşmez)."""
    clean = str(name or "").strip().lower()
    bases = []
    user_models = os.environ.get("KESIT_USER_MODELS_DIR")
    if user_models:
        bases.append(user_models)
    bundled_base = os.environ.get("KESIT_MODELS_DIR") or os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "models")
    )
    bases.append(bundled_base)

    out = []
    seen = set()
    for base in bases:
        for sub in (f"whisper-{clean}", clean, f"faster-whisper-{clean}"):
            folder = os.path.join(base, sub)
            key = os.path.abspath(folder).lower()
            if key not in seen and is_valid_ct2_dir(folder):
                seen.add(key)
                out.append(folder)
    return out


def candidates_for_name(name, allow_remote_repo=True):
    """Bir model adı için (etiket, kaynak, yerel_mi) adaylarını öncelik sırasıyla üretir."""
    clean = str(name or "").strip().lower()
    found = []
    seen = set()

    def add(label, source, is_path):
        key = source.lower() if is_path else source
        if key not in seen:
            seen.add(key)
            found.append((label, source, is_path))

    # 1) Klasör olarak kurulmuş yerel modeller (kalıcı userData/models -> paketli models)
    for folder in local_model_dirs_for(clean):
        add(os.path.basename(folder), folder, True)

    # 2) HF önbelleğindeki snapshot klasörleri (yerel dosya yolu, indirme yok)
    for repo_id in REPO_IDS.get(clean, []):
        snap = find_hf_snapshot(repo_id)
        if snap:
            add(f"önbellek:{clean}", snap, True)

    # 3) Çevrimiçi repo denemesi yalnızca açıkça izin verildiyse (pipeline HF_HUB_OFFLINE=1 geçirir)
    offline = str(os.environ.get("HF_HUB_OFFLINE", "")).strip() == "1"
    if allow_remote_repo and not offline:
        for repo_id in REPO_IDS.get(clean, []):
            add(repo_id, repo_id, False)

    return found


def device_options():
    device = "cpu"
    compute_type = "int8"
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            device = "cuda"
            compute_type = "float16"
    except Exception:
        pass
    if device == "cuda":
        # CUDA kütüphanesi (cuBLAS/cuDNN) eksik veya uyumsuzsa CPU int8'e düşülebilsin diye ikili seçenek
        return [("cuda", "float16"), ("cpu", "int8")]
    return [("cpu", "int8")]


def run_transcription(model, audio_path, language, total_hint=0.0):
    """transcribe + segment döngüsünün tamamını tek try altında çalıştırır."""
    segments_iter, info = model.transcribe(
        audio_path,
        language=language,
        beam_size=5,
        word_timestamps=True,
        vad_filter=True,
        condition_on_previous_text=False,
        temperature=0.0,
    )
    total = float(getattr(info, "duration", 0) or total_hint or 0.0)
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

    return {
        "language": getattr(info, "language", language),
        "language_probability": round(float(getattr(info, "language_probability", 0) or 0), 3),
        "duration": total,
        "segments": segments,
        "words": words,
    }


def bundled_model_path(requested):
    """Geriye dönük uyumluluk için korunur: yalnız istenen adın yerel klasörünü döndürür."""
    dirs = local_model_dirs_for(requested)
    return dirs[0] if dirs else None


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

    # HF ağ çağrılarını (ve eksik requests modülü çökmesini) engelle
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

    try:
        from faster_whisper import WhisperModel
    except Exception as exc:  # noqa: BLE001
        emit({"type": "log", "message": "faster-whisper kurulu değil. Kurulum: pip install faster-whisper"})
        print(str(exc), file=sys.stderr)
        return 3

    requested = str(args.model or "small").strip().lower()
    options = device_options()
    language = None if args.language in ("auto", "", None) else args.language

    # Önce istenen modelin tüm yerel adayları; yoksa yedek modellerin yerel adayları
    plan = []
    for label, source, is_path in candidates_for_name(requested, allow_remote_repo=True):
        plan.append((label, source, is_path, requested, False))
    for fallback in FALLBACK_NAMES:
        if fallback == requested:
            continue
        for label, source, is_path in candidates_for_name(fallback, allow_remote_repo=False):
            plan.append((label, source, is_path, fallback, True))

    if not plan:
        emit({
            "type": "log",
            "message": (
                f"{requested} modeli yerel olarak bulunamadı ve çevrimdışı mod açık. "
                "Ayarlar > Modeller bölümünden modeli kurabilir veya önbelleğe model indirebilirsin."
            ),
        })
        return 4

    last_error = None
    warned_fallback = False
    warned_cuda = False

    for label, source, is_path, effective_name, is_fallback in plan:
        for device, compute_type in options:
            try:
                if is_fallback and not warned_fallback:
                    warned_fallback = True
                    emit({
                        "type": "status",
                        "message": (
                            f"İstenen model ({requested}) yerel olarak bulunamadı; "
                            f"yerel {effective_name} modeli kullanılıyor. "
                            "İstersen Ayarlar > Modeller'den istediğin modeli kur."
                        ),
                    })
                if is_path:
                    model_label = f"{effective_name} ({label})"
                else:
                    model_label = label
                emit({
                    "type": "status",
                    "message": f"Model yükleniyor: {model_label} [{device}/{compute_type}]",
                })
                # Klasör yolu doğrudan verilir: huggingface_hub çağrısı yapılmaz
                model = WhisperModel(source, device=device, compute_type=compute_type)
                emit({"type": "status", "message": "Konuşma yazıya çevriliyor…"})
                payload = run_transcription(model, args.audio, language)
                payload["model_used"] = effective_name
                payload["model_fallback"] = is_fallback

                out_dir = os.path.dirname(os.path.abspath(args.out))
                os.makedirs(out_dir, exist_ok=True)
                part_path = args.out + ".part"
                with open(part_path, "w", encoding="utf-8") as handle:
                    json.dump(payload, handle, ensure_ascii=False, default=float)
                os.replace(part_path, args.out)

                emit({"type": "progress", "percent": 100})
                emit({"type": "status", "message": f"Transkript hazır: {len(payload['segments'])} cümle."})
                return 0
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                short = str(exc).replace("\n", " ").strip()[:220]
                if device == "cuda":
                    warned_cuda = True
                    emit({
                        "type": "status",
                        "message": f"GPU (CUDA) ile transkript başarısız, işlemci (CPU) moduna geçiliyor: {short}",
                    })
                else:
                    emit({
                        "type": "status",
                        "message": f"{label} modeli yüklenemedi, sıradaki yerel aday deneniyor: {short}",
                    })
                model = None

    emit({
        "type": "log",
        "message": f"Konuşma modeli hiçbir modda çalıştırılamadı (CPU/CUDA denendi): {last_error}",
    })
    print(str(last_error), file=sys.stderr)
    return 4


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        try:
            emit({"type": "log", "message": f"Transkript beklenmeyen hata: {str(exc)[:200]}"})
        except Exception:
            pass
        sys.exit(1)
