"use strict";

/**
 * Klip ajanları için hızlı doğrulama.
 * Çalıştır: node scripts/test-highlights.js
 */

const assert = require("node:assert");
const { pickClips, scoreWindow, makeTitle, makeHashtags, AGENTS } = require("../electron/lib/highlights");

const RAW = [
  "Bu videoda para kazanmanın en hızlı yolunu göstereceğim.",
  "Çoğu insan bunu yanlış yapıyor ve fark etmiyor.",
  "Peki neden bu kadar önemli?",
  "Çünkü ilk üç saniye izleyicinin kararını belirliyor.",
  "İşte benim kullandığım formül: bir soru, bir hikaye, bir sonuç.",
  "Mesela geçen yıl 12 bin takipçiden 3 milyon izlenmeye çıktım.",
  "Ama sakın bunu kopyalama, kendi sesini bul.",
  "Şimdi gelelim ekipman konusuna.",
  "Kamera kalitesi sandığından çok daha az önemli.",
  "Işık her şeyden önce gelir, ucuz bir halka lamba yeter.",
  "Ses için telefon mikrofonu bile iş görür.",
  "Bir de arka planı sade tut, izleyici yorulmasın.",
  "Son olarak yayın saatlerini dene ve veriyi takip et.",
  "Abone ol ve beğen, bir sonraki videoda görüşürüz.",
];

let clock = 0;
const segments = RAW.map((text) => {
  const words = text.split(" ").map((word, index) => ({
    word,
    start: clock + index * 0.3,
    end: clock + index * 0.3 + 0.28,
  }));
  const segment = { start: clock, end: clock + words.length * 0.3, text, words };
  clock = segment.end + 0.4;
  return segment;
});

const words = segments.flatMap((segment) => segment.words);
const clips = pickClips(segments, {
  targetLength: 15,
  count: 3,
  words,
  sourceName: "Ekipman videosu",
  language: "tr",
});

assert.ok(clips.length >= 1, "en az bir klip seçilmeli");
assert.ok(clips.length <= 3, "istenen sayıdan fazla klip olmamalı");

const titles = new Set();
for (const clip of clips) {
  assert.ok(clip.title && clip.title.trim().length > 2, "başlık boş olmamalı");
  assert.ok(!titles.has(clip.title), "başlıklar benzersiz olmalı");
  titles.add(clip.title);
  assert.ok(clip.description.length > 20, "açıklama yazılmalı");
  assert.ok(clip.hashtags.length >= 5, "en az 5 hashtag olmalı");
  assert.ok(clip.hashtags.every((tag) => /^#[\p{L}\p{N}]+$/u.test(tag)), "hashtag biçimi geçerli olmalı");
  assert.ok(clip.score >= 0 && clip.score <= 10, "puan 0-10 arasında olmalı");
  assert.ok(clip.agentScores && Object.keys(clip.agentScores).length === AGENTS.length, "tüm ajanlar puan vermeli");
}

// Klipler birbirinin neredeyse aynısı olmamalı (kısa çakışma toleransı)
for (let i = 0; i < clips.length; i += 1) {
  for (let j = i + 1; j < clips.length; j += 1) {
    const a = clips[i];
    const b = clips[j];
    const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
    assert.ok(overlap <= 0.2, `klipler çakışmamalı: ${a.index} ve ${b.index}`);
  }
}

const questions = scoreWindow("Peki neden bu kadar önemli?", 3, 5);
assert.ok(questions.agents.curiosity > 0, "soru cümlesi merak puanı almalı");

// Başlık: baştaki bağlaç/dolgu temizlenir, soru işareti korunur
assert.strictEqual(makeTitle("Peki neden bu kadar önemli?"), "Neden bu kadar önemli?");
assert.strictEqual(makeTitle("But people live in very overcrowded tents, and of course"), "People live in very overcrowded tents…");
assert.ok(makeHashtags("Bu videoda para kazanmanın yolunu göstereceğim", "tr").includes("#kesit"));

console.log(`✓ ${clips.length} klip, ${AGENTS.length} ajan, başlık/açıklama/hashtag doğrulandı`);
for (const clip of clips) {
  console.log(`  #${clip.index} ${clip.start.toFixed(1)}–${clip.end.toFixed(1)}s  ${clip.score}  ${clip.title}`);
  console.log(`     ${clip.hashtags.join(" ")}`);
}
