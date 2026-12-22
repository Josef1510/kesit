export function fmtDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "short" });
}

export function fmtSize(bytes) {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function isUrl(value) {
  const text = String(value || "").trim();
  if (!/^https?:\/\//i.test(text) || /\s/.test(text)) return false;
  try {
    const parsed = new URL(text);
    return Boolean(parsed.hostname) && (parsed.hostname.includes(".") || parsed.hostname === "localhost");
  } catch {
    return false;
  }
}

export function baseName(value) {
  const text = String(value || "").replace(/[\\/]+$/, "");
  return text.split(/[\\/]/).pop() || text;
}

export function shortName(value, max = 48) {
  const text = String(value || "");
  if (text.length <= max) return text;
  const ext = text.match(/\.[a-z0-9]+$/i);
  if (ext && text.length > max) {
    const keep = max - ext[0].length - 1;
    return `${text.slice(0, Math.max(4, keep))}…${ext[0]}`;
  }
  return `${text.slice(0, max - 1)}…`;
}
