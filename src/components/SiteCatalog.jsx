import React, { useMemo, useState } from "react";
import Icon from "../lib/icons.jsx";
import SiteLogo from "./SiteLogo.jsx";
import { ALL_SITES, SITE_CATEGORIES, SITE_COUNT } from "../lib/sites.js";

const PAGE = 240;

export default function SiteCatalog({ onPick, onClose }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Tümü");
  const [limit, setLimit] = useState(PAGE);

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    return ALL_SITES.filter((site) => {
      if (category !== "Tümü" && site.category !== category) return false;
      if (!needle) return true;
      return `${site.name} ${site.domain}`.toLocaleLowerCase("tr-TR").includes(needle);
    });
  }, [query, category]);

  const visible = filtered.slice(0, limit);
  const isLive = (site) => /yayın|video/i.test(site.category || "");

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal wide site-catalog-modal" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <div className="site-catalog-head">
          <div>
            <span className="eyebrow"><Icon name="grid" size={13} /> Site kataloğu</span>
            <h2>Canlı & video — {SITE_COUNT}+ site</h2>
            <p>
              Bir siteye tıklayın; bağlantı alanına hazır adresi koyar. Logolar yerel olarak üretilir,
              internet bağlantısı veya harici görsel gerekmez.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat">
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="site-catalog-tools">
          <label className="site-search">
            <Icon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }}
              placeholder="Site veya alan adı ara — örn. youtube, twitch, kick"
              spellCheck={false}
            />
          </label>
          <span className="site-catalog-count">{filtered.length} sonuç</span>
        </div>

        <div className="site-cat-chips">
          {["Tümü", ...SITE_CATEGORIES].map((item) => (
            <button
              key={item}
              type="button"
              className={`site-cat-chip ${category === item ? "active" : ""}`}
              onClick={() => { setCategory(item); setLimit(PAGE); }}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="site-catalog-grid">
          {visible.map((site) => (
            <button
              key={site.id}
              type="button"
              className="site-catalog-item"
              title={`${site.name} — ${site.domain}`}
              onClick={() => onPick(site)}
            >
              <SiteLogo site={site} size={34} />
              <span className="site-catalog-copy">
                <b>{site.name}</b>
                <small>{site.domain}</small>
              </span>
              {isLive(site) ? <span className="site-live-tag">canlı</span> : null}
            </button>
          ))}
          {!visible.length ? <p className="site-empty">Bu aramayla eşleşen site yok.</p> : null}
        </div>

        <div className="site-catalog-foot">
          <span>{visible.length} / {filtered.length} gösteriliyor · toplam {SITE_COUNT}+ site</span>
          <div className="site-catalog-actions">
            {visible.length < filtered.length ? (
              <button type="button" className="btn subtle" onClick={() => setLimit((value) => value + PAGE)}>
                Daha fazla göster
              </button>
            ) : null}
            <button type="button" className="btn" onClick={onClose}>Kapat</button>
          </div>
        </div>
      </div>
    </div>
  );
}
