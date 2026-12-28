"use strict";

/* Canlı kaynak senkronu: initialResults'ın tüm sayfaları, kaynağın kategori
   ağacı/sekmeleri, orijinal alanların korunması ve değişim takibi doğrulanır. */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const c = require("../electron/lib/campaigns");

const push = (obj) => `self.__next_f.push([1,${JSON.stringify(JSON.stringify(obj))}]);`;
const campaign = (id, extra = {}) => ({
  id,
  title: `Kampanya ${id}`,
  brand: "Clipr Agency",
  organizationProfileHandle: "clipr-agency",
  category: "Music",
  description: 'Caption: #CloudGirl "Eclipse" clip 10-40 seconds',
  ratePer1kLabel: "⁦$1–$1.50⁩",
  budgetSpentLabel: "$$2K",
  budgetTotalLabel: "$$7K",
  budgetSpentRaw: 2000,
  budgetTotalRaw: 7000,
  availableBudgetRaw: 5000,
  progressPercentage: 28.6,
  fundedAgo: "1w:eyJ3ZWVrcyI6MX0=",
  platforms: ["tiktok", "instagram"],
  ...extra,
});

const payload = {
  initialConfiguration: {
    categories: [
      { id: "entertainment", label: "Entertainment" },
      { id: "movie-clips", label: "Movie Clips", parent: "entertainment" },
      { id: "music", label: "Music" },
    ],
    modes: [{ id: "clipping", label: "Clipping" }, { id: "ugc", label: "UGC" }],
  },
  initialResults: [
    { pageIndex: 0, servingId: "srv-1", nextCursor: "c1", campaigns: [campaign("aaaaaa01"), campaign("aaaaaa02")] },
    { pageIndex: 1, servingId: "srv-1", nextCursor: "c2", campaigns: [campaign("aaaaaa03"), campaign("aaaaaa04")] },
  ],
  nextPageHref: "/c/discover/clipping?page=2",
};

const decoded = c.decodeRsc(push(payload));
const pages = c.parseInitialResults(decoded);
assert.equal(pages.length, 2, "initialResults içindeki iki sonuç sayfası okunmalı");
assert.equal(pages.flatMap((p) => p.campaigns).length, 4, "4 kampanya okunmalı");
assert.equal(c.parseNextPageHref(decoded), "/c/discover/clipping?page=2");
const config = c.parseInitialConfig(decoded);
assert.equal(config.categories.length, 3);
assert.deepEqual(config.modes.map((m) => m.id), ["clipping", "ugc"]);

const now = Date.now();
const raw = { ...pages[0].campaigns[0], _pageIndex: 0, _servingId: "srv-1" };
const first = c.normalizeCampaign(raw, null, now, null, { mode: "clipping", pageIndex: 0, servingId: "srv-1", rank: 0 });
assert.equal(first.rateLabel, "$1–$1.50/1K", "kaynağın oran etiketi sitedeki gibi /1K ile korunmalı");
assert.equal(first.sourceRateLabel, "$1–$1.50/1K");
assert.equal(first.sourceSpentLabel, "$2K", "kaynağın çift dolar kaçışı çözülür");
assert.equal(first.sourceTotalLabel, "$7K");
assert.equal(first.sourceFundedAgo, "1w", "kodlanmış fonlama süresi kısa etikete çevrilir");
assert.equal(first.sourceProgress, 28.6);
assert.equal(first.sourceMode, "clipping");
assert.equal(first.sourceServingId, "srv-1");
assert.equal(first.sourceRank, 0);
assert.equal(first.liveStatus, "live");
assert.equal(first.isNew, true);
assert.equal(first.sourceRaw.ratePer1kLabel, "⁦$1–$1.50⁩");
assert.equal(c.normalizeCampaign({ ...raw, ratePer1kLabel: "$$2", budgetSpentLabel: "$$2.3K" }, null, now, null).rateLabel, "$2/1K");
assert.equal(c.normalizeCampaign({ ...raw, ratePer1kLabel: "$$2", budgetSpentLabel: "$$2.3K" }, null, now, null).sourceSpentLabel, "$2.3K");

const changed = c.normalizeCampaign({
  ...raw,
  description: 'Caption: #CloudGirl "Eclipse" clip 15-45 seconds',
  availableBudgetRaw: 1000,
}, null, now + 1000, first, { mode: "clipping", pageIndex: 0, servingId: "srv-1", rank: 0 });
assert.deepEqual(c.compareRules(first, changed), ["brief", "süre", "bütçe"]);
assert.equal(changed.isNew, false);
assert.equal(changed.firstSeenAt, first.firstSeenAt, "ilk görülme zamanı korunmalı");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-discovery-"));
try {
  const store = {
    updatedAt: new Date(now).toISOString(),
    campaigns: [first, changed],
    history: {},
    source: {
      modes: config.modes,
      categories: config.categories,
      lastScan: { at: new Date(now).toISOString(), mode: "clipping", pages: 2, requests: 1, fetched: 4, added: 3, changed: 1, removed: 0 },
    },
    changeLog: [
      { at: new Date(now).toISOString(), kind: "new", id: "aaaaaa01", title: "Kampanya aaaaa001", keys: [] },
      { at: new Date(now).toISOString(), kind: "changed", id: "aaaaaa01", title: "Kampanya aaaaa001", keys: ["brief"] },
    ],
  };
  c.writeStore(dir, store);
  const feed = c.changeFeed(dir);
  assert.equal(feed.stats.new24h, 1);
  assert.equal(feed.stats.changed7d, 1);
  assert.equal(feed.source.categories.length, 3);

  const sorted = c.filterAndSort(store.campaigns, { sort: "source" });
  assert.equal(sorted[0].sourceRank, 0);
  assert.equal(c.filterAndSort(store.campaigns, { freshness: "24h" }).length, 2);
  assert.equal(c.filterAndSort([{ ...first, liveStatus: "gone" }, first], { liveState: "gone" }).length, 1);
  assert.equal(c.filterAndSort([{ ...first, liveStatus: "gone" }, first], { liveState: "live" }).length, 1);
  assert.equal(c.filterAndSort([{ ...first, liveStatus: "gone" }, first]).length, 2, "IPC varsayılanı kapanan kayıtları saklamalı");

  /* Hiyerarşik kategori ağacında üst kategori alt dalları da kapsar. */
  const tree = [{ id: "music", label: "Music" }, { id: "pop", label: "Pop", parent: "music" }];
  const [pop, rock] = [
    { ...first, id: "p1", category: "Pop" },
    { ...first, id: "p2", category: "Rock" },
  ];
  assert.deepEqual([...c.categoryLabels({ categories: tree }, "Music")], ["Music", "Pop"]);
  assert.equal(c.filterAndSort([pop, rock], { category: "Music" }, { categories: tree }).length, 1);
  assert.equal(c.filterAndSort([pop, rock], { category: "Music" }, { categories: tree })[0].id, "p1");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log("✓ canlı kaynak senkronu, orijinal alanlar, kategori ağacı ve değişim takibi testleri geçti");
