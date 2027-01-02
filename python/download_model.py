"""Whisper modelini kalıcı kullanıcı model klasörüne kurar.

Önce yerel HuggingFace önbelleğindeki CTranslate2 snapshot'ını arar (anında, internetsiz,
huggingface_hub/requests gerekmez). Önbellekte yoksa HuggingFace 'resolve/main' adreslerinden
yalnızca standart kütüphane urllib.request ile .part -> atomik rename yaparak indirir.
"""

import argparse
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.request

# Windows konsol kod sayfasina (cp1254 vb.) bagimli kalmadan UTF-8 ciktisi
for _stream in (sys.stdout, sys.stderr):
    try:
        if _stream is not None and hasattr(_stream, "reconfigure"):
            _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


try:
    from transcribe import find_hf_snapshot, is_valid_ct2_dir
except Exception:  # noqa: BLE001
    find_hf_snapshot = None
    is_valid_ct2_dir = None


REPOS = {
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v3": "Systran/faster-whisper-large-v3",
    "large-v3-turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
}

# (dosya adı, zorunlu mu)
FILES = [
    ("config.json", True),
    ("preprocessor_config.json", False),
    ("model.bin", True),
    ("tokenizer.json", True),
    ("vocabulary.json", False),
    ("vocabulary.txt", False),
]


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def copy_from_snapshot(snapshot_dir, target):
    emit({"type": "status", "percent": 2, "message": "Model yerel önbellekte bulundu; internetsiz kopyalanıyor..."})
    total_bytes = 0
    sizes = {}
    for fname, _ in FILES:
        src = os.path.join(snapshot_dir, fname)
        if os.path.isfile(src):
            sizes[fname] = os.path.getsize(src)
            total_bytes += sizes[fname]
    done_bytes = 0
    last_pct = -1
    for fname, _ in FILES:
        src = os.path.join(snapshot_dir, fname)
        if not os.path.isfile(src):
            continue
        dst = os.path.join(target, fname)
        tmp = dst + ".part"
        if os.path.isfile(dst) and os.path.getsize(dst) == sizes[fname]:
            done_bytes += sizes[fname]
            continue
        with open(src, "rb") as r, open(tmp, "wb") as w:
            while True:
                chunk = r.read(4 * 1024 * 1024)
                if not chunk:
                    break
                w.write(chunk)
        os.replace(tmp, dst)
        done_bytes += sizes[fname]
        pct = int(done_bytes * 100 / max(1, total_bytes))
        if pct != last_pct:
            last_pct = pct
            emit({"type": "status", "percent": pct, "message": f"Kopyalanıyor: {fname} (%{pct})"})
    return True


def download_file(repo, fname, dst, urlopen=urllib.request.urlopen):
    url = f"https://huggingface.co/{repo}/resolve/main/{fname}"
    tmp = dst + ".part"
    last_exc = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Kesit/1.0"})
            with urlopen(req, timeout=45) as resp:
                status = getattr(resp, "status", None) or resp.getcode()
                if status == 404 or status == 410:
                    return False
                if status and status >= 400:
                    raise IOError(f"HTTP {status}")
                total = int(resp.headers.get("Content-Length") or 0)
                received = 0
                last_pct = -1
                with open(tmp, "wb") as out:
                    while True:
                        chunk = resp.read(512 * 1024)
                        if not chunk:
                            break
                        out.write(chunk)
                        received += len(chunk)
                        if total > 0:
                            pct = int(received * 100 / total)
                            if pct != last_pct and (pct % 2 == 0 or pct == 100):
                                last_pct = pct
                                emit({
                                    "type": "status",
                                    "percent": pct,
                                    "message": f"{fname} indiriliyor... %{pct} ({received / (1024 * 1024):.0f}/{total / (1024 * 1024):.0f} MB)",
                                })
            os.replace(tmp, dst)
            return True
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code in (404, 410):
                try:
                    if os.path.isfile(tmp):
                        os.remove(tmp)
                except OSError:
                    pass
                return False
            time.sleep(1.5 * (attempt + 1))
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"{fname} indirilemedi: {last_exc}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--offline", action="store_true", help="Yalnız yerel önbellekten kur")
    args = parser.parse_args()

    name = str(args.model or "").strip().lower()
    repo = REPOS.get(name)
    if not repo:
        emit({"type": "error", "message": f"Bilinmeyen model: {name}"})
        return 2

    target = os.path.join(args.out, f"whisper-{name}")
    os.makedirs(target, exist_ok=True)

    model_file = os.path.join(target, "model.bin")
    config_file = os.path.join(target, "config.json")
    if os.path.isfile(model_file) and os.path.getsize(model_file) > 1024 * 1024 and os.path.isfile(config_file):
        size_mb = os.path.getsize(model_file) / (1024 * 1024)
        emit({"type": "done", "percent": 100, "message": f"{name} modeli zaten kurulu ({size_mb:.0f} MB).", "path": target})
        return 0

    # 1) Yerel HF önbelleğinden kopyala (huggingface_hub yok, internet yok)
    if find_hf_snapshot is not None:
        try:
            snap = find_hf_snapshot(repo)
        except Exception:
            snap = None
        if snap:
            try:
                copy_from_snapshot(snap, target)
                if os.path.isfile(model_file) and os.path.getsize(model_file) > 1024 * 1024:
                    size_mb = os.path.getsize(model_file) / (1024 * 1024)
                    emit({"type": "done", "percent": 100, "message": f"{name} modeli hazır ({size_mb:.0f} MB, yerel önbellekten kuruldu).", "path": target})
                    return 0
            except Exception as exc:  # noqa: BLE001
                emit({"type": "status", "message": f"Önbellek kopyası başarısız, indirme denenecek: {exc}"})

    if args.offline:
        emit({"type": "error", "message": f"{name} modeli yerel önbellekte bulunamadı (çevrimdışı mod)."})
        return 4

    # 2) HuggingFace resolve/main üzerinden doğrudan indir (stdlib urllib)
    emit({"type": "status", "percent": 0, "message": f"{name} modeli HuggingFace'ten indiriliyor..."})
    try:
        for fname, required in FILES:
            dst = os.path.join(target, fname)
            ok = download_file(repo, fname, dst)
            if required and not ok:
                raise RuntimeError(f"Zorunlu dosya alınamadı (404): {fname}")
    except Exception as exc:  # noqa: BLE001
        emit({"type": "error", "message": f"Model indirilemedi: {exc}"})
        return 4

    if not os.path.isfile(model_file) or os.path.getsize(model_file) <= 1024 * 1024:
        emit({"type": "error", "message": "model.bin indirilemedi veya bozuk."})
        return 5

    size_mb = os.path.getsize(model_file) / (1024 * 1024)
    emit({"type": "done", "percent": 100, "message": f"{name} modeli hazır ({size_mb:.0f} MB).", "path": target})
    return 0


if __name__ == "__main__":
    sys.exit(main())
