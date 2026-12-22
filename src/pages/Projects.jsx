import React, { useState } from "react";
import Icon from "../lib/icons.jsx";
import { baseName, fmtDate, fmtDuration, shortName } from "../lib/format.js";

export default function Projects({ library, onOpen, onDelete, onNew, onRefresh, onToggleFavorite, loading }) {
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(null);
  const [onlyFav, setOnlyFav] = useState(false);

  const favCount = library.filter((item) => item.favorite).length;
  const items = library.filter((item) => {
    if (onlyFav && !item.favorite) return false;
    if (!query.trim()) return true;
    const text = `${item.title} ${item.dir}`.toLowerCase();
    return text.includes(query.trim().toLowerCase());
  });

  return (
    <div className="projects-page">
      <header className="page-head simple">
        <div className="page-head-titles">
          <span className="eyebrow"><Icon name="folder" size={14} /> Kitaplığın</span>
          <h1>Projeler</h1>
          <p>{library.length ? `${library.length} proje · klipler diskte duruyor` : "Henüz proje yok. İlk videonu kliplediğinde burada görünecek."}</p>
        </div>
        <div className="page-head-actions">
          <div className="fav-filter">
            <button type="button" className={`btn tiny ${onlyFav ? "ghost" : "primary"}`} onClick={() => setOnlyFav(false)}>Tümü</button>
            <button type="button" className={`btn tiny ${onlyFav ? "primary" : "ghost"}`} onClick={() => setOnlyFav(true)}>★ Favoriler{favCount ? ` (${favCount})` : ""}</button>
          </div>
          <div className="search-field">
            <Icon name="search" size={15} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Proje ara" />
          </div>
          <button type="button" className="btn ghost round" onClick={onRefresh} title="Yenile" aria-label="Yenile">
            <Icon name="refresh" size={16} />
          </button>
          <button type="button" className="btn primary" onClick={onNew}>
            <Icon name="plus" size={16} /> Yeni proje
          </button>
        </div>
      </header>

      {items.length === 0 ? (
        <div className="empty card">
          <span className="empty-icon"><Icon name="film" size={30} /></span>
          <h2>{loading ? "Projeler yükleniyor…" : query || onlyFav ? "Eşleşen proje yok" : "İlk kesitini oluştur"}</h2>
          <p>
            {onlyFav
              ? "Favori proje yok. Bir projenin yıldızına bas, burada sabitlensin."
              : query
                ? "Aramayı temizle veya başka bir kelime dene."
                : "Bir video bağlantısı yapıştır ya da dosya seç. Klipler hazır olduğunda proje burada saklanır."}
          </p>
          {!query ? (
            <button type="button" className="btn primary" onClick={onNew}>
              <Icon name="plus" size={16} /> Video ekle
            </button>
          ) : null}
        </div>
      ) : (
        <div className="project-grid">
          {items.map((item) => (
            <article className="project-card card" key={item.dir}>
              <button type="button" className="project-thumb" onClick={() => onOpen(item.dir)} aria-label="Klipleri aç">
                {item.thumb ? (
                  <img src={window.kesit?.mediaUrl(item.thumb)} alt="" loading="lazy" />
                ) : (
                  <span className="project-thumb-empty"><Icon name="film" size={26} /></span>
                )}
                <span className="project-status"><i /> Hazır</span>
                <span className="project-count">{item.clipCount} klip</span>
              </button>

              <div className="project-body">
                <div className="project-title-row">
                  <h3 title={item.title}>{shortName(item.title || baseName(item.dir), 46)}</h3>
                  <button
                    type="button"
                    className={`fav-btn ${item.favorite ? "on" : ""}`}
                    title={item.favorite ? "Favoriden çıkar" : "Favoriye ekle"}
                    aria-label={item.favorite ? "Favoriden çıkar" : "Favoriye ekle"}
                    onClick={() => onToggleFavorite?.(item)}
                  >
                    {item.favorite ? "★" : "☆"}
                  </button>
                </div>
                <p className="project-path" title={item.dir}>{shortName(baseName(item.dir), 48)}</p>
                <div className="project-meta">
                  <span><Icon name="clock" size={12} /> {fmtDate(item.date)}</span>
                  {item.duration ? <span>{fmtDuration(item.duration)} kaynak</span> : null}
                  {item.sourceUrl ? <span><Icon name="link" size={12} /> Bağlantı</span> : null}
                </div>

                <div className="project-actions">
                  <button type="button" className="btn tiny" onClick={() => onOpen(item.dir)}>
                    <Icon name="scissors" size={13} /> Klipleri aç
                  </button>
                  <button
                    type="button"
                    className="btn tiny ghost danger-text"
                    onClick={() => setConfirming(item)}
                  >
                    <Icon name="trash" size={13} /> Sil
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {confirming ? (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirming(null); }}>
          <div className="modal confirm-modal">
            <span className="confirm-icon"><Icon name="alert" size={22} /></span>
            <h2>Proje silinsin mi?</h2>
            <p>
              <b>{shortName(confirming.title || baseName(confirming.dir), 50)}</b> ve içindeki{" "}
              {confirming.clipCount} klip diskten silinecek. Bu işlem geri alınamaz.
            </p>
            <div className="confirm-actions">
              <button type="button" className="btn ghost" onClick={() => setConfirming(null)}>Vazgeç</button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  const target = confirming;
                  setConfirming(null);
                  onDelete(target);
                }}
              >
                <Icon name="trash" size={15} /> Sil
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
