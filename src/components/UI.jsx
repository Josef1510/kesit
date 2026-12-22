import React, { useEffect } from "react";
import Icon from "../lib/icons.jsx";

export function Toggle({ checked, onChange, label, hint, compact = false }) {
  return (
    <label className={`toggle-row ${compact ? "compact" : ""}`}>
      <span className="toggle-copy">
        <span className="toggle-label">{label}</span>
        {hint ? <span className="toggle-hint">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        className={`switch ${checked ? "on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span className="knob" />
      </button>
    </label>
  );
}

export function Chips({ options, value, onChange, className = "" }) {
  return (
    <div className={`chips ${className}`}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          className={`chip ${value === option.value ? "active" : ""}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min = 0, max = 100, step = 1, suffix = "", onChange }) {
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span>{label}</span>
        <b>{Math.round(value)}{suffix}</b>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": `${percent}%` }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function Modal({ open, onClose, children, wide = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div className={`modal ${wide ? "wide" : ""}`}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Kapat">
          <Icon name="x" size={18} />
        </button>
        {children}
      </div>
    </div>
  );
}

export function CaptionSample({ text, styleClass, size = 1, opacity = 1, karaoke = false, color = "", highlight = "", font = "" }) {
  const words = String(text || "").split(" ");
  return (
    <span
      className={`caption-sample ${styleClass}`}
      style={{
        fontSize: `${size}em`,
        opacity,
        color: color || undefined,
        fontFamily: font || undefined,
      }}
    >
      {karaoke
        ? words.map((word, index) => (
            <span
              key={index}
              className={index === 1 ? "kara-word" : ""}
              style={index === 1 && highlight ? { color: highlight } : undefined}
            >
              {word}
              {index < words.length - 1 ? " " : ""}
            </span>
          ))
        : text}
    </span>
  );
}

export function Phone({
  src,
  poster,
  aspect = "9:16",
  captionStyle = "punch",
  captionText = "BÜYÜK HABER",
  captionPosition = "bottom-center",
  captionSize = 1,
  captionOpacity = 1,
  captionColor = "",
  captionHighlight = "",
  captionFont = "",
  playing = false,
  label,
  children,
  className = "",
}) {
  const [vertical, horizontal] = String(aspect).split(":");
  const align = captionPosition.split("-");
  const styleId = captionStyle;

  return (
    <div className={`phone ${className}`} style={{ "--phone-ratio": `${vertical} / ${horizontal}` }}>
      <div className="phone-notch" />
      <div className="phone-screen">
        {src ? (
          <video src={src} poster={poster || undefined} muted loop autoPlay playsInline />
        ) : poster ? (
          <img src={poster} alt="" />
        ) : (
          <div className="phone-placeholder">
            <Icon name="film" size={30} />
            <span>Video önizlemesi</span>
          </div>
        )}

        <div className={`caption-layer align-${align[0] || "bottom"} justify-${align[1] || "center"}`}>
          {captionText ? (
            <CaptionSample
              text={captionText}
              styleClass={`cap-${styleId}`}
              size={captionSize}
              opacity={captionOpacity}
              karaoke={styleId === "karaoke" || styleId === "karaoke-pro"}
              color={captionColor}
              highlight={captionHighlight}
              font={captionFont}
            />
          ) : null}
        </div>

        {label ? <div className="phone-label">{label}</div> : null}
        {playing ? <div className="phone-live">● ÖNİZLEME</div> : null}
        {children}
      </div>
    </div>
  );
}
