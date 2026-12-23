/* Yerel Kampanya Asistanı — ücretsiz, sınırsız, API anahtarı yok.
   Seçili kampanya verisini (brief, oran, bütçe, top klipler) kullanarak
   özet, kazanan klip analizi ve 5 video planı üretir. */

function clean(s, max = 220) {
  return String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function money(v) {
  const n = Number(v) || 0;
  if (!n) return "$0";
  if (n >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return `$${n.toFixed(n < 10 ? 2 : 0).replace(/\.00$/, "")}`;
}

function compact(v) {
  const n = Number(v) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return String(Math.round(n));
}

function parseDuration(text) {
  const m = /(\d{1,3})\s*(?:-|–|to|ile)\s*(\d{1,3})\s*(?:sn|saniye|sec|second|seconds)/i.exec(String(text || ""));
  if (!m) return null;
  const lo = Number(m[1]); const hi = Number(m[2]);
  return lo >= 5 && hi <= 300 && hi > lo ? { min: lo, max: hi, target: Math.round((lo + hi) / 2) } : null;
}

function topClips(detail, campaign) {
  const clips = (Array.isArray(detail?.topClips) && detail.topClips.length)
    ? detail.topClips
    : (Array.isArray(campaign?.topClips) ? campaign.topClips : []);
  return clips
    .map((c, i) => ({
      rank: Number(c.rank) || i + 1,
      title: clean(c.title || `Klip ${i + 1}`, 120),
      views: Number(c.totalViews) || 0,
      platform: clean(c.platform || "", 20),
      postUrl: c.postUrl || c.videoUrl || "",
      videoUrl: c.videoUrl || c.postUrl || "",
    }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 5);
}

function hashtagsFrom(campaign, detail, extra = []) {
  const desc = String(detail?.description || campaign?.description || "");
  const found = [];
  const seen = new Set();
  const push = (tag) => {
    const norm = String(tag || "").trim();
    if (!norm) return;
    const key = norm.toLocaleLowerCase("tr-TR");
    if (!seen.has(key)) { seen.add(key); found.push(norm); }
  };
  for (const m of desc.matchAll(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)) push(`#${m[1]}`);
  const brand = String(campaign?.brand || "").replace(/[^\p{L}\p{N}]/gu, "");
  if (brand) push(`#${brand}`);
  for (const t of extra) push(String(t || "").trim().startsWith("#") ? t : `#${String(t || "").trim()}`);
  return found.filter(Boolean).slice(0, 8);
}

export function summarizeCampaign(campaign, detail) {
  const d = detail || {};
  const desc = String(d.description || campaign?.description || "").trim();
  const duration = parseDuration(desc);
  const clips = topClips(d, campaign);
  const rate = Number(campaign?.ratePer1k) || 0;
  const minPayout = Number(campaign?.minPayout) || 0;
  const minViews = rate > 0 && minPayout > 0 ? Math.ceil((minPayout / rate) * 1000) : null;
  const lines = [
    `Kampanya: ${campaign?.title || "Kampanya"} (${campaign?.brand || "marka"})`,
    `Ödeme: ${campaign?.rateLabel || "—"} / 1K görüntülenme · kalan bütçe ${money(campaign?.budgetLeft)} / ${money(campaign?.budgetTotal)}.`,
    minViews ? `Ödeme eşiği: yaklaşık ${compact(minViews)} görüntülenme (min ödeme ${money(minPayout)}).` : "Ödeme eşiği: kampanya sayfasında net yazmıyor; düşük risk için kısa ve güçlü hook kullan.",
    `Kalan potansiyel: ${campaign?.viewsLeft ? compact(campaign.viewsLeft) + " görüntülenme" : "hesaplanamadı"} · tahmini süre ${campaign?.burnRate > 0 ? Math.round(campaign.daysLeft) + " gün" : "—"}.`,
    duration ? `Süre kuralı: ${duration.min}-${duration.max} sn (hedef ${duration.target} sn).` : "Süre kuralı: brief'te net aralık bulunamadı; 20-35 sn güvenli aralık.",
    campaign?.requiresApplication ? "Katılım: başvuru gerekir." : "Katılım: başvurusuz, hızlı başlanabilir.",
    campaign?.audience ? `Hedef kitle: ${campaign.audience.country} izleyicinin en az %${campaign.audience.percent} olması isteniyor.` : "Hedef kitle: açık ülke kuralı görünmüyor (brief'i yine de kontrol et).",
    clips.length ? `En çok izlenen örnekler: ${clips.slice(0, 3).map((c) => `${compact(c.views)} izlenme`).join(", ")}.` : "Top klip verisi yok; önce kampanya sayfasındaki örnekleri açıp formatı kopyala.",
  ];
  return { lines, duration, minViews, topClips: clips, brief: desc.slice(0, 1800) };
}

export function makeVideoPlans(campaign, detail, count = 5) {
  const summary = summarizeCampaign(campaign, detail);
  const desc = String(detail?.description || campaign?.description || "");
  const brand = clean(campaign?.brand || campaign?.title || "Marka", 40);
  const title = clean(campaign?.title || brand, 60);
  const dur = summary.duration?.target || 28;
  const tags = hashtagsFrom(campaign, detail, ["kesit", "fyp", "viral"]);
  const clips = summary.topClips;
  const sourceLinks = (detail?.sourceLinks?.length ? detail.sourceLinks : campaign?.sourceLinks) || [];
  const lower = desc.toLowerCase();

  const angles = [];
  if (/unbox|ürün|product|review|inceleme|gift|hediye|koleksiyon|collect/.test(lower)) {
    angles.push({ hook: "İlk 2 saniyede sonucu göster", angle: "Unboxing/ürün tepkisi", cta: "Yorumlara sor, kampanya hashtag'ini ekle" });
  }
  if (/react|tepki|duet|stitch|yorum|comment/.test(lower)) {
    angles.push({ hook: "En şaşırtıcı anla aç", angle: "Tepki/yorum klibi", cta: "Sen olsan ne yapardın? diye sor" });
  }
  if (/game|oyun|gameplay|clip|montage/.test(lower)) {
    angles.push({ hook: "Kazanma/komik hata anı", angle: "Oyun highlight", cta: "Tam hali için kaynağa yönlendir" });
  }
  if (/music|şarkı|song|müzik|track|sound/.test(lower)) {
    angles.push({ hook: "Beat drop / nakarat girişi", angle: "Müzik anı + altyazı", cta: "Şarkı adını sabitle" });
  }
  if (/movie|film|trailer|fragman|scene|sahne/.test(lower)) {
    angles.push({ hook: "En duygusal/şok sahneyle aç", angle: "Film sahnesi + kısa tepki", cta: "Tarih/isim bilgisini ekle" });
  }
  angles.push({ hook: "Merak sorusuyla aç", angle: "Merak + hızlı kesim", cta: "Devamı için takip" });
  angles.push({ hook: "Şok eden sayı/sonuç", angle: "Sonuç odaklı kısa anlatım", cta: "Kampanya hashtag'ini ekle" });
  angles.push({ hook: "Önce/sonra kontrastı", angle: "Dönüşüm/karşılaştırma", cta: "Kaydet ve paylaş" });
  angles.push({ hook: "En çok izlenen örneği model al", angle: "Kazanan formatı yeniden kur", cta: "Aynı hook formatını kullan" });

  const used = new Set();
  const plans = [];
  for (let i = 0; i < Math.max(3, count); i += 1) {
    const a = angles[i % angles.length];
    const ref = clips[i % Math.max(1, clips.length)];
    const source = sourceLinks[i % Math.max(1, sourceLinks.length)] || ref?.videoUrl || ref?.postUrl || "";
    const planTitle = [
      `${brand}: ${a.angle}`,
      `${title} — ${a.hook}`,
      `${brand} için ${dur}sn ${a.angle.toLowerCase()}`,
      `${a.angle} #${i + 1}`,
      `${brand} viral deneme ${i + 1}`,
    ][i % 5];
    const key = planTitle.toLowerCase();
    if (used.has(key) && plans.length > 0) continue;
    used.add(key);
    const rawRate = String(campaign?.rateLabel || "").trim();
    const rateText = (rawRate && rawRate !== "—") ? rawRate : (campaign?.ratePer1k ? `$${Number(campaign.ratePer1k).toFixed(2).replace(/\.00$/, "")}/1K` : "oran");
    const why = ref
      ? `Referans: top klip ${compact(ref.views)} izlenme aldı (${ref.platform || "platform"}). Benzer ilk 2 saniye hook'unu kullan.`
      : `Kampanya brief'i ve ${rateText} ödeme modeline göre düşük riskli format.`;
    plans.push({
      id: `${campaign?.id || "camp"}-${i + 1}`,
      name: planTitle,
      hook: a.hook,
      angle: a.angle,
      duration: dur,
      sourceUrl: source,
      why,
      caption: `${a.hook}. ${brand} için ${a.angle.toLowerCase()} formatı. ${a.cta}.`,
      title: planTitle,
      description: `${brand} / ${title} kampanyası için ${dur} sn klip.\nHook: ${a.hook}\nFormat: ${a.angle}\nCTA: ${a.cta}\nNeden: ${why}`,
      hashtags: tags,
      platformTip: ref?.platform ? `Referans platform: ${ref.platform}` : "TikTok/Reels/Shorts için dikey 9:16",
    });
    if (plans.length >= count) break;
  }
  return { summary, plans };
}

function findCampaigns(campaigns, question) {
  const q = String(question || "").toLowerCase();
  const tokens = q.split(/[^\p{L}\p{N}]+/u).map((t) => t.trim()).filter((t) => t.length >= 3);
  if (!tokens.length) return [];
  return (campaigns || [])
    .map((c) => {
      const hay = `${c.title || ""} ${c.brand || ""} ${c.category || ""} ${c.description || ""}`.toLowerCase();
      const score = tokens.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0) + (Number(c.ratePer1k) || 0) / 10;
      return { c, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.c);
}

export function answerCampaignQuestion({ question, campaign, detail, campaigns = [] }) {
  const q = String(question || "").toLowerCase().trim();
  const url = (String(question || "").match(/https?:\/\/\S+/i) || [])[0] || "";

  if (url) {
    return { sections: [{ type: "import", title: "Kampanya bağlantısı bulundu", lines: [`Bu bağlantıyı içe aktarabilirim: ${url}`, "Aşağıdaki İçe aktar alanına yapıştırıp kampanyayı kaydedebilirsin."], url }], plans: [], summary: null };
  }

  const asksAboutCampaigns = /kampanya\w*[^.?!]{0,24}\b(bul|ara|öner|oner|listele)\b|başka kampanya|hangi kampanya/.test(q);
  const wantsFind = asksAboutCampaigns || (!campaign && /(bul|ara|öner|oner|listele|whop|rewards)/.test(q));
  if (wantsFind) {
    const found = findCampaigns(campaigns, q);
    return {
      sections: [{
        type: "find",
        title: found.length ? "Bulduğum kampanyalar" : "Kampanya bulma",
        lines: found.length
          ? ["İsteğine en yakın kampanyalar (yerel tarama listesinden):"]
          : ["Önce 'Kampanyaları tara' ile listeyi güncelle, sonra örn. 'oyun kampanyası bul' yaz. Content Rewards kampanya linkini yapıştırırsan içe aktarırım."],
        items: found.map((c) => ({ id: c.id, title: c.title, brand: c.brand, rate: c.rateLabel, left: money(c.budgetLeft), score: c.score })),
      }],
      plans: [],
      summary: null,
    };
  }

  if (!campaign) {
    return { sections: [{ type: "rules", title: "Kampanya seç", lines: ["Soldan bir kampanya seç veya kampanya linki yapıştır. Sonra kuralları özetler, en çok kazanan klipleri inceler ve 5 video planı çıkarırım."] }], plans: [], summary: null };
  }

  const summary = summarizeCampaign(campaign, detail);
  const plans = makeVideoPlans(campaign, detail, 5).plans;
  const top = summary.topClips;

  const wantsRules = /(kural|brief|şart|sart|nasıl|nasil|ne yap|özet|ozet|detay)/.test(q);
  const wantsTop = /(en çok|en cok|kazandır|kazandir|top|iyi performans|izlenen|viral olan|analiz|incele)/.test(q);
  const wantsPlan = /(5 video|video ver|fikir|plan|öner|oner|üret|uret|başlık|baslik|hashtag|etiket|açıklama|aciklama|ver)/.test(q);

  const sections = [];
  if (wantsRules || (!wantsTop && !wantsPlan)) {
    sections.push({ type: "rules", title: "Kampanya özeti / kurallar", lines: summary.lines, brief: summary.brief });
  }
  if (wantsTop || wantsPlan || q.includes("analiz")) {
    sections.push({
      type: "top",
      title: "En çok kazanan/izlenen örnekler",
      items: top,
      note: top.length ? "Bu kliplerin ilk 2 saniyesini, altyazı ritmini ve konu açısını model al." : "Bu kampanya detayında top klip listesi görünmüyor. Kaynak linklerinden birini açıp benzer hook kullan.",
    });
  }
  if (wantsPlan || wantsTop || (!wantsRules && !wantsTop)) {
    sections.push({ type: "plans", title: "5 video planı (hazır metadata)", items: plans });
  }
  return { sections, plans, summary };
}
