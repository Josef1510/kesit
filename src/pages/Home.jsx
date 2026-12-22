import React, { useMemo, useState } from "react";
import Icon from "../lib/icons.jsx";
import { Phone, Chips } from "../components/UI.jsx";
import SiteLogo from "../components/SiteLogo.jsx";
import SiteCatalog from "../components/SiteCatalog.jsx";
import { FEATURED_PLATFORMS, SITE_COUNT } from "../lib/sites.js";

/* Canlı önizlemede kaynak seçilmeden önce gösterilen profesyonel demo klibi. */
const DEMO_PREVIEW = { src: "samples/demo-klip-1.mp4", poster: "samples/demo-poster-1.jpg" };
import { LIVE_LENGTHS, SUPPORT_HANDLE, SUPPORT_LINKS } from "../lib/constants.js";
import { fmtDuration, isUrl, shortName } from "../lib/format.js";

const LIVE_HOSTS = /twitch\.tv|kick\.com|trovo\.live|nimo\.tv|bigo\.tv|dlive\.tv|chzzk\.naver\.com|sooplive\.com|afreecatv\.com|twitcasting\.tv/i;

const DEMO_CAPTIONS = [
  "BU VİDEO BURADA BAŞLIYOR",
  "EN İYİ ANI BUL",
  "DİKEY, ALTYAZILI, HAZIR",
];

