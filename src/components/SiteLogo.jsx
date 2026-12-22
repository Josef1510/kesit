import React from "react";

/* Kesit için özgün, sade geometrik platform işaretleri.
   Harici logo dosyası, font veya API kullanılmaz; koyu temayla uyumlu tek renk kullanır. */
const GLYPHS = {
  youtube: (
    <>
      <rect x="2.4" y="5.4" width="19.2" height="13.2" rx="4.2" fill="currentColor" />
      <path d="M10.3 9.1 16.2 12l-5.9 2.9z" fill="var(--logo-bg)" />
    </>
  ),
  twitch: (
    <>
      <path d="M4.6 3h15.2v10.1l-4.7 4.7h-3.6l-3.9 3.9v-3.9H4.6z" fill="currentColor" />
      <path d="M10 7h1.8v5H10zM14.8 7h1.8v5h-1.8z" fill="var(--logo-bg)" />
    </>
  ),
  kick: (
    <path d="M6.4 3h3.5v6.6l5.9-6.6h4.4l-7.3 7.8 7.6 10.2h-4.4l-6.2-8.1V21H6.4z" fill="currentColor" />
  ),
  tiktok: (
    <path
      d="M13.2 3h3.1c.5 3 2.1 4.6 5.1 5v3.2c-2.1 0-3.8-.6-5.1-1.7V16a5.1 5.1 0 1 1-5.1-5.1h1v3a2.1 2.1 0 1 0 2.1 2.1z"
      fill="currentColor"
    />
  ),
  instagram: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5.4" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="12" cy="12" r="4.1" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="17.2" cy="6.8" r="1.3" fill="currentColor" />
    </>
  ),
  facebook: (
    <path
      d="M14.2 8.2h3.2V4.3h-3.2c-3.2 0-5.3 2.1-5.3 5.3v2.8H6.2v4h2.7v7.6h4.1v-7.6h3.2l.7-4h-3.9V9.7c0-.8.5-1.5 1.2-1.5z"
      fill="currentColor"
    />
  ),
  x: (
    <path d="M3.6 3h4.5l4.6 6.2L18.5 3H21l-6.9 7.9L21.6 21h-4.5l-4.9-6.6L6.7 21H4.2l7.2-8.2z" fill="currentColor" />
  ),
  trovo: (
    <path d="M5.5 3h13.2l-2.3 5.8h-4l-2.2 5.3h4.2L12 21 5.5 7.5h4.1z" fill="currentColor" />
  ),
};

export default function SiteLogo({ site, size = 26, title, className = "" }) {
  const color = site?.color || "#5aa9ff";
  const glyph = GLYPHS[site?.glyph];
  const label = site?.name || site?.domain || "Site";
  const letter = (site?.name || site?.domain || "?").trim().charAt(0).toLocaleUpperCase("tr-TR");

  return (
    <span
      className={`site-logo ${className}`}
      style={{ "--logo-bg": color, width: size, height: size, fontSize: Math.round(size * 0.5) }}
      title={title || label}
      aria-label={label}
      role="img"
    >
      {glyph ? (
        <svg viewBox="0 0 24 24" width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} aria-hidden="true">
          {glyph}
        </svg>
      ) : (
        <span className="site-logo-letter">{letter}</span>
      )}
    </span>
  );
}
