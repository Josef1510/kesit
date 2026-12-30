import React, { useEffect, useMemo, useState } from "react";
import Icon from "../lib/icons.jsx";
import { AGENT_INFO, EXPORT_PRESETS } from "../lib/constants.js";
import { fmtDuration, fmtSize, shortName } from "../lib/format.js";
import { campaignRulesFrom, checkClipRules, buildCaptionPackage, PLATFORM_LIMITS } from "../lib/campaign-helpers.js";

function clipCopyText(clip) {
  return [clip.title, "", clip.description || "", "", (clip.hashtags || []).join(" ")]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function localRules(camp, settings) {
  const fromCamp = campaignRulesFrom(camp, null);
  return {
    ...fromCamp,
    enabled: true,
    brand: settings?.campaignBrand || fromCamp.brand,
    brief: settings?.campaignBrief || fromCamp.brief,
    hashtags: [...new Set([
      ...parseHashtagsClient(settings?.campaignHashtags || ""),
      ...fromCamp.hashtags,
    ])].slice(0, 12),
    keywords: [
      ...fromCamp.keywords,
      ...String(settings?.campaignKeywords || "").split(/[,\n;]/).map((s) => s.trim().toLocaleLowerCase("tr-TR")).filter(Boolean),
    ].filter(Boolean).slice(0, 10),
    url: camp?.url || "",
  };
}

function parseHashtagsClient(text) {
  return [...String(text || "").matchAll(/#([A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{2,32})/g)]
    .map((m) => `#${m[1]}`).slice(0, 12);
}

function SafeImg({ src, alt, className = "", fallback = "K" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <span className={`camp-img-fallback ${className}`}>{fallback}</span>;
  return <img className={className} src={src} alt={alt || ""} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function shieldClass(check) {
  if (!check) return "pass";
  if (check.verdict === "fail" || (!check.ok && check.verdict !== "review")) return "fail";
  if (check.verdict === "review") return "review";
  return "pass";
}

function shieldLabel(check) {
  if (!check) return "";
  return check.verdictLabel || (check.verdict === "review" ? "Elle kontrol" : check.ok ? "Geçti" : "Kaldı");
}

export default function Results({ result, settings, onOpenClip, onReveal, onExport, onKit, kitBusy, onNewVideo, onProjects, exporting, onEdit, onDelete, onManual, onScenes, onBulkReplace, onOpenLink, onFixRules, fixRulesBusy, onUpdateSettings, onClipUpdated, onRefreshMeta, onDeliveryStatus, onDeliveryNote }) {
  const clips = useMemo(
    () => [...(result.clips || [])].sort((a, b) => (b.score || 0) - (a.score || 0)),
    [result.clips]
  );
  const [selected, setSelected] = useState(0);
  const [showWhy, setShowWhy] = useState(false);
  const [copied, setCopied] = useState(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkFind, setBulkFind] = useState("");
  const [bulkWith, setBulkWith] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkInfo, setBulkInfo] = useState("");
  const [exportPreset, setExportPreset] = useState(settings?.exportPreset || "tiktok");
  const [template, setTemplate] = useState(settings?.fileNameTemplate || "{platform}-{index}-{title}");
  const [exportOpen, setExportOpen] = useState(false);
  const [deliveryNote, setDeliveryNote] = useState("");
  const [captionOpen, setCaptionOpen] = useState(true);
  const [captionPlatform, setCaptionPlatform] = useState("genel");
  const [captionCopied, setCaptionCopied] = useState(null);
  const [captionData, setCaptionData] = useState(null);
  const [metaBusy, setMetaBusy] = useState(false);
  const [safeZonePreview, setSafeZonePreview] = useState(settings?.safeZone !== false);
  const [cleanupUi, setCleanupUi] = useState({
    forIndex: null,
    items: [],
    hook: null,
    minSilence: Number(settings?.cleanupMinSilence) || 0.8,
    moveHook: true,
    busy: false,
    applying: false,
    ok: true,
    message: "",
  });
  const [cleanupNotes, setCleanupNotes] = useState({});

  const runCleanupPreview = async (clipIndex, minSilenceValue) => {
    const api = window.kesit;
    if (!api?.cleanupPreview || !result.projectDir) return;
    const ms = Number(minSilenceValue) || 0.8;
    setCleanupUi((prev) => ({ ...prev, forIndex: clipIndex, minSilence: ms, busy: true, ok: true, message: "" }));
    try {
      const res = await api.cleanupPreview(result.projectDir, clipIndex, { minSilence: ms });
      setCleanupUi((prev) => {
        if (prev.forIndex !== clipIndex) return prev;
        if (!res?.ok) return { ...prev, busy: false, ok: false, message: res?.message || "Tarama yapılamadı." };
        return {
          ...prev,
          busy: false,
          ok: true,
          items: Array.isArray(res.items) ? res.items : [],
          hook: res.hook || null,
          moveHook: Boolean(res.hook),
          message: res.message || "",
        };
      });
    } catch (error) {
      setCleanupUi((prev) => (prev.forIndex === clipIndex
        ? { ...prev, busy: false, ok: false, message: error?.message || "Tarama yapılamadı." }
        : prev));
    }
  };

  const toggleCleanupPanel = (clip) => {
    if (cleanupUi.forIndex === clip.index) {
      if (!cleanupUi.applying) setCleanupUi((prev) => ({ ...prev, forIndex: null }));
      return;
    }
    setCleanupUi((prev) => ({
      ...prev,
      forIndex: clip.index,
      items: [],
      hook: null,
      moveHook: true,
      message: "",
      busy: true,
    }));
    runCleanupPreview(clip.index, cleanupUi.minSilence);
  };

  const applyCleanup = async (clip) => {
    const api = window.kesit;
    if (!api?.cleanupApply || !result.projectDir || cleanupUi.applying) return;
    setCleanupUi((prev) => ({ ...prev, applying: true, ok: true, message: "" }));
    try {
      const res = await api.cleanupApply(result.projectDir, clip.index, {
        items: cleanupUi.items,
        moveHook: Boolean(cleanupUi.moveHook && cleanupUi.hook),
        hookStart: cleanupUi.hook?.start ?? null,
        options: { minSilence: Number(cleanupUi.minSilence) || 0.8 },
      });
      if (!res?.ok) {
        setCleanupUi((prev) => ({ ...prev, applying: false, ok: false, message: res?.message || "Kesim uygulanamadı." }));
        return;
      }
      onClipUpdated?.(res.clip, res.message);
      setCleanupNotes((prev) => ({ ...prev, [clip.index]: res.message || "Kesim uygulandı." }));
      setCleanupUi((prev) => ({ ...prev, forIndex: null, applying: false, items: [] }));
    } catch (error) {
      setCleanupUi((prev) => ({ ...prev, applying: false, ok: false, message: error?.message || "Kesim uygulanamadı." }));
    }
  };

  useEffect(() => {
    let alive = true;
    setDeliveryNote("");
    if (!result.projectDir || !onDeliveryNote) return undefined;
    (async () => {
      try {
        const res = await window.kesit?.submissionsList?.();
        const found = (res?.items || []).find((x) => x.projectDir === result.projectDir);
        if (alive && found?.note) setDeliveryNote(found.note);
      } catch { /* yerel not okunamadı */ }
    })();
    return () => { alive = false; };
  }, [result.projectDir, onDeliveryNote]);

  const applyBulk = async () => {
    if (!onBulkReplace || !bulkFind.trim()) return;
    setBulkBusy(true);
    setBulkInfo("");
    try {
      const response = await onBulkReplace(bulkFind.trim(), bulkWith);
      if (response?.ok) {
        setBulkInfo(`${response.replacements} değişiklik / ${response.changed} alan güncellendi.`);
      } else {
        setBulkInfo(response?.message || "İşlem başarısız.");
      }
    } catch (error) {
      setBulkInfo(error?.message || "İşlem başarısız.");
    } finally {
      setBulkBusy(false);
    }
  };

  const copyClip = async (clip) => {
    const text = clipCopyText(clip);
    try {
      await window.kesit?.clipboardWrite(text);
      setCopied(clip.index);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* pano yazılamadı */
    }
  };

  const copyTitle = async (clip, title, key) => {
    try {
      await window.kesit?.clipboardWrite(title);
      setCopied(key);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* pano yazılamadı */
    }
  };

  const copyThing = async (text, key) => {
    if (!text) return;
    try {
      await window.kesit?.clipboardWrite(text);
      setCaptionCopied(key);
      setTimeout(() => setCaptionCopied(null), 1800);
    } catch { /* pano yazılamadı */ }
  };

  const reloadCaptions = async () => {
    if (!result.projectDir) return;
    try {
      const response = await window.kesit?.projectCaptions?.(result.projectDir);
      if (response?.ok) {
        setCaptionData(response);
        return;
      }
    } catch { /* yerel hesaplama kullanılır */ }
    const rules = localRules(result.campaignInfo, settings);
    setCaptionData({
      rules,
      packages: (result.clips || []).map((clip) => ({
        index: Number(clip.index),
        variants: Object.keys(PLATFORM_LIMITS).map((p) => buildCaptionPackage(clip, rules, p)),
      })),
    });
  };

  useEffect(() => {
    if (!clips.length) { setCaptionData(null); return undefined; }
    let alive = true;
    (async () => {
      if (!result.projectDir) return;
      try {
        const response = await window.kesit?.projectCaptions?.(result.projectDir);
        if (alive) {
          setCaptionData(response?.ok ? response : {
            rules: localRules(result.campaignInfo, settings),
            packages: clips.map((clip) => ({
              index: Number(clip.index),
              variants: Object.keys(PLATFORM_LIMITS).map((p) => buildCaptionPackage(clip, localRules(result.campaignInfo, settings), p)),
            })),
          });
        }
      } catch {
        if (alive) {
          const rules = localRules(result.campaignInfo, settings);
          setCaptionData({
            rules,
            packages: clips.map((clip) => ({
              index: Number(clip.index),
              variants: Object.keys(PLATFORM_LIMITS).map((p) => buildCaptionPackage(clip, rules, p)),
            })),
          });
        }
      }
    })();
    return () => { alive = false; };
  }, [result.projectDir, result.clips, result.campaignInfo, settings?.campaignBrief, settings?.campaignHashtags, settings?.campaignKeywords, settings?.campaignBrand, settings?.campaignEnabled, clips.length]);

  const refreshMeta = async () => {
    if (!onRefreshMeta || metaBusy) return;
    setMetaBusy(true);
    try {
      await onRefreshMeta();
      await reloadCaptions();
    } finally {
      setMetaBusy(false);
    }
  };

  useEffect(() => {
    setSelected(0);
  }, [result.projectDir]);

  useEffect(() => {
    if (settings?.exportPreset) setExportPreset(settings.exportPreset);
    if (settings?.fileNameTemplate) setTemplate(settings.fileNameTemplate);
  }, [settings?.exportPreset, settings?.fileNameTemplate]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        setSelected((value) => Math.min(clips.length - 1, value + 1));
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        setSelected((value) => Math.max(0, value - 1));
      } else if (event.key === "Enter") {
        const clip = clips[selected];
        if (clip) onOpenClip(clip);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clips, selected, onOpenClip]);

  const totalBytes = clips.reduce((sum, clip) => sum + (clip.sizeBytes || 0), 0);
  const ratio = settings?.aspect || "9:16";
  const resolution = settings?.resolution || "1080p";
  const activeClip = clips[Math.min(selected, Math.max(0, clips.length - 1))];
  const activeEntry = activeClip && captionData?.packages?.find((p) => Number(p.index) === Number(activeClip.index));
  const activePkg = activeEntry?.variants?.find((v) => v.platform === captionPlatform)
    || (activeClip ? buildCaptionPackage(activeClip, captionData?.rules || localRules(result.campaignInfo, settings), captionPlatform) : null);
  const captionRules = captionData?.rules || localRules(result.campaignInfo, settings);

  return (
    <div className="results-page">
      <header className="results-head">
        <div>
          <span className={`result-state ${clips.length ? "ok" : "bad"}`}>
            <Icon name="check" size={13} /> {clips.length ? "Hazır" : "Klip yok"}
          </span>
          <h1>{clips.length} klip hazır</h1>
          <p>
            {clips.length
              ? "En iyisi başta. Klipler arasında ok tuşlarıyla gez, Enter ile oynat."
              : "Bu projede klip bulunamadı."}
          </p>
        </div>
                <div className="results-actions">
          {onManual ? (
            <button type="button" className="btn subtle" onClick={onManual} disabled={!result.projectDir} title="Videodan istediğin aralığı seçip yeni klip oluştur">
              <Icon name="scissors" size={16} /> Manuel klip
            </button>
          ) : null}
          {onScenes ? (
            <button type="button" className="btn subtle" onClick={onScenes} disabled={!result.projectDir} title="Beğendiğin sahneleri seçip yeni klip oluştur">
              <Icon name="grid" size={16} /> Sahnelerden klip
            </button>
          ) : null}
          {onBulkReplace ? (
            <button type="button" className="btn subtle" onClick={() => setBulkOpen((v) => !v)} disabled={!result.projectDir} title="Yanlış duyulan kelimeyi tüm kliplerde düzelt">
              <Icon name="search" size={16} /> Toplu düzelt
            </button>
          ) : null}
          <button
            type="button"
            className="btn subtle"
            onClick={() => setExportOpen((value) => !value)}
            disabled={!clips.length}
            title="Platform ve dosya adı şablonu"
          >
            <Icon name="settings" size={16} /> Export ayarları
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => onExport?.({ preset: exportPreset, template, projectDir: result.projectDir })}
            disabled={!clips.length || exporting}
          >
            <Icon name="download" size={16} /> {exporting ? "Kaydediliyor..." : "Tümünü kaydet"}
          </button>
          <button
            type="button"
            className={result.campaignInfo ? "btn primary" : "btn subtle"}
            onClick={onKit}
            disabled={!clips.length || kitBusy}
            title={result.campaignInfo ? "Kampanya teslim kitini ve kurallı metinleri hazırla" : "Her klip için TikTok, Shorts ve Reels metinlerini hazırla"}
          >
            <Icon name="spark" size={16} /> {kitBusy ? "Hazırlanıyor…" : (result.campaignInfo ? "Kampanya teslim kiti" : "Yayın kiti")}
          </button>
          {(result.campaignInfo || captionRules?.enabled) && onRefreshMeta ? (
            <button
              type="button"
              className="btn subtle"
              onClick={refreshMeta}
              disabled={!clips.length || metaBusy}
              title="Güncel kampanya kurallarıyla tüm kliplerin başlık, açıklama, hashtag ve etiketini yeniden üret"
            >
              <Icon name="refresh" size={16} /> {metaBusy ? "Yenileniyor…" : "Metinleri yenile"}
            </button>
          ) : null}
          <button type="button" className="btn subtle" onClick={() => onReveal(result.projectDir)}>
            <Icon name="folder" size={16} /> Klasörü aç
          </button>
          <button type="button" className="btn ghost" onClick={onNewVideo}>
            <Icon name="plus" size={16} /> Yeni video
          </button>
        </div>
      </header>

      {bulkOpen ? (
        <div className="card bulk-panel">
          <div className="bulk-head">
            <div>
              <h3>Toplu kelime düzeltme</h3>
              <p>Transkript, altyazı (.srt), başlık ve açıklamalarda arar değiştirir.</p>
            </div>
            <button type="button" className="btn tiny ghost" onClick={() => setBulkOpen(false)} aria-label="Kapat"><Icon name="x" size={14} /></button>
          </div>
          <div className="bulk-row">
            <input value={bulkFind} onChange={(e) => setBulkFind(e.target.value)} placeholder="Aranacak kelime" />
            <span className="bulk-arrow"><Icon name="arrow" size={16} /></span>
            <input value={bulkWith} onChange={(e) => setBulkWith(e.target.value)} placeholder="Yeni kelime (boş bırakırsan siler)" />
            <button type="button" className="btn primary small" onClick={applyBulk} disabled={bulkBusy || !bulkFind.trim()}>
              {bulkBusy ? "Uygulanıyor..." : "Tüm kliplerde değiştir"}
            </button>
          </div>
          {bulkInfo ? <p className="bulk-info">{bulkInfo} Video içindeki yanık altyazı için ilgili klibi yeniden render et.</p> : null}
        </div>
      ) : null}

      {exportOpen ? (
        <div className="card bulk-panel export-panel">
          <div className="bulk-head">
            <div>
              <h3>Export şablonu</h3>
              <p>Platform stili, dosya adı ve kalite tercihini kaydetmeden önce seç.</p>
            </div>
            <button type="button" className="btn tiny ghost" onClick={() => setExportOpen(false)} aria-label="Kapat"><Icon name="x" size={14} /></button>
          </div>
          <div className="export-grid">
            <label className="ed-field">
              <span>Platform</span>
              <select value={exportPreset} onChange={(event) => setExportPreset(event.target.value)}>
                {EXPORT_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>{preset.name} — {preset.hint}</option>
                ))}
              </select>
            </label>
            <label className="ed-field">
              <span>Dosya adı şablonu</span>
              <input value={template} onChange={(event) => setTemplate(event.target.value)} spellCheck={false} />
            </label>
          </div>
          <div className="export-tokens">
            <span>Değişkenler:</span>
            {["{platform}", "{index}", "{title}", "{date}", "{source}"].map((token) => (
              <button key={token} type="button" onClick={() => setTemplate((value) => `${value}${token}`)}>{token}</button>
            ))}
          </div>
          <p className="bulk-info">Video yeniden kodlanmaz; kaynak kalitesi, .srt altyazı ve .jpg kapak aynı adla kopyalanır.</p>
        </div>
      ) : null}

      {result.campaignInfo ? (() => {
        const camp = result.campaignInfo;
        const rules = { ...campaignRulesFrom(camp, null), enabled: true };
        const ruleChecks = clips.map((c) => (c.campaignRuleCheck?.enabled ? c.campaignRuleCheck : checkClipRules(c, rules)));
        const okCount = ruleChecks.filter((c) => c.ok).length;
        const allOk = okCount === clips.length;
        const badCount = clips.length - okCount;
        const textCount = clips.filter((c) => c.title && c.description && (c.hashtags || []).length).length;
        const srtCount = clips.filter((c) => c.srt || c.captions === false).length;
        const coverCount = clips.filter((c) => (Number.isFinite(Number(c.coverTime)) && c.coverTime !== null) || c.coverTitle || c.thumbMeta).length;
        const checks = [
          { ok: allOk, label: "Kampanya kuralları (hashtag, kelime, süre)", detail: `${okCount}/${clips.length} klip` },
          { ok: textCount === clips.length, label: "Başlık, açıklama ve hashtag", detail: `${textCount}/${clips.length} klip` },
          { ok: srtCount === clips.length, label: "Altyazı (.srt)", detail: `${srtCount}/${clips.length} klip` },
          { ok: coverCount > 0, label: "Kapak görseli", detail: `${coverCount}/${clips.length} klip` },
          { ok: Boolean(camp.url), label: "Hedef bağlantı", detail: camp.url ? "var" : "eksik" },
        ];
        const isExternal = camp.id?.startsWith("ad-") || Boolean(camp.sourceProvider && camp.sourceProvider !== "contentrewards");
        return (
          <section className="desk-card card">
            <div className="desk-hero">
              <SafeImg src={camp.bannerUrl || camp.avatarUrl} alt={camp.title} className="desk-banner" fallback={(camp.brand || "K").slice(0, 1).toUpperCase()} />
              <div className="desk-hero-body">
                <div className="desk-kicker"><Icon name="spark" size={13} /> KAMPANYA TESLİM MASASI</div>
                <h2>{camp.title || camp.brand || "Kampanya"}</h2>
                <div className="desk-owner">
                  <SafeImg src={camp.avatarUrl} alt={camp.publisherName} className="desk-avatar" fallback={(camp.publisherName || "K").slice(0, 1).toUpperCase()} />
                  <div>
                    <strong>{camp.publisherName || camp.organizationName || camp.brand || "Content Rewards"}</strong>
                    <small>{camp.organization ? `@${camp.organization} · ` : ""}Kampanya sahibi</small>
                  </div>
                  <span className={`desk-rule-badge ${allOk ? "ok" : "warn"}`}>
                    <Icon name={allOk ? "check" : "alert"} size={13} /> {okCount}/{clips.length} klip kurallara uygun
                  </span>
                  {badCount > 0 && onFixRules ? (
                    <button type="button" className="btn tiny primary" onClick={() => onFixRules()} title="Eksik başlık/açıklama/hashtag/etiketleri tamamla, süreyi kural aralığına getir">
                      <Icon name="spark" size={12} /> {badCount} ihlali düzelt
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="desk-grid">
              <div className="desk-block">
                <h4><Icon name="link" size={14} /> Nereye gönderilir?</h4>
                <p>
                  {isExternal ? (
                    <>Klipleri <strong>{camp.publisherName || camp.brand || "reklam veren"}</strong> bağlantısındaki
                      güncel katılım şartlarına göre ilgili platformdan gönderebilirsin. Kesit otomatik gönderim yapmaz, şifre saklamaz.</>
                  ) : (
                    <>Klipleri Content Rewards hesabınla <strong>{camp.publisherName || camp.brand || "yayıncı"}</strong> kampanya
                      sayfasından yükleyebilirsin. Kesit otomatik gönderim yapmaz, şifre saklamaz.</>
                  )}
                </p>
                <div className="desk-links">
                  {camp.url ? <button type="button" className="btn tiny primary" onClick={() => onOpenLink?.(camp.url)}><Icon name="external" size={13} /> {isExternal ? "Reklam / kampanya sayfası" : "Kampanyaya git / katıl"}</button> : null}
                  {camp.publisherUrl && camp.publisherUrl !== camp.url ? <button type="button" className="btn tiny subtle" onClick={() => onOpenLink?.(camp.publisherUrl)}><Icon name="user" size={13} /> Yayıncı profili</button> : null}
                  <button type="button" className="btn tiny subtle" onClick={onKit} disabled={kitBusy}><Icon name="folder" size={13} /> Teslim kitini aç</button>
                  {onDeliveryStatus ? <button type="button" className="btn tiny ghost" onClick={() => onDeliveryStatus("teslim-edildi")}><Icon name="check" size={13} /> Teslim ettim</button> : null}
                </div>
                {camp.url ? <code className="desk-url">{camp.url}</code> : null}
              </div>
              <div className="desk-block">
                <h4><Icon name="check" size={14} /> Kampanya kuralları</h4>
                <div className="desk-rules">
                  {camp.rateLabel ? <span><b>Oran</b> {camp.rateLabel}</span> : null}
                  {camp.platforms?.length ? <span><b>Platform</b> {camp.platforms.join(", ")}</span> : null}
                  {camp.duration ? <span><b>Süre</b> {camp.duration.min}-{camp.duration.max} sn</span> : null}
                  {camp.hashtags?.length ? <span><b>Hashtag</b> {camp.hashtags.join(" ")}</span> : null}
                  {camp.keywords?.length ? <span><b>Anahtar kelime</b> {camp.keywords.slice(0, 8).join(", ")}</span> : null}
                </div>
                <button type="button" className="btn tiny ghost" onClick={() => onOpenLink?.(isExternal ? camp.url : ("https://contentrewards.com/c/campaigns/" + camp.id))} disabled={!(isExternal ? camp.url : camp.id)} title="Kuralların güncel hâlini kampanya sayfasında kontrol et">
                  <Icon name="external" size={13} /> Güncel şartları kontrol et
                </button>
              </div>
            </div>
            <div className="desk-checks">
              <b><Icon name="check" size={14} /> Teslim öncesi kontrol listesi</b>
              <div className="desk-check-list">
                {checks.map((item) => (
                  <span key={item.label} className={`desk-check ${item.ok ? "ok" : "warn"}`}>
                    <Icon name={item.ok ? "check" : "alert"} size={13} />
                    <span>{item.label}</span>
                    <small>{item.detail}</small>
                  </span>
                ))}
              </div>
            </div>
            {onDeliveryNote ? (
              <div className="desk-note-row">
                <input
                  value={deliveryNote}
                  onChange={(e) => setDeliveryNote(e.target.value)}
                  placeholder="Teslim notu (örn: TikTok'a gönderildi, link …) — yalnızca bu bilgisayarda saklanır"
                  maxLength={500}
                />
                <button type="button" className="btn tiny subtle" onClick={() => onDeliveryNote(deliveryNote.trim())}>
                  <Icon name="file" size={13} /> Notu kaydet
                </button>
              </div>
            ) : null}
          </section>
        );
      })() : null}

      {activePkg ? (
        <section className="copykit card">
          <div className="copykit-head">
            <div>
              <div className="desk-kicker"><Icon name="copy" size={13} /> NE YAZMALIYIM? · HAZIR KOPYA PAKETİ</div>
              <h2>Başlık, açıklama, hashtag ve etiket hazır</h2>
              <p>Kampanya kuralları ve caption kalıbı her klipte birebir uygulanır. Tek tıkla kopyala, kampanya sayfasından gönder.</p>
            </div>
            <div className="copykit-head-actions">
              {onKit ? (
                <button type="button" className="btn tiny subtle" onClick={onKit} disabled={kitBusy}>
                  <Icon name="file" size={13} /> {kitBusy ? "Hazırlanıyor…" : "Klip metinleri + uygunluk raporu"}
                </button>
              ) : null}
              {onRefreshMeta ? (
                <button type="button" className="btn tiny ghost" onClick={refreshMeta} disabled={metaBusy} title="Güncel kampanya ayarlarıyla tüm kliplerin metnini yeniden üret">
                  <Icon name="refresh" size={13} /> {metaBusy ? "Yenileniyor…" : "Toplu metin yenile"}
                </button>
              ) : null}
              <button type="button" className="btn tiny ghost" onClick={() => setCaptionOpen((v) => !v)} aria-label="Paneli aç/kapat">
                <Icon name="chevron" size={14} className={captionOpen ? "down" : ""} />
              </button>
            </div>
          </div>

          {captionOpen ? (
            <>
              <div className="copykit-bar">
                <div className="copykit-tabs">
                  {Object.entries(PLATFORM_LIMITS).map(([id, info]) => (
                    <button
                      key={id}
                      type="button"
                      className={`copykit-tab ${captionPlatform === id ? "active" : ""}`}
                      onClick={() => setCaptionPlatform(id)}
                    >{info.label}</button>
                  ))}
                </div>
                <div className="copykit-clip-picker">
                  <span>Klip:</span>
                  {clips.map((clip, i) => (
                    <button
                      key={clip.index}
                      type="button"
                      className={Number(activeClip?.index) === Number(clip.index) ? "active" : ""}
                      onClick={() => setSelected(i)}
                    >{i + 1}</button>
                  ))}
                </div>
              </div>

              <div className="copykit-rules">
                {captionRules?.captionTemplate ? (
                  <span><b>Zorunlu caption kalıbı (birebir):</b> <code>{captionRules.captionTemplate}</code></span>
                ) : null}
                {captionRules?.hashtags?.length ? <span><b>Hashtag:</b> {captionRules.hashtags.join(" ")}</span> : null}
                {captionRules?.keywords?.length ? <span><b>Anahtar kelime:</b> {captionRules.keywords.slice(0, 8).join(", ")}</span> : null}
                {captionRules?.duration ? <span><b>Süre:</b> {captionRules.duration.min}-{captionRules.duration.max} sn</span> : null}
                {captionRules?.url ? <a href={captionRules.url} target="_blank" rel="noreferrer"><b>Hedef:</b> {captionRules.url}</a> : null}
                <span className={`copykit-check ${activePkg.check?.ok ? "ok" : "warn"}`}>
                  <Icon name={activePkg.check?.ok ? "check" : "alert"} size={12} />
                  {activePkg.check?.ok ? "Bu klip kurallara uygun" : (activePkg.check?.notes || []).join(" · ")}
                </span>
              </div>

              <div className="copykit-fields">
                <div className="copykit-field">
                  <div className="copykit-field-head">
                    <label>Başlık <small>{activePkg.title.length}/{activePkg.limits.title}</small></label>
                    <button type="button" className={`btn tiny ghost ${captionCopied === "title" ? "ok" : ""}`} onClick={() => copyThing(activePkg.title, "title")}>
                      <Icon name={captionCopied === "title" ? "check" : "copy"} size={12} /> {captionCopied === "title" ? "Kopyalandı" : "Kopyala"}
                    </button>
                  </div>
                  <div className="copykit-value">{activePkg.title}</div>
                </div>
                <div className="copykit-field">
                  <div className="copykit-field-head">
                    <label>Açıklama <small>{activePkg.description.length}/{activePkg.limits.description}</small></label>
                    <button type="button" className={`btn tiny ghost ${captionCopied === "desc" ? "ok" : ""}`} onClick={() => copyThing(activePkg.description, "desc")}>
                      <Icon name={captionCopied === "desc" ? "check" : "copy"} size={12} /> {captionCopied === "desc" ? "Kopyalandı" : "Kopyala"}
                    </button>
                  </div>
                  <div className="copykit-value">{activePkg.description}</div>
                </div>
                <div className="copykit-two">
                  <div className="copykit-field">
                    <div className="copykit-field-head">
                      <label>Hashtag <small>{activePkg.hashtags.length}/{activePkg.limits.hashtags}</small></label>
                      <button type="button" className={`btn tiny ghost ${captionCopied === "tags" ? "ok" : ""}`} onClick={() => copyThing(activePkg.hashtags.join(" "), "tags")}>
                        <Icon name={captionCopied === "tags" ? "check" : "copy"} size={12} /> {captionCopied === "tags" ? "Kopyalandı" : "Kopyala"}
                      </button>
                    </div>
                    <div className="copykit-value copykit-hashtags">{activePkg.hashtags.join(" ") || "—"}</div>
                  </div>
                  <div className="copykit-field">
                    <div className="copykit-field-head">
                      <label>Etiketler (arama / düzenleme) <small>{activePkg.tags?.length || 0}</small></label>
                      <button type="button" className={`btn tiny ghost ${captionCopied === "keywords" ? "ok" : ""}`} onClick={() => copyThing((activePkg.tags || []).join(", "), "keywords")}>
                        <Icon name={captionCopied === "keywords" ? "check" : "copy"} size={12} /> {captionCopied === "keywords" ? "Kopyalandı" : "Kopyala"}
                      </button>
                    </div>
                    <div className="copykit-value copykit-meta-tags">{(activePkg.tags || []).join(", ") || "—"}</div>
                  </div>
                </div>
              </div>

              <div className="copykit-actions">
                <button
                  type="button"
                  className={`btn primary ${captionCopied === "all" ? "ok" : ""}`}
                  onClick={() => copyThing(activePkg.text, "all")}
                >
                  <Icon name={captionCopied === "all" ? "check" : "copy"} size={15} />
                  {captionCopied === "all" ? "Paket kopyalandı" : "Tümünü kopyala (başlık + açıklama + hashtag)"}
                </button>
                <button type="button" className="btn subtle" onClick={() => onEdit?.(activeClip)} disabled={!result.projectDir || !onEdit}>
                  <Icon name="scissors" size={14} /> Bu klibin etiketlerini / metnini düzenle
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      <div className="result-strip">
        <div className="result-stat">
          <span>Oran</span>
          <b>{ratio}</b>
        </div>
        <div className="result-stat">
          <span>Çözünürlük</span>
          <b>{resolution}</b>
        </div>
        <div className="result-stat">
          <span>Toplam süre</span>
          <b>{fmtDuration(clips.reduce((sum, clip) => sum + (clip.duration || 0), 0))}</b>
        </div>
        <div className="result-stat">
          <span>Boyut</span>
          <b>{fmtSize(totalBytes)}</b>
        </div>
        <div className="result-stat grow">
          <span>Kaynak</span>
          <b title={result.sourceName}>{shortName(result.sourceName || "—", 40)}</b>
        </div>
        {result.elapsedMs ? (
          <div className="result-stat">
            <span>Süre</span>
            <b>{Math.max(1, Math.round(result.elapsedMs / 1000))} sn</b>
          </div>
        ) : null}
      </div>

      <div className="shield-toolbar card">
        <div className="shield-toolbar-left">
          <Icon name="shield" size={16} />
          <div>
            <b>Reddetme Kalkanı 2.0</b>
            <small>Skor 0–100 · Geçti / Elle kontrol / Kaldı · güvenli alan ve -14 LUFS ses kontrolü</small>
          </div>
        </div>
        <div className="shield-toolbar-controls">
          <label className="shield-toggle" title="Kartlarda TikTok/Reels arayüzünün kaplayacağı bölgeleri gösterir">
            <input type="checkbox" checked={safeZonePreview} onChange={(e) => setSafeZonePreview(e.target.checked)} />
            <span>Güvenli alan çerçevesi</span>
          </label>
          <label className="shield-toggle" title="Yeniden render edilen kliplerde altyazı ve logoyu alt/üst arayüz çubuklarından yukarı kaydırır">
            <input
              type="checkbox"
              checked={settings?.safeZone !== false && settings?.safeZoneShiftCaptions !== false}
              onChange={(e) => onUpdateSettings?.({ safeZone: true, safeZoneShiftCaptions: e.target.checked })}
            />
            <span>Altyazıyı güvenli alana kaydır</span>
          </label>
          {onFixRules ? (
            <button type="button" className="btn tiny primary" onClick={() => onFixRules()} disabled={fixRulesBusy} title="Kaldı veya Elle kontrol durumundaki klipleri otomatik düzeltir">
              <Icon name="shield" size={13} /> {fixRulesBusy ? "Düzeltiliyor…" : "Kurallara uygun düzelt"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="clip-grid">
        {clips.map((clip, index) => (
          <article
            key={`${clip.index}-${clip.output}`}
            className={`result-card ${selected === index ? "selected" : ""}`}
            onMouseEnter={() => setSelected(index)}
          >
            <button type="button" className="result-thumb" onClick={() => onOpenClip(clip)} aria-label="Oynat">
              {clip.thumb ? (
                <img src={window.kesit?.mediaUrl(clip.thumb)} alt="" loading="lazy" />
              ) : (
                <video src={window.kesit?.mediaUrl(clip.output)} preload="metadata" muted />
              )}
              <span className="result-rank">{index + 1}</span>
              <span className="result-score"><Icon name="spark" size={11} /> {Math.round((clip.score || 0) * 10) / 10}</span>
              <span className="result-play"><Icon name="play" size={20} /></span>
              {safeZonePreview ? (
                <span className="safe-zone-overlay" aria-hidden="true">
                  <span className="safe-zone-box" />
                  <span className="safe-zone-tag">Güvenli alan</span>
                </span>
              ) : null}
              {clip.campaignRuleCheck ? (
                <span className={`shield-chip ${shieldClass(clip.campaignRuleCheck)}`}>
                  <Icon name="shield" size={10} />
                  {shieldLabel(clip.campaignRuleCheck)}
                  {Number.isFinite(clip.campaignRuleCheck.score) ? ` ${Math.round(clip.campaignRuleCheck.score)}` : ""}
                </span>
              ) : null}
              <span className="result-duration">{fmtDuration(clip.duration)}</span>
            </button>

            <div className="result-body">
              <p className="result-title">{clip.title || `Klip ${clip.index}`}</p>
              {clip.altTitles?.length ? (
                <div className="result-alt">
                  <span>Alternatif:</span>
                  {clip.altTitles.slice(0, 2).map((alt, altIndex) => (
                    <button
                      key={alt}
                      type="button"
                      className={`alt-title ${copied === `${clip.index}-alt-${altIndex}` ? "ok" : ""}`}
                      onClick={() => copyTitle(clip, alt, `${clip.index}-alt-${altIndex}`)}
                      title="Başlığı kopyala"
                    >
                      {copied === `${clip.index}-alt-${altIndex}` ? "Kopyalandı" : alt}
                    </button>
                  ))}
                </div>
              ) : null}
              {clip.reasons?.length ? (
                <div className="result-reasons">
                  {clip.reasons.slice(0, 3).map((reason) => (
                    <span key={reason}>{reason}</span>
                  ))}
                </div>
              ) : null}
              <div className="result-meta">
                <span>{fmtSize(clip.sizeBytes)}</span>
                <span>{ratio}</span>
              </div>
              {clip.hashtags?.length ? (
                <div className="result-tags">
                  {clip.hashtags.slice(0, 5).map((tag) => (
                    <span key={tag} className={result.campaignInfo?.hashtags?.some((h) => h.toLocaleLowerCase("tr-TR") === tag.toLocaleLowerCase("tr-TR")) ? "required" : ""}>{tag}</span>
                  ))}
                </div>
              ) : null}
              {clip.description ? <p className="result-desc">{clip.description}</p> : null}
              {clip.tags?.length ? (
                <div className="result-keywords"><span>Etiket:</span> {clip.tags.slice(0, 8).join(", ")}</div>
              ) : null}
              {clip.campaignRuleCheck ? (
                <div className={`clip-rule-check shield-box ${shieldClass(clip.campaignRuleCheck)}`}>
                  <div className="shield-box-head">
                    <Icon name={shieldClass(clip.campaignRuleCheck) === "pass" ? "check" : "shield"} size={12} />
                    <span>{shieldLabel(clip.campaignRuleCheck)}</span>
                    {Number.isFinite(clip.campaignRuleCheck.score) ? (
                      <b className="shield-score">{Math.round(clip.campaignRuleCheck.score)}/100</b>
                    ) : null}
                  </div>
                  {clip.campaignRuleCheck.notes?.length ? (
                    <small>{clip.campaignRuleCheck.notes.slice(0, 4).join(" · ")}</small>
                  ) : null}
                  {clip.normalizedAudio ? <small className="shield-audio-ok">Ses -14 LUFS / -1 dBTP</small> : null}
                </div>
              ) : null}
              {cleanupNotes[clip.index] ? <p className="cleanup-note-ok">{cleanupNotes[clip.index]}</p> : null}
              <div className="result-buttons">
                <button type="button" className="btn tiny" onClick={() => onOpenClip(clip)}>
                  <Icon name="play" size={13} /> Oynat
                </button>
                {onFixRules ? (
                  <button
                    type="button"
                    className={`btn tiny ${clip.campaignRuleCheck && shieldClass(clip.campaignRuleCheck) !== "pass" ? "primary" : "subtle"}`}
                    onClick={() => onFixRules(clip.index)}
                    disabled={fixRulesBusy}
                    title="Başlık, açıklama, hashtag, @mention, süre, en-boy, CTA/logo ve sesi kurallara göre düzelt"
                  >
                    <Icon name="shield" size={13} /> Kurallara uygun düzelt
                  </button>
                ) : null}
                {result.projectDir ? (
                  <button
                    type="button"
                    className={`btn tiny ${cleanupUi.forIndex === clip.index ? "primary" : "subtle"}`}
                    onClick={() => toggleCleanupPanel(clip)}
                    disabled={cleanupUi.applying}
                    title="Türkçe dolgu kelimeleri ve uzun sessizlikleri listele; seçtiklerini kes"
                  >
                    <Icon name="scissors" size={13} /> Dolgu/Sessizlik
                  </button>
                ) : null}
                {onEdit ? (
                  <button
                    type="button"
                    className="btn tiny subtle"
                    onClick={() => onEdit(clip)}
                    title="Kırp, kelime çıkar, başlık ve kapağı düzenle"
                    disabled={!result.projectDir}
                  >
                    <Icon name="scissors" size={13} /> Düzenle
                  </button>
                ) : null}
                <button type="button" className="btn tiny ghost" onClick={() => onReveal(clip.output)}>
                  <Icon name="folder" size={13} /> Klasör
                </button>
                {clip.subtitle ? (
                  <button
                    type="button"
                    className="btn tiny ghost"
                    onClick={() => onReveal(clip.subtitle)}
                    title="Altyazı dosyasını (.srt) göster"
                  >
                    <Icon name="file" size={13} /> SRT
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`btn tiny ghost copy-mini ${copied === clip.index ? "ok" : ""}`}
                  onClick={() => copyClip(clip)}
                  title="Başlık, açıklama ve hashtag'leri kopyala"
                >
                  <Icon name={copied === clip.index ? "check" : "copy"} size={13} />
                  {copied === clip.index ? "Kopyalandı" : "Metin"}
                </button>
                <button
                  type="button"
                  className="btn tiny ghost"
                  onClick={() => { setSelected(index); setCaptionOpen(true); document.querySelector(".copykit")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                  title="Bu klip için hazır yayın metnini ve platform varyantlarını aç"
                >
                  <Icon name="spark" size={13} /> Ne yazmalıyım?
                </button>
                {onDelete ? (
                  <button type="button" className="btn tiny ghost danger" onClick={() => onDelete(clip)} title="Klibi sil">
                    <Icon name="trash" size={13} />
                  </button>
                ) : null}
              </div>

              {cleanupUi.forIndex === clip.index ? (
                <div className="cleanup-panel">
                  <div className="cleanup-panel-head">
                    <b><Icon name="scissors" size={13} /> Dolgu ve sessizlik kesici</b>
                    <label className="cleanup-ms">
                      <span>Min. sessizlik</span>
                      <input
                        type="number"
                        min="0.3"
                        max="5"
                        step="0.1"
                        value={cleanupUi.minSilence}
                        disabled={cleanupUi.busy || cleanupUi.applying}
                        onChange={(e) => setCleanupUi((prev) => ({ ...prev, minSilence: e.target.value }))}
                        onBlur={() => { if (!cleanupUi.busy && !cleanupUi.applying) runCleanupPreview(clip.index, cleanupUi.minSilence); }}
                      />
                      sn
                    </label>
                    <button
                      type="button"
                      className="btn tiny ghost"
                      disabled={cleanupUi.busy || cleanupUi.applying}
                      onClick={() => runCleanupPreview(clip.index, cleanupUi.minSilence)}
                    >
                      {cleanupUi.busy ? "Taranıyor…" : "Yeniden tara"}
                    </button>
                  </div>

                  {cleanupUi.message ? (
                    <p className={`cleanup-msg ${cleanupUi.ok ? "" : "err"}`}>{cleanupUi.message}</p>
                  ) : null}

                  {cleanupUi.busy ? (
                    <p className="cleanup-msg">Transkript kelime zamanları taranıyor…</p>
                  ) : cleanupUi.items.length ? (
                    <>
                      <div className="cleanup-quick">
                        <span>
                          {cleanupUi.items.filter((i) => i.enabled !== false).length} açık · ~
                          {cleanupUi.items.filter((i) => i.enabled !== false).reduce((s, i) => s + (Number(i.duration) || 0), 0).toFixed(1)} sn
                        </span>
                        <button type="button" className="link-btn" onClick={() => setCleanupUi((prev) => ({ ...prev, items: prev.items.map((i) => ({ ...i, enabled: true })) }))}>Tümünü aç</button>
                        <button type="button" className="link-btn" onClick={() => setCleanupUi((prev) => ({ ...prev, items: prev.items.map((i) => ({ ...i, enabled: false })) }))}>Tümünü kapat</button>
                      </div>
                      <div className="cleanup-list">
                        {cleanupUi.items.map((item) => (
                          <label key={item.id} className={`cleanup-item ${item.enabled !== false ? "on" : ""}`}>
                            <input
                              type="checkbox"
                              checked={item.enabled !== false}
                              onChange={() => setCleanupUi((prev) => ({
                                ...prev,
                                items: prev.items.map((x) => (x.id === item.id ? { ...x, enabled: x.enabled === false } : x)),
                              }))}
                            />
                            <span className={`cleanup-kind ${item.kind}`}>{item.kind === "filler" ? "Dolgu" : "Sessizlik"}</span>
                            <span className="cleanup-label">{item.label}</span>
                            <small>{Number(item.start).toFixed(1)}–{Number(item.end).toFixed(1)} sn</small>
                          </label>
                        ))}
                      </div>
                    </>
                  ) : !cleanupUi.message ? (
                    <p className="cleanup-msg">Dolgu kelimesi veya eşik üstü sessizlik bulunamadı.</p>
                  ) : null}

                  {cleanupUi.hook?.text ? (
                    <label className="cleanup-hook">
                      <input
                        type="checkbox"
                        checked={cleanupUi.moveHook}
                        onChange={(e) => setCleanupUi((prev) => ({ ...prev, moveHook: e.target.checked }))}
                      />
                      <span>
                        <b>Önerilen kancayı ilk 2,5 sn'ye taşı:</b> “{cleanupUi.hook.text}”
                      </span>
                    </label>
                  ) : null}

                  <div className="cleanup-actions">
                    <button
                      type="button"
                      className="btn tiny primary"
                      disabled={cleanupUi.busy || cleanupUi.applying || (!cleanupUi.items.some((i) => i.enabled !== false) && !(cleanupUi.moveHook && cleanupUi.hook))}
                      onClick={() => applyCleanup(clip)}
                    >
                      <Icon name="check" size={12} />
                      {cleanupUi.applying ? "Kesiliyor ve birleştiriliyor…" : `Seçilen kesimleri uygula (${cleanupUi.items.filter((i) => i.enabled !== false).length})`}
                    </button>
                    <button type="button" className="btn tiny ghost" disabled={cleanupUi.applying} onClick={() => setCleanupUi((prev) => ({ ...prev, forIndex: null }))}>
                      Kapat
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </article>
        ))}
      </div>

      <div className="why-card card">
        <button type="button" className="why-toggle" onClick={() => setShowWhy((value) => !value)}>
          <span className="why-icon"><Icon name="spark" size={16} /></span>
          <span>
            <b>Klipler nasıl seçildi?</b>
            <small>Konuşma puanı, hook cümleleri, sorular ve konuşma hızına göre.</small>
          </span>
          <Icon name="chevron" size={16} className={showWhy ? "down" : ""} />
        </button>
        {showWhy ? (
          <div className="why-body">
            <p>
              Kesit transkripti cümlelere böler ve her pencereyi dokuz yerel ajanla puanlar:
              hook, tempo, değer, merak, duygu, hikaye, tutma, yapı ve netlik. Birbirine değen
              adaylar elenir, en yüksek puanlı ve en iyi yayılan klipler kalır.
            </p>

            <div className="agent-grid">
              {Object.entries(AGENT_INFO).map(([id, agent]) => (
                <div className="agent-card" key={id}>
                  <span className="agent-icon"><Icon name={agent.icon} size={15} /></span>
                  <div>
                    <b>{agent.name}</b>
                    <small>{agent.note}</small>
                  </div>
                </div>
              ))}
            </div>
            <p className="agent-note">
              Her klip için başlık, açıklama ve hashtag metni de otomatik yazılır.
              Sonuç kartlarındaki <b>Metin</b> düğmesiyle kopyalayabilirsin.
            </p>
            <ul>
              <li><span>Uzunluk</span><b>{settings?.clipLength ? `${settings.clipLength} sn` : "Otomatik (30 sn civarı)"}</b></li>
              <li><span>Adet</span><b>{settings?.clipCount ? settings.clipCount : "Otomatik (5 klip)"}</b></li>
              <li><span>Yüz takibi</span><b>{settings?.faceFollow ? "Açık" : "Kapalı"}</b></li>
              <li><span>Altyazı</span><b>{settings?.captions ? "Gömülü + .srt" : "Kapalı"}</b></li>
              <li><span>Ses</span><b>{settings?.masterAudio === false ? "Ham ses" : "-14 LUFS eşitlendi"}</b></li>
              <li><span>Kamera</span><b>{settings?.motion === "none" ? "Sabit" : settings?.motion === "strong" ? "Belirgin hareket" : "Hafif hareket"}</b></li>
            </ul>
          </div>
        ) : null}
      </div>

      <div className="results-footer">
        <button type="button" className="link-btn" onClick={onProjects}>
          <Icon name="folder" size={15} /> Tüm projelerim
        </button>
        <span>{result.projectDir ? shortName(result.projectDir, 70) : ""}</span>
      </div>
    </div>
  );
}
