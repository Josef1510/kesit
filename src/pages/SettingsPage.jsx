import React, { useEffect, useState } from "react";
import Icon from "../lib/icons.jsx";
import { COOKIE_BROWSERS, ENCODERS, LANGUAGES, MODELS, SUPPORT_HANDLE, SUPPORT_LINKS } from "../lib/constants.js";
import { shortName } from "../lib/format.js";

const TABS = [
  { id: "start", label: "Başlangıç", icon: "zap" },
  { id: "models", label: "Konuşma modelleri", icon: "cpu" },
  { id: "advanced", label: "Gelişmiş", icon: "settings" },
  { id: "data", label: "Verilerim", icon: "folder" },
  { id: "pro", label: "Pro", icon: "spark" },
];

function Check({ ok, title, detail, warn }) {
  return (
    <div className="check-row">
      <span className={`dot ${ok ? "ok" : warn ? "muted" : "bad"}`} />
      <div>
        <b>{title}</b>
        <small>{detail}</small>
      </div>
      <span className={`check-pill ${ok ? "ok" : warn ? "muted" : "bad"}`}>
        {ok ? "Hazır" : warn ? "İsteğe bağlı" : "Eksik"}
      </span>
    </div>
  );
}

function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return `${(v / 1024 / 1024).toFixed(2)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${v} B`;
}

