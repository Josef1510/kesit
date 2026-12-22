import React, { useEffect, useMemo, useState } from "react";
import Icon from "../lib/icons.jsx";
import { AGENT_INFO, EXPORT_PRESETS } from "../lib/constants.js";
import { fmtDuration, fmtSize, shortName } from "../lib/format.js";

function clipCopyText(clip) {
  return [clip.title, "", clip.description || "", "", (clip.hashtags || []).join(" ")]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default function Results({ result, settings, onOpenClip, onReveal, onExport, onKit, kitBusy, onNewVideo, onProjects, exporting, onEdit, onDelete, onManual, onScenes, onBulkReplace }) {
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
            className="btn subtle"
            onClick={onKit}
            disabled={!clips.length || kitBusy}
            title="Her klip için TikTok, Shorts ve Reels metinlerini hazırla"
          >
            <Icon name="spark" size={16} /> {kitBusy ? "Hazırlanıyor…" : "Yayın kiti"}
          </button>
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
                  {clip.hashtags.slice(0, 4).map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              ) : null}
              <div className="result-buttons">
                <button type="button" className="btn tiny" onClick={() => onOpenClip(clip)}>
                  <Icon name="play" size={13} /> Oynat
                </button>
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
                {onDelete ? (
                  <button type="button" className="btn tiny ghost danger" onClick={() => onDelete(clip)} title="Klibi sil">
                    <Icon name="trash" size={13} />
                  </button>
                ) : null}
              </div>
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
