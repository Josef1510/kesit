"use strict";

/* Bölünen her klip için seçili kampanyanın konusuna göre farklı başlık,
   açıklama, etiket ve hashtag üretildiğini doğrular (konuşmasız klipler dâhil). */

const assert = require("node:assert/strict");
const {
  rulesFromSettings,
  applyCampaignRules,
  campaignTopics,
  checkClipRules,
  buildCaptionPackage,
  buildCaptionVariants,
} = require("../electron/lib/campaign-rules");
const { generateEmbeddedMeta } = require("../electron/lib/embedded-agent");

const eclipseRules = rulesFromSettings({
  campaignEnabled: true,
  campaignBrand: "Eclipse",
  campaignBrief: 'Caption: #CloudGirl "Eclipse" clip 10-40 seconds. Cloud Girl movie sahneleri, drama ve gerilim.',
  campaignKeywords: "eclipse,cloudgirl",
  campaignHashtags: "#CloudGirl #Eclipse",
}, { title: "Cloud Girl Movie Clipping", url: "https://contentrewards.com/c/campaigns/97fc912b" });

const growthRules = rulesFromSettings({
  campaignEnabled: true,
  campaignBrand: "CreatorLab",
  campaignBrief: 'Caption: #Creator #Growth "içerik üretimi" 15-45 saniye, büyüme taktikleri.',
  campaignKeywords: "creatorlab,içerik",
  campaignHashtags: "#Creator #Growth",
}, { title: "Creator Lab Growth" });

const silentClips = [1, 2, 3].map((i) => ({
  index: i,
  start: (i - 1) * 20,
  end: i * 20,
  duration: 20,
  text: "",
  words: [],
  sentences: [],
  signals: [{ key: "visual", label: "Görsel/sahne modu", value: 1 }],
  title: `kesit-silent-visual — en iyi bölüm ${i}`,
  description: "Konuşma algılanamadığı için sahne/görsel akışına göre otomatik seçildi.",
  hashtags: ["#kesit", "#shorts"],
}));

const GENERIC = /en iyi bölüm|bölüm\s*\d+|konuşma algılanamadığı|uygun konuşma penceresi|sahne\/görsel akışına göre otomatik seçildi/i;

