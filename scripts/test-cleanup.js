"use strict";

/* Türkçe dolgu & sessizlik kesici + zaman çizelgesi eşlemesi testleri. */

const assert = require("node:assert/strict");
const cleanup = require("../electron/lib/cleanup");
const timeline = require("../electron/lib/timeline");

const words = [
  { word: "Merhaba", start: 0.0, end: 0.5 },
  { word: "eee", start: 0.6, end: 0.95 },
  { word: "arkadaşlar", start: 1.0, end: 1.5 },
  { word: "yani", start: 1.6, end: 1.9 },
  { word: "şey", start: 2.0, end: 2.3 },
  { word: "bugün", start: 3.8, end: 4.3 },
  { word: "asıl", start: 4.4, end: 4.7 },
  { word: "sır", start: 4.75, end: 5.0 },
  { word: "büyük", start: 5.05, end: 5.4 },
  { word: "sonra", start: 6.6, end: 7.0 },
  { word: "devam", start: 7.1, end: 7.5 },
];

/* 1. Dolgu adayları: eee varsayılan açık, belirsiz yani/şey varsayılan kapalı (kör kesim yok). */
const fillers = cleanup.detectFillers(words);
const eee = fillers.find((f) => cleanup.normalizeWord(f.word) === "eee");
const yani = fillers.find((f) => cleanup.normalizeWord(f.word) === "yani");
const sey = fillers.find((f) => cleanup.normalizeWord(f.word) === "şey");
assert.ok(eee && eee.kind === "filler" && eee.enabled === true, "eee açık aday olmalı");
assert.ok(yani && yani.enabled === false && yani.defaultEnabled === false, "yani kapalı aday olmalı");
assert.ok(sey && sey.enabled === false && sey.defaultEnabled === false, "şey kapalı aday olmalı");

const found = cleanup.findCleanupCandidates({ words, start: 0, end: 8, options: { minSilence: 0.8 } });
assert.ok(found.silences.some((s) => s.start > 2.3 && s.end < 3.8), "kelimeler arası sessizlik yakalandı");
assert.ok(found.items.every((it) => it.end > it.start && Number.isFinite(it.start)), "adaylar geçerli zaman aralıklarında");
assert.ok(found.items.every((it, i) => i === 0 || it.start >= found.items[i - 1].start - 1e-6), "adaylar başlangıca göre sıralı");

/* 2. computeKeptSegments */
const kept = cleanup.computeKeptSegments(
  { start: 0, end: 10 },
  [{ start: 2, end: 3, enabled: true }, { start: 5, end: 6, enabled: true }, { start: 8, end: 9, enabled: false }],
  null,
  { minPiece: 0.2 }
);
assert.deepEqual(kept.segments, [{ start: 0, end: 2 }, { start: 3, end: 5 }, { start: 6, end: 10 }]);
assert.ok(Math.abs(kept.removedDuration - 2) < 1e-6 && Math.abs(kept.keptDuration - 8) < 1e-6, "kept/removed süreleri");

/* 3. applyHookBoost: hookStart verili ve null (otomatik) */
const hookExplicit = cleanup.applyHookBoost({ segments: [{ start: 0, end: 10 }], words, hookStart: 3.8, hookSeconds: 2.5 });
assert.ok(hookExplicit.moved, "açık hookStart taşındı");
assert.ok(Math.abs(hookExplicit.segments[0].start - 3.8) < 1e-6, "taşınan parça ilk sırada");
assert.ok(hookExplicit.movedDuration <= 2.5 + 1e-6, "kanca en fazla 2,5 sn");

const normPreserved = timeline.normalizeSegments(hookExplicit.segments, { preserveOrder: true, min: 0, minDuration: 0.05 });
assert.ok(Math.abs(normPreserved[0].start - 3.8) < 1e-6, "preserveOrder sırayı korur");
assert.ok(Math.abs(normPreserved[1].start - 0) < 1e-6, "ikinci parça orijinal başlangıç");

const hookAuto = cleanup.applyHookBoost({ segments: [{ start: 0, end: 10 }], words, hookStart: null });
assert.ok(hookAuto.moved && Math.abs(hookAuto.moved.start - 3.8) < 1e-6, "hookStart null iken otomatik kanca önerisi");