export default function Home({
  source, settings, update, onPickFile, onDropFile, onDropFiles, onPickVideos, onResolveUrl, onNext,
  onClearSource, toolProgress, installing, notice,
  queue = [], onQueueAdd, onQueueRemove, onQueueClear, onOpenDemo,
}) {
  const [url, setUrl] = useState(source?.kind === "url" || source?.kind === "live" ? source.url : "");
  const [mode, setMode] = useState(source?.kind === "live" ? "live" : "video");
  const [confirmed, setConfirmed] = useState(source?.kind === "url" || source?.kind === "live");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [captionIndex, setCaptionIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [siteOpen, setSiteOpen] = useState(false);

  const liveSeconds = Number(settings?.liveSeconds) || 180;
  const urlValid = isUrl(url);
  const canNext = queue.length > 0 || source?.kind === "file" || (urlValid && confirmed);

  const previewPoster = source?.thumbnail || (source?.kind === "file" ? null : DEMO_PREVIEW.poster);
  const previewVideo = source?.kind === "file" && source?.path
    ? window.kesit?.mediaUrl(source.path)
    : DEMO_PREVIEW.src;

  const meta = useMemo(() => {
    if (!source) return null;
    const parts = [];
    if (source.platform?.name) parts.push(source.platform.name);
    if (source.kind === "live") parts.push("Canlı");
    else if (source.duration) parts.push(fmtDuration(source.duration));
    if (source.uploader) parts.push(source.uploader);
    if (source.width && source.height) parts.push(`${source.width}×${source.height}`);
    if (source.kind === "file" && source.name) parts.push(shortName(source.name, 30));
    return parts;
  }, [source]);

  const changeMode = (next) => {
    if (next === mode) return;
    setMode(next);
    setError("");
    onClearSource?.();
    setConfirmed(false);
  };

  const pickSite = (site) => {
    setUrl(`https://${site.domain}/`);
    setConfirmed(false);
    setError("");
    setMode(LIVE_HOSTS.test(site.domain || "") ? "live" : "video");
    setSiteOpen(false);
  };

  const pickFile = async () => {
    setError("");
    setMode("video");
    try {
      await onPickFile();
    } catch (err) {
      setError(String(err.message || err));
    }
  };

  const handlePaste = async () => {
    try {
      const text = await window.kesit?.clipboardRead();
      if (text) {
        setUrl(text.trim());
        setConfirmed(false);
      }
    } catch {
      setError("Panodan okunamadı. Bağlantıyı elle yapıştır.");
    }
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer?.files || []);
    if (!files.length) return;
    const paths = files
      .map((file) => (typeof window.kesit?.pathForFile === "function" ? window.kesit.pathForFile(file) : "") || file.path || "")
      .filter(Boolean);
    if (!paths.length) {
      setError("Dosyaların yolu okunamadı. Videoyu seçici ile aç.");
      return;
    }
    setMode("video");
    try {
      if (paths.length > 1) {
        await onDropFiles?.(paths);
      } else {
        await onDropFile(paths[0]);
      }
    } catch {
      /* hata üst bileşende gösteriliyor */
    }
  };

  const handleNext = async () => {
    setError("");
    if (queue.length > 0) {
      onNext();
      return;
    }
    if (source?.kind === "file") {
      onNext();
      return;
    }
    if (!urlValid) {
      setError("Geçerli bir video bağlantısı gir.");
      return;
    }
    setBusy(true);
    try {
      const info = await onResolveUrl(url.trim(), mode === "live");
      if (!info) return;
      onNext();
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setBusy(false);
    }
  };

  const handleQueueAdd = async () => {
    setError("");
    if (source?.kind === "file") {
      onQueueAdd?.({ kind: "file", path: source.path, title: source.title || source.name });
      return;
    }
    if (!urlValid) {
      setError("Kuyruğa eklemek için geçerli bir bağlantı gir.");
      return;
    }
    if (!confirmed) {
      setError("Kuyruğa eklemeden önce kullanım hakkı onayını işaretle.");
      return;
    }
    setBusy(true);
    try {
      const info = await onResolveUrl(url.trim(), mode === "live");
      if (!info) return;
      onQueueAdd?.({
        kind: info.isLive || mode === "live" ? "live" : "url",
        url: info.url || url.trim(),
        title: info.title,
        platform: info.platform || null,
      });
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`home-grid ${dragging ? "dragging" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {dragging ? <div className="drop-overlay"><Icon name="download" size={26} /> Videoyu bırak</div> : null}
      <section className="home-main">
                <div className="hero-copy">
          <span className="eyebrow"><Icon name="spark" size={14} /> Yerel • Ücretsiz • Sınırsız</span>
          <h1>Uzun videoyu ver.<br />Viral klipler hazır olsun.</h1>
          <p>
            Bağlantı yapıştır ya da dosyayı bırak. Kesit en iyi anları bulur, dikey kadraja alır,
            Türkçe altyazıyı gömer, başlık ve hashtag üretir — hepsi bilgisayarında, tek tıkla.
          </p>
        </div>

        <div className="card source-card">
          <div className="card-topline">
            <div>
              <h3>Neyi klipliyorsun?</h3>
              <p>Kayıtlı bir video ya da canlı yayın.</p>
            </div>
            <div className="type-segment">
              <button type="button" className={mode === "video" ? "active" : ""} onClick={() => changeMode("video")}>Video</button>
              <button type="button" className={mode === "live" ? "active" : ""} onClick={() => changeMode("live")}>
                <span className="live-dot" /> Canlı yayın
              </button>
            </div>
          </div>

          {mode === "live" ? (
            <div className="live-note">
              <span className="live-dot" />
              <div>
                <b>Canlı yayından klip — her platform</b>
                <small>
                  YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, Trovo, Nimo ve daha fazlası.
                  Yayın anlık olarak {liveSeconds >= 60 ? `${Math.round(liveSeconds / 60)} dakika` : `${liveSeconds} saniye`} kaydedilir;
                  kayıt bitince klipler, başlık, açıklama ve hashtag'ler otomatik çıkar.
                </small>
              </div>
            </div>
          ) : null}

          <div className={`link-field ${urlValid ? "valid" : ""}`}>
            <Icon name="link" size={20} />
            <input
              value={url}
              onChange={(event) => { setUrl(event.target.value); setError(""); }}
              onKeyDown={(event) => { if (event.key === "Enter" && canNext) handleNext(); }}
              placeholder={mode === "live" ? "Canlı yayın bağlantısını yapıştır — twitch.tv/…" : "Video bağlantısını yapıştır — youtube.com/watch?v=…"}
              spellCheck={false}
            />
            {url ? (
              <button type="button" className="icon-btn" onClick={() => setUrl("")} aria-label="Temizle">
                <Icon name="x" size={16} />
              </button>
            ) : null}
            <button type="button" className="btn subtle" onClick={handlePaste}>
              <Icon name="copy" size={15} /> Yapıştır
            </button>
          </div>

          <div className="works-with">
            <span>Canlı & video:</span>
            <div className="site-logo-row">
              {FEATURED_PLATFORMS.map((site) => (
                <button
                  key={site.id}
                  type="button"
                  className="site-logo-button"
                  title={`${site.name} bağlantısını ekle`}
                  onClick={() => pickSite(site)}
                >
                  <SiteLogo site={site} size={24} />
                </button>
              ))}
            </div>
            <button type="button" className="site-more-button" onClick={() => setSiteOpen(true)}>
              +{SITE_COUNT}+ site <Icon name="chevron" size={12} />
            </button>
          </div>

          <div className="queue-add-row">
            <button
              type="button"
              className="btn subtle"
              onClick={handleQueueAdd}
              disabled={busy || (source?.kind !== "file" && (!urlValid || !confirmed))}
            >
              <Icon name="plus" size={15} />
              {source?.kind === "file" ? "Dosyayı kuyruğa ekle" : "Bağlantıyı kuyruğa ekle"}
            </button>
            {onPickVideos ? (
              <button type="button" className="btn subtle" onClick={onPickVideos} title="Aynı anda birden fazla video seç">
                <Icon name="film" size={15} /> Çoklu ekle
              </button>
            ) : null}
            <span className="helper">Birden fazla video ekle; aynı ayarlarla sırayla işlenir.</span>
          </div>

          {mode === "live" ? (
            <div className="field live-length">
              <label>Kayıt süresi</label>
              <Chips options={LIVE_LENGTHS} value={liveSeconds} onChange={(value) => update?.({ liveSeconds: value })} />
              <p className="field-note">
                Yayının anlık son {liveSeconds} saniyesi kaydedilir; klipler bu kaydın içinden seçilir.
              </p>
            </div>
          ) : null}

          {urlValid ? (
            <label className="consent">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                <strong>Bu videoyu kullanma hakkım var.</strong>
                Sahibiyim veya telif sahibinden iznim var.
              </span>
            </label>
          ) : null}

          <div className="or-line"><span>veya</span></div>

          {source?.kind === "file" ? (
            <div className="file-selected">
              <span className="file-icon"><Icon name="film" size={20} /></span>
              <div>
                <strong>{shortName(source.name, 52)}</strong>
                <small>
                  {source.width ? `${source.width}×${source.height}` : "—"} · {fmtDuration(source.duration)}
                  {source.hasAudio === false ? " · ses yok" : ""}
                </small>
              </div>
              <button type="button" className="btn subtle" onClick={pickFile}>Değiştir</button>
            </div>
          ) : (
            <button type="button" className="file-drop" onClick={pickFile}>
              <span className="drop-icon"><Icon name="download" size={22} /></span>
              <span>
                <strong>Dosya seç veya buraya bırak</strong>
                <small>MP4, MOV, MKV, WEBM, AVI · süre sınırı yok</small>
              </span>
            </button>
          )}

          {installing ? (
            <div className="inline-progress">
              <div className="inline-progress-head">
                <span>Bağlantı indirici kuruluyor…</span>
                <b>{Math.round(toolProgress)}%</b>
              </div>
              <div className="bar small"><span style={{ width: `${toolProgress}%` }} /></div>
            </div>
          ) : null}

          {queue.length ? (
            <div className="queue-card">
              <div className="queue-head">
                <b><Icon name="grid" size={15} /> Kuyruk · {queue.length} video</b>
                <button type="button" className="link-btn" onClick={onQueueClear}>Temizle</button>
              </div>
              <ul className="queue-list">
                {queue.map((item, index) => (
                  <li key={item.id}>
                    <span className={`queue-index ${item.kind === "live" ? "live" : ""}`}>{index + 1}</span>
                    <div className="queue-copy">
                      <strong>{shortName(item.title || "Video", 56)}</strong>
                      <small>
                        {item.kind === "live" ? "Canlı yayın" : item.kind === "file" ? "Yerel dosya" : "Video"}
                        {item.url ? ` · ${item.url.replace(/^https?:\/\//, "").slice(0, 46)}` : ""}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onQueueRemove(item.id)}
                      aria-label="Kuyruktan çıkar"
                    >
                      <Icon name="x" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="helper">Başlatınca videolar sırayla indirilir, kliplenir ve Projeler'e eklenir.</p>
            </div>
          ) : null}

          {error ? <p className="form-error"><Icon name="alert" size={15} /> {error}</p> : null}

          <div className="home-cta">
            <button type="button" className="btn primary xl" disabled={!canNext || busy} onClick={handleNext}>
              {busy ? "Hazırlanıyor…" : queue.length ? `Kuyruğu başlat (${queue.length})` : "İleri"}
              <Icon name="arrow" size={18} />
            </button>
            <p className="helper">
              {queue.length
                ? "Videolar sırayla işlenecek; her biri Projeler'e ayrı proje olarak eklenecek."
                : !canNext && !source?.kind
                  ? urlValid && !confirmed
                    ? "Devam etmek için kullanım hakkı onayını işaretle."
                    : mode === "live"
                      ? "Canlı yayın bağlantısını yapıştır veya dosya seç."
                      : "Bir bağlantı yapıştır veya dosya seç."
                  : mode === "live"
                    ? "Yayın kaydedilecek, sonra en iyi anlar kliplenecek."
                    : "Sonraki adımda düzen, altyazı ve uzunluğu seçeceksin."}
            </p>
          </div>
        </div>

        <ol className="step-list">
          <li className="active"><b>1</b> Video ekle</li>
          <li><b>2</b> Klip ayarları</li>
          <li><b>3</b> Kliplerin</li>
        </ol>

        {notice ? <p className="notice-line">{notice}</p> : null}
      </section>

      <aside className="home-side">
        <div className="card preview-card">
          <div className="preview-top">
            <span className="preview-eyebrow"><Icon name="eye" size={14} /> Canlı önizleme</span>
            <div className="preview-top-actions">
              {onOpenDemo ? (
                <button type="button" className="btn tiny subtle" onClick={onOpenDemo}>Örnek projeyi aç</button>
              ) : null}
              <span className="preview-badge">{source?.kind === "live" ? "Canlı" : source?.kind === "url" ? "Bağlantı" : source ? "Dosya" : "Örnek"}</span>
            </div>
          </div>

          <Phone
            src={previewVideo}
            poster={previewPoster}
            aspect="9:16"
            captionStyle="punch"
            captionText={DEMO_CAPTIONS[captionIndex % DEMO_CAPTIONS.length]}
            captionPosition="bottom-center"
            playing={Boolean(previewVideo)}
            label="9:16 · 1080p"
          />

          <div className="preview-meta">
            <strong>{source?.title || source?.name || "Videon burada görünecek"}</strong>
            <span>{meta ? meta.join(" · ") : "Profesyonel demo klip · dosya seçince senin videon görünür."}</span>
          </div>

          <button type="button" className="preview-shuffle" onClick={() => setCaptionIndex((value) => value + 1)}>
            <Icon name="refresh" size={14} /> Altyazı örneğini değiştir
          </button>
        </div>

        <div className="card mini-features">
          <div className="mini-feature">
            <span><Icon name="capture" size={17} /></span>
            <div><b>Yüz takibi</b><small>Dikey kadraj konuşan kişiyi bulur.</small></div>
          </div>
          <div className="mini-feature">
            <span><Icon name="text" size={17} /></span>
            <div><b>Türkçe altyazı</b><small>Kelime kelime, videoya gömülü.</small></div>
          </div>
          <div className="mini-feature">
            <span><Icon name="zap" size={17} /></span>
            <div><b>En iyi anlar</b><small>Hook, soru ve sayılara göre puanlanır.</small></div>
          </div>
        </div>

        <div className="card support-card">
          <div className="support-head">
            <span className="support-icon"><Icon name="spark" size={16} /></span>
            <div>
              <b>Destek olmak ister misin?</b>
              <small>Soru, öneri ve geri bildirim için yaz.</small>
            </div>
          </div>
          <div className="support-contact">Telegram / Instagram: <strong>@{SUPPORT_HANDLE}</strong></div>
          <div className="support-actions">
            {SUPPORT_LINKS.map((link) => (
              <button
                key={link.id}
                type="button"
                className="btn tiny subtle"
                onClick={() => window.kesit?.supportOpen?.(link.url)}
              >
                <Icon name="external" size={13} /> {link.label}
              </button>
            ))}
            <button
              type="button"
              className="btn tiny ghost"
              onClick={() => window.kesit?.clipboardWrite?.(SUPPORT_HANDLE)}
              title="Kullanıcı adını kopyala"
            >
              <Icon name="copy" size={13} /> Kopyala
            </button>
          </div>
        </div>
      </aside>

      {siteOpen ? <SiteCatalog onPick={pickSite} onClose={() => setSiteOpen(false)} /> : null}
    </div>
  );
}
