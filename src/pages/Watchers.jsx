import React, { useState } from "react";
import Icon from "../lib/icons.jsx";
import { shortName } from "../lib/format.js";
import { LIVE_LENGTHS } from "../lib/constants.js";

const INTERVALS = [
  { value: 60, label: "1 dk" },
  { value: 180, label: "3 dk" },
  { value: 300, label: "5 dk" },
  { value: 600, label: "10 dk" },
  { value: 900, label: "15 dk" },
];

function timeAgo(value) {
  if (!value) return "henüz yok";
  const diff = Math.max(0, Date.now() - Date.parse(value));
  if (!Number.isFinite(diff)) return "henüz yok";
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "az önce";
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} sa önce`;
  return `${Math.floor(hours / 24)} gün önce`;
}

function statusInfo(item) {
  if (item.enabled === false) return { label: "Duraklatıldı", cls: "paused" };
  if (item.status === "checking") return { label: "Kontrol ediliyor", cls: "checking" };
  if (item.live) return { label: "Yayında", cls: "live" };
  if (item.status === "error") return { label: "Hata", cls: "error" };
  return { label: "Çevrimdışı", cls: "offline" };
}

export default function Watchers({
  watchers = [],
  loading,
  settings,
  update,
  onAdd,
  onRemove,
  onUpdate,
  onCheck,
  onGrab,
  onProjects,
  runBusy,
}) {
  const [url, setUrl] = useState("");
  const [intervalSec, setIntervalSec] = useState(Number(settings.watchInterval) || 300);
  const [seconds, setSeconds] = useState(Number(settings.liveSeconds) || 180);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (!/^https?:\/\//i.test(url.trim())) {
      setError("Geçerli bir kanal bağlantısı gir (http veya https ile).");
      return;
    }
    setBusy(true);
    try {
      const response = await onAdd({ url: url.trim(), intervalSec, seconds });
      if (response?.ok) {
        setUrl("");
        update({ watchInterval: intervalSec });
      } else {
        setError(response?.message || "Kanal eklenemedi.");
      }
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn, id) => {
    setError("");
    try {
      const response = await fn(id);
      if (response && response.ok === false) setError(response.message || "İşlem başarısız.");
    } catch (err) {
      setError(String(err.message || err));
    }
  };

  return (
    <div className="watch-page">
      <header className="page-head">
        <div className="page-head-titles">
          <h1>Canlı izleme</h1>
          <p>Kanalları izle; yayın başladığında Kesit otomatik kayıt alıp klipleri hazırlasın.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn ghost" onClick={onProjects}>
            <Icon name="folder" size={15} /> Projeler
          </button>
        </div>
      </header>

      <div className="watch-grid">
        <section className="card watch-add">
          <div className="panel-head">
            <h3><Icon name="plus" size={16} /> Kanal ekle</h3>
            <span className="tiny-badge">Otomatik</span>
          </div>
          <p className="panel-copy">
            Kanal veya yayın bağlantısını ekle. Kesit belirli aralıklarla kontrol eder;
            yayın sürüyorsa seçtiğin kadarlık bölümü kaydedip aynı ajanlarla kliplere böler.
          </p>
          <form onSubmit={submit}>
            <div className="field">
              <label>Kanal / yayın bağlantısı</label>
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://www.youtube.com/@kanal"
                spellCheck={false}
              />
            </div>
            <div className="field">
              <label>Kontrol sıklığı</label>
              <select value={intervalSec} onChange={(event) => setIntervalSec(Number(event.target.value))}>
                {INTERVALS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Yayın kaydı</label>
              <div className="chips">
                {LIVE_LENGTHS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`chip ${seconds === item.value ? "active" : ""}`}
                    onClick={() => setSeconds(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            {error ? <p className="field-error"><Icon name="alert" size={13} /> {error}</p> : null}
            <button type="submit" className="btn primary wide" disabled={busy}>
              <Icon name={busy ? "refresh" : "plus"} size={15} /> {busy ? "Kontrol ediliyor…" : "İzleme listesine ekle"}
            </button>
          </form>
        </section>

        <section className="card watch-list-card">
          <div className="panel-head">
            <h3><Icon name="eye" size={16} /> İzlenen kanallar</h3>
            <span className="tiny-badge">{watchers.length}</span>
          </div>
          <div className="watch-master">
            <label>
              <input
                type="checkbox"
                checked={settings.watchEnabled !== false}
                onChange={(event) => update({ watchEnabled: event.target.checked })}
              />
              Otomatik izlemeyi aç
            </label>
            <span className="helper">
              Uygulama açık olduğu sürece arka planda kontrol sürer.
            </span>
          </div>

          {loading ? <p className="helper">Yükleniyor…</p> : null}
          {!loading && !watchers.length ? (
            <div className="watch-empty">
              <Icon name="eye" size={26} />
              <b>Henüz kanal eklenmedi</b>
              <span>Örnek: bir YouTube kanalının ana sayfa bağlantısını yapıştır.</span>
            </div>
          ) : null}

          <div className="watch-items">
            {watchers.map((item) => {
              const state = statusInfo(item);
              return (
                <article className={`watch-item ${state.cls}`} key={item.id}>
                  <div className="watch-item-top">
                    <span className={`watch-state ${state.cls}`}><i /> {state.label}</span>
                    <span className="watch-platform">{item.platform?.name || "Bağlantı"}</span>
                  </div>
                  <strong title={item.url}>{shortName(item.title || item.url, 52)}</strong>
                  <small title={item.url}>{String(item.url || "").replace(/^https?:\/\//, "").slice(0, 76)}</small>
                  <div className="watch-meta">
                    <span><Icon name="clock" size={12} /> {Math.round((Number(item.intervalSec) || 300) / 60)} dk kontrol</span>
                    <span><Icon name="film" size={12} /> {Math.round((Number(item.seconds) || 180) / 60)} dk kayıt</span>
                    <span>Son kontrol: {timeAgo(item.lastCheck)}</span>
                  </div>
                  {item.error ? <p className="watch-error"><Icon name="alert" size={12} /> {item.error}</p> : null}
                  <div className="watch-actions">
                    <button type="button" className="btn tiny ghost" onClick={() => act(onCheck, item.id)} disabled={runBusy}>
                      <Icon name="refresh" size={12} /> Kontrol et
                    </button>
                    <button type="button" className="btn tiny" onClick={() => act(onGrab, item.id)} disabled={runBusy}>
                      <Icon name="scissors" size={12} /> Şimdi klipleri al
                    </button>
                    <button
                      type="button"
                      className="btn tiny ghost"
                      onClick={() => act((id) => onUpdate(id, { enabled: item.enabled === false }), item.id)}
                    >
                      {item.enabled === false ? "Devam ettir" : "Duraklat"}
                    </button>
                    <button type="button" className="btn tiny ghost danger" onClick={() => act(onRemove, item.id)}>
                      <Icon name="trash" size={12} /> Sil
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
