#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Kesit — transcript çeviri yardımcısı (yerel, zamanlamayı korur)."""

import argparse
import json
import os
import re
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


TR_TO_EN = {
    "merhaba": "hello", "selam": "hi", "evet": "yes", "hayır": "no", "tamam": "okay", "iyi": "good",
    "kötü": "bad", "bugün": "today", "yarın": "tomorrow", "dün": "yesterday", "şimdi": "now",
    "sonra": "later", "önce": "before", "ve": "and", "ama": "but", "veya": "or", "çünkü": "because",
    "bu": "this", "şu": "that", "o": "that", "ben": "I", "sen": "you", "biz": "we", "onlar": "they",
    "benim": "my", "senin": "your", "bizim": "our", "onların": "their", "çok": "very", "az": "little",
    "daha": "more", "en": "most", "nasıl": "how", "neden": "why", "ne": "what", "kim": "who",
    "nerede": "where", "zaman": "time", "şey": "thing", "insan": "person", "insanlar": "people",
    "video": "video", "klip": "clip", "oyun": "game", "canlı": "live", "yayın": "stream",
    "harika": "great", "muhteşem": "awesome", "inanılmaz": "incredible", "gerçekten": "really",
    "bence": "I think", "bak": "look", "dinle": "listen", "gör": "see", "gel": "come", "git": "go",
    "yap": "do", "oldu": "happened", "değil": "not", "var": "there is", "yok": "none", "şimdi": "now",
    "burada": "here", "orada": "there", "büyük": "big", "küçük": "small", "yeni": "new", "eski": "old",
    "hızlı": "fast", "yavaş": "slow", "kolay": "easy", "zor": "hard", "güzel": "beautiful",
    "kötü": "bad", "iyi": "good", "teşekkürler": "thanks", "lütfen": "please", "evet": "yes",
    "hayır": "no", "belki": "maybe", "kesinlikle": "absolutely", "asla": "never", "her": "every",
    "zaman": "time", "dakika": "minute", "saniye": "second", "gün": "day", "hafta": "week",
    "ay": "month", "yıl": "year", "para": "money", "iş": "work", "güçlü": "strong", "zayıf": "weak",
    "kazandık": "we won", "kaybettik": "we lost", "gol": "goal", "maç": "match", "takım": "team",
    "oyuncu": "player", "konuşma": "speech", "soru": "question", "cevap": "answer", "anlat": "tell",
    "açıkla": "explain", "önemli": "important", "dikkat": "attention", "örnek": "example",
    "başla": "start", "bitir": "finish", "devam": "continue", "dur": "stop", "aç": "open", "kapat": "close",
    "seviyorum": "I love", "beğendim": "I liked", "istiyorum": "I want", "biliyorum": "I know",
    "sanmıyorum": "I don't think", "izle": "watch", "paylaş": "share", "abone": "subscribe",
}

EN_TO_TR = {v.lower(): k for k, v in TR_TO_EN.items() if " " not in v}
EN_TO_TR.update({
    "hello": "merhaba", "hi": "selam", "yes": "evet", "no": "hayır", "okay": "tamam", "ok": "tamam",
    "good": "iyi", "bad": "kötü", "today": "bugün", "tomorrow": "yarın", "yesterday": "dün", "now": "şimdi",
    "later": "sonra", "before": "önce", "and": "ve", "but": "ama", "or": "veya", "because": "çünkü",
    "this": "bu", "that": "şu", "i": "ben", "you": "sen", "we": "biz", "they": "onlar", "my": "benim",
    "your": "senin", "our": "bizim", "their": "onların", "very": "çok", "more": "daha", "most": "en",
    "how": "nasıl", "why": "neden", "what": "ne", "who": "kim", "where": "nerede", "when": "ne zaman",
    "people": "insanlar", "game": "oyun", "live": "canlı", "stream": "yayın", "clip": "klip", "video": "video",
    "great": "harika", "awesome": "muhteşem", "incredible": "inanılmaz", "really": "gerçekten",
    "look": "bak", "listen": "dinle", "see": "gör", "come": "gel", "go": "git", "do": "yap",
    "make": "yap", "start": "başla", "finish": "bitir", "continue": "devam", "stop": "dur",
    "important": "önemli", "example": "örnek", "question": "soru", "answer": "cevap", "team": "takım",
    "player": "oyuncu", "match": "maç", "goal": "gol", "won": "kazandık", "lost": "kaybettik",
    "thanks": "teşekkürler", "please": "lütfen", "maybe": "belki", "never": "asla", "always": "her zaman",
    "watch": "izle", "share": "paylaş", "subscribe": "abone", "like": "beğen", "comment": "yorum yap",
})


def split_token(token):
    m = re.match(r"^(\W*)(.*?)(\W*)$", token, re.UNICODE)
    if not m:
        return "", token, ""
    return m.group(1), m.group(2), m.group(3)