function DataPanel({ info, onRestore }) {
  const [stats, setStats] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = async () => {
    try { setStats(await window.kesit?.dataStats?.()); } catch { /* yoksay */ }
  };
  useEffect(() => { load(); }, []);

  const run = async (kind) => {
    setBusy(true);
    setMessage(null);
    try {
      let res;
      if (kind === "backup") res = await window.kesit?.dataBackup?.();
      if (kind === "support") res = await window.kesit?.dataSupportPackage?.({});
      if (kind === "restore") {
        const ok = window.confirm("Yedekteki kayıtlar mevcut yerel verilerin üzerine yazılacak. Mevcut durum otomatik olarak yedeklenir. Devam edilsin mi?");
        if (!ok) return;
        res = await window.kesit?.dataRestore?.();
      }
      if (res?.canceled) return;
      if (res?.ok) {
        setMessage(kind === "backup"
          ? `Yedek kaydedildi: ${res.file} (${res.count} kayıt)`
          : kind === "support"
            ? `Destek paketi oluşturuldu: ${res.file} (${fmtBytes(res.bytes)}) — hesap anahtarları ve kişisel veriler çıkarıldı.`
            : `Geri yüklendi: ${res.restored.join(", ")} · güvenlik kopyası: ${res.backupDir}`);
        await load();
        if (kind === "restore") await onRestore?.();
      } else if (res) {
        setMessage(res.message || "İşlem tamamlanamadı.");
      }
    } catch (error) {
      setMessage(error?.message || String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="panel-head">
        <h3><Icon name="folder" size={16} /> Verilerim · yedek ve geri yükle</h3>
        <button type="button" className="btn tiny ghost" onClick={load}><Icon name="refresh" size={13} /> Yenile</button>
      </div>
      <p className="panel-copy">
        Tüm ayarlar, kampanya kayıtları, favoriler ve teslim geçmişi yalnızca bu bilgisayardaki
        <code> %APPDATA%\Kesit </code> klasöründe tutulur. Yedek alıp başka bir bilgisayarda geri yükleyebilirsin;
        geri yüklemeden önce mevcut verilerin otomatik olarak güvenlik kopyasına alınır.
      </p>
      <div className="data-actions">
        <button type="button" className="btn primary" onClick={() => run("backup")} disabled={busy}>
          <Icon name="download" size={14} /> JSON yedek al
        </button>
        <button type="button" className="btn subtle" onClick={() => run("restore")} disabled={busy}>
          <Icon name="upload" size={14} /> Yedekten geri yükle
        </button>
        <button type="button" className="btn ghost" onClick={() => window.kesit?.dataOpenFolder?.()}>
          <Icon name="folder" size={14} /> Veri klasörünü aç
        </button>
        <button type="button" className="btn subtle" onClick={() => run("support")} disabled={busy} title="Şifreler, API anahtarları ve kişisel yollar temizlenmiş .zip tanı paketi üretir">
          <Icon name="shield" size={14} /> Destek paketi oluştur
        </button>
      </div>
      {message ? <p className="data-message">{message}</p> : null}
      <p className="field-note">
        Veri güvenliği: <b>atomik yazma</b> (yarım kalan dosya kalmaz) ve <b>son 10 yedek</b> (<code>backups\</code> klasöründe).
        Hesap şifreleri ve API anahtarları diskte <b>{stats?.security?.label || "şifreli"}</b> tutulur
        {stats?.security ? ` (${stats.security.encryptedSecrets}/${stats.security.totalSecrets} kayıt korumalı)` : ""}.
        Destek paketini paylaşırken yardım almak için:
        <strong> Telegram / Instagram: {SUPPORT_HANDLE}</strong>{" "}
        {SUPPORT_LINKS.map((link) => (
          <button key={link.id} type="button" className="link-btn" style={{ marginLeft: 6 }} onClick={() => window.kesit?.supportOpen?.(link.url)}>
            {link.label}
          </button>
        ))}
      </p>
      <div className="kv-list">
        {(stats?.files || []).map((f) => (
          <div key={f.name}>
            <span>{f.label} <small>({f.name})</small></span>
            <b>{f.exists ? `${fmtBytes(f.bytes)}${f.count !== null ? ` · ${f.count} kayıt` : ""}` : "henüz yok"}</b>
          </div>
        ))}
        <div><span>Toplam</span><b>{fmtBytes(stats?.totalBytes || 0)}</b></div>
        <div><span>Konum</span><b title={stats?.dataDir || info?.dataDir}>{shortName(stats?.dataDir || info?.dataDir || "—", 64)}</b></div>
      </div>
    </section>
  );
}

export default function SettingsPage({
  settings, update, env, tool, toolBusy, toolPct, onInstallTool, onPickFolder, onReset, onCheckEnv, onRestore, info,
  modelTool, onInstallModel,
}) {
  const [tab, setTab] = useState("start");
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [proxyDraft, setProxyDraft] = useState(null);
  const [refererDraft, setRefererDraft] = useState(null);
  const [authMsg, setAuthMsg] = useState("");
  const model = MODELS.find((item) => item.value === settings.model) || MODELS[0];

  const pickCookiesFile = async () => {
    setAuthMsg("");
    const res = await window.kesit?.dlPickCookies?.();
    if (res?.ok && res.file) update({ cookiesFile: res.file });
  };

  const clearCookiesFile = async () => {
    setAuthMsg("");
    update({ cookiesFile: "" });
    await window.kesit?.dlSavePrefs?.({ cookiesFile: "" });
  };

  const commitAuthDraft = async (key, value, resetDraft) => {
    const trimmed = String(value || "").trim();
    const res = await window.kesit?.dlSavePrefs?.({ [key]: trimmed });
    if (res && res.ok === false) {
      setAuthMsg(res.message || "Girdi doğrulanamadı; önceki geçerli değer korunuyor.");
      return;
    }
    setAuthMsg("");
    update({ [key]: trimmed });
    resetDraft(null);
  };

  const checkUpdate = async () => {
    setUpdateBusy(true);
    setUpdateInfo(null);
    try {
      const response = await window.kesit?.updateCheck?.(settings.updateRepo);
      setUpdateInfo(response || { ok: false, message: "Kontrol yanıt vermedi." });
    } catch (error) {
      setUpdateInfo({ ok: false, message: error.message || String(error) });
    } finally {
      setUpdateBusy(false);
    }
  };

  const openUpdate = async (url) => {
    if (!url) return;
    await window.kesit?.updateOpen?.(url);
  };

  return (
    <div className="settings-page-app">
      <header className="page-head simple">
        <div className="page-head-titles">
          <span className="eyebrow"><Icon name="settings" size={14} /> Uygulama</span>
          <h1>Ayarlar</h1>
          <p>Motor, modeller ve dosya konumları. Değişiklikler otomatik kaydedilir.</p>
        </div>
        <div className="page-head-actions">
          <span className="version-chip">Kesit v{info?.version || "0.3.0"}</span>
        </div>
      </header>

      <div className="settings-tabs">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? "active" : ""}
            onClick={() => setTab(item.id)}
          >
            <Icon name={item.icon} size={15} /> {item.label}
          </button>
        ))}
      </div>

      {tab === "start" ? (
        <div className="settings-pane">
          <section className="card">
            <div className="panel-head">
              <h3><Icon name="cpu" size={16} /> Sistem kontrolü</h3>
              <button
                type="button"
                className="btn tiny ghost"
                onClick={() => onCheckEnv?.()}
                title="Kontrolü yenile"
              >
                <Icon name="refresh" size={13} /> Yenile
              </button>
            </div>
            <div className="check-list">
              <Check
                ok={Boolean(env?.ffmpeg?.ok)}
                title="FFmpeg"
                detail={env?.ffmpeg?.detail || "Video kesme, altyazı yakma ve render için gerekli."}
              />
              <Check
                ok={Boolean(env?.python?.ok)}
                title="Python · faster-whisper · OpenCV"
                detail={env?.python?.detail || "Konuşma tanıma ve yüz takibi için gerekli."}
              />
              <Check
                ok
                title="Video işlemcisi"
                detail="Yerel x264 kodlayıcı · donanım hızlandırma otomatik seçilir."
              />
              <Check
                ok={Boolean(tool?.installed)}
                warn={!tool?.installed}
                title="Bağlantı indirici (yt-dlp)"
                detail={tool?.installed ? `Kurulu · sürüm ${tool.version || "bilinmiyor"}` : "İlk bağlantı kullanımında otomatik kurulur."}
              />
            </div>
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="refresh" size={16} /> Güncelleme</h3>
              <button type="button" className="btn tiny ghost" onClick={checkUpdate} disabled={updateBusy}>
                <Icon name="refresh" size={13} /> {updateBusy ? "Kontrol ediliyor…" : "Şimdi kontrol et"}
              </button>
            </div>
            <div className="field">
              <label>GitHub deposu (kullanıcı/repo)</label>
              <input
                value={settings.updateRepo || ""}
                placeholder="örn. kullanici/kesit"
                spellCheck={false}
                onChange={(event) => update({ updateRepo: event.target.value.trim() })}
              />
              <p className="field-note">Boş bırakırsan otomatik kontrol yapılmaz. Yeni sürüm çıkarsa bağlantıyı tarayıcıda açar.</p>
            </div>
            {updateInfo ? (
              <div className={`update-result ${updateInfo.ok ? "ok" : "bad"}`}>
                {!updateInfo.ok ? (
                  <span>{updateInfo.message}</span>
                ) : updateInfo.updateAvailable ? (
                  <>
                    <b>Yeni sürüm var: v{updateInfo.latest}</b>
                    <span>Bu sürüm: v{updateInfo.current}</span>
                    <button type="button" className="btn tiny primary" onClick={() => openUpdate(updateInfo.asset?.url || updateInfo.page)}>
                      <Icon name="download" size={13} /> Güncel sürümü indir
                    </button>
                  </>
                ) : (
                  <>
                    <b>Güncelsin · v{updateInfo.current}</b>
                    <span>{updateInfo.latest ? `Son yayın: v${updateInfo.latest}` : "Yayın bulunamadı."}</span>
                  </>
                )}
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="folder" size={16} /> Çıktı ve dil</h3>
            </div>
            <div className="field">
              <label>Kliplerin kaydedileceği klasör</label>
              <div className="folder-row">
                <span className="folder-path" title={settings.outputDir}>
                  {settings.outputDir || "Videolar/Kesit (varsayılan)"}
                </span>
                <button type="button" className="btn tiny" onClick={onPickFolder}>
                  <Icon name="folder" size={13} /> Seç
                </button>
                {settings.outputDir ? (
                  <button type="button" className="btn tiny ghost" onClick={() => update({ outputDir: "" })}>
                    Sıfırla
                  </button>
                ) : null}
              </div>
            </div>
            <div className="field">
              <label>Varsayılan konuşma dili</label>
              <select value={settings.language} onChange={(event) => update({ language: event.target.value })}>
                {LANGUAGES.map((item) => (
                  <option key={item.value} value={item.value}>{item.name}</option>
                ))}
              </select>
            </div>
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="download" size={16} /> YouTube ve site içe aktarma</h3>
              <span className={`tiny-badge ${tool?.installed ? "ok" : ""}`}>{tool?.installed ? "Kurulu" : "Kurulacak"}</span>
            </div>
            <p className="panel-copy">
              Bağlantıdan video indirmek için yt-dlp kullanılır. Sadece videoyu indirir; hesap veya API anahtarı istemez.
              1000'den fazla site desteklenir.
            </p>
            <div className="tool-row">
              <div>
                <b>yt-dlp</b>
                <small>{tool?.installed ? `sürüm ${tool.version || "—"}` : "Henüz kurulmadı"}</small>
              </div>
              <button
                type="button"
                className="btn tiny subtle"
                onClick={() => onInstallTool(true)}
                disabled={toolBusy}
              >
                <Icon name="refresh" size={13} /> {toolBusy ? "İndiriliyor…" : tool?.installed ? "Güncelle" : "Kur"}
              </button>
            </div>
            {toolBusy ? (
              <div className="inline-progress">
                <div className="inline-progress-head">
                  <span>yt-dlp indiriliyor…</span>
                  <b>{Math.round(toolPct)}%</b>
                </div>
                <div className="bar small"><span style={{ width: `${toolPct}%` }} /></div>
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="spark" size={16} /> Yerel AI ajanı (ücretsiz & sınırsız)</h3>
              <span className={`tiny-badge ${settings.metaAgentEnabled === false ? "" : "ok"}`}>
                {settings.metaAgentEnabled === false ? "Kapalı" : "Açık"}
              </span>
            </div>
            <p className="panel-copy">
              Başlık, açıklama ve hashtag'ler yalnızca konuşmadan değil, <b>klibin gerçek görüntüsünden</b> de üretilir.
              Varsayılan olarak <b>gömülü ajan</b> (OpenCV + yerel sezgi) sıfır kurulumla çalışır; Ollama kuruluysa otomatik
              olarak kullanılır, üstelik <b>Hesaplar</b> sayfasına eklenen Gemini/OpenAI/Groq hesapları önce denenir.
              Hiçbiri yoksa yine üretim yapılır — API anahtarı, ücret veya sınır gerekmez.
            </p>
            <div className="field">
              <label>Durum</label>
              <select
                value={settings.metaAgentEnabled === false ? "off" : "on"}
                onChange={(event) => update({ metaAgentEnabled: event.target.value === "on" })}
              >
                <option value="on">Açık — görüntü + konuşma ile AI metadata</option>
                <option value="off">Kapalı — klasik başlık üretimi</option>
              </select>
            </div>
            <div className="field">
              <label>Ajan motoru</label>
              <select
                value={settings.metaAgentProvider || "ollama"}
                onChange={(event) => update({ metaAgentProvider: event.target.value })}
              >
                <option value="ollama">Ollama varsa kullan, yoksa gömülü ajan (önerilen)</option>
                <option value="embedded">Sadece gömülü ajan — hiçbir kurulum gerekmez</option>
              </select>
            </div>
            <div className="two-col">
              <div className="field">
                <label>Ollama adresi</label>
                <input
                  type="text"
                  value={settings.metaAgentUrl || "http://127.0.0.1:11434"}
                  placeholder="http://127.0.0.1:11434"
                  onChange={(event) => update({ metaAgentUrl: event.target.value })}
                />
              </div>
              <div className="field">
                <label>Klip başına kare sayısı</label>
                <select
                  value={Number(settings.metaAgentFrames) || 2}
                  onChange={(event) => update({ metaAgentFrames: Number(event.target.value) })}
                >
                  <option value={1}>1 kare (en hızlı)</option>
                  <option value={2}>2 kare (önerilen)</option>
                  <option value={3}>3 kare (en detaylı)</option>
                </select>
              </div>
            </div>
            <div className="two-col">
              <div className="field">
                <label>Metin modeli <small>(boşsa otomatik)</small></label>
                <input
                  type="text"
                  value={settings.metaAgentModel || ""}
                  placeholder="örn. qwen2.5:7b"
                  onChange={(event) => update({ metaAgentModel: event.target.value })}
                />
              </div>
              <div className="field">
                <label>Görüntü modeli <small>(boşsa otomatik)</small></label>
                <input
                  type="text"
                  value={settings.metaAgentVisionModel || ""}
                  placeholder="örn. qwen2.5vl:3b"
                  onChange={(event) => update({ metaAgentVisionModel: event.target.value })}
                />
              </div>
            </div>
            <p className="field-note">
              Modeller boş bırakılırsa Ollama'da kurulu uygun model otomatik bulunur (görüntü için qwen2.5vl/llava,
              metin için qwen/llama). Varsayılan adres <code>http://127.0.0.1:11434</code>.
            </p>
          </section>
        </div>
      ) : null}

      {tab === "models" ? (
        <div className="settings-pane">
          <section className="card">
            <div className="panel-head">
              <h3><Icon name="cpu" size={16} /> Konuşma modeli</h3>
              <span className="tiny-badge">Yerel · ücretsiz</span>
            </div>
            <p className="panel-copy">
              Modeller kalıcı olarak uygulama veri klasöründe (veya mevcut Hugging Face önbelleğinde) saklanır; yeniden açılışta silinmez.
              Daha büyük model daha doğru Türkçe verir, karşılığında daha fazla RAM ve süre ister.
              {env?.modelsDir ? <span className="field-note" style={{ display: "block", marginTop: 4 }} title={env.modelsDir}>Kurulum klasörü: {env.modelsDir}</span> : null}
            </p>
            <div className="model-grid">
              {MODELS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={`model-card ${settings.model === item.value ? "active" : ""}`}
                  onClick={() => update({ model: item.value })}
                >
                  <span className="model-top">
                    <b>{item.name}</b>
                    {settings.model === item.value ? <span className="model-check"><Icon name="check" size={12} /></span> : null}
                  </span>
                  <span className="model-tag">{item.tag}</span>
                  <span className="model-specs">
                    <span>{item.size} indirme</span>
                    <span>~{item.ram} RAM</span>
                  </span>
                  <span className="model-note">{item.note}</span>
                </button>
              ))}
            </div>
            <div className="engine-status wide">
              <span className={`dot ${env?.models?.[settings.model] ? "ok" : "bad"}`} /> Seçili model: <b>{model.name}</b>
              <span>({env?.models?.[settings.model] ? "bu cihazda hazır" : "yerel dosya bulunamadı"})</span>
              <span className="sep" />
              <span className="dot ok" /> Cihaz: <b>Otomatik (CUDA varsa, yoksa CPU)</b>
              <span className="sep" />
              <span className="dot ok" /> Dil: <b>{settings.language === "auto" ? "Otomatik" : settings.language.toUpperCase()}</b>
            </div>
            {env?.models?.[settings.model] === false || modelTool?.error || modelTool?.message ? (
              <div className="progress-actions" style={{ marginTop: 12 }}>
                {env?.models?.[settings.model] === false ? (
                  <button
                    type="button"
                    className="btn subtle"
                    disabled={Boolean(modelTool?.busy)}
                    onClick={() => onInstallModel ? onInstallModel(settings.model) : window.kesit?.modelInstall?.(settings.model)}
                  >
                    <Icon name="download" size={14} /> {modelTool?.busy ? `İndiriliyor${modelTool.pct ? ` %${modelTool.pct}` : "…"}` : `${model.name} modelini indir`}
                  </button>
                ) : null}
                {modelTool?.message && !modelTool?.error ? <span className="field-note">{modelTool.message}</span> : null}
                {modelTool?.error ? <span className="field-note" style={{ color: "#ffb0b0" }}>{modelTool.error}</span> : null}
              </div>
            ) : null}
            <p className="field-note" style={{ marginTop: 10 }}>
              Seçtiğin model yerel olarak yoksa uygulama önce yerel önbelleği arar; o da yoksa indirme yerine bilgisayardaki yedek modelle devam eder ve bunu günlüğe yazar.
            </p>
          </section>
        </div>
      ) : null}

      {tab === "advanced" ? (
        <div className="settings-pane">
          <section className="card">
            <div className="panel-head">
              <h3><Icon name="settings" size={16} /> Çıktı ve performans</h3>
            </div>
            <div className="two-col">
              <div className="field">
                <label>Varsayılan çözünürlük</label>
                <select value={settings.resolution} onChange={(event) => update({ resolution: event.target.value })}>
                  <option value="720p">720p — hızlı</option>
                  <option value="1080p">1080p — önerilen</option>
                  <option value="1440p">1440p — yüksek</option>
                  <option value="2160p">2160p — 4K, yavaş</option>
                </select>
              </div>
              <div className="field">
                <label>Varsayılan şekil</label>
                <select value={settings.aspect} onChange={(event) => update({ aspect: event.target.value })}>
                  <option value="9:16">9:16 — Reels / Shorts</option>
                  <option value="4:5">4:5 — Feed</option>
                  <option value="3:4">3:4 — Dikey</option>
                  <option value="16:9">16:9 — Yatay</option>
                </select>
              </div>
              <div className="field">
                <label>Varsayılan klip uzunluğu</label>
                <select value={settings.clipLength} onChange={(event) => update({ clipLength: Number(event.target.value) })}>
                  <option value={0}>Otomatik</option>
                  <option value={30}>30 saniye</option>
                  <option value={60}>60 saniye</option>
                  <option value={90}>90 saniye</option>
                </select>
              </div>
              <div className="field">
                <label>Varsayılan klip sayısı</label>
                <select value={settings.clipCount} onChange={(event) => update({ clipCount: Number(event.target.value) })}>
                  <option value={0}>Otomatik</option>
                  <option value={3}>3 klip</option>
                  <option value={5}>5 klip</option>
                  <option value={10}>10 klip</option>
                </select>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="spark" size={16} /> Klip kalitesi</h3>
              <span className="tiny-badge">Profesyonel</span>
            </div>
            <p className="panel-copy">
              Klipler sosyal medya standardında üretilir: ses -14 LUFS'a eşitlenir, kamera hafifçe
              hareket eder ve açılışta klip başlığı görünür.
            </p>
            <div className="two-col">
              <div className="field">
                <label>Ses eşitleme (-14 LUFS)</label>
                <select
                  value={settings.masterAudio === false ? "off" : "on"}
                  onChange={(event) => update({ masterAudio: event.target.value === "on" })}
                >
                  <option value="on">Açık — platform standardı</option>
                  <option value="off">Kapalı — kaynağı olduğu gibi bırak</option>
                </select>
              </div>
              <div className="field">
                <label>Gürültü azaltma</label>
                <select
                  value={settings.denoise ? "on" : "off"}
                  onChange={(event) => update({ denoise: event.target.value === "on" })}
                >
                  <option value="off">Kapalı — önerilen</option>
                  <option value="on">Açık — arka plan gürültüsünü azalt</option>
                </select>
              </div>
              <div className="field">
                <label>Kamera hareketi</label>
                <select value={settings.motion || "subtle"} onChange={(event) => update({ motion: event.target.value })}>
                  <option value="none">Kapalı — sabit kadraj</option>
                  <option value="subtle">Hafif — önerilen</option>
                  <option value="strong">Belirgin — daha dinamik</option>
                </select>
              </div>
              <div className="field">
                <label>Açılış başlığı</label>
                <select
                  value={settings.hookTitle === false ? "off" : "on"}
                  onChange={(event) => update({ hookTitle: event.target.value === "on" })}
                >
                  <option value="on">Açık — ilk 3 saniyede başlık</option>
                  <option value="off">Kapalı — sadece altyazı</option>
                </select>
              </div>
              <div className="field">
                <label>Video kodlayıcı</label>
                <select
                  value={settings.encoder === "cpu" ? "cpu" : "auto"}
                  onChange={(event) => update({ encoder: event.target.value })}
                >
                  {ENCODERS.map((item) => (
                    <option key={item.value} value={item.value}>{item.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Transkript önbelleği</label>
                <select
                  value={settings.cacheTranscript === false ? "off" : "on"}
                  onChange={(event) => update({ cacheTranscript: event.target.value === "on" })}
                >
                  <option value="on">Açık — aynı videoda hızlı tekrar</option>
                  <option value="off">Kapalı — her seferinde yeniden yaz</option>
                </select>
              </div>
              <div className="field">
                <label>Sahne kesintisi algılama</label>
                <select
                  value={settings.sceneDetect === false ? "off" : "on"}
                  onChange={(event) => update({ sceneDetect: event.target.value === "on" })}
                >
                  <option value="on">Açık — kesintilerde klip sınırını kaydır</option>
                  <option value="off">Kapalı — ham sınırları kullan</option>
                </select>
              </div>
              <div className="field">
                <label>Sahne algılama hassasiyeti</label>
                <select
                  value={String(Number(settings.sceneThreshold) || 0.15)}
                  onChange={(event) => update({ sceneThreshold: Number(event.target.value) })}
                >
                  <option value="0.1">Yüksek — çok kesinti bulur</option>
                  <option value="0.15">Dengeli — önerilen</option>
                  <option value="0.25">Düşük — yalnızca belirgin kesintiler</option>
                </select>
              </div>
              <div className="field">
                <label>Sessizlik kırpma</label>
                <select
                  value={settings.silenceTrim === false ? "off" : "on"}
                  onChange={(event) => update({ silenceTrim: event.target.value === "on" })}
                >
                  <option value="on">Açık — baş/son boşlukları at</option>
                  <option value="off">Kapalı — sesi olduğu gibi bırak</option>
                </select>
              </div>
              <div className="field">
                <label>Akıllı kapak seçimi</label>
                <select
                  value={settings.smartThumb === false ? "off" : "on"}
                  onChange={(event) => update({ smartThumb: event.target.value === "on" })}
                >
                  <option value="on">Açık — en net kareden kapak</option>
                  <option value="off">Kapalı — ilk kare</option>
                </select>
              </div>
              <div className="field">
                <label>Sohbet sinyali (Twitch canlı)</label>
                <select
                  value={settings.chatSignal === false ? "off" : "on"}
                  onChange={(event) => update({ chatSignal: event.target.value === "on" })}
                >
                  <option value="on">Açık — sohbet hareketini puanla</option>
                  <option value="off">Kapalı — sohbeti yok say</option>
                </select>
              </div>
            </div>
            <p className="field-note">
              Donanım kodlayıcı bulunamazsa otomatik olarak CPU'ya döner. Önbellek aynı video,
              model ve dil için ses çıkarma ve yazıya çevirme adımlarını atlar. Sahne ve sessizlik
              analizi klip başını/sonunu daha temiz sınırlara taşır; kapak için en net kare seçilir.
            </p>
            <p className="field-note">
              Ayrıca her klip için <b>.srt</b> altyazı dosyası kaydedilir; Sonuçlar sayfasından
              tek tıkla açabilirsin.
            </p>
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="shield" size={16} /> Reddetme Kalkanı 2.0, kesim ve bildirimler</h3>
            </div>
            <div className="two-col">
              <div className="field">
                <label>Güvenli alan (9:16 arayüz payı)</label>
                <select value={settings.safeZone === false ? "off" : "on"} onChange={(event) => update({ safeZone: event.target.value === "on" })}>
                  <option value="on">Açık — güvenli alan kuralları uygulanır</option>
                  <option value="off">Kapalı — serbest kadraj</option>
                </select>
              </div>
              <div className="field">
                <label>Altyazıyı yukarı kaydır</label>
                <select value={settings.safeZoneShiftCaptions === false ? "off" : "on"} onChange={(event) => update({ safeZoneShiftCaptions: event.target.value === "on" })}>
                  <option value="on">Açık — alt çubukların üstünde</option>
                  <option value="off">Kapalı — mevcut altyazı konumu</option>
                </select>
              </div>
              <div className="field">
                <label>Kurallara uygun düzelt: CTA bindir</label>
                <select value={settings.shieldOverlayCta === false ? "off" : "on"} onChange={(event) => update({ shieldOverlayCta: event.target.value === "on" })}>
                  <option value="on">Açık — CTA videoya yazılır</option>
                  <option value="off">Kapalı — sadece metne CTA</option>
                </select>
              </div>
              <div className="field">
                <label>Varsayılan CTA metni</label>
                <input value={settings.overlayCta || ""} placeholder="Örn. Devamı profilde · Takip et" onChange={(event) => update({ overlayCta: event.target.value })} />
              </div>
              <div className="field">
                <label>Dolgu kesicide min. sessizlik (sn)</label>
                <input
                  type="number"
                  min="0.3"
                  max="5"
                  step="0.1"
                  value={settings.cleanupMinSilence ?? 0.8}
                  onChange={(event) => update({ cleanupMinSilence: Math.max(0.3, Math.min(5, Number(event.target.value) || 0.8)) })}
                />
              </div>
              <div className="field">
                <label>Kampanya değişiklik bildirimi</label>
                <select value={settings.notifyOnCampaignChange === false ? "off" : "on"} onChange={(event) => update({ notifyOnCampaignChange: event.target.value === "on" })}>
                  <option value="on">Açık — Windows bildirimi + uygulama uyarısı</option>
                  <option value="off">Kapalı — yalnız değişim merkezinde listele</option>
                </select>
              </div>
            </div>
            <p className="field-note">
              <b>Kampanya değişiklik bildirimleri</b> yalnızca kampanya kontrolünü sen çalıştırdığında tetiklenir; kampanyalar için arka plan zamanlayıcısı yoktur.
              <b> Canlı kanal izleme</b> ise aşağıdaki “Otomatik kanal izleme” açıkken ve izleme listesinde kanal varken uygulama açık olduğu sürece arka planda çalışır.
            </p>
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="link" size={16} /> Canlı yayın erişimi</h3>
            </div>
            <div className="field">
              <label>Tarayıcı çerezleri</label>
              <select
                value={settings.cookiesFromBrowser || "none"}
                onChange={(event) => update({ cookiesFromBrowser: event.target.value })}
              >
                {COOKIE_BROWSERS.map((item) => (
                  <option key={item.value} value={item.value}>{item.name}</option>
                ))}
              </select>
              <p className="field-note">
                TikTok, Instagram ve Facebook gibi giriş isteyen canlı yayınlar için tarayıcındaki oturumu kullanır.
                Kapalıysa yalnızca herkese açık yayınlar çalışır. Çerezler yalnızca bu bilgisayarda kalır.
              </p>
            </div>
            <div className="field">
              <label>cookies.txt dosyası (isteğe bağlı — 403 / oturum hataları için)</label>
              <div className="progress-actions">
                <button type="button" className="btn subtle" onClick={pickCookiesFile}>
                  <Icon name="folder" size={14} /> {settings.cookiesFile ? "Başka dosya seç" : "cookies.txt seç"}
                </button>
                {settings.cookiesFile ? (
                  <button type="button" className="btn ghost" onClick={clearCookiesFile}>Temizle</button>
                ) : null}
              </div>
              {settings.cookiesFile ? (
                <p className="field-note" title={settings.cookiesFile}>Seçili dosya: {settings.cookiesFile} (tarayıcı çerezlerinin önüne geçer)</p>
              ) : null}
            </div>
            <div className="two-col">
              <div className="field">
                <label>Proxy (isteğe bağlı)</label>
                <input
                  type="text"
                  placeholder="http://127.0.0.1:7890 veya socks5://…"
                  value={proxyDraft !== null ? proxyDraft : (settings.proxy || "")}
                  onChange={(event) => setProxyDraft(event.target.value)}
                  onBlur={() => { if (proxyDraft !== null) commitAuthDraft("proxy", proxyDraft, setProxyDraft); }}
                />
              </div>
              <div className="field">
                <label>Referer başlığı (isteğe bağlı)</label>
                <input
                  type="text"
                  placeholder="https://ornek-site.com/"
                  value={refererDraft !== null ? refererDraft : (settings.referer || "")}
                  onChange={(event) => setRefererDraft(event.target.value)}
                  onBlur={() => { if (refererDraft !== null) commitAuthDraft("referer", refererDraft, setRefererDraft); }}
                />
              </div>
            </div>
            {authMsg ? <p className="field-note" style={{ color: "#ffb0b0" }}>{authMsg}</p> : null}
            <p className="field-note">
              Çerez dosyası, proxy ve Referer; Ana sayfa video indirme, kanal ön kontrolü, canlı kayıt, izleme kontrolleri ve Tam Video İndir için birlikte kullanılır.
            </p>
            <div className="two-col">
              <div className="field">
                <label>Otomatik kanal izleme</label>
                <select
                  value={settings.watchEnabled === false ? "off" : "on"}
                  onChange={(event) => update({ watchEnabled: event.target.value === "on" })}
                >
                  <option value="on">Açık — yayın başlayınca klipleri al</option>
                  <option value="off">Kapalı — yalnızca elle kontrol</option>
                </select>
              </div>
              <div className="field">
                <label>Yeni eklenen kanallar için kontrol sıklığı</label>
                <select
                  value={Number(settings.watchInterval) || 300}
                  onChange={(event) => update({ watchInterval: Number(event.target.value) })}
                >
                  <option value={60}>1 dakika</option>
                  <option value={180}>3 dakika</option>
                  <option value={300}>5 dakika</option>
                  <option value={600}>10 dakika</option>
                  <option value={900}>15 dakika</option>
                </select>
              </div>
            </div>
            <p className="field-note">
              İzleme listesini <b>Canlı izleme</b> sayfasından yönetirsin. <b>Otomatik kanal izleme</b> açıkken ve listede kanal varken
              uygulama açık olduğu sürece kanallar kendi kontrol sıklığıyla (varsayılan 5 dk) arka planda denetlenir.
              Otomatik kanal izleme kapalıysa arka plan taraması yapılmaz; liste boşken hiçbir kanal sorgusu gönderilmez.
            </p>
          </section>

          <section className="card">
            <div className="panel-head">
              <h3><Icon name="info" size={16} /> Veri konumları</h3>
            </div>
            <div className="kv-list">
              <div><span>Uygulama verisi</span><b title={info?.dataDir}>{shortName(info?.dataDir || "—", 58)}</b></div>
              <div><span>Varsayılan çıktı</span><b title={info?.videosDir}>{shortName(`${info?.videosDir || ""}\\Kesit`, 58)}</b></div>
              <div><span>Platform</span><b>{info?.platform === "win32" ? "Windows" : info?.platform} · {info?.version}</b></div>
            </div>
          </section>

          <section className="card danger-card">
            <div className="panel-head">
              <h3><Icon name="alert" size={16} /> Ayarları sıfırla</h3>
            </div>
            <p className="panel-copy">Tüm tercihler fabrika değerlerine döner. Projeler ve klipler silinmez.</p>
            <button type="button" className="btn subtle" onClick={onReset}>
              <Icon name="refresh" size={14} /> Varsayılanlara dön
            </button>
          </section>
        </div>
      ) : null}

      {tab === "data" ? (
        <div className="settings-pane">
          <DataPanel info={info} onRestore={onRestore} />
        </div>
      ) : null}

      {tab === "pro" ? (
        <div className="settings-pane">
          <section className="card pro-card">
            <span className="pro-badge"><Icon name="spark" size={14} /> Pro yok · hepsi açık</span>
            <h2>Kesit'te her şey ücretsiz.</h2>
            <p>
              Klip sayısı, video süresi, altyazı stili, çözünürlük ve filigran sınırı yok.
              Hiçbir özellik kilitli değil, hiçbir şey satın alman gerekmiyor.
            </p>
            <ul className="pro-list">
              <li><Icon name="check" size={14} /> Sınırsız video ve sınırsız klip</li>
              <li><Icon name="check" size={14} /> 20 altyazı stili ve 9 konum</li>
              <li><Icon name="check" size={14} /> Yüz takibi, renk tonu, film greni</li>
              <li><Icon name="check" size={14} /> Bağlantıdan video indirme</li>
              <li><Icon name="check" size={14} /> Filigran yok, hesap yok, bulut yok</li>
            </ul>
            <div className="pro-support">
              <b>Destek ve iletişim</b>
              <p>Soru, öneri veya geri bildirim için bana yaz: <strong>Telegram / Instagram: {SUPPORT_HANDLE}</strong></p>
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
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
