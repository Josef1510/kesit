"use strict";

/* Reddetme Kalkanı 2.0: kural çıkarımı, 0-100 skor, Geçti/Kaldı/Elle kontrol,
   metin onarımı, düzeltme planı ve backend/renderer birebir aynılık (parity) testi. */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const backend = require("../electron/lib/campaign-rules");
const { execFileSync } = require("node:child_process");

execFileSync(process.execPath, [path.join(__dirname, "sync-shield.js"), "--check"], { stdio: "inherit" });

(async () => {
  const mirrorCode = fs.readFileSync(path.join(__dirname, "../src/lib/campaign-helpers.js"), "utf8");
  const mirror = await import(`data:text/javascript;base64,${Buffer.from(mirrorCode, "utf8").toString("base64")}`);

  for (const clip of [null, {}, { title: "A", description: "B", hashtags: [], duration: 20 }]) {
    assert.deepEqual(backend.checkClipRules(clip, null), mirror.checkClipRules(clip, null), "disabled check parity");
  }
  assert.equal(backend.checkClipRules({}, { enabled: false }).verdictLabel, "Geçti");
  assert.equal(backend.checkClipRules({}, { enabled: false }).score, null);

  const brief = [
    'Caption: #Marka "Kampanya" video. 15-45 sn, 9:16 dikey format.',
    "@markahesabi etiketle. Zorunlu hashtag: #Marka.",
    "Yasaklı kelimeler: kumar, bahis. No swearing / küfür yasak.",
    'Avoid "scam", "fake".',
  ].join("\n");

  const parsed = backend.parseBriefRules(brief, { brand: "Marka" });
  const parsedMirror = mirror.parseBriefRules(brief, { brand: "Marka" });
  assert.deepEqual(parsed, parsedMirror, "parseBriefRules parity");
  assert.ok(parsed.bannedWords.includes("kumar") && parsed.bannedWords.includes("bahis"), "yasaklı kelimeler çıkarıldı");
  assert.ok(!parsed.bannedWords.includes("marka"), "marka yasaklı kelime olmamalı");
  assert.ok(!parsed.bannedWords.includes("küfür") && !parsed.bannedWords.includes("swearing"), "kategori kelimeleri bannedWords'e girmez");
  assert.ok(parsed.bannedWords.includes("scam") && parsed.bannedWords.includes("fake"), "avoid tırnaklı liste");
  assert.ok(!parsed.keywords.includes("kumar") && !parsed.keywords.includes("scam"), "negatif satırlar keywords çıkarımına girmez");
  assert.deepEqual(parsed.mentionAccounts, ["markahesabi"]);
  assert.ok(!parsed.hashtags.some((t) => t.includes("markahesabi") || t.startsWith("@")), "mention hashtag olmamalı");
  assert.equal(parsed.aspect, "9:16");
  assert.deepEqual(parsed.duration, { min: 15, max: 45 });
  assert.equal(parsed.noSwearing, true);

  /* Tuzak kontrolleri: 'new music' müzik şartı değil; 'tiktok/reels' oran şartı değil. */
  const musicBrief = backend.parseBriefRules("This campaign brings new music into those moments for TikTok and Reels.", {});
  assert.equal(musicBrief.requireMusic, false);
  assert.equal(musicBrief.aspect, "");
  const minMaxBrief = backend.parseBriefRules("Videos at least 20 seconds, up to 60 sn.", {});
  assert.equal(minMaxBrief.minDuration, 20);
  assert.equal(minMaxBrief.maxDuration, 60);
  assert.equal(minMaxBrief.duration, null);

  const rules = backend.rulesFromSettings({
    campaignEnabled: true,
    campaignBrand: "Marka",
    campaignBrief: brief,
  }, { title: "Marka Kampanya" });

  const goodClip = {
    index: 1, start: 0, end: 25, duration: 25, width: 1080, height: 1920,
    text: "Bu kampanya videosunda harika bir an var",
    title: "", description: "", hashtags: [], tags: [],
  };
  const applied = backend.applyCampaignRules({ ...goodClip }, rules);
  const checkPass = backend.checkClipRules(applied, rules);
  assert.equal(checkPass.verdict, "pass", `pass bekleniyor: ${checkPass.notes.join("; ")}`);
  assert.equal(checkPass.verdictLabel, "Geçti");
  assert.equal(checkPass.ok, true);
  assert.ok(checkPass.score >= 90 && checkPass.score <= 100);
  assert.deepEqual(checkPass, mirror.checkClipRules(applied, rules), "checkClipRules pass parity");

  /* Fail senaryoları: yasaklı kelime + küfür + kalıp/hashtag/mention/oran/süre eksikliği */
  const badClip = {
    ...goodClip,
    duration: 90,
    title: "Kumar rehberi shit",
    description: "Bahis ve fuck içeren metin",
    hashtags: ["#baska"],
  };
  const checkFail = backend.checkClipRules(badClip, rules);
  assert.equal(checkFail.verdict, "fail");
  assert.equal(checkFail.verdictLabel, "Kaldı");
  assert.equal(checkFail.ok, false);
  assert.equal(checkFail.bannedOk, false);
  assert.ok(checkFail.bannedFound.includes("kumar"));
  assert.ok(checkFail.bannedFound.includes("shit"));
  assert.equal(checkFail.durationOk, false);
  assert.equal(checkFail.captionOk, false);
  assert.equal(checkFail.mentionsOk, false);
  assert.ok(checkFail.score >= 0 && checkFail.score < 70);

  /* Aspect tek başına (width/height 16:9) düşürür */
  const wideFail = backend.checkClipRules({ ...applied, width: 1920, height: 1080 }, rules);
  assert.equal(wideFail.aspectOk, false);
  assert.equal(wideFail.verdict, "fail");

  /* Review (elle kontrol): otomatik ihlal yokken manualChecks skoru 85'e kısar */
  const reviewRules = { ...rules, manualFlags: ["music"], manualChecks: ["Ses seviyesini kulakla kontrol et"] };
  const checkReview = backend.checkClipRules(applied, reviewRules);
  assert.equal(checkReview.verdict, "review");
  assert.equal(checkReview.verdictLabel, "Elle kontrol");
  assert.equal(checkReview.ok, false);
  assert.ok(checkReview.score <= 85);
  assert.ok(checkReview.notes.some((n) => n.includes("Ses seviyesini")));
  assert.deepEqual(checkReview, mirror.checkClipRules(applied, reviewRules), "review parity");

  /* fixClipMetadata mutasyon + return + onarım + parity */
  const brokenA = JSON.parse(JSON.stringify(badClip));
  const brokenB = JSON.parse(JSON.stringify(badClip));
  const fixedBackend = backend.fixClipMetadata(brokenA, rules);
  const fixedMirror = mirror.fixClipMetadata(brokenB, { ...rules });
  assert.equal(fixedBackend, brokenA, "fixClipMetadata klibi yerinde değiştirir ve döndürür");
  assert.deepEqual(fixedBackend, fixedMirror, "fixClipMetadata parity");
  assert.equal(fixedBackend.campaignRuleCheck.durationOk, false, "süre ihlalini metin onarımı tek başına çözmez (planShieldFix durationEdit çözer)");
  assert.equal(fixedBackend.campaignRuleCheck.captionOk, true);
  assert.equal(fixedBackend.campaignRuleCheck.hashtagsOk, true);
  assert.equal(fixedBackend.campaignRuleCheck.keywordsOk, true);
  const durOkBroken = { ...JSON.parse(JSON.stringify(badClip)), duration: 25, end: 25 };
  assert.equal(backend.fixClipMetadata(durOkBroken, rules).campaignRuleCheck.ok, true, `süresi uygun klipte metin onarımı ok vermeli: ${durOkBroken.campaignRuleCheck.notes.join("; ")}`);
  assert.equal(fixedBackend.campaignRuleCheck.bannedOk, true);
  assert.equal(fixedBackend.campaignRuleCheck.mentionsOk, true);
  assert.ok(fixedBackend.description.toLocaleLowerCase("tr-TR").includes("@markahesabi"));
  assert.ok(fixedBackend.hashtags.includes("#Marka"));

  const emptyTitleFix = backend.fixClipMetadata({ index: 3, words: [{ word: "İnanılmaz" }, { word: "Sahne" }] }, rules);
  assert.deepEqual(emptyTitleFix, mirror.fixClipMetadata({ index: 3, words: [{ word: "İnanılmaz" }, { word: "Sahne" }] }, rules));
  assert.ok(emptyTitleFix.title.length > 0);

  /* "Bölüm 1" / teknik placeholder başlık-açıklama kalkan kontrolünde yakalanır ve onarılır */
  const placeholderClip = {
    ...applied,
    index: 2,
    title: "BÖLÜM 2",
    description: "Konuşma algılanamadığı için sahne/görsel akışına göre otomatik seçildi",
  };
  const phCheck = backend.checkClipRules(placeholderClip, rules);
  assert.equal(phCheck.placeholderOk, false);
  assert.equal(phCheck.verdict, "fail");
  assert.deepEqual(phCheck, mirror.checkClipRules(placeholderClip, rules), "placeholder check parity");
  const phA = JSON.parse(JSON.stringify(placeholderClip));
  const phB = JSON.parse(JSON.stringify(placeholderClip));
  backend.fixClipMetadata(phA, rules);
  mirror.fixClipMetadata(phB, { ...rules });
  assert.deepEqual(phA, phB, "placeholder fix parity");
  assert.equal(phA.campaignRuleCheck.placeholderOk, true, `placeholder temizlendi: ${phA.title}`);
  assert.ok(!/bölüm\s*\d+/i.test(phA.title), "başlıkta bölüm numarası kalmadı");
  assert.ok(phA.title.toLocaleLowerCase("tr-TR").includes("harika") || phA.title.toLocaleLowerCase("tr-TR").includes("kampanya"), `başlık klip anından türetildi: ${phA.title}`);

  /* CTA zorunluluğu metinden (ctaText) ve bindirmeden (overlayCta) sağlanır */
  const ctaRules = backend.rulesFromSettings({
    campaignEnabled: true,
    campaignBrief: 'Caption: #Marka video. CTA: "Profili ziyaret et" Detaylar bio\'da. Logo required. Music required.',
  }, { brand: "Marka" });
  assert.equal(ctaRules.requireCta, true);
  assert.equal(ctaRules.requireLogo, true);
  assert.equal(ctaRules.requireMusic, true);

  const longClip = { index: 2, start: 10, end: 90, duration: 80, width: 1920, height: 1080, title: "eski", description: "", hashtags: [] };
  const snapshot = JSON.stringify(longClip);

  const planRules = { ...ctaRules, aspect: "9:16", duration: { min: 15, max: 45 } };
  const planNoAssets = backend.planShieldFix(longClip, planRules, {});
  assert.equal(JSON.stringify(longClip), snapshot, "planShieldFix girdi klibini değiştirmez (saf)");
  assert.deepEqual(planNoAssets, mirror.planShieldFix(longClip, planRules, {}), "planShieldFix parity (assets yok)");
  assert.ok(planNoAssets.durationEdit && planNoAssets.renderNeeded);
  assert.ok(planNoAssets.durationEdit.end - planNoAssets.durationEdit.start <= 45 + 2);
  assert.equal(planNoAssets.edit.safeZone, true);
  assert.equal(planNoAssets.edit.safeZoneShiftCaptions, true);
  assert.equal(planNoAssets.projected.captionOk, true);
  assert.equal(planNoAssets.projected.logoOk, false, "logo dosyası yoksa plan logoOk'u true yapmaz");
  assert.ok(planNoAssets.notes.some((n) => /logo dosyası/i.test(n)));

  const assets = { logoFile: "C:/logo.png", musicFile: "C:/music.mp3", safeZone: true };
  const planAssets = backend.planShieldFix(longClip, ctaRules, assets);
  assert.deepEqual(planAssets, mirror.planShieldFix(longClip, ctaRules, assets), "planShieldFix parity (assets var)");
  assert.equal(planAssets.edit.logoFile, "C:/logo.png");
  assert.equal(planAssets.edit.musicFile, "C:/music.mp3");
  assert.ok(planAssets.edit.overlayCta);
  assert.equal(planAssets.projected.ok, true, `projected ok olmalı: ${planAssets.projected.notes.join("; ")}`);

  /* campaignRulesFrom: enabled koymaz, yeni alanları taşır */
  const crf = mirror.campaignRulesFrom({ description: brief, organizationName: "Marka" }, { description: brief });
  assert.equal("enabled" in crf, false, "campaignRulesFrom enabled alanı koymaz");
  assert.ok(crf.bannedWords.includes("kumar") && crf.mentionAccounts.includes("markahesabi"));

  console.log("✓ Reddetme Kalkanı 2.0 ve parity testleri geçti");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
