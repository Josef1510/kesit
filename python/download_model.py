"""Whisper modelini paket klasörüne indirir ( internet gerektirir )."""

import argparse
import json
import os
import sys


REPOS = {
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v3": "Systran/faster-whisper-large-v3",
    "large-v3-turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
}


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    name = str(args.model or "").strip().lower()
    repo = REPOS.get(name)
    if not repo:
        emit({"type": "error", "message": f"Bilinmeyen model: {name}"})
        return 2

    target = os.path.join(args.out, f"whisper-{name}")
    os.makedirs(target, exist_ok=True)
    emit({"type": "status", "message": f"{name} modeli indiriliyor..."})
    try:
        from huggingface_hub import snapshot_download
    except Exception as exc:  # noqa: BLE001
        emit({"type": "error", "message": f"huggingface_hub eksik: {exc}"})
        return 3

    try:
        snapshot_download(
            repo_id=repo,
            local_dir=target,
            allow_patterns=[
                "config.json",
                "preprocessor_config.json",
                "model.bin",
                "tokenizer.json",
                "vocabulary.*",
            ],
        )
    except Exception as exc:  # noqa: BLE001
        emit({"type": "error", "message": str(exc)})
        return 4

    model_file = os.path.join(target, "model.bin")
    if not os.path.isfile(model_file):
        emit({"type": "error", "message": "model.bin indirilemedi."})
        return 5

    size_mb = os.path.getsize(model_file) / (1024 * 1024)
    emit({"type": "done", "message": f"{name} modeli hazır ({size_mb:.0f} MB).", "path": target})
    return 0


if __name__ == "__main__":
    sys.exit(main())