def preserve_case(src, dst):
    if not src:
        return dst
    if src.isupper():
        return dst.upper()
    if src[0].isupper():
        return dst[:1].upper() + dst[1:]
    return dst


def dict_translate_token(token, mapping):
    prefix, core, suffix = split_token(token)
    if not core:
        return token
    lowered = core.lower()
    if lowered in mapping:
        return prefix + preserve_case(core, mapping[lowered]) + suffix
    # simple suffix stripping for Turkish common endings
    for tail in ("lar", "ler", "dan", "den", "ın", "in", "un", "ün", "ı", "i", "u", "ü"):
        if lowered.endswith(tail) and len(lowered) > len(tail) + 2:
            base = lowered[: -len(tail)]
            if base in mapping:
                return prefix + preserve_case(core, mapping[base]) + suffix
    return token


def dict_translate_text(text, source, target):
    mapping = TR_TO_EN if source.startswith("tr") and target.startswith("en") else EN_TO_TR if source.startswith("en") and target.startswith("tr") else None
    if not mapping:
        return text
    parts = re.split(r"(\s+)", str(text or ""))
    out = []
    for part in parts:
        if not part or part.isspace():
            out.append(part)
        else:
            out.append(dict_translate_token(part, mapping))
    return "".join(out)


def try_argos_translate(texts, source, target):
    try:
        import argostranslate.package  # type: ignore
        import argostranslate.translate  # type: ignore
    except Exception:
        return None

    try:
        installed = argostranslate.translate.get_installed_languages()
        src_lang = next((l for l in installed if l.code.startswith(source)), None)
        dst_lang = next((l for l in installed if l.code.startswith(target)), None)
        if not src_lang or not dst_lang:
            # try to install from available packages if already downloaded/indexed
            try:
                argostranslate.package.update_package_index()
                available = argostranslate.package.get_available_packages()
                pkg = next((p for p in available if p.from_code.startswith(source) and p.to_code.startswith(target)), None)
                if pkg:
                    pkg.install()
                    installed = argostranslate.translate.get_installed_languages()
                    src_lang = next((l for l in installed if l.code.startswith(source)), None)
                    dst_lang = next((l for l in installed if l.code.startswith(target)), None)
            except Exception:
                pass
        if not src_lang or not dst_lang:
            return None
        translation = src_lang.get_translation(dst_lang)
        return [translation.translate(str(t or "")) for t in texts]
    except Exception:
        return None


def translate_texts(texts, source, target):
    source = (source or "tr").lower()
    target = (target or "en").lower()
    if source == target:
        return list(texts), "none"
    argos = try_argos_translate(texts, source, target)
    if argos and len(argos) == len(texts):
        return [t if str(t).strip() else texts[i] for i, t in enumerate(argos)], "argos"
    return [dict_translate_text(t, source, target) for t in texts], "dictionary"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--from", dest="source", default="tr")
    parser.add_argument("--to", dest="target", default="en")
    args = parser.parse_args()

    try:
        with open(args.input, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except Exception as exc:
        print(f"Transcript okunamadı: {exc}", file=sys.stderr)
        return 2

    segments = data.get("segments") or []
    words = data.get("words") or []
    emit({"type": "status", "message": f"Çeviri hazırlanıyor ({len(segments)} cümle)…"})

    texts = [str(s.get("text") or "") for s in segments]
    translated, engine = translate_texts(texts, args.source, args.target)
    for i, seg in enumerate(segments):
        seg["text"] = translated[i] if i < len(translated) and str(translated[i]).strip() else str(seg.get("text") or "")
        if isinstance(seg.get("words"), list) and seg["words"]:
            seg_words = [str(w.get("word") or "") for w in seg["words"]]
            tw, _ = translate_texts(seg_words, args.source, args.target)
            for j, w in enumerate(seg["words"]):
                if j < len(tw) and str(tw[j]).strip():
                    w["word"] = tw[j]

    if words:
        flat = [str(w.get("word") or "") for w in words]
        tw, _ = translate_texts(flat, args.source, args.target)
        for i, w in enumerate(words):
            if i < len(tw) and str(tw[i]).strip():
                w["word"] = tw[i]

    data["segments"] = segments
    data["words"] = words
    data["text"] = " ".join([str(s.get("text") or "").strip() for s in segments]).strip()
    data["translatedFrom"] = args.source
    data["translatedTo"] = args.target
    data["engine"] = engine

    out_part = args.out + ".part"
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(out_part, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
    os.replace(out_part, args.out)
    emit({"type": "progress", "percent": 100})
    emit({"type": "log", "message": f"Çeviri tamamlandı ({engine})."})
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception:
        traceback.print_exc()
        raise SystemExit(1)