(async () => {
  assert.ok(campaignTopics(eclipseRules).length >= 3, "kampanya konu kelimeleri çıkarılmalı");

  const eclipseOut = silentClips.map((clip) => applyCampaignRules({ ...clip }, eclipseRules));
  const titles = new Set(eclipseOut.map((c) => c.title));
  const descs = new Set(eclipseOut.map((c) => c.description));
  assert.equal(titles.size, eclipseOut.length, "her klibin başlığı farklı olmalı");
  assert.equal(descs.size, eclipseOut.length, "her klibin açıklaması farklı olmalı");
  for (const c of eclipseOut) {
    assert.ok(c.title.length >= 10 && c.title.length <= 90, "başlık uzunluğu");
    assert.ok(!GENERIC.test(c.title) && !GENERIC.test(c.description), "jenerik teknik metin olmamalı");
    assert.ok(c.title.toLocaleLowerCase("tr-TR").includes("eclipse"), "başlık kampanya markasını taşımalı");
    assert.ok(c.hashtags.includes("#CloudGirl") && c.hashtags.includes("#Eclipse"), "zorunlu hashtag'ler");
    assert.ok(c.hashtags.length >= 5, "konuya özgü ek hashtag'ler üretilmeli");
    assert.ok((c.tags || []).length >= 4, "etiket listesi dolu olmalı");
    assert.equal(c.campaignRuleCheck.ok, true, `kural kontrolü: ${c.campaignRuleCheck.notes.join("; ")}`);
    assert.ok(c.description.includes("https://contentrewards.com/c/campaigns/97fc912b"), "hedef bağlantı");
  }
  assert.equal(eclipseRules.captionTemplate, '#CloudGirl "Eclipse" clip', "brief caption kalıbı birebir çıkarılmalı");
  for (const c of eclipseOut) {
    assert.ok(c.description.includes(eclipseRules.captionTemplate), "caption kalıbı açıklamada birebir");
  }
  console.log("ECLIPSE KLIPLERİ");
  for (const c of eclipseOut) {
    console.log(` #${c.index} ${c.title}\n    ${c.description}\n    ${c.hashtags.join(" ")} | etiket: ${c.tags.join(", ")}`);
  }

  /* Aynı klip başka kampanyada başka konuyla üretilmeli. */
  const growthOut = applyCampaignRules({ ...silentClips[0] }, growthRules);
  assert.ok(!growthOut.title.includes("Eclipse") && growthOut.title.includes("CreatorLab"), "kampanya bazlı başlık");
  assert.ok(growthOut.hashtags.includes("#Creator") && growthOut.hashtags.includes("#Growth"));
  assert.equal(growthOut.campaignRuleCheck.ok, true);
  console.log("CREATORLAB KLIBİ", growthOut.title, "|", growthOut.hashtags.join(" "));

  /* Gerçek brief'te konuşma ve süre kuralı olmasa bile brief konusundan üretim. */
  const musicRules = rulesFromSettings({
    campaignEnabled: true,
    campaignBrand: "Clipr Agency",
    campaignBrief: "Some songs make an ordinary moment feel cinematic. This campaign brings new music into those moments through original edits that connect sound, emotion and culture.",
    campaignKeywords: "clipr, agency, paid, clipped",
    campaignHashtags: "#CliprAgency",
  }, { title: "Clipr Agency" });
  const musicOut = [1, 2, 3].map((i) => applyCampaignRules({ ...silentClips[i - 1] }, musicRules));
  assert.equal(new Set(musicOut.map((c) => c.title)).size, 3, "müzik brief'i başlıkları farklı");
  assert.ok(musicOut.some((c) => /songs|ordinary|cinematic|music/i.test(c.title)), "brief konusu başlıkta");
  assert.ok(musicOut.some((c) => /cinematic|music|emotion|songs/i.test(c.description)), "brief konusu açıklamada");
  for (const c of musicOut) {
    assert.ok(c.hashtags.includes("#CliprAgency"), "zorunlu hashtag");
    assert.equal(c.campaignRuleCheck.ok, true);
  }
  console.log("MÜZİK BRIEF'İ", musicOut.map((c) => c.title).join(" / "));

  /* Konuşma + görsel etiketleri olan klip kendi anını metadata'ya taşımalı. */
  const spoken = {
    index: 4, start: 60, end: 80, duration: 20,
    text: "Bu sahnede Cloud Girl gerilim dolu bir karar veriyor ve Eclipse dünyası değişiyor.",
    words: [], sentences: [],
    visualTags: ["karanlık ortam", "bir kişi görünüyor"],
    visualSummary: "Karanlık bir odada tek kişi pencereden dışarı bakıyor.",
    hashtags: [],
  };
  const spokenOut = applyCampaignRules(spoken, eclipseRules);
  assert.ok(spokenOut.title.toLocaleLowerCase("tr-TR").includes("sahnede"), "konuşmadan başlık");
  assert.ok(spokenOut.tags.includes("gerilim") || spokenOut.hashtags.some((h) => /gerilim/i.test(h)), "konu etiketi");
  assert.equal(spokenOut.campaignRuleCheck.ok, true);
  console.log("KONUŞMALI KLİP", spokenOut.title, "|", spokenOut.description.slice(0, 110));

  const visualOut = applyCampaignRules({
    index: 5, start: 80, end: 100, duration: 20,
    text: "", words: [], sentences: [],
    signals: [{ key: "visual", label: "Görsel/sahne modu", value: 1 }],
    visualTags: ["karanlık ortam", "bir kişi görünüyor"],
    visualSummary: "Karanlık bir odada tek kişi pencereden dışarı bakıyor.",
    hashtags: [],
  }, eclipseRules);
  assert.ok(/karanl[iı]k/i.test(visualOut.description), "görsel özetten açıklama");
  assert.ok(visualOut.hashtags.some((h) => /karanl[iı]k|gece/i.test(h)), "görsel etiketinden hashtag");
  console.log("GÖRSEL KLİP", visualOut.title, "|", visualOut.description.slice(0, 110));

  /* Gömülü ajan kampanya kurallarını alıp konuya uygun çıktı vermeli. */
  const embedded = await generateEmbeddedMeta({
    clip: { ...silentClips[1], text: "Cloud Girl movie gerilim sahnesi" },
    sourceName: "cloud-girl.mp4",
    language: "tr",
    settings: {},
    sourcePath: null,
    workDir: process.cwd(),
    campaignRules: eclipseRules,
  });
  assert.ok(embedded.hashtags.includes("#CloudGirl") && embedded.hashtags.includes("#Eclipse"));
  assert.ok((embedded.tags || []).length >= 3, "gömülü ajan etiket üretmeli");
  assert.ok(embedded.title.toLocaleLowerCase("tr-TR").includes("eclipse"));
  console.log("GÖMÜLÜ AJAN", embedded.title, "|", embedded.hashtags.join(" "));

  /* Hazır kopya paketi ve platform varyantları: zorunlu kalıp/hashtag korunur,
     karakter sınırlarına uyulur, kural kontrolü geçer. */
  const variants = buildCaptionVariants(eclipseOut[0], eclipseRules);
  assert.equal(variants.length, 5, "5 platform varyantı üretilmeli");
  for (const v of variants) {
    assert.ok(v.title.length <= v.limits.title, `${v.platform} başlık sınırı`);
    assert.ok(v.description.length <= v.limits.description, `${v.platform} açıklama sınırı`);
    assert.ok(v.hashtags.length <= v.limits.hashtags, `${v.platform} hashtag sınırı`);
    assert.ok(v.hashtags.includes("#CloudGirl"), `${v.platform} zorunlu hashtag`);
    assert.ok(v.description.includes(eclipseRules.captionTemplate), `${v.platform} caption kalıbı`);
    assert.ok(v.text.includes(v.title) && v.text.includes(v.hashtags.join(" ")), `${v.platform} yapıştırılabilir paket`);
    assert.equal(v.check.ok, true, `${v.platform} kural kontrolü: ${v.check.notes.join("; ")}`);
  }
  const pkg = buildCaptionPackage(eclipseOut[0], eclipseRules, "x");
  assert.ok(pkg.description.length <= 280, "X açıklama 280 karakteri aşmamalı");
  const longX = buildCaptionPackage({
    ...eclipseOut[0],
    description: `${eclipseRules.captionTemplate} ${"uzun sahne anlatımı ".repeat(30)}`,
  }, eclipseRules, "x");
  assert.ok(longX.description.length <= 280, "uzun açıklama X sınırında kalmalı");
  assert.ok(longX.description.includes(eclipseRules.captionTemplate), "X varyantında caption kalıbı korunmalı");
  const broken = checkClipRules({ ...eclipseOut[0], description: "sadece kısa metin" }, eclipseRules);
  assert.equal(broken.ok, false, "caption kalıbı eksikse kural ihlali");
  assert.equal(broken.captionOk, false);
  console.log("HAZIR KOPYA PAKETİ", variants.map((v) => `${v.platform}:${v.description.length}`).join(" · "));

  console.log("✓ kampanya bazlı klip metadata testleri geçti");
})().catch((error) => { console.error(error); process.exit(1); });
