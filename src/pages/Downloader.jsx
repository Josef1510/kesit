import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "../lib/icons.jsx";
import { Toggle, Chips } from "../components/UI.jsx";
import { fmtDuration, fmtSize } from "../lib/format.js";

const api = typeof window !== "undefined" ? window.kesit : null;

const QUALITY_OPTIONS = [
  { value: "best", label: "En iyi kalite" },
  { value: "2160p", label: "4K (2160p)" },
  { value: "1440p", label: "2K (1440p)" },
  { value: "1080p", label: "1080p Full HD" },
  { value: "720p", label: "720p HD" },
  { value: "480p", label: "480p" },
  { value: "audio", label: "Sadece ses (MP3)" },
];

const QUALITY_SHORT = {
  best: "En iyi",
  "2160p": "4K",
  "1440p": "2K",
  "1080p": "1080p",
  "720p": "720p",
  "480p": "480p",
  audio: "MP3",
};

const BROWSER_OPTIONS = [
  { value: "none", label: "Çerez kullanma (herkese açık)" },
  { value: "firefox", label: "Firefox (en güvenilir)" },
  { value: "edge", label: "Microsoft Edge" },
  { value: "chrome", label: "Google Chrome" },
  { value: "brave", label: "Brave" },
  { value: "opera", label: "Opera" },
  { value: "vivaldi", label: "Vivaldi" },
  { value: "chromium", label: "Chromium" },
];

const CONTAINER_OPTIONS = [
  { value: "mp4", label: "MP4 (uyumlu)" },
  { value: "mkv", label: "MKV" },
  { value: "original", label: "Orijinal (dönüştürme)" },
];

const FALLBACK_PREFS = {
  saveDir: "",
  quality: "best",
  container: "mp4",
  cookiesFromBrowser: "none",
  cookiesFile: "",
  proxy: "",
  referer: "",
  allowPlaylist: false,
  playlistLimit: 25,
};

function isActive(item) {
  return ["queued", "probing", "downloading", "processing"].includes(item.status);
}

function isRunningItem(item) {
  return ["probing", "downloading", "processing"].includes(item.status);
}

function statusBadge(item) {
  switch (item.status) {
    case "queued": return { text: "Sırada", cls: "" };
    case "probing": return { text: "Bilgi okunuyor", cls: "warn" };
    case "downloading": return { text: "İndiriliyor", cls: "warn" };
    case "processing": return { text: "Hazırlanıyor", cls: "warn" };
    case "done": return { text: "Tamamlandı", cls: "ok" };
    case "error": return { text: "Hata", cls: "err" };
    case "cancelled": return { text: "İptal edildi", cls: "" };
    default: return { text: item.status || "—", cls: "" };
  }
}

function fmtEta(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return "";
  const s = Math.round(n);
  if (s < 60) return `kalan ~${s} sn`;
  const m = Math.floor(s / 60);
  if (m < 60) return `kalan ~${m} dk ${s % 60 ? `${s % 60} sn` : ""}`.trim();
  return `kalan ~${Math.floor(m / 60)} sa ${m % 60} dk`;
}

function fmtDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function firstUrl(text) {
  return String(text || "").split(/\s+/).map((s) => s.trim()).find((s) => /^https?:\/\//i.test(s)) || "";
}

export default function Downloader({ onOpenSettings }) {
  const [state, setState] = useState({
    items: [],
    prefs: null,
    running: false,
    activeId: null,
    defaultSaveDir: "",
    effectiveSaveDir: "",
  });
  const [form, setForm] = useState(FALLBACK_PREFS);
  const formRef = useRef(form);
  formRef.current = form;
  const loadedRef = useRef(false);
  const skipSaveRef = useRef(true);

  const [urlText, setUrlText] = useState("");
  const [probe, setProbe] = useState({ loading: false, info: null, error: "", url: "" });
  const [tool, setTool] = useState({ installed: true, version: null });
  const [toolBusy, setToolBusy] = useState(false);
  const [toolPct, setToolPct] = useState(0);
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [brokenThumbs, setBrokenThumbs] = useState({});

  useEffect(() => {
    let alive = true;
    api?.dlState?.().then((s) => {
      if (!alive || !s) return;
      setState(s);
      setForm({ ...FALLBACK_PREFS, ...(s.prefs || {}) });
      setTimeout(() => { skipSaveRef.current = false; }, 50);
    }).catch(() => {});
    api?.toolVersion?.().then((t) => {
      if (alive && t) setTool(t);
    }).catch(() => {});

    const offDl = api?.onDownloadEvent?.((s) => {
      if (alive && s && Array.isArray(s.items)) setState(s);
    });
    const offTool = api?.onToolEvent?.((ev) => {
      if (!alive || !ev) return;
      if (ev.type === "progress") {
        setToolPct(Number(ev.percent) || 0);
      } else if (ev.type === "done") {
        setToolBusy(false);
        setTool({ installed: true, version: ev.version || null });
        setToolPct(100);
      } else if (ev.type === "error") {
        setToolBusy(false);
        setNotice({ type: "error", text: `yt-dlp kurulamadı: ${ev.message || "bilinmeyen hata"}` });
      }
    });
    return () => {
      alive = false;
      offDl?.();
      offTool?.();
    };
  }, []);

  /* Form tercihlerini otomatik kaydet (yazarken kuyruk güncellemeleri formu ezmesin). */
  useEffect(() => {
    if (skipSaveRef.current) return undefined;
    const timer = setTimeout(() => {
      api?.dlSavePrefs?.(form).then((res) => {
        if (res && res.ok === false && res.message) {
          setNotice({ type: "error", text: res.message });
        }
      }).catch(() => {});
    }, 450);
    return () => clearTimeout(timer);
  }, [form]);

  const setField = useCallback((patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
  }, []);

  const refreshTool = useCallback(async () => {
    const t = await api?.toolVersion?.();
    if (t) setTool(t);
  }, []);

  const installTool = useCallback(async () => {
    if (toolBusy) return;
    setToolBusy(true);
    setToolPct(0);
    try {
      const res = await api?.dlInstallTool?.();
      if (res?.ok) {
        setTool({ installed: true, version: res.version || null });
        setNotice({ type: "ok", text: `Bağlantı indirici (yt-dlp) hazır${res.version ? ` · ${res.version}` : ""}.` });
      } else {
        setNotice({ type: "error", text: res?.message || "yt-dlp kurulamadı. Ayarlar bölümünden tekrar deneyebilirsin." });
      }
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy]);

  const runProbe = useCallback(async () => {
    const url = firstUrl(urlText);
    if (!url) {
      setProbe({ loading: false, info: null, error: "Analiz etmek için geçerli bir http:// veya https:// bağlantısı gir.", url: "" });
      return;
    }
    const current = formRef.current;
    setProbe({ loading: true, info: null, error: "", url });
    try {
      if (!tool.installed) {
        setProbe({ loading: false, info: null, error: "Bağlantı indirici (yt-dlp) kurulu değil. Önce 'yt-dlp kur' düğmesine bas veya doğrudan kuyruğa ekle (otomatik kurar).", url });
        return;
      }
      const res = await api?.dlProbe?.({
        url,
        cookiesFromBrowser: current.cookiesFromBrowser,
        cookiesFile: current.cookiesFile,
        proxy: current.proxy,
        referer: current.referer,
        allowPlaylist: current.allowPlaylist,
      });
      if (res?.ok) {
        setProbe({ loading: false, info: res.info, error: "", url });
      } else if (res?.needsInstall) {
        setTool({ installed: false, version: null });
        setProbe({ loading: false, info: null, error: "Bağlantı indirici (yt-dlp) kurulu değil.", url });
      } else {
        setProbe({ loading: false, info: null, error: res?.message || "Bağlantı çözümlenemedi.", url });
      }
    } catch (err) {
      setProbe({ loading: false, info: null, error: String(err?.message || err), url });
    }
  }, [urlText, tool.installed]);

  const handleAdd = useCallback(async (startNow) => {
    if (adding) return;
    const text = urlText.trim();
    if (!text) {
      setNotice({ type: "error", text: "Önce en az bir video bağlantısı yapıştır." });
      return;
    }
    setAdding(true);
    setNotice(null);
    try {
      const current = formRef.current;
      const res = await api?.dlAdd?.({
        urls: text,
        startNow,
        options: {
          saveDir: current.saveDir,
          quality: current.quality,
          container: current.container,
          cookiesFromBrowser: current.cookiesFromBrowser,
          cookiesFile: current.cookiesFile,
          proxy: current.proxy,
          referer: current.referer,
          allowPlaylist: current.allowPlaylist,
          playlistLimit: current.playlistLimit,
        },
      });
      if (res?.state) setState(res.state);
      if (res?.ok) {
        const extras = [];
        if (res.rejected?.length) extras.push(`${res.rejected.length} geçersiz satır atlandı`);
        if (res.overflow) extras.push(`en fazla 50 bağlantı eklenebilir (${res.overflow} fazla atlandı)`);
        setNotice({
          type: "ok",
          text: `${res.message}${extras.length ? ` · ${extras.join(" · ")}` : ""}`,
        });
        if (!res.rejected?.length || (res.addedCount || 0) > 0) setUrlText("");
        if (!tool.installed && res.addedCount > 0) {
          setTool({ installed: true, version: tool.version });
          setTimeout(() => refreshTool(), 8000);
        }
      } else {
        setNotice({ type: "error", text: res?.message || "Bağlantı kuyruğa eklenemedi." });
      }
    } catch (err) {
      setNotice({ type: "error", text: String(err?.message || err) });
    } finally {
      setAdding(false);
    }
  }, [adding, urlText, tool.installed, tool.version, refreshTool]);

  const handlePasteClipboard = useCallback(async () => {
    try {
      const text = await api?.clipboardRead?.();
      if (text) setUrlText((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
    } catch { /* pano okunamadı */ }
  }, []);

  const items = state.items || [];
  const counts = useMemo(() => {
    const c = { queued: 0, active: 0, done: 0, error: 0, cancelled: 0, finished: 0 };
    for (const it of items) {
      if (it.status === "queued") c.queued += 1;
      if (isRunningItem(it)) c.active += 1;
      if (it.status === "done") c.done += 1;
      if (it.status === "error") c.error += 1;
      if (it.status === "cancelled") c.cancelled += 1;
      if (["done", "error", "cancelled"].includes(it.status)) c.finished += 1;
    }
    return c;
  }, [items]);

  const shownSaveDir = form.saveDir || state.defaultSaveDir || "İndirilenler/Kesit Videolar";
  const info = probe.info;
  const maxAvailableHeight = info?.availableHeights?.length ? info.availableHeights[0] : (info?.height || 0);
  const pickedHeight = { "2160p": 2160, "1440p": 1440, "1080p": 1080, "720p": 720, "480p": 480 }[form.quality] || 0;

  return (
    <div className="page-wrap dl-page">
      <div className="page-head simple">
        <div className="page-head-titles">
          <div className="tiny-badge">Bağımsız tam indirme aracı</div>
          <h1>Tam Video İndir</h1>
          <p>Bağlantıyı yapıştır; videoyu kesmeden, doğrudan seçtiğin kalıcı klasöre eksiksiz indir. Ana sayfadaki klip hattını kullanmaz.</p>
        </div>
        <div className="page-head-actions">
          <span className={`dl-tool-chip ${tool.installed ? "ok" : "warn"}`}>
            <i />
            {tool.installed ? `yt-dlp hazır${tool.version ? ` · ${tool.version}` : ""}` : "yt-dlp kurulu değil"}
          </span>
          <button type="button" className="btn ghost tiny" disabled={toolBusy} onClick={installTool}>
            {toolBusy ? <span className="tiny-spin" /> : <Icon name="refresh" size={13} />}
            {toolBusy ? `Kuruluyor %${toolPct}` : tool.installed ? "Güncelle" : "yt-dlp kur"}
          </button>
          {onOpenSettings ? (
            <button type="button" className="btn ghost tiny" onClick={onOpenSettings}>
              <Icon name="settings" size={13} /> Ayarlar
            </button>
          ) : null}
        </div>
      </div>

      {notice ? (
        <div className={`dl-banner ${notice.type}`}>
          <Icon name={notice.type === "error" ? "alert" : "check"} size={16} />
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Bildirimi kapat"><Icon name="x" size={14} /></button>
        </div>
      ) : null}

      <div className="dl-layout">
        {/* Sol: bağlantı ve indirme ayarları */}
        <section className="card dl-card dl-form-card">
          <div className="panel-head">
            <h3><Icon name="link" size={16} /> Bağlantı ve indirme ayarları</h3>
          </div>

          <div className="field">
            <label htmlFor="dl-urls">Video bağlantısı veya bağlantı listesi</label>
            <textarea
              id="dl-urls"
              className="dl-textarea"
              rows={3}
              value={urlText}
              onChange={(e) => setUrlText(e.target.value)}
              placeholder={"Her satıra bir bağlantı yapıştırabilirsin:\nhttps://www.youtube.com/watch?v=...\nhttps://..."}
              spellCheck={false}
            />
            <div className="dl-inline-actions">
              <button type="button" className="btn tiny" disabled={probe.loading} onClick={runProbe}>
                {probe.loading ? <span className="tiny-spin" /> : <Icon name="search" size={13} />}
                {probe.loading ? "Analiz ediliyor…" : "Bağlantıyı analiz et"}
              </button>
              <button type="button" className="btn tiny ghost" onClick={handlePasteClipboard}>
                <Icon name="copy" size={13} /> Panodan yapıştır
              </button>
            </div>
            <div className="field-note">Birden fazla satır girersen hepsi sırayla indirilir. Doğrudan .mp4 / .mkv / .m3u8 linkleri de desteklenir.</div>
          </div>

          {probe.error ? (
            <div className="dl-error-box">
              <Icon name="alert" size={15} />
              <div>{probe.error}</div>
            </div>
          ) : null}

          {info ? (
            <div className={`dl-probe-card ${info.hasDrm || info.isLive ? "warn" : ""}`}>
              <div className="dl-probe-media">
                {info.thumbnail ? (
                  <img src={info.thumbnail} alt="" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                ) : <Icon name="film" size={22} />}
              </div>
              <div className="dl-probe-body">
                <b>{info.title}</b>
                <div className="dl-probe-meta">
                  <span>{(typeof info.platform === "string" ? info.platform : info.platform?.name) || info.extractor || "Video"}</span>
                  {info.duration ? <span>· {fmtDuration(info.duration)}</span> : null}
                  {info.availableHeights?.length ? <span>· Mevcut: {info.availableHeights.map((h) => `${h}p`).join(", ")}</span> : null}
                  {info.isPlaylist ? <span>· Oynatma listesi ({info.entryCount} video)</span> : null}
                </div>
                {info.hasDrm ? (
                  <div className="dl-probe-warn">DRM şifrelemesi algılandı — bu içerik indirilemez.</div>
                ) : null}
                {info.isLive ? (
                  <div className="dl-probe-warn">Bu yayın şu an canlı — bitmeden tam indirilemez. Anlık kayıt için Ana sayfa → Canlı yayın kullan.</div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="field">
            <label>Kalite</label>
            <Chips options={QUALITY_OPTIONS} value={form.quality} onChange={(v) => setField({ quality: v })} className="dl-chips" />
            {maxAvailableHeight > 0 && pickedHeight > maxAvailableHeight ? (
              <div className="field-note">Bu videoda en yüksek {maxAvailableHeight}p mevcut; seçtiğin kalite yerine ulaşılabilen en iyi kalite indirilir.</div>
            ) : null}
          </div>

          {form.quality !== "audio" ? (
            <div className="field">
              <label>Dosya formatı</label>
              <Chips options={CONTAINER_OPTIONS} value={form.container} onChange={(v) => setField({ container: v })} className="dl-chips" />
            </div>
          ) : (
            <div className="field-note">Ses parçası yt-dlp + ffmpeg ile MP3'e dönüştürülür.</div>
          )}

          <div className="field">
            <label>Kayıt klasörü (kalıcı)</label>
            <div className="dl-folder-row">
              <span className="dl-folder-path" title={shownSaveDir}>{shownSaveDir}</span>
              <button type="button" className="btn tiny" onClick={async () => {
                const res = await api?.dlPickFolder?.();
                if (res?.ok && res.dir) setField({ saveDir: res.dir });
              }}>
                <Icon name="folder" size={13} /> Klasör seç
              </button>
              <button type="button" className="btn tiny ghost" onClick={() => api?.dlOpenFolder?.(form.saveDir || state.defaultSaveDir)}>
                Aç
              </button>
            </div>
            {form.saveDir ? (
              <button type="button" className="dl-reset-link" onClick={() => setField({ saveDir: "" })}>
                Varsayılana dön ({state.defaultSaveDir || "İndirilenler/Kesit Videolar"})
              </button>
            ) : (
              <div className="field-note">Değiştirmezsen videolar buraya kaydedilir (geçici Temp klasörüne değil).</div>
            )}
          </div>

          <Toggle
            label="Oynatma listesi linklerini de indir"
            hint="Kapalıysa bir listenin linkini verdiğinde yalnızca tek video alınır."
            checked={form.allowPlaylist}
            onChange={(v) => setField({ allowPlaylist: v })}
          />
          {form.allowPlaylist ? (
            <div className="field dl-limit-field">
              <label>Maksimum video sayısı (1–100)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={form.playlistLimit}
                onChange={(e) => setField({ playlistLimit: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })}
              />
            </div>
          ) : null}

          <div className="dl-section-divider">Çerez ve giriş gerektiren siteler</div>

          <div className="field">
            <label>Tarayıcı çerezleri (kendi hesabın için)</label>
            <select value={form.cookiesFromBrowser} onChange={(e) => setField({ cookiesFromBrowser: e.target.value })}>
              {BROWSER_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
            </select>
            <div className="field-note">
              Chrome/Brave çerezleri şifreleme kısıtı nedeniyle okunamayabilir; başarısız olursa Firefox/Edge seç veya cookies.txt kullan.
            </div>
          </div>

          <div className="field">
            <label>cookies.txt dosyası (isteğe bağlı)</label>
            <div className="dl-folder-row">
              <span className={`dl-folder-path ${form.cookiesFile ? "has-file" : ""}`} title={form.cookiesFile || "Seçili değil"}>
                {form.cookiesFile || "Seçili değil (tarayıcı çerezi ayarı geçerlidir)"}
              </span>
              <button type="button" className="btn tiny" onClick={async () => {
                const res = await api?.dlPickCookies?.();
                if (res?.ok && res.file) setField({ cookiesFile: res.file });
              }}>
                Seç
              </button>
              {form.cookiesFile ? (
                <button type="button" className="btn tiny ghost" onClick={() => setField({ cookiesFile: "" })}>Temizle</button>
              ) : null}
            </div>
            <div className="field-note">cookies.txt seçiliyse tarayıcı çerezi seçiminin önüne geçer. Netscape formatında olmalıdır.</div>
          </div>

          <button type="button" className="dl-advanced-toggle" onClick={() => setShowAdvanced((v) => !v)}>
            <Icon name="chevron" size={13} className={showAdvanced ? "open" : ""} />
            Gelişmiş ağ seçenekleri (Proxy / Referer)
          </button>

          {showAdvanced ? (
            <div className="dl-advanced">
              <div className="field">
                <label>Proxy (isteğe bağlı)</label>
                <input
                  type="text"
                  value={form.proxy}
                  onChange={(e) => setField({ proxy: e.target.value })}
                  placeholder="http://127.0.0.1:7890 veya socks5://127.0.0.1:1080"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label>Referer başlığı (isteğe bağlı)</label>
                <input
                  type="text"
                  value={form.referer}
                  onChange={(e) => setField({ referer: e.target.value })}
                  placeholder="https://site.com/ (bazı CDN'ler 403 verirse gerekir)"
                  spellCheck={false}
                />
              </div>
            </div>
          ) : null}

          <div className="dl-actions">
            <button type="button" className="btn primary" disabled={adding} onClick={() => handleAdd(true)}>
              <Icon name="download" size={16} /> Kuyruğa ekle ve indir
            </button>
            <button type="button" className="btn ghost" disabled={adding} onClick={() => handleAdd(false)}>
              Sadece kuyruğa ekle
            </button>
          </div>

          <div className="dl-limits-note">
            <Icon name="shield" size={14} />
            <p>
              Yalnızca herkese açık videoları ve kendi hesabınla yasal erişimin olan içerikleri indirir.
              Abonelik/ödeme (PPV) kilitlerini aşmaz, DRM şifrelemesini (Widevine vb.) kırmaz. Piksel mozaiği de geri getirilemez.
            </p>
          </div>
        </section>

        {/* Sağ: kuyruk ve geçmiş */}
        <section className="card dl-card dl-queue-card">
          <div className="panel-head">
            <h3>
              <Icon name="download" size={16} /> İndirme kuyruğu
              {state.running ? <span className="dl-live-pill"><i />Çalışıyor</span> : null}
            </h3>
            <div className="dl-queue-actions">
              {counts.queued > 0 && !state.running ? (
                <button type="button" className="btn tiny primary" onClick={() => api?.dlStart?.()}>
                  <Icon name="play" size={12} /> Kuyruğu başlat ({counts.queued})
                </button>
              ) : null}
              {counts.active + counts.queued > 0 ? (
                <button type="button" className="btn tiny ghost" onClick={() => api?.dlCancelAll?.()}>
                  Tümünü iptal et
                </button>
              ) : null}
              {counts.finished > 0 ? (
                <button type="button" className="btn tiny ghost" onClick={() => api?.dlClearFinished?.()}>
                  <Icon name="trash" size={12} /> Geçmişi temizle
                </button>
              ) : null}
            </div>
          </div>

          <div className="dl-stats-row">
            <span><b>{counts.queued}</b> sırada</span>
            <span><b>{counts.active}</b> işleniyor</span>
            <span><b>{counts.done}</b> tamamlandı</span>
            {counts.error ? <span className="err"><b>{counts.error}</b> hatalı</span> : null}
          </div>

          {!items.length ? (
            <div className="dl-empty">
              <div className="dl-empty-icon"><Icon name="download" size={26} /></div>
              <b>Henüz indirme yok</b>
              <p>Soldan bağlantı eklediğinde tam video burada indirilir ve listelenir. İndirmeler aynı anda tek tek, sırayla yapılır.</p>
              <ul>
                <li>YouTube, Vimeo, X/Twitter, Twitch VOD, TikTok, Instagram ve yt-dlp'nin desteklediği yüzlerce site</li>
                <li>Pornhub, XVideos, XNXX, xHamster, RedTube, YouPorn gibi herkese açık video siteleri</li>
                <li>Doğrudan .mp4 / .webm / .m3u8 (HLS) bağlantıları</li>
              </ul>
            </div>
          ) : (
            <div className="dl-list">
              {items.map((item) => {
                const badge = statusBadge(item);
                const showBar = ["probing", "downloading", "processing"].includes(item.status);
                return (
                  <article key={item.id} className={`dl-item ${item.status}`} data-testid={`dl-item-${item.status}`}>
                    <div className="dl-thumb">
                      {item.thumbnail && !brokenThumbs[item.id] ? (
                        <img
                          src={item.thumbnail}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={() => setBrokenThumbs((p) => ({ ...p, [item.id]: true }))}
                        />
                      ) : <Icon name={item.quality === "audio" ? "music" : "film"} size={20} />}
                    </div>

                    <div className="dl-item-main">
                      <div className="dl-item-head">
                        <b title={item.title}>{item.title}</b>
                        <span className={`dl-state ${badge.cls}`}>{badge.text}</span>
                      </div>

                      <div className="dl-item-meta">
                        <span className="dl-tag">{QUALITY_SHORT[item.quality] || item.quality}</span>
                        {item.container && item.quality !== "audio" ? <span>{item.container.toUpperCase()}</span> : null}
                        {item.duration ? <span>· {fmtDuration(item.duration)}</span> : null}
                        <span className="dl-host" title={item.url}>{item.platform || item.url}</span>
                        {item.addedAt ? <span>· {fmtDateTime(item.addedAt)}</span> : null}
                      </div>

                      {showBar ? (
                        <div className="dl-progress-wrap">
                          <div className="bar"><span style={{ width: `${Math.max(2, Math.min(100, item.percent || 0))}%` }} /></div>
                          <div className="dl-progress-info">
                            <span>{item.stageLabel || "İndiriliyor"} {item.status === "downloading" ? `%${(item.percent || 0).toFixed(1)}` : ""}</span>
                            {item.status === "downloading" ? (
                              <span>
                                {fmtSize(item.downloadedBytes)}{item.totalBytes ? ` / ${fmtSize(item.totalBytes)}` : ""}
                                {item.speed ? ` · ${fmtSize(item.speed)}/sn` : ""}
                                {item.eta ? ` · ${fmtEta(item.eta)}` : ""}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      {item.status === "error" && item.error ? (
                        <div className="dl-item-error">{item.error}</div>
                      ) : null}

                      {item.status === "done" ? (
                        <div className="dl-file-line" title={item.filePath}>
                          <Icon name="check" size={13} />
                          <span>{item.fileCount > 1 ? `${item.fileCount} dosya indirildi · ` : ""}{item.filePath}{item.fileSize ? ` (${fmtSize(item.fileSize)})` : ""}</span>
                        </div>
                      ) : null}

                      <div className="dl-item-footer">
                        <span className="dl-save-target" title={item.saveDir}>Klasör: {item.saveDir}</span>
                        <div className="dl-item-buttons">
                          {item.status === "done" && item.filePath ? (
                            <>
                              <button type="button" className="btn tiny primary" onClick={() => api?.openFile?.(item.filePath)}>
                                <Icon name="play" size={12} /> Aç
                              </button>
                              <button type="button" className="btn tiny" onClick={() => api?.reveal?.(item.filePath)}>
                                Klasörde göster
                              </button>
                            </>
                          ) : null}
                          {item.isPlaylist || item.fileCount > 1 ? (
                            <button type="button" className="btn tiny ghost" onClick={() => api?.dlOpenFolder?.(item.saveDir)}>
                              Klasörü aç
                            </button>
                          ) : null}
                          {isActive(item) ? (
                            <button type="button" className="btn tiny ghost" onClick={() => api?.dlCancel?.(item.id)}>
                              İptal
                            </button>
                          ) : null}
                          {item.status === "error" || item.status === "cancelled" ? (
                            <button type="button" className="btn tiny" onClick={() => api?.dlRetry?.(item.id)}>
                              <Icon name="refresh" size={12} /> Tekrar dene
                            </button>
                          ) : null}
                          {!isRunningItem(item) ? (
                            <button type="button" className="btn tiny ghost" onClick={() => api?.dlRemove?.(item.id)} title="Listeden kaldır (dosyayı silmez)">
                              Kaldır
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
