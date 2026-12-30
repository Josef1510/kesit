"use strict";

/* İzleme listesi, kural diff, bütçe yanma hızı, kişisel skor ve takip panosu testleri. */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const campaigns = require("../electron/lib/campaigns");
const tracker = require("../electron/lib/tracker");
const submissions = require("../electron/lib/submissions");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-tracker-test-"));

(async () => {
  try {
    const baseCampaign = {
      id: "camp12345",
      title: "Eclipse Klip",
      url: "https://contentrewards.com/c/campaigns/camp12345",
      description: "Eclipse için 15-45 sn video. Zorunlu hashtag: #Eclipse. Caption: #Eclipse deneme",
      hashtags: ["#Eclipse"],
      duration: { min: 15, max: 45 },
      ratePer1k: 1.0,
      rateLabel: "$1/1K",
      budgetLeft: 1000,
      budgetTotal: 5000,
      budgetSpent: 4000,
      minPayout: 10,
      maxPayout: 500,
      status: "active",
      active: true,
      liveStatus: "live",
      brand: "Eclipse",
      organizationName: "Eclipse",
    };
    const other = { ...baseCampaign, id: "other6789", title: "Başka Kampanya", hashtags: ["#Baska"] };

    campaigns.writeStore(tmp, {
      updatedAt: new Date().toISOString(),
      campaigns: [baseCampaign, other],
      history: {},
      source: {},
      changeLog: [],
      watched: [],
    });

    /* 1. setWatched */
    const w1 = campaigns.setWatched(tmp, "camp12345", true);
    assert.equal(w1.ok, true);
    const st1 = campaigns.readStore(tmp);
    assert.deepEqual(st1.watched, ["camp12345"], "store.watched dizisi güncellendi");
    assert.equal(st1.campaigns.find((c) => c.id === "camp12345").watched, true, "kartta c.watched boolean");

    /* 2. buildRuleDiff */
    const nextRules = {
      ...baseCampaign,
      description: "Eclipse için 20-60 sn video. Zorunlu hashtag: #Eclipse #Yeni. Caption: #Eclipse deneme",
      hashtags: ["#Eclipse", "#Yeni"],
      ratePer1k: 2,
      rateLabel: "$2/1K",
    };
    const diff = campaigns.buildRuleDiff(baseCampaign, nextRules);
    assert.equal(diff.changed, true);
    assert.ok(diff.fields.some((f) => f.key === "hashtags"));
    assert.ok(diff.fields.some((f) => f.key === "ratePer1k"));
    assert.ok(Array.isArray(diff.rows) && diff.rows.some((r) => r.kind === "add" || r.kind === "change"), "yan yana diff satırları var");
    assert.ok(typeof diff.beforeText === "string" && typeof diff.afterText === "string");
    assert.equal(campaigns.buildRuleDiff(baseCampaign, baseCampaign).changed, false, "ayni kuralda diff.changed false");
    assert.equal(
      campaigns.buildRuleDiff({ ...baseCampaign, ratePer1k: 0, rateLabel: undefined }, { ...baseCampaign, ratePer1k: 0, rateLabel: "—" }).changed,
      false,
      "sifir CPM'de '—' normalizasyonu sahte oran farki uretmez"
    );

    /* 3. checkWatchedDetails: yalnız izlenenler çağrılır; değişiklik diff ve hata failure olarak raporlanır */
    campaigns.setWatched(tmp, "camp12345", true);
    const calledIds = [];
    const res = await campaigns.checkWatchedDetails(tmp, {
      delayMs: 0,
      fetcher: async (id) => {
        calledIds.push(id);
        if (id === "camp12345") {
          return {
            ok: true,
            detail: {
              ...nextRules,
              id,
              rateCents: 200,
              description: "Eclipse için 20-60 sn video. Zorunlu hashtag: #Eclipse #Yeni.",
            },
          };
        }
        throw new Error("çağrılmamalıydı");
      },
    });
    assert.deepEqual(calledIds, ["camp12345"], "yalnızca izlenen kampanya detay sayfası okundu");
    assert.equal(res.checked, 1);
    assert.equal(res.failures.length, 0);
    assert.equal(res.changes.length, 1);
    assert.ok(res.changes[0].diff && res.changes[0].diff.changed, "değişiklikte diff nesnesi döndü");
    assert.ok(res.changes[0].diff.fields.some((f) => f.key === "hashtags"), "hashtag değişikliği diff'te");

    /* Hata durumu */
    const resFail = await campaigns.checkWatchedDetails(tmp, {
      delayMs: 0,
      fetcher: async () => ({ ok: false, message: "HTTP 503" }),
    });
    assert.equal(resFail.checked, 0);
    assert.equal(resFail.failures.length, 1);
    assert.match(resFail.failures[0].message, /503/);

    /* 4. computeBurnRate */
    const now = Date.now();
    const history = [
      { ts: new Date(now - 48 * 3600000).toISOString(), spent: 1000, budgetLeft: 4000 },
      { ts: new Date(now - 24 * 3600000).toISOString(), spent: 2000, budgetLeft: 3000 },
      { ts: new Date(now).toISOString(), spent: 3000, budgetLeft: 2000 },
    ];
    const burn = campaigns.computeBurnRate(history, { budgetLeft: 2000 });
    assert.ok(Math.abs(burn.dailyBurn - 1000) < 1, `günlük yanma ~1000 (${burn.dailyBurn})`);
    assert.ok(Math.abs(burn.daysLeft - 2) < 0.05, "2 gün kaldı tahmini");
    assert.match(burn.label, /bu hızla ~.*günde biter/, "bütçe tükenme etiketi");

    /* 5. parseTrackerCsv + upsertCard + applyPatch + stage akışı */
    const csv = "Kampanya; Link; Görüntülenme; Ödeme; Aşama\nEclipse Klip; https://www.tiktok.com/@k/video/111; 50000; 100; Yüklendi\nDiğer; https://www.instagram.com/reel/222; 12000; 0; Reddedildi";
    const rows = tracker.parseTrackerCsv(csv);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].views, 50000);
    assert.equal(rows[0].stage, "yuklendi");

    const imp = submissions.importCsv(tmp, csv);
    assert.equal(imp.ok, true);
    assert.equal(imp.created, 2);
    assert.equal(tracker.STAGES.length, 7, "7 aşama tanımlı");

    const card = submissions.upsertCard(tmp, { id: "sub-test-1", campaignId: "camp12345", campaignTitle: "Eclipse Klip", stage: "kuyrukta" });
    assert.equal(card.ok, true);
    const up1 = submissions.update(tmp, "sub-test-1", { postUrl: "https://www.tiktok.com/@k/video/999", views: "80,000", payout: "160", stage: "odendi" });
    assert.equal(up1.ok, true);
    assert.equal(up1.item.stage, "odendi");
    assert.equal(up1.item.status, "teslim-edildi", "aşamaya bağlı eski status alanı korunur");
    assert.equal(up1.item.views, 80000);
    assert.equal(up1.item.payout, 160);
    assert.ok(up1.item.paidAt, "ödendi aşamasında paidAt dolar");

    /* 6. board ve personalSummary */
    const b = submissions.board(tmp);
    assert.equal(b.ok, true);
    assert.equal(b.columns.length, 7);
    assert.equal(b.stages.length, 7);
    assert.ok(b.summary.approvalRate >= 0 && b.summary.approvalRate <= 1, "approvalRate 0-1 arası");

    /* 7. scoreUserCampaign */
    const scored = tracker.scoreUserCampaign({ items: b.items }, baseCampaign);
    assert.ok(scored.score !== null && scored.score >= 0 && scored.score <= 100, "kişisel skor 0-100");
    assert.ok(Array.isArray(scored.reasons) && scored.reasons.length > 0, "skor gerekçeleri");

    const emptyScore = tracker.scoreUserCampaign({ items: [] }, { id: "never-seen", title: "Hiç" });
    assert.equal(emptyScore.score, null, "veri yoksa skor null");
    assert.equal(emptyScore.label, "Henüz kişisel veri yok");

    /* submissions.json diski de güncellendi */
    assert.ok(fs.existsSync(path.join(tmp, "submissions.json")), "submissions.json diske yazıldı");

    console.log("OK test-tracker: izleme, diff, yanma hızı, pano ve kişisel skor testleri geçti.");
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