const alreadyFront = cleanup.applyHookBoost({ segments: [{ start: 0, end: 10 }], words, hookStart: 0 });
assert.equal(alreadyFront.alreadyAtFront, true);
assert.equal(alreadyFront.moved, null, "zaten başta ise moved null (yeniden render gereksiz)");

/* Kanca bölme sınırında tek başına kalan 0,12 sn'lik yetim parça render'da düşürülmemeli (SRT/kelime kayması önlenir). */
const sliverCase = cleanup.applyHookBoost({
  segments: [{ start: 2, end: 4.75 }, { start: 6.53, end: 11.95 }, { start: 14.88, end: 17.6 }, { start: 17.6, end: 21.5 }],
  words,
  hookStart: 15,
  hookSeconds: 2.5,
  minPiece: 0.3,
});
assert.ok(sliverCase.moved, "yetim parça senaryosunda kanca taşındı");
assert.ok(sliverCase.segments.every((s) => s.end - s.start >= 0.25 - 1e-6), `0,25 sn altı yetim parça kalmadı: ${JSON.stringify(sliverCase.segments)}`);
assert.ok(!sliverCase.segments.some((s) => Math.abs(s.start - 14.88) < 1e-6 && Math.abs(s.end - 15) < 1e-6), "14.88-15 yetim parçası üretilmedi");

/* 4. remapWords & remapSentences: playback-zamanlı ve monoton */
const rw = timeline.remapWords(words, hookExplicit.segments, 1);
assert.ok(rw.length >= words.length - 1, "kelimeler korunur");
for (let i = 1; i < rw.length; i += 1) {
  assert.ok(rw[i].start >= rw[i - 1].start - 1e-6, `remapWords start monoton (${i})`);
}
const firstWord = rw.find((w) => w.word === "bugün");
assert.ok(firstWord && firstWord.start < 0.2, "kanca kelimesi ilk 0,2 sn içinde");
const rs = timeline.remapSentences(
  [{ text: "Merhaba eee", start: 0, end: 1.0 }, { text: "Bugün asıl sır", start: 3.8, end: 5.0 }],
  hookExplicit.segments,
  1
);
assert.ok(rs.length === 2 && rs[0].start === 0 && rs[0].text === "Bugün asıl sır" && rs[1].start > 2.0, "remapSentences playback zamanı ve sıra takibi");

/* 5. keptSourceWords / keptSourceSentences */
const kWords = cleanup.keptSourceWords(words, kept.segments);
assert.ok(kWords.every((w) => w.end > w.start), "keptSourceWords geçerli aralıklar");
assert.ok(!kWords.some((w) => w.start >= 2 && w.end <= 3), "kesilen aralıktaki kelime kalmadı");
const kSent = cleanup.keptSourceSentences([{ text: "A", start: 0.5, end: 4.5 }, { text: "B", start: 8, end: 9.5 }], kept.segments);
assert.ok(kSent.length >= 2 && kSent.every((s) => s.end > s.start), "keptSourceSentences parçalı kapsam");

/* 6. parseSilencedetect */
const sd = cleanup.parseSilencedetect(
  "[silencedetect @ 0x1] silence_start: 1.5\n[silencedetect @ 0x1] silence_end: 3.25 | silence_duration: 1.75\n[silencedetect @ 0x1] silence_start: 20",
  10,
  30
);
assert.deepEqual(sd, [{ start: 11.5, end: 13.25 }], "silencedetect offset ve kapanmamış start");

/* 7. suggestHook */
const sug = cleanup.suggestHook(words);
assert.ok(sug && typeof sug.text === "string" && sug.text.length > 0, "suggestHook metin döndürür");
assert.ok(sug.end - sug.start <= 2.5 + 1e-6 && sug.end > sug.start, "önerilen kanca <= 2,5 sn");
assert.equal(cleanup.suggestHook([]), null, "boş kelimede kanca null");

console.log("OK test-cleanup: tüm dolgu/sessizlik/zaman çizelgesi testleri geçti.");
