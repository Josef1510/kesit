import React, { useCallback, useEffect, useMemo, useState } from "react";
import Icon from "../lib/icons.jsx";
import { answerCampaignQuestion, makeVideoPlans } from "../lib/campaign-assistant.js";
import { campaignDestination, campaignRulesFrom } from "../lib/campaign-helpers.js";

const api = window.kesit;

const DEFAULT_FILTERS = {
  search: "",
  sort: "score",
  minRate: "",
  maxMinViews: "",
  minMaxPayout: "",
  minViewsLeft: "",
  minBurnRate: "",
  maxBurnRate: "",
  minDaysLeft: "",
  country: "",
  audienceMaxPct: "",
  noApplication: false,
  activeOnly: false,
  verifiedOnly: false,
  favoritesOnly: false,
  platform: "",
  category: "",
  source: "",
  mode: "",
  freshness: "",
  liveState: "live",
};

const SORTS = [
  { value: "score", label: "Kesit skoru" },
  { value: "source", label: "Kaynak sırası (canlı)" },
  { value: "fresh", label: "Önce yeni eklenenler" },
  { value: "newest", label: "En yeni açılanlar" },
  { value: "rate", label: "En yüksek $/1K" },
  { value: "budget", label: "En çok kalan bütçe" },
  { value: "burn", label: "En hızlı ödeme" },
  { value: "views", label: "En çok kalan görüntülenme" },
];

const COUNTRIES = ["", "US", "UK", "CA", "AU", "Tier 1", "DE", "FR", "TR"];
const PLATFORMS = ["", "tiktok", "youtube", "instagram"];

function money(value) {
  const n = Number(value) || 0;
  if (!n) return "$0";
  if (n >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return `$${n.toFixed(n < 10 ? 2 : 0).replace(/\.00$/, "")}`;
}

function compact(value) {
  const n = Number(value) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`;
  return String(Math.round(n));
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function scoreOf(c) {
  if (Number.isFinite(Number(c.score))) return Number(c.score);
  const rate = clamp(c.ratePer1k / 3, 0, 1) * 22;
  const views = c.viewsLeft ? clamp(Math.log10(Math.max(1, c.viewsLeft)) / 8, 0, 1) * 18 : 0;
  const burn = c.burn24h !== null && c.burn24h !== undefined
    ? clamp(c.burn24h / 150, 0, 1) * 16
    : clamp((c.burnRate || 0) / 300, 0, 1) * 10;
  const comp = clamp(Math.log10(Math.max(1, c.earningsLeftPerCreator || 1)) / 3, 0, 1) * 18;
  const days = c.burnRate > 0 ? clamp((c.daysLeft || 0) / 30, 0, 1) * 12 : 6;
  const bonus = (c.requiresApplication ? 0 : 3) + (c.isVerified ? 3 : 0) + (c.active ? 4 : 0);
  return Math.round(clamp(rate + views + burn + comp + days + bonus, 0, 100));
}

const SOURCE_KINDS = [
  { value: "", label: "Tüm kaynaklar" },
  { value: "ad-link", label: "Reklam / bağlantı" },
  { value: "whop", label: "Whop" },
  { value: "cr-link", label: "Content Rewards linki" },
  { value: "web", label: "Diğer web sayfası" },
  { value: "brief", label: "Brief metni" },
  { value: "discover", label: "Tarama kaydı" },
];

function sourceKindOf(c) {
  if (c.sourceType !== "ad-link") return "discover";
  const provider = c.sourceProvider || "web";
  if (provider === "whop") return "whop";
  if (provider === "contentrewards") return "cr-link";
  if (provider === "metin") return "brief";
  return "web";
}

function applyFilters(list, f, categorySet = null) {
  const q = String(f.search || "").trim().toLocaleLowerCase("tr-TR");
  const out = (list || []).filter((c) => {
    if (q && !`${c.title} ${c.brand} ${c.description} ${c.category}`.toLocaleLowerCase("tr-TR").includes(q)) return false;
    if (f.source && sourceKindOf(c) !== f.source) return false;
    if (f.minRate && c.ratePer1k < num(f.minRate)) return false;
    if (f.maxMinViews && c.minViewsToPayout !== null && c.minViewsToPayout !== undefined && c.minViewsToPayout > num(f.maxMinViews)) return false;
    if (f.minMaxPayout && c.maxPayout !== null && c.maxPayout !== undefined && c.maxPayout < num(f.minMaxPayout)) return false;
    if (f.minViewsLeft && (c.viewsLeft === null || c.viewsLeft === undefined || c.viewsLeft < num(f.minViewsLeft))) return false;
    if (f.minBurnRate && c.burnRate < num(f.minBurnRate)) return false;
    if (f.maxBurnRate && c.burnRate > num(f.maxBurnRate)) return false;
    if (f.minDaysLeft && c.daysLeft < num(f.minDaysLeft)) return false;
    if (f.noApplication && c.requiresApplication) return false;
    if (f.activeOnly && !c.active) return false;
    if (f.verifiedOnly && !c.isVerified) return false;
    if (f.favoritesOnly && !c.favorite) return false;
    if (categorySet ? !(c.category && categorySet.has(c.category)) : (f.category && c.category !== f.category)) return false;
    if (f.platform && !(c.platforms || []).includes(f.platform)) return false;
    if (f.mode && String(c.sourceMode || "clipping") !== f.mode) return false;
    if (f.liveState === "live" && c.liveStatus === "gone") return false;
    if (f.liveState === "gone" && c.liveStatus !== "gone") return false;
    if (f.freshness) {
      const hours = f.freshness === "24h" ? 24 : f.freshness === "7d" ? 168 : 0;
      if (hours && Date.now() - Date.parse(c.firstSeenAt || 0) > hours * 3600000) return false;
    }
    if (f.country && num(f.audienceMaxPct) > 0 && c.audience
      && c.audience.country.toUpperCase() === f.country.toUpperCase()
      && c.audience.percent > num(f.audienceMaxPct)) return false;
    return true;
  });

  const sorters = {
    score: (a, b) => scoreOf(b) - scoreOf(a),
    rate: (a, b) => b.ratePer1k - a.ratePer1k,
    budget: (a, b) => b.budgetLeft - a.budgetLeft,
    burn: (a, b) => (b.burn24h ?? b.burnRate) - (a.burn24h ?? a.burnRate),
    views: (a, b) => (b.viewsLeft || 0) - (a.viewsLeft || 0),
    newest: (a, b) => b.launchedAtMs - a.launchedAtMs,
    fresh: (a, b) => Date.parse(b.firstSeenAt || 0) - Date.parse(a.firstSeenAt || 0) || b.launchedAtMs - a.launchedAtMs,
    source: (a, b) => (a.sourceRank ?? 1e9) - (b.sourceRank ?? 1e9),
  };
  return out.sort(sorters[f.sort] || sorters.score);
}

function timeAgo(value) {
  if (!value) return "henüz taranmadı";
  const diff = Math.max(0, Date.now() - Date.parse(value));
  if (!Number.isFinite(diff)) return "henüz taranmadı";
  const min = Math.floor(diff / 60000);
  if (min < 1) return "az önce";
  if (min < 60) return `${min} dk önce`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} sa önce`;
  return `${Math.floor(hr / 24)} gün önce`;
}

function SafeImg({ src, alt, className = "", fallback = "" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return <span className={`camp-img-fallback ${className}`} aria-label={alt || ""}>{fallback || "K"}</span>;
  }
  return <img className={className} src={src} alt={alt || ""} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

const openLink = (url) => { if (url && /^https?:\/\//i.test(url)) window.open(url, "_blank"); };

function CategoryTreeRows({ nodes, expanded, onToggle, selected, onSelect, query = "" }) {
  const q = query.trim().toLocaleLowerCase("tr-TR");
  const matches = (node) => !q
    || node.label.toLocaleLowerCase("tr-TR").includes(q)
    || (node.children || []).some(matches);
  return nodes.filter(matches).map((node) => {
    const hasKids = (node.children || []).length > 0;
    const open = hasKids && (!!expanded[node.id] || !!q);
    return (
      <div key={node.id} className="camp-tree-branch">
        <div className={`camp-tree-row ${selected === node.label ? "on" : ""}`} style={{ paddingLeft: `${node.depth * 13}px` }}>
          <button
            type="button"
            className={`camp-tree-caret ${hasKids ? "" : "leaf"}`}
            onClick={() => hasKids && onToggle(node.id)}
            aria-label={open ? "Alt kategorileri gizle" : "Alt kategorileri aç"}
          >
            {hasKids ? (open ? "▾" : "▸") : "·"}
          </button>
          <button type="button" className="camp-tree-label" onClick={() => onSelect(selected === node.label ? "" : node.label)}>
            {node.label}
          </button>
          <span className="camp-tree-count">{node.count}</span>
        </div>
        {open ? (
          <CategoryTreeRows
            nodes={node.children}
            expanded={expanded}
            onToggle={onToggle}
            selected={selected}
            onSelect={onSelect}
            query={q}
          />
        ) : null}
      </div>
    );
  });
}

function Stat({ label, value, hint }) {
  return (
    <div className="camp-stat">
      <small>{label}</small>
      <b>{value}</b>
      {hint ? <span>{hint}</span> : null}
    </div>
  );
}

function SubmissionRow({ item, onUpdate, onRemove, onReveal }) {
  const [note, setNote] = useState(item.note || "");
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => setNote(item.note || ""), [item.note]);
  return (
    <div className={`submission-row ${item.status === "teslim-edildi" ? "done" : ""}`}>
      <SafeImg src={item.bannerUrl || item.avatarUrl} alt={item.campaignTitle} className="submission-thumb" fallback="K" />
      <div className="submission-info">
        <strong>{item.campaignTitle}</strong>
        <small>{item.publisherName || "Kampanya sahibi"} · {item.clipCount} klip · {item.okCount}/{item.clipCount} kural uygun</small>
        <small>{new Date(item.createdAt || Date.now()).toLocaleString("tr-TR")}{item.submittedAt ? ` · teslim: ${new Date(item.submittedAt).toLocaleString("tr-TR")}` : ""}</small>
        {item.note ? <p className="submission-note">{item.note}</p> : null}
        {noteOpen ? (
          <div className="submission-note-edit">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Kişisel not (örn: hangi platforma gönderildi)" maxLength={500} />
            <button type="button" className="btn tiny primary" onClick={() => { onUpdate(item, { note: note.trim() }); setNoteOpen(false); }}>Kaydet</button>
            <button type="button" className="btn tiny ghost" onClick={() => { setNote(item.note || ""); setNoteOpen(false); }}>Vazgeç</button>
          </div>
        ) : null}
      </div>
      <div className="submission-actions">
        {item.campaignUrl ? (
          <button type="button" className="btn tiny subtle" onClick={() => openLink(item.campaignUrl)}>
            <Icon name="external" size={12} /> Kampanya
          </button>
        ) : null}
        {item.projectDir ? (
          <button type="button" className="btn tiny ghost" onClick={() => onReveal(item.projectDir)}>
            <Icon name="folder" size={12} /> Klasör
          </button>
        ) : null}
        <button type="button" className="btn tiny ghost" onClick={() => setNoteOpen((v) => !v)}>
          <Icon name="file" size={12} /> Not
        </button>
        <button
          type="button"
          className={`btn tiny ${item.status === "teslim-edildi" ? "subtle" : "primary"}`}
          onClick={() => onUpdate(item, { status: item.status === "teslim-edildi" ? "hazir" : "teslim-edildi" })}
        >
          <Icon name={item.status === "teslim-edildi" ? "undo" : "check"} size={12} />
          {item.status === "teslim-edildi" ? "Geri al" : "Teslim ettim"}
        </button>
        <button type="button" className="icon-btn danger" onClick={() => onRemove(item)} title="Kaydı sil">
          <Icon name="trash" size={13} />
        </button>
      </div>
    </div>
  );
}

function BoardCard({ item, stages, onPatch, onRemove, onOpenCampaign }) {
  const [postUrl, setPostUrl] = useState(item.postUrl || "");
  const [views, setViews] = useState(item.views ? String(item.views) : "");
  const [payout, setPayout] = useState(item.payout ? String(item.payout) : "");
  useEffect(() => { setPostUrl(item.postUrl || ""); }, [item.postUrl]);
  useEffect(() => { setViews(item.views ? String(item.views) : ""); }, [item.views]);
  useEffect(() => { setPayout(item.payout ? String(item.payout) : ""); }, [item.payout]);
  const stageMeta = stages.find((s) => s.id === item.stage) || stages[0] || { label: item.stage, color: "#8b95a5" };
  return (
    <div className="board-card">
      <div className="board-card-head">
        <b title={item.campaignTitle}>{item.campaignTitle}</b>
        <button type="button" className="icon-btn danger" onClick={() => onRemove(item)} title="Kartı sil">
          <Icon name="trash" size={12} />
        </button>
      </div>
      {item.campaignId && onOpenCampaign ? (
        <button type="button" className="board-link-btn" onClick={() => onOpenCampaign(item.campaignId)} title="Keşif listesinde aç">
          Kampanyayı gör
        </button>
      ) : item.campaignUrl ? (
        <button type="button" className="board-link-btn" onClick={() => openLink(item.campaignUrl)}>Kampanya sayfası</button>
      ) : null}
      <label className="board-field">
        <span>Aşama</span>
        <select value={item.stage} onChange={(e) => onPatch(item, { stage: e.target.value })} style={{ borderColor: stageMeta.color || undefined }}>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <label className="board-field">
        <span>Yayın linki</span>
        <input value={postUrl} onChange={(e) => setPostUrl(e.target.value)} placeholder="https://tiktok.com/…" spellCheck={false} />
      </label>
      <div className="board-two">
        <label className="board-field">
          <span>Görüntülenme</span>
          <input value={views} onChange={(e) => setViews(e.target.value)} placeholder="0" inputMode="numeric" />
        </label>
        <label className="board-field">
          <span>Ödeme ($)</span>
          <input value={payout} onChange={(e) => setPayout(e.target.value)} placeholder="0" inputMode="decimal" />
        </label>
      </div>
      <div className="board-card-actions">
        <button
          type="button"
          className="btn tiny primary"
          onClick={() => onPatch(item, { postUrl: postUrl.trim(), views: views.trim() || 0, payout: payout.trim() || 0 })}
        >
          Kaydet
        </button>
        {postUrl.trim() ? (
          <button type="button" className="btn tiny ghost" onClick={() => openLink(postUrl.trim())} title="Yayını tarayıcıda aç">
            <Icon name="external" size={11} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function DiffModal({ modal, onClose }) {
  if (!modal || !modal.diff) return null;
  const d = modal.diff;
  const rows = Array.isArray(d.rows) && d.rows.length
    ? d.rows
    : String(d.afterText || d.beforeText || "").split(/\r?\n/).map((line) => ({ kind: "change", left: d.beforeText || "", right: line }));
  const fields = Array.isArray(d.fields) ? d.fields : [];
  return (
    <div className="diff-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Kural farkı">
      <div className="diff-modal card" onClick={(e) => e.stopPropagation()}>
        <div className="diff-modal-head">
          <div>
            <span className="eyebrow">Eski / yeni kural karşılaştırması</span>
            <h3>{modal.title || "Kural farkı"}</h3>
            {modal.subtitle ? <small>{modal.subtitle}</small> : null}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Kapat"><Icon name="x" size={16} /></button>
        </div>

        {fields.length ? (
          <div className="diff-fields">
            {fields.map((f) => (
              <div key={f.key || f.label} className={`diff-field kind-${f.kind || "rule"}`}>
                <b>{f.label}</b>
                <span className="diff-old">{String(f.before ?? "") || "—"}</span>
                <Icon name="arrow" size={12} />
                <span className="diff-new">{String(f.after ?? "") || "—"}</span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="diff-grid diff-grid-head">
          <span>Eski kural / metin</span>
          <span>Yeni kural / metin</span>
        </div>
        <div className="diff-grid-body">
          {rows.map((r, idx) => (
            <div key={idx} className={`diff-grid-row kind-${r.kind || r.type || "same"}`}>
              <span className={`diff-cell left ${(r.kind || r.type) === "del" || (r.kind || r.type) === "change" ? "diff-removed" : ""}`}>
                {r.left || ""}
              </span>
              <span className={`diff-cell right ${(r.kind || r.type) === "add" || (r.kind || r.type) === "change" ? "diff-added" : ""}`}>
                {r.right || ""}
              </span>
            </div>
          ))}
        </div>
        <div className="diff-modal-foot">
          <span><i className="diff-swatch removed" /> Çıkarılan / eski</span>
          <span><i className="diff-swatch added" /> Eklenen / yeni</span>
          <button type="button" className="btn subtle" onClick={onClose}>Kapat</button>
        </div>
      </div>
    </div>
  );
}

export default function Campaigns({ onProduce, onApplySettings, onNotify, runBusy }) {
  const [items, setItems] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [source, setSource] = useState({});
  const [changeLog, setChangeLog] = useState([]);
  const [showChanges, setShowChanges] = useState(false);
  const [activeMode, setActiveMode] = useState("clipping");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState(4);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [expandedCats, setExpandedCats] = useState({});
  const [catSearch, setCatSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [localVideo, setLocalVideo] = useState(null);
  const [localVideoBusy, setLocalVideoBusy] = useState(false);
  const [rereadBusy, setRereadBusy] = useState(false);
  const [rereadInfo, setRereadInfo] = useState(null);
  const [submissionFilter, setSubmissionFilter] = useState("all");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [adLink, setAdLink] = useState("");
  const [adBusy, setAdBusy] = useState(false);
  const [showSubmissions, setShowSubmissions] = useState(false);
  const [submissions, setSubmissions] = useState([]);
  const [compareIds, setCompareIds] = useState([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState("Bu kampanyanın kurallarını oku, en çok kazandıran videoları incele ve bana 5 video fikri ver.");
  const [answer, setAnswer] = useState(null);
  const [viewTab, setViewTab] = useState("discover");
  const [watchedBusy, setWatchedBusy] = useState(false);
  const [watchCheckResult, setWatchCheckResult] = useState(null);
  const [diffModal, setDiffModal] = useState(null);
  const [board, setBoard] = useState(null);
  const [boardBusy, setBoardBusy] = useState(false);
  const [boardMsg, setBoardMsg] = useState("");
  const [boardCsv, setBoardCsv] = useState("");
  const [boardCsvOpen, setBoardCsvOpen] = useState(false);
  const [boardNewTitle, setBoardNewTitle] = useState("");

  const watchedCount = useMemo(() => items.filter((c) => c.watched).length, [items]);

  const runAssistant = (question) => {
    const q = String(question ?? ask).trim();
    if (!q) return;
    setAsk(q);
    setAnswer(answerCampaignQuestion({ question: q, campaign: selected || null, detail: selected?.id === selectedId ? detail : null, campaigns: items }));
  };

  const applyPlan = async (plan) => {
    if (!selected) return;
    const url = (plan?.sourceUrl || sourceUrl || (selected?.sourceLinks || [])[0] || "").trim();
    if (!url) {
      setError("Planı uygulamak için önce bir kaynak video bağlantısı seç veya yapıştır.");
      return;
    }
    setSourceUrl(url);
    const fakeDetail = { ...(detail || {}), description: detail?.description || selected.description || "" };
    await onApplySettings?.({ campaign: selected, detail: fakeDetail, sourceUrl: url });
  };

  const copyPlan = async (plan) => {
    const text = `Başlık: ${plan.title}

Açıklama:
${plan.description}

Hashtag: ${(plan.hashtags || []).join(" ")}

Hook: ${plan.hook}
Süre: ${plan.duration} sn
Kaynak: ${plan.sourceUrl || "-"}`;
    await navigator.clipboard?.writeText(text);
    onNotify?.("Video planı kopyalandı.");
  };

  const load = useCallback(async () => {
    if (!api?.campaignsLoad) return;
    try {
      const res = await api.campaignsLoad();
      setItems(Array.isArray(res?.campaigns) ? res.campaigns : []);
      setUpdatedAt(res?.updatedAt || null);
      setSource(res?.source || {});
      setChangeLog(Array.isArray(res?.changeLog) ? res.changeLog : []);
      if (res?.source?.lastScan?.mode) setActiveMode(res.source.lastScan.mode);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const categoryNodes = useMemo(() => {
    const cfg = Array.isArray(source?.categories) ? source.categories : [];
    if (!cfg.length) return [];
    const byId = new Map(cfg.map((c) => [c.id, c]));
    const children = new Map();
    const counts = new Map();
    for (const c of items) if (c.category) counts.set(c.category, (counts.get(c.category) || 0) + 1);
    for (const c of cfg) {
      const pid = c.parent && byId.has(c.parent) ? c.parent : "__root__";
      children.set(pid, [...(children.get(pid) || []), c]);
    }
    const build = (pid, depth) => (children.get(pid) || []).map((c) => ({
      ...c, depth, count: counts.get(c.label) || 0, children: build(c.id, depth + 1),
    }));
    return build("__root__", 0);
  }, [source, items]);

  const categoryMatchSet = useMemo(() => {
    if (!filters.category) return null;
    const cfg = Array.isArray(source?.categories) ? source.categories : [];
    const root = cfg.find((c) => c.label === filters.category || c.id === filters.category);
    if (!root) return null;
    const out = new Set([root.label]);
    const children = new Map();
    for (const c of cfg) if (c.parent) children.set(c.parent, [...(children.get(c.parent) || []), c]);
    const walk = (id) => {
      for (const ch of children.get(id) || []) {
        if (!out.has(ch.label)) { out.add(ch.label); walk(ch.id); }
      }
    };
    walk(root.id);
    return out;
  }, [source, filters.category]);

  const visible = useMemo(() => applyFilters(items, filters, categoryMatchSet), [items, filters, categoryMatchSet]);
  const selected = useMemo(() => items.find((c) => c.id === selectedId) || visible[0] || null, [items, visible, selectedId]);

  /* Kaynağın kendi hiyerarşik kategori ağacından (initialConfiguration.categories)
     girintili seçenekler üretir; ağaç yoksa yerel kayıttaki kategorileri kullanır. */
  const categoryTree = useMemo(() => {
    const cfg = Array.isArray(source?.categories) ? source.categories : [];
    if (!cfg.length) {
      return [...new Set(items.map((c) => c.category).filter(Boolean))].sort().map((label) => ({ label, depth: 0 }));
    }
    const byId = new Map(cfg.map((c) => [c.id, c]));
    const roots = cfg.filter((c) => !c.parent || !byId.has(c.parent));
    const out = [];
    const walk = (node, depth) => {
      out.push({ label: node.label, depth: Math.min(depth, 3) });
      for (const child of cfg.filter((x) => x.parent === node.id)) walk(child, depth + 1);
    };
    for (const root of roots) walk(root, 0);
    for (const item of cfg) {
      if (!out.some((x) => x.label === item.label)) out.push({ label: item.label, depth: 0 });
    }
    return out;
  }, [source, items]);

  const categories = useMemo(
    () => [...new Set(items.map((c) => c.category).filter(Boolean))].sort(),
    [items]
  );

  const syncModes = useMemo(() => {
    const cfg = Array.isArray(source?.modes) && source.modes.length
      ? source.modes
      : [{ id: "clipping", label: "Clipping" }, { id: "ugc", label: "UGC" }];
    return cfg;
  }, [source]);

  const lastScan = source?.lastScan || null;
  const staleHours = updatedAt ? Math.floor((Date.now() - Date.parse(updatedAt)) / 3600000) : null;

  const refresh = async (modeOverride) => {
    const mode = String(modeOverride || activeMode || "clipping");
    setBusy(true);
    setError("");
    try {
      const res = await api.campaignsRefresh({ pages, mode });
      if (!res?.ok) throw new Error(res?.message || "Tarama başarısız.");
      setItems(Array.isArray(res.campaigns) ? res.campaigns : []);
      setUpdatedAt(res.updatedAt || new Date().toISOString());
      setSource(res.source || {});
      if (Array.isArray(res.changeLog)) setChangeLog(res.changeLog);
      setActiveMode(res.mode || mode);
      const diff = [`${res.count} kampanya kayda alındı`];
      if (res.added) diff.push(`${res.added} yeni`);
      if (res.changed) diff.push(`${res.changed} değişen`);
      if (res.removed) diff.push(`${res.removed} kaldırılan`);
      onNotify?.(diff.join(" · "));
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const importData = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api.campaignsImport(importText);
      if (!res?.ok) throw new Error(res?.message || "İçe aktarma başarısız.");
      await load();
      setImportOpen(false);
      setImportText("");
      onNotify?.(`${res.count} kampanya eklendi.`);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const readAdLink = async () => {
    const value = adLink.trim();
    if (!value) {
      setError("Whop, Content Rewards veya herkese açık bir reklam bağlantısı yapıştır.");
      return;
    }
    setAdBusy(true);
    setError("");
    try {
      const res = await api.campaignsAdLink(value);
      if (!res?.ok) throw new Error(res?.message || "Bağlantı okunamadı.");
      await load();
      const first = Array.isArray(res.campaigns) ? res.campaigns[0] : null;
      if (first) {
        setSelectedId(first.id);
        setDetail(null);
        setSourceUrl("");
        setLocalVideo(null);
        setRereadInfo(null);
      }
      setAdLink("");
      onNotify?.(`${res.count} bağlantı okundu; kurallar ve görseller kayda alındı.`);
      if (res.errors?.length) setError(res.errors.join(" · "));
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setAdBusy(false);
    }
  };

  const toggleWatch = async (campaign, nextValue) => {
    if (!campaign || !api?.campaignsWatch) return;
    const next = nextValue !== undefined ? Boolean(nextValue) : !campaign.watched;
    setItems((prev) => prev.map((c) => (c.id === campaign.id ? { ...c, watched: next } : c)));
    try {
      const res = await api.campaignsWatch(campaign.id, next);
      if (res?.ok) {
        if (Array.isArray(res.campaigns) && res.campaigns.length) {
          const byId = new Map(res.campaigns.map((c) => [c.id, c]));
          setItems((prev) => prev.map((c) => {
            const fresh = byId.get(c.id);
            return fresh ? { ...c, watched: Boolean(fresh.watched), burnEstimate: fresh.burnEstimate || c.burnEstimate, userScore: fresh.userScore || c.userScore } : c;
          }));
        }
        onNotify?.(next ? `"${campaign.title}" izleme listesine eklendi.` : `"${campaign.title}" izleme listesinden çıkarıldı.`);
      } else {
        setItems((prev) => prev.map((c) => (c.id === campaign.id ? { ...c, watched: !next } : c)));
        onNotify?.(res?.message || "İzleme ayarı kaydedilemedi.", "warn");
      }
    } catch (err) {
      setItems((prev) => prev.map((c) => (c.id === campaign.id ? { ...c, watched: !next } : c)));
      onNotify?.(err.message || "İzleme ayarı kaydedilemedi.", "bad");
    }
  };

  const checkWatchedNow = async () => {
    if (!api?.campaignsCheckWatched || watchedBusy) return;
    setWatchedBusy(true);
    setError("");
    try {
      const res = await api.campaignsCheckWatched();
      if (!res?.ok) {
        onNotify?.(res?.message || "İzleme kontrolü yapılamadı.", "warn");
        return;
      }
      if (Array.isArray(res.campaigns)) setItems(res.campaigns);
      if (Array.isArray(res.changeLog)) setChangeLog(res.changeLog);
      setWatchCheckResult({
        message: res.message || "Kontrol tamamlandı.",
        changes: Array.isArray(res.changes) ? res.changes : [],
        failures: Array.isArray(res.failures) ? res.failures : [],
        checked: res.checked || 0,
        requested: res.requested || 0,
        at: new Date().toISOString(),
      });
      onNotify?.(res.message || "İzlenen kampanyalar kontrol edildi.");
    } catch (err) {
      onNotify?.(err.message || "İzleme kontrolü başarısız.", "bad");
    } finally {
      setWatchedBusy(false);
    }
  };

  const loadBoard = useCallback(async () => {
    if (!api?.submissionsBoard) return;
    setBoardBusy(true);
    try {
      const res = await api.submissionsBoard();
      if (res?.ok) setBoard(res);
    } catch {
      /* pano okunamadı */
    } finally {
      setBoardBusy(false);
    }
  }, []);

  useEffect(() => {
    if (viewTab === "board") loadBoard();
  }, [viewTab, loadBoard]);

  const patchBoardItem = async (item, patch) => {
    try {
      const res = await api.submissionsUpdate?.(item.id, patch);
      if (res?.ok) {
        await loadBoard();
        setSubmissions(res.items || []);
      } else {
        onNotify?.(res?.message || "Kart güncellenemedi.", "warn");
      }
    } catch (err) {
      onNotify?.(err.message || "Kart güncellenemedi.", "bad");
    }
  };

  const removeBoardItem = async (item) => {
    try {
      const res = await api.submissionsRemove?.(item.id);
      if (res?.ok) {
        await loadBoard();
        setSubmissions(res.items || []);
        onNotify?.("Kart takip panosundan silindi.");
      }
    } catch (err) {
      onNotify?.(err.message || "Kart silinemedi.", "bad");
    }
  };

  const addCampaignToBoard = async (campaign) => {
    if (!campaign || !api?.submissionsUpsert) return;
    try {
      const listRes = await api.submissionsList?.();
      const existing = (listRes?.items || []).find((x) => String(x.campaignId || "") === String(campaign.id));
      if (existing) {
        onNotify?.(`"${campaign.title}" zaten takip panosunda (${existing.stageLabel || existing.stage}).`);
        setViewTab("board");
        return;
      }
      const res = await api.submissionsUpsert({
        campaignId: campaign.id,
        campaignTitle: campaign.title,
        campaignUrl: campaign.url || "",
        publisherName: campaign.organizationName || campaign.brand || "",
        bannerUrl: campaign.bannerUrl || "",
        stage: "kesif",
      });
      if (res?.ok) {
        onNotify?.(`"${campaign.title}" takip panosuna eklendi (Keşif).`);
        if (viewTab === "board") loadBoard();
      } else {
        onNotify?.(res?.message || "Panoya eklenemedi.", "warn");
      }
    } catch (err) {
      onNotify?.(err.message || "Panoya eklenemedi.", "bad");
    }
  };

  const addManualBoardCard = async () => {
    const title = boardNewTitle.trim();
    if (!title) return;
    try {
      const res = await api.submissionsUpsert({ campaignTitle: title, stage: "kesif" });
      if (res?.ok) {
        setBoardNewTitle("");
        setBoardMsg(`"${title}" panoya eklendi.`);
        await loadBoard();
      }
    } catch (err) {
      setBoardMsg(err.message || "Eklenemedi.");
    }
  };

  const importBoardCsv = async () => {
    if (!boardCsv.trim() || !api?.submissionsImportCsv) return;
    setBoardBusy(true);
    try {
      const res = await api.submissionsImportCsv(boardCsv);
      if (res?.ok) {
        setBoardCsv("");
        setBoardCsvOpen(false);
        setBoardMsg(res.message || "CSV içe aktarıldı.");
        onNotify?.(res.message || "CSV içe aktarıldı.");
        await loadBoard();
        await loadSubmissions();
      } else {
        setBoardMsg(res?.message || "CSV okunamadı.");
      }
    } catch (err) {
      setBoardMsg(err.message || "CSV içe aktarılamadı.");
    } finally {
      setBoardBusy(false);
    }
  };

  const openCampaignById = (id) => {
    const found = items.find((c) => String(c.id) === String(id));
    setViewTab("discover");
    if (found) openCampaign(found);
    else onNotify?.("Bu kampanya yerel keşif listesinde yok; İçe aktar ile bağlantısını ekleyebilirsin.", "warn");
  };

  const toggleFavorite = async (campaign) => {
    const next = !campaign.favorite;
    setItems((prev) => prev.map((c) => (c.id === campaign.id ? { ...c, favorite: next } : c)));
    try {
      await api.campaignsFavorite?.(campaign.id, next);
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  const toggleCompare = (id) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) {
        onNotify?.("En fazla 4 kampanya karşılaştırılabilir.", "warn");
        return prev;
      }
      return [...prev, id];
    });
  };

  const loadSubmissions = useCallback(async () => {
    try {
      const res = await api.submissionsList?.();
      setSubmissions(Array.isArray(res?.items) ? res.items : []);
    } catch {
      /* yerel geçmiş okunamadı */
    }
  }, []);

  useEffect(() => { loadSubmissions(); }, [loadSubmissions]);

  const updateSubmission = async (item, patch) => {
    try {
      const res = await api.submissionsUpdate?.(item.id, patch);
      if (res?.ok) setSubmissions(res.items || []);
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  const removeSubmission = async (item) => {
    try {
      const res = await api.submissionsRemove?.(item.id);
      if (res?.ok) setSubmissions(res.items || []);
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  const pickLocalVideo = async () => {
    setError("");
    setLocalVideoBusy(true);
    try {
      const file = await api?.pickVideo?.();
      if (!file) return;
      let duration = 0;
      try { duration = Number((await api?.probe?.(file))?.duration) || 0; } catch { /* süre opsiyonel */ }
      setLocalVideo({ path: file, name: String(file).split(/[\\/]/).pop() || "Yerel video", duration });
      setSourceUrl("");
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setLocalVideoBusy(false);
    }
  };

  const rereadRules = async (campaign) => {
    if (!campaign) return;
    setRereadBusy(true);
    setError("");
    setRereadInfo(null);
    try {
      const res = await api?.campaignsReread?.(campaign.id);
      if (!res?.ok) throw new Error(res?.message || "Kurallar yeniden okunamadı.");
      setItems((prev) => prev.map((c) => (c.id === res.campaign.id ? res.campaign : c)));
      const feed = await api.campaignsChanges?.();
      if (Array.isArray(feed?.items)) setChangeLog(feed.items);
      setRereadInfo(res);
      if (res.diff?.changed) {
        setDiffModal({
          title: `${res.campaign?.title || campaign.title || "Kampanya"} — kural farkı`,
          subtitle: "Yeniden okuma öncesi ve sonrası",
          diff: res.diff,
        });
      }
      onNotify?.(res.message || "Kurallar yeniden okundu.");
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setRereadBusy(false);
    }
  };

  const exportSubmissionsCsv = async () => {
    try {
      const res = await api?.submissionsCsv?.();
      if (!res?.ok) {
        if (!res?.canceled) setError(res?.message || "CSV oluşturulamadı.");
        return;
      }
      onNotify?.(`${res.count} teslim kaydı CSV olarak kaydedildi.`);
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  const openCampaign = async (campaign) => {
    setSelectedId(campaign.id);
    setDetail(null);
    setSourceUrl("");
    setLocalVideo(null);
    setRereadInfo(null);
    if (campaign.sourceType === "ad-link" && campaign.sourceProvider !== "contentrewards") {
      setDetailBusy(false);
      return;
    }
    setDetailBusy(true);
    setError("");
    try {
      const res = await api.campaignsDetail(campaign.id);
      if (res?.ok) {
        setDetail(res.detail || null);
        if (res.campaign) setItems((prev) => prev.map((c) => (c.id === res.campaign.id ? res.campaign : c)));
        setSourceUrl(res.detail?.sourceLinks?.[0] || "");
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setDetailBusy(false);
    }
  };

  const produce = async (campaign, applyOnly = false, sourceOverride = "", localOverride = null) => {
    const activeDetail = selected?.id === campaign.id ? detail : null;
    const links = activeDetail?.sourceLinks || campaign.sourceLinks || [];
    const file = localOverride === null ? localVideo : localOverride;
    const url = file ? "" : (sourceOverride || sourceUrl || links[0] || "").trim();
    if (!url && !file?.path) {
      setError("Klip üretmek için yerel bir video seç veya kaynak video bağlantısı yapıştır.");
      return;
    }
    setError("");
    if (sourceOverride && !file) setSourceUrl(sourceOverride);
    const payload = {
      campaign,
      detail: activeDetail,
      sourceUrl: url,
      sourcePath: file?.path || "",
      sourceName: file?.name || "",
    };
    if (applyOnly) {
      await onApplySettings?.(payload);
      return;
    }
    setBusy(true);
    try {
      await onProduce?.(payload);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  };

  const setField = (key, value) => setFilters((prev) => ({ ...prev, [key]: value }));
  const activeFilterCount = Object.entries(filters).filter(([k, v]) => {
    if (k === "sort") return false;
    return typeof v === "boolean" ? v : String(v).trim() !== "";
  }).length;

  const summary = useMemo(() => {
    if (!items.length) return { total: 0, avgRate: 0, budget: 0, active: 0 };
    return {
      total: items.length,
      avgRate: items.reduce((s, c) => s + (c.ratePer1k || 0), 0) / items.length,
      budget: items.reduce((s, c) => s + (c.budgetLeft || 0), 0),
      active: items.filter((c) => c.active).length,
    };
  }, [items]);

  const selectedLinks = (detail?.sourceLinks || selected?.sourceLinks || []).slice(0, 10);
  const selectedRules = useMemo(
    () => (selected ? campaignRulesFrom(selected, selected?.id === selectedId ? detail : null) : null),
    [selected, selectedId, detail]
  );
  const compareItems = useMemo(
    () => compareIds.map((id) => items.find((c) => c.id === id)).filter(Boolean),
    [compareIds, items]
  );

  return (
    <div className="campaigns-page">
      <header className="page-head simple">
        <div className="page-head-titles">
          <span className="eyebrow">Sınırsız · ücretsiz · hesapsız</span>
          <h1>Kampanya Keşfi</h1>
          <p>
            Herkese açık Content Rewards kampanyalarını bu bilgisayarda tarar, kârlılık ve uygunluk
            metrikleriyle sıralar; seçtiğin kampanyanın kurallarını Kesit’in yerel klip ajanlarına uygular.
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn subtle" onClick={() => setShowChanges((v) => !v)}>
            <Icon name="alert" size={15} /> Değişimler{changeLog.length ? ` (${changeLog.length})` : ""}
          </button>
          <button type="button" className="btn subtle" onClick={() => { setShowSubmissions((v) => !v); if (!showSubmissions) loadSubmissions(); }}>
            <Icon name="clock" size={15} /> Teslim geçmişi{submissions.length ? ` (${submissions.length})` : ""}
          </button>
          <button type="button" className="btn subtle" onClick={() => setImportOpen((v) => !v)}>
            <Icon name="file" size={15} /> İçe aktar
          </button>
          <select className="camp-pages" value={pages} onChange={(e) => setPages(Number(e.target.value))} title="Taranacak canlı sonuç sayfası (her biri 50 kampanya)">
            <option value={2}>2 sayfa (100)</option>
            <option value={4}>4 sayfa (200)</option>
            <option value={6}>6 sayfa (300)</option>
            <option value={10}>10 sayfa (500)</option>
            <option value={16}>16 sayfa (800)</option>
          </select>
          <button type="button" className="btn primary" onClick={() => refresh()} disabled={busy || !api?.campaignsRefresh}>
            <Icon name="refresh" size={15} />
            {busy ? "Taranıyor…" : items.length ? "Güncel listeyi çek" : "Kampanyaları tara"}
          </button>
        </div>
      </header>

      <div className="camp-view-tabs" role="tablist" aria-label="Kampanya görünümleri">
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === "discover"}
          className={`camp-view-tab ${viewTab === "discover" ? "on" : ""}`}
          onClick={() => setViewTab("discover")}
        >
          <Icon name="search" size={14} /> Keşif
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === "watched"}
          className={`camp-view-tab ${viewTab === "watched" ? "on" : ""}`}
          onClick={() => setViewTab("watched")}
        >
          <Icon name="bell" size={14} /> İzlediklerim ({watchedCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewTab === "board"}
          className={`camp-view-tab ${viewTab === "board" ? "on" : ""}`}
          onClick={() => setViewTab("board")}
        >
          <Icon name="grid" size={14} /> Takip Panosu
        </button>
        <span className="camp-sync-note" style={{ marginLeft: "auto" }}>
          Otomatik tarama yok · yalnızca sen düğmeye bastığında kontrol edilir
        </span>
      </div>

      {viewTab !== "board" ? (
      <>
      <div className="camp-sync-strip">
        <div className="camp-mode-tabs" role="tablist" aria-label="Kaynak sekmeleri">
          {syncModes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={activeMode === m.id}
              className={`camp-mode-tab ${activeMode === m.id ? "on" : ""}`}
              onClick={() => { if (activeMode !== m.id) refresh(m.id); }}
              disabled={busy}
              title={`Kaynağın ${m.label} sekmesini canlı olarak oku`}
            >
              {m.label}
            </button>
          ))}
          <span className="camp-sync-note">
            {lastScan
              ? `Son canlı okuma: ${timeAgo(lastScan.at)} · ${lastScan.fetched} kampanya (${lastScan.requests} istek)`
              : "Kaynak sekmeleri tıklayınca canlı okunur · otomatik tarama yok"}
          </span>
        </div>
        {staleHours !== null && staleHours >= 3 ? (
          <div className="camp-stale-alert">
            <Icon name="alert" size={14} />
            <span>Yerel kayıt <b>{timeAgo(updatedAt)}</b> güncellendi; sistemdeki güncel reklamlar için taramayı yenile.</span>
            <button type="button" className="btn tiny primary" onClick={() => refresh()} disabled={busy}>Güncel listeyi çek</button>
          </div>
        ) : null}
        {lastScan ? (
          <div className="camp-scan-summary">
            <span className="tiny-badge ok">{lastScan.added} yeni</span>
            <span className="tiny-badge">{lastScan.changed} değişen</span>
            <span className="tiny-badge">{lastScan.removed} kaldırılan</span>
            <span className="camp-sync-note">Kaynak sayfasındaki sıra ve etiketler birebir saklanır.</span>
          </div>
        ) : null}
      </div>

      {showChanges ? (
        <section className="card panel camp-changes">
          <div className="panel-head">
            <h3><Icon name="alert" size={16} /> Değişim takibi &amp; kampanya akışı</h3>
            <div className="camp-filter-head-actions">
              <button type="button" className="btn tiny primary" onClick={() => { setField("freshness", "24h"); setField("liveState", "live"); setField("sort", "fresh"); setShowChanges(false); }}>
                Son 24 saatte yeni
              </button>
              <button type="button" className="btn tiny subtle" onClick={() => { setField("freshness", "7d"); setField("liveState", "live"); setField("sort", "fresh"); setShowChanges(false); }}>
                Son 7 günde yeni
              </button>
              <button type="button" className="btn tiny ghost" onClick={() => { setField("liveState", "gone"); setShowChanges(false); }}>
                Kapanan / kaldırılanlar
              </button>
              <button type="button" className="icon-btn" onClick={() => setShowChanges(false)} aria-label="Kapat"><Icon name="x" size={15} /></button>
            </div>
          </div>
          <p className="panel-copy">
            Yalnızca bu bilgisayardaki yerel kayıtlar karşılaştırılır: yeni açılan kampanyalar,
            kural/oran değişimleri ve canlı listeden düşenler. Güncel şartlar için kampanya sayfası esastır.
          </p>
          {changeLog.length ? (
            <div className="camp-change-list">
              {changeLog.slice(0, 40).map((entry, idx) => {
                const kindLabel = entry.kind === "new" ? "Yeni" : entry.kind === "gone" ? "Kaldırıldı" : "Kural değişti";
                const found = items.find((c) => c.id === entry.id);
                return (
                  <div className={`camp-change-row ${entry.kind}`} key={`${entry.id}-${entry.at}-${idx}`}>
                    <span className={`camp-change-kind ${entry.kind}`}>{kindLabel}</span>
                    <div className="camp-change-text">
                      <b>{entry.title || "Kampanya"}</b>
                      <small>{timeAgo(entry.at)}{entry.keys?.length ? ` · ${entry.keys.join(", ")}` : ""}</small>
                    </div>
                    {(entry.rows?.length || entry.beforeText || entry.afterText || entry.diff) ? (
                      <button
                        type="button"
                        className="btn tiny subtle"
                        onClick={() => setDiffModal({
                          title: `${entry.title || "Kampanya"} — kural farkı`,
                          subtitle: timeAgo(entry.at),
                          diff: entry.diff || {
                            beforeText: entry.beforeText || "",
                            afterText: entry.afterText || "",
                            rows: entry.rows || [],
                            fields: entry.fields || [],
                            changed: true,
                          },
                        })}
                      >
                        Farkı gör
                      </button>
                    ) : null}
                    {found ? (
                      <div className="camp-change-actions">
                        <button type="button" className="btn tiny ghost" onClick={() => { openCampaign(found); setShowChanges(false); }}>İncele</button>
                        {entry.kind === "changed" ? (
                          <button type="button" className="btn tiny subtle" onClick={() => rereadRules(found)} disabled={rereadBusy}>
                            <Icon name="refresh" size={11} /> Yeniden oku
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="field-note">Henüz değişim kaydı yok. “Güncel listeyi çek” ile yeni ve değişen kampanyalar burada listelenir.</p>
          )}
        </section>
      ) : null}

      {importOpen ? (
        <section className="card panel camp-import">
          <div className="panel-head">
            <h3><Icon name="file" size={16} /> JSON veya kampanya bağlantısı içe aktar</h3>
            <button type="button" className="icon-btn" onClick={() => setImportOpen(false)} aria-label="Kapat"><Icon name="x" size={15} /></button>
          </div>
          <p className="panel-copy">
            İnternetsiz çalışır: daha önce kaydettiğin bir JSON dosyasının içeriğini yapıştırabilir ya da
            kampanya bağlantısı ekleyebilirsin.
          </p>
          <textarea
            rows={4}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder='[{"id":"...","title":"...","description":"..."}] veya https://www.whop.com/… / https://contentrewards.com/c/campaigns/…'
            spellCheck={false}
          />
          <div className="camp-import-actions">
            <button type="button" className="btn primary" onClick={importData} disabled={busy}>
              <Icon name="download" size={15} /> İçe aktar
            </button>
          </div>
        </section>
      ) : null}

      {showSubmissions ? (
        <section className="card panel camp-submissions">
          <div className="panel-head">
            <h3><Icon name="clock" size={16} /> Yerel teslim geçmişi</h3>
            <div className="camp-filter-head-actions">
              <button type="button" className="btn tiny subtle" onClick={exportSubmissionsCsv} disabled={!submissions.length} title="Teslim geçmişini CSV dosyasına kaydet">
                <Icon name="download" size={12} /> CSV
              </button>
              <button type="button" className="icon-btn" onClick={() => setShowSubmissions(false)} aria-label="Kapat"><Icon name="x" size={15} /></button>
            </div>
          </div>
          <p className="panel-copy">
            Teslim kiti hazırlandığında kayıt otomatik eklenir. Kesit otomatik yükleme yapmaz;
            “Teslim ettim” işaretini sen koyarsın. Kayıtlar yalnızca bu bilgisayardadır.
          </p>
          {submissions.length ? (
            <>
              <div className="camp-source-chips">
                {[
                  { id: "all", label: `Tümü (${submissions.length})` },
                  { id: "hazir", label: `Hazır (${submissions.filter((x) => x.status !== "teslim-edildi").length})` },
                  { id: "teslim-edildi", label: `Teslim edildi (${submissions.filter((x) => x.status === "teslim-edildi").length})` },
                ].map((opt) => (
                  <button key={opt.id} type="button" className={`camp-toggle ${submissionFilter === opt.id ? "on" : ""}`} onClick={() => setSubmissionFilter(opt.id)}>
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="submission-list">
                {submissions
                  .filter((x) => submissionFilter === "all" || x.status === submissionFilter)
                  .map((item) => (
                    <SubmissionRow key={item.id} item={item} onUpdate={updateSubmission} onRemove={removeSubmission} onReveal={(dir) => api?.reveal(dir)} />
                  ))}
              </div>
            </>
          ) : (
            <p className="field-note">Henüz teslim kaydı yok. Bir kampanyadan teslim kiti hazırladığında burada görünür.</p>
          )}
        </section>
      ) : null}

      {error ? (
        <div className="camp-error"><Icon name="alert" size={15} /> {error}</div>
      ) : null}

      <div className="camp-summary">
        <Stat label="Kampanya" value={summary.total} hint={`${summary.active} aktif`} />
        <Stat label="Ort. oran" value={`$${summary.avgRate.toFixed(2)}/1K`} hint="1.000 görüntülenme" />
        <Stat label="Kalan bütçe" value={money(summary.budget)} hint="listelenen kampanyalar" />
        <Stat label="Son tarama" value={timeAgo(updatedAt)} hint="yerel önbellek" />
      </div>

      <section className="card panel camp-ad-panel">
        <div className="panel-head">
          <h3><Icon name="link" size={16} /> Reklam / kampanya bağlantısı oku</h3>
          <span className="tiny-badge mint">Whop · Content Rewards · herkese açık sayfa</span>
        </div>
        <p className="panel-copy">
          Bir reklam veya kampanya bağlantısı yapıştır: Kesit sayfanın herkese açık içeriğinden
          kuralları, zorunlu hashtag/anahtar kelimeleri, süreyi ve görselleri okur; kayda alır ve
          klip üretiminde uygular. Giriş, şifre veya paywall aşılmaz; istersen doğrudan brief metni de yapıştırabilirsin.
        </p>
        <div className="camp-ad-row">
          <input
            value={adLink}
            onChange={(e) => setAdLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") readAdLink(); }}
            placeholder="https://www.whop.com/… veya https://contentrewards.com/c/campaigns/…"
            spellCheck={false}
          />
          <button type="button" className="btn primary" onClick={readAdLink} disabled={adBusy}>
            <Icon name={adBusy ? "refresh" : "spark"} size={15} /> {adBusy ? "Kurallar okunuyor…" : "Bağlantıyı oku"}
          </button>
        </div>
      </section>

      <section className="card panel camp-filters">
        <div className="panel-head">
          <h3><Icon name="search" size={16} /> Filtreler</h3>
          <div className="camp-filter-head-actions">
            {activeFilterCount ? <span className="tiny-badge ok">{activeFilterCount} aktif</span> : null}
            {compareIds.length ? (
              <button type="button" className="btn tiny primary" onClick={() => setCompareOpen((v) => !v)}>
                <Icon name="grid" size={12} /> Karşılaştır ({compareIds.length})
              </button>
            ) : null}
            <button
              type="button"
              className="btn tiny subtle"
              onClick={() => setShowFilters((v) => !v)}
            >
              {showFilters ? "Gizle" : "Gelişmiş filtreler"}
            </button>
            {activeFilterCount ? (
              <button type="button" className="btn tiny ghost" onClick={() => setFilters(DEFAULT_FILTERS)}>Sıfırla</button>
            ) : null}
          </div>
        </div>

        <div className="camp-filter-row">
          <input
            className="camp-search"
            value={filters.search}
            onChange={(e) => setField("search", e.target.value)}
            placeholder="Kampanya, marka, kategori veya brief'te ara…"
          />
          <input
            type="number"
            min="0"
            step="0.1"
            value={filters.minRate}
            onChange={(e) => setField("minRate", e.target.value)}
            placeholder="Min $/1K"
            title="Minimum $/1K oranı"
          />
          <select value={filters.sort} onChange={(e) => setField("sort", e.target.value)}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <button
            type="button"
            className={`camp-toggle ${filters.noApplication ? "on" : ""}`}
            onClick={() => setField("noApplication", !filters.noApplication)}
          >
            Başvurusuz
          </button>
          <button
            type="button"
            className={`camp-toggle ${filters.activeOnly ? "on" : ""}`}
            onClick={() => setField("activeOnly", !filters.activeOnly)}
          >
            Aktif
          </button>
          <button
            type="button"
            className={`camp-toggle ${filters.favoritesOnly ? "on" : ""}`}
            onClick={() => setField("favoritesOnly", !filters.favoritesOnly)}
          >
            <Icon name="star" size={12} /> Favoriler
          </button>
          <select
            value={filters.source}
            onChange={(e) => setField("source", e.target.value)}
            title="Kampanya kaynağına göre filtrele"
          >
            {SOURCE_KINDS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select
            value={filters.freshness}
            onChange={(e) => setField("freshness", e.target.value)}
            title="Yeni keşfedilen kampanyalar"
          >
            <option value="">Tüm tarihler</option>
            <option value="24h">Son 24 saatte yeni</option>
            <option value="7d">Son 7 günde yeni</option>
          </select>
          <div className="camp-inline">
            <button
              type="button"
              className={`camp-toggle ${filters.liveState === "live" ? "on" : ""}`}
              onClick={() => setField("liveState", "live")}
              title="Canlı listede olan kampanyalar"
            >
              Canlı
            </button>
            <button
              type="button"
              className={`camp-toggle ${filters.liveState === "gone" ? "on" : ""}`}
              onClick={() => setField("liveState", "gone")}
              title="Canlı listeden kaldırılan kampanyalar"
            >
              Kapananlar
            </button>
          </div>
        </div>

        {showFilters ? (
          <div className="camp-filter-grid">
            <div className="field">
              <label>Ödeme için maks. görüntülenme</label>
              <input type="number" min="0" value={filters.maxMinViews} onChange={(e) => setField("maxMinViews", e.target.value)} placeholder="Örn: 15000" />
            </div>
            <div className="field">
              <label>Min. klip tavanı ($)</label>
              <input type="number" min="0" value={filters.minMaxPayout} onChange={(e) => setField("minMaxPayout", e.target.value)} placeholder="Örn: 200" />
            </div>
            <div className="field">
              <label>Min. kalan görüntülenme</label>
              <input type="number" min="0" value={filters.minViewsLeft} onChange={(e) => setField("minViewsLeft", e.target.value)} placeholder="Örn: 1000000" />
            </div>
            <div className="field">
              <label>Günlük yakma aralığı ($)</label>
              <div className="camp-inline">
                <input type="number" min="0" value={filters.minBurnRate} onChange={(e) => setField("minBurnRate", e.target.value)} placeholder="en az" />
                <input type="number" min="0" value={filters.maxBurnRate} onChange={(e) => setField("maxBurnRate", e.target.value)} placeholder="en çok" />
              </div>
            </div>
            <div className="field">
              <label>Min. kalan gün</label>
              <input type="number" min="0" value={filters.minDaysLeft} onChange={(e) => setField("minDaysLeft", e.target.value)} placeholder="Örn: 7" />
            </div>
            <div className="field">
              <label>Hedef ülke / azami yüzde</label>
              <div className="camp-inline">
                <select value={filters.country} onChange={(e) => setField("country", e.target.value)}>
                  {COUNTRIES.map((c) => <option key={c} value={c}>{c || "Ülke seç"}</option>)}
                </select>
                <input type="number" min="0" max="100" value={filters.audienceMaxPct} onChange={(e) => setField("audienceMaxPct", e.target.value)} placeholder="% en çok" />
              </div>
            </div>
            <div className="field">
              <label>Platform</label>
              <select value={filters.platform} onChange={(e) => setField("platform", e.target.value)}>
                {PLATFORMS.map((p) => <option key={p} value={p}>{p || "Tümü"}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Kategori (kaynak ağacı)</label>
              <select value={filters.category || ""} onChange={(e) => setField("category", e.target.value)}>
                <option value="">Tümü</option>
                {(categoryTree.length ? categoryTree : categories.map((c) => ({ label: c, depth: 0 }))).map((c) => (
                  <option key={c.label} value={c.label}>{"— ".repeat(c.depth)}{c.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Kaynak sekmesi</label>
              <select value={filters.mode || ""} onChange={(e) => setField("mode", e.target.value)}>
                <option value="">Tümü</option>
                {syncModes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            <div className="camp-filter-checks">
              <button
                type="button"
                className={`camp-toggle ${filters.verifiedOnly ? "on" : ""}`}
                onClick={() => setField("verifiedOnly", !filters.verifiedOnly)}
              >
                Doğrulanmış marka
              </button>
            </div>
            {categoryNodes.length ? (
              <div className="field camp-tree-field">
                <label>Kaynak kategori ağacı ({categoryNodes.length} ana dal)</label>
                <input
                  value={catSearch}
                  onChange={(e) => setCatSearch(e.target.value)}
                  placeholder="Kategorilerde ara…"
                  title="Kaynağın hiyerarşik kategori ağacında ara"
                />
                <div className="camp-tree">
                  <CategoryTreeRows
                    nodes={categoryNodes}
                    expanded={expandedCats}
                    onToggle={(id) => setExpandedCats((prev) => ({ ...prev, [id]: !prev[id] }))}
                    selected={filters.category}
                    onSelect={(label) => setField("category", label)}
                    query={catSearch}
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {compareOpen && compareItems.length ? (
        <section className="card panel camp-compare">
          <div className="panel-head">
            <h3><Icon name="grid" size={16} /> Kampanya karşılaştırma</h3>
            <div className="camp-filter-head-actions">
              <button type="button" className="btn tiny ghost" onClick={() => { setCompareIds([]); setCompareOpen(false); }}>Temizle</button>
              <button type="button" className="icon-btn" onClick={() => setCompareOpen(false)} aria-label="Kapat"><Icon name="x" size={15} /></button>
            </div>
          </div>
          <div className="camp-compare-grid">
            {compareItems.map((c) => {
              const rules = campaignRulesFrom(c, null);
              return (
                <div className="camp-compare-col" key={c.id}>
                  <div className="camp-compare-media">
                    <SafeImg src={c.bannerUrl || c.thumbnail} alt={c.title} className="camp-compare-banner" fallback={(c.brand || "K").slice(0, 1).toUpperCase()} />
                    <span className="camp-card-score">{scoreOf(c)}</span>
                  </div>
                  <h4>{c.title}</h4>
                  <small className="camp-compare-owner">{c.organizationName || c.brand || "Marka"}{c.isVerified ? " · Doğrulanmış" : ""}</small>
                  <dl className="camp-compare-list">
                    <div><dt>Oran</dt><dd>{c.rateLabel}</dd></div>
                    <div><dt>Kalan bütçe</dt><dd>{money(c.budgetLeft)}</dd></div>
                    <div><dt>Kalan views</dt><dd>{c.viewsLeft ? compact(c.viewsLeft) : "—"}</dd></div>
                    <div><dt>Günlük yakma</dt><dd>{money(c.burnRate)}/g</dd></div>
                    <div><dt>Ödeme için</dt><dd>{c.minViewsToPayout ? `${compact(c.minViewsToPayout)} views` : "—"}</dd></div>
                    <div><dt>Kreatör başına</dt><dd>{money(c.earningsLeftPerCreator)}</dd></div>
                    <div><dt>Platform</dt><dd>{(c.platforms || []).join(", ") || "—"}</dd></div>
                    <div><dt>Süre kuralı</dt><dd>{rules.duration ? `${rules.duration.min}-${rules.duration.max} sn` : "—"}</dd></div>
                    <div><dt>Hashtag</dt><dd>{rules.hashtags.join(" ") || "—"}</dd></div>
                    <div><dt>Başvuru</dt><dd>{c.requiresApplication ? "Gerekir" : "Başvurusuz"}</dd></div>
                  </dl>
                  <div className="camp-compare-actions">
                    <button type="button" className="btn tiny primary" onClick={() => { setCompareOpen(false); openCampaign(c); }}>İncele</button>
                    <button type="button" className="icon-btn" onClick={() => toggleCompare(c.id)} title="Karşılaştırmadan çıkar"><Icon name="x" size={13} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {viewTab === "watched" ? (
        <section className="card panel watch-panel">
          <div className="watch-toolbar">
            <div>
              <b><Icon name="bell" size={15} /> İzleme listesi ({watchedCount})</b>
              <small>Yalnızca izlediğin kampanyaların herkese açık detay sayfaları okunur; oran, bütçe, kural ve kapanma değişimleri karşılaştırılır.</small>
            </div>
            <button type="button" className="btn primary" onClick={checkWatchedNow} disabled={watchedBusy}>
              <Icon name={watchedBusy ? "refresh" : "bell"} size={15} />
              {watchedBusy ? "Kontrol ediliyor…" : `İzlediklerimi şimdi kontrol et (${watchedCount})`}
            </button>
          </div>
          {watchCheckResult ? (
            <div className="watch-result">
              <p className="watch-result-msg"><b>{watchCheckResult.message}</b></p>
              {watchCheckResult.changes.length ? (
                <div className="watch-change-list">
                  {watchCheckResult.changes.map((ch, idx) => (
                    <div key={`${ch.id}-${idx}`} className="watch-change-row">
                      <div>
                        <b>{ch.title || ch.id}</b>
                        <small>{(ch.keys || []).join(", ") || "Kural değişikliği"}</small>
                      </div>
                      <button
                        type="button"
                        className="btn tiny subtle"
                        onClick={() => setDiffModal({
                          title: `${ch.title || "Kampanya"} — kural farkı`,
                          subtitle: "İzleme kontrolü · önceki ve yeni değerler",
                          diff: ch.diff || {
                            beforeText: ch.beforeText || ch.before || "",
                            afterText: ch.afterText || ch.after || "",
                            rows: ch.rows || [],
                            fields: ch.fields || [],
                            changed: true,
                          },
                        })}
                      >
                        Yan yana farkı gör
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              {watchCheckResult.failures.length ? (
                <small className="watch-failures">
                  Okunamayanlar: {watchCheckResult.failures.slice(0, 5).map((f) => `${f.id} (${f.message})`).join(" · ")}
                </small>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="camp-layout">
        <section className="camp-list">
          <div className="camp-list-head">
            <b>{(viewTab === "watched" ? visible.filter((c) => c.watched) : visible).length} kampanya{viewTab === "watched" ? " (izleniyor)" : ""}</b>
            <span>
              {filters.sort === "source"
                ? "Kaynak sayfasındaki canlı sıra."
                : filters.sort === "fresh"
                  ? "Yeni keşfedilenler en üstte."
                  : "Skor: oran, kalan bütçe, ödeme hızı, rekabet ve süreye göre yerel hesaplanır."}
            </span>
          </div>

          {loading ? (
            <div className="card panel camp-empty"><Icon name="refresh" size={20} /> Yerel kayıt okunuyor…</div>
          ) : !(viewTab === "watched" ? visible.filter((c) => c.watched) : visible).length ? (
            <div className="card panel camp-empty">
              <Icon name={viewTab === "watched" ? "bell" : "spark"} size={22} />
              <h3>{viewTab === "watched" ? "İzleme listen boş" : items.length ? "Filtrelere uyan kampanya yok" : "Henüz kampanya taranmadı"}</h3>
              <p>
                {items.length
                  ? "Filtreleri gevşet veya sıfırla."
                  : "“Kampanyaları tara” düğmesine bas; tarama yalnızca istediğinde çalışır, hesap gerekmez."}
              </p>
              {!items.length ? (
                <button type="button" className="btn primary" onClick={refresh} disabled={busy}>
                  <Icon name="refresh" size={15} /> Kampanyaları tara
                </button>
              ) : (
                <button type="button" className="btn subtle" onClick={() => setFilters(DEFAULT_FILTERS)}>Filtreleri sıfırla</button>
              )}
            </div>
          ) : (
            (viewTab === "watched" ? visible.filter((c) => c.watched) : visible).map((c) => {
              const score = scoreOf(c);
              const isSelected = selected?.id === c.id;
              return (
                <article
                  key={c.id}
                  className={`card camp-card ${isSelected ? "selected" : ""}`}
                  onClick={() => openCampaign(c)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === "Enter") openCampaign(c); }}
                >
                  <div className="camp-card-media">
                    <SafeImg src={c.bannerUrl || c.thumbnail} alt={c.title} className="camp-card-banner" fallback={(c.brand || c.title || "K").slice(0, 1).toUpperCase()} />
                    <div className="camp-card-tools">
                      <button
                        type="button"
                        className={`camp-tool-btn ${c.favorite ? "on" : ""}`}
                        title={c.favorite ? "Favorilerden çıkar" : "Favorilere ekle"}
                        onClick={(e) => { e.stopPropagation(); toggleFavorite(c); }}
                      >
                        <Icon name="star" size={13} />
                      </button>
                      <button
                        type="button"
                        className={`camp-tool-btn ${compareIds.includes(c.id) ? "on" : ""}`}
                        title="Karşılaştırmaya ekle / çıkar"
                        onClick={(e) => { e.stopPropagation(); toggleCompare(c.id); }}
                      >
                        <Icon name="grid" size={13} />
                      </button>
                      <button
                        type="button"
                        className={`camp-tool-btn ${c.watched ? "on watch-on" : ""}`}
                        title={c.watched ? "İzleme listesinden çıkar" : "İzle — değişiklikleri takip et"}
                        onClick={(e) => { e.stopPropagation(); toggleWatch(c); }}
                      >
                        <Icon name="bell" size={13} />
                      </button>
                    </div>
                    <span className="camp-card-score" title="Kesit uygunluk skoru">{score}</span>
                    <span className="camp-card-rate" title={c.sourceRateLabel ? `Kaynak etiketi: ${c.sourceRateLabel}` : ""}>
                      {c.rateLabel || (c.sourceType === "ad-link" ? "Bağlantı" : "—")}
                    </span>
                    {c.avatar ? <SafeImg src={c.avatar} alt={c.brand || c.organization} className="camp-card-avatar" /> : null}
                  </div>
                  <div className="camp-card-body">
                    <div className="camp-card-title">
                      <h3>{c.title}</h3>
                      <p>
                        {c.organizationName || c.brand || c.organization || "Marka"}
                        {c.category ? ` · ${c.category}` : ""}
                        {c.daysLive ? ` · ${c.daysLive} gündür yayında` : ""}
                      </p>
                      <div className="camp-badges">
                        {c.sourceType === "ad-link" ? <span className="camp-badge mint"><Icon name="link" size={11} /> {c.sourceProvider === "whop" ? "Whop bağlantısı" : c.sourceProvider === "contentrewards" ? "Content Rewards" : "Reklam bağlantısı"}</span> : null}
                        {c.liveStatus === "gone" ? <span className="camp-badge warn"><Icon name="alert" size={11} /> Kaldırıldı</span> : null}
                        {c.isNew ? <span className="camp-badge ok">Yeni</span> : null}
                        {c.changedKeys?.length ? <span className="camp-badge warn">Değişti: {c.changedKeys.join(", ")}</span> : null}
                        {c.sourceFundedAgo ? <span className="camp-badge funded" title="Kaynağın fonlama yaşı">{c.sourceFundedAgo} önce fonlandı</span> : null}
                        {c.sourceMode && c.sourceMode !== "clipping" ? <span className="camp-badge mint">{c.sourceMode.toUpperCase()}</span> : null}
                        {c.favorite ? <span className="camp-badge fav"><Icon name="star" size={11} /> Favori</span> : null}
                        {c.watched ? <span className="camp-badge mint"><Icon name="bell" size={11} /> İzleniyor</span> : null}
                        {c.isVerified ? <span className="camp-badge ok"><Icon name="check" size={11} /> Doğrulanmış</span> : null}
                        {!c.requiresApplication ? <span className="camp-badge mint">Başvurusuz</span> : <span className="camp-badge">Başvuru gerekir</span>}
                        {c.active ? <span className="camp-badge ok">Aktif</span> : <span className="camp-badge">7 gündür sessiz</span>}
                        {c.audience ? <span className="camp-badge">{c.audience.country} ≥%{c.audience.percent}</span> : null}
                        {(c.platforms || []).slice(0, 3).map((p) => <span key={p} className="camp-badge">{p}</span>)}
                      </div>
                    </div>
                  </div>

                  <div className="camp-metrics">
                    <span><small>Kalan bütçe</small><b>{money(c.budgetLeft)}</b></span>
                    <span><small>Günlük yakma</small><b>{money(c.burnRate)}/g</b></span>
                    <span><small>Son 24s</small><b>{c.burn24h !== null && c.burn24h !== undefined ? `${money(c.burn24h)}${c.burnAcceleration ? ` · ×${c.burnAcceleration.toFixed(1)}` : ""}` : "—"}</b></span>
                    <span><small>Kalan views</small><b>{c.viewsLeft ? compact(c.viewsLeft) : "—"}</b></span>
                    <span><small>Ödeme için</small><b>{c.minViewsToPayout ? `${compact(c.minViewsToPayout)} views` : "—"}</b></span>
                    <span><small>Kreatör başına</small><b>{money(c.earningsLeftPerCreator)}</b></span>
                    <span><small>Tahmini süre</small><b>{c.burnRate > 0 ? `${Math.round(c.daysLeft)} gün` : "—"}</b></span>
                    {c.sourceSpentLabel || c.sourceTotalLabel ? (
                      <span><small>Kaynak harcama</small><b>{c.sourceSpentLabel || money(c.budgetSpent)} / {c.sourceTotalLabel || money(c.budgetTotal)}</b></span>
                    ) : null}
                  </div>
                  {c.sourceProgress !== null && c.sourceProgress !== undefined ? (
                    <div className="camp-progress" title={`Kaynak bütçe doluluğu: %${Math.round(c.sourceProgress)}`}>
                      <span style={{ width: `${clamp(c.sourceProgress, 0, 100)}%` }} />
                      <small>Kaynak doluluk %{Math.round(c.sourceProgress)}</small>
                    </div>
                  ) : null}
                  <div className="camp-card-insights" onClick={(e) => e.stopPropagation()}>
                    <div className="camp-insight-badges">
                      {c.burnEstimate?.daysLeft !== null && c.burnEstimate?.daysLeft !== undefined ? (
                        <span className="camp-insight burn" title={`Günlük bütçe tükenme: ${money(c.burnEstimate.dailyBurn)} · güven: %${Math.round((c.burnEstimate.confidence || 0) * 100)}`}>
                          {c.burnEstimate.label}
                        </span>
                      ) : null}
                      <span
                        className={`camp-insight score ${c.userScore?.score !== null && c.userScore?.score !== undefined ? "has-score" : "empty"}`}
                        title={(c.userScore?.reasons || []).join("\n") || "Kişisel performans skorun"}
                      >
                        {c.userScore?.score !== null && c.userScore?.score !== undefined
                          ? `Senin skorun: ${c.userScore.score}/100`
                          : (c.userScore?.label || "Henüz kişisel veri yok")}
                      </span>
                    </div>
                    <div className="camp-insight-actions">
                      <button
                        type="button"
                        className={`btn tiny ${c.watched ? "subtle" : "ghost"}`}
                        onClick={() => toggleWatch(c)}
                      >
                        <Icon name="bell" size={12} /> {c.watched ? "İzleniyor" : "İzle"}
                      </button>
                      <button
                        type="button"
                        className="btn tiny ghost"
                        onClick={() => addCampaignToBoard(c)}
                        title="Takip Panosu'na Keşif aşamasıyla ekle"
                      >
                        <Icon name="grid" size={12} /> Panoya ekle
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>

        <aside className="camp-detail">
          {selected ? (
            <section className="card panel camp-detail-card">
              <div className="panel-head">
                <h3><Icon name="spark" size={16} /> Kampanya detayı</h3>
                <div className="camp-filter-head-actions">
                  {(selected.sourceType === "ad-link" || selected.sourceType === "discover" || !selected.sourceType) && (selected.url || selected.id) ? (
                    <button
                      type="button"
                      className="btn tiny ghost"
                      onClick={() => rereadRules(selected)}
                      disabled={rereadBusy}
                      title="Kampanya sayfasının herkese açık kurallarını yeniden oku (otomatik tarama yapılmaz)"
                    >
                      <Icon name="refresh" size={12} /> {rereadBusy ? "Okunuyor…" : "Kuralları yeniden oku"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`btn tiny ${selected.watched ? "subtle" : "ghost"}`}
                    onClick={() => toggleWatch(selected)}
                    title="Değişikliklerde Windows bildirimi almak için izle"
                  >
                    <Icon name="bell" size={12} /> {selected.watched ? "İzleniyor" : "İzle"}
                  </button>
                  <button type="button" className={`camp-tool-btn ${selected.favorite ? "on" : ""}`} onClick={() => toggleFavorite(selected)} title={selected.favorite ? "Favorilerden çıkar" : "Favorilere ekle"}>
                    <Icon name="star" size={14} />
                  </button>
                  <span className="tiny-badge ok">Skor {scoreOf(selected)}</span>
                </div>
              </div>
              {(() => {
                const dest = campaignDestination(selected, detail);
                return (
                  <>
                    <div className="camp-hero">
                      <SafeImg src={dest.bannerUrl} alt={selected.title} className="camp-hero-banner" fallback={(dest.brand || "K").slice(0, 1).toUpperCase()} />
                      <div className="camp-hero-overlay">
                        <div className="camp-hero-brand">
                          <SafeImg src={dest.avatarUrl} alt={dest.publisherName} className="camp-hero-avatar" />
                          <div>
                            <strong>{dest.publisherName}</strong>
                            <small>{dest.publisherHandle ? `@${dest.publisherHandle}` : "Content Rewards yayıncısı"}{selected.isVerified ? " · Doğrulanmış" : ""}</small>
                          </div>
                        </div>
                        <h2 className="camp-detail-title">{selected.title}</h2>
                        <div className="camp-hero-meta">
                          <span>{selected.rateLabel}</span>
                          <span>{money(selected.budgetLeft)} kaldı</span>
                          {selected.sourceFundedAgo ? <span>{selected.sourceFundedAgo} önce fonlandı</span> : null}
                          {selected.sourceProgress !== null && selected.sourceProgress !== undefined
                            ? <span>Kaynak doluluk %{Math.round(selected.sourceProgress)}</span> : null}
                          {(dest.platforms || []).map((p) => <span key={p}>{p}</span>)}
                        </div>
                      </div>
                    </div>

                    <div className="camp-destination">
                      <div className="camp-destination-head">
                        <Icon name="link" size={15} />
                        <b>Kime / nereye gönderilir?</b>
                      </div>
                      <p>
                        {dest.isAd ? (
                          <>Bu reklam/kampanya bağlantısı <strong>{dest.publisherName}</strong> tarafından verildi.
                            Kurallar sayfadan okundu; klipleri hazırladıktan sonra katılım ve gönderim için
                            <strong> bağlantıyı açıp ilgili platformdaki güncel şartları izle.</strong> Kesit giriş/şifre istemez, otomatik yayın yapmaz.</>
                        ) : (
                          <>Bu kampanyanın sahibi <strong>{dest.publisherName}</strong>. Klipleri hazırladıktan sonra
                            Content Rewards üzerinden <strong>kampanya sayfasına</strong> girip oradan katılır ve
                            yükleyebilirsin. Kesit giriş/şifre istemez, otomatik yayın yapmaz.</>
                        )}
                      </p>
                      <div className="camp-destination-links">
                        {dest.campaignUrl ? (
                          <button type="button" className="btn tiny primary" onClick={() => openLink(dest.campaignUrl)}>
                            <Icon name="link" size={13} /> Kampanyaya git / katıl
                          </button>
                        ) : null}
                        {dest.publisherUrl ? (
                          <button type="button" className="btn tiny subtle" onClick={() => openLink(dest.publisherUrl)}>
                            <Icon name="user" size={13} /> Yayıncı profili
                          </button>
                        ) : null}
                      </div>
                      {dest.campaignUrl ? <code className="camp-destination-url">{dest.campaignUrl}</code> : null}
                    </div>
                    {rereadInfo ? (
                      <div className="camp-reread-info">
                        <Icon name={rereadInfo.changes?.length ? "check" : "info"} size={14} />
                        <div>
                          <b>{rereadInfo.message}</b>
                          {rereadInfo.changes?.length ? <small>Değişen alanlar: {rereadInfo.changes.join(", ")}</small> : null}
                          {rereadInfo.diff ? (
                            <div style={{ marginTop: 6 }}>
                              <button
                                type="button"
                                className="btn tiny subtle"
                                onClick={() => setDiffModal({
                                  title: `${selected.title} — kural farkı`,
                                  subtitle: "Yeniden okuma öncesi ve sonrası",
                                  diff: rereadInfo.diff,
                                })}
                              >
                                Yan yana kural farkını aç
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {selectedRules && (selectedRules.hashtags.length || selectedRules.keywords.length || selectedRules.duration || selectedRules.captionHint) ? (
                      <div className="camp-rules-read">
                        <div className="camp-rules-read-head"><Icon name="check" size={14} /> <b>Okunan kurallar</b></div>
                        {selectedRules.duration ? <p><small>Süre</small> {selectedRules.duration.min}-{selectedRules.duration.max} sn</p> : null}
                        {selectedRules.hashtags.length ? <p><small>Zorunlu hashtag</small> {selectedRules.hashtags.join(" ")}</p> : null}
                        {selectedRules.keywords.length ? <p><small>Anahtar kelime</small> {selectedRules.keywords.slice(0, 8).join(", ")}</p> : null}
                        {selectedRules.captionHint ? <p><small>Caption</small> {selectedRules.captionHint}</p> : null}
                      </div>
                    ) : null}
                  </>
                );
              })()}

              <div className="camp-detail-stats">
                <Stat label="Oran" value={selected.rateLabel} />
                <Stat label="Kalan" value={money(selected.budgetLeft)} hint={`/${money(selected.budgetTotal)}`} />
                <Stat label="Kalan views" value={selected.viewsLeft ? compact(selected.viewsLeft) : "—"} />
                <Stat label="Kreatör" value={compact(selected.creatorCount)} hint={`${compact(selected.submissionCount)} klip`} />
              </div>

              {detailBusy ? (
                <p className="camp-detail-loading"><span className="spin tiny-spin" /> Kurallar ve kaynak bağlantılarını okunuyor…</p>
              ) : null}

              <div className="camp-detail-brief">
                <b>Kurallar / brief</b>
                <p>{(detail?.description || selected.description || "Açıklama yok.").slice(0, 2600)}</p>
              </div>

              <div className="camp-local-video">
                <div className="camp-local-video-head">
                  <div>
                    <b><Icon name="folder" size={13} /> Yerel video seç</b>
                    <small>Bilgisayarındaki bir videoyu bu kampanyanın kurallarıyla kliplenebilirsin; bağlantı gerekmez.</small>
                  </div>
                  <button type="button" className="btn tiny subtle" onClick={pickLocalVideo} disabled={localVideoBusy}>
                    <Icon name="folder" size={12} /> {localVideoBusy ? "Seçiliyor…" : "Video dosyası seç"}
                  </button>
                </div>
                {localVideo ? (
                  <div className="camp-local-chip" title={localVideo.path}>
                    <Icon name="check" size={13} />
                    <span>{localVideo.name}{localVideo.duration ? ` · ${Math.round(localVideo.duration)} sn` : ""}</span>
                    <button type="button" className="icon-btn" onClick={() => setLocalVideo(null)} title="Yerel videoyu kaldır"><Icon name="x" size={12} /></button>
                  </div>
                ) : null}
              </div>

              <div className="field camp-source-field">
                <label>Kaynak video bağlantısı {localVideo ? "(yerel video seçiliyse kullanılmaz)" : ""}</label>
                <input
                  value={sourceUrl}
                  onChange={(e) => { setSourceUrl(e.target.value); if (e.target.value.trim()) setLocalVideo(null); }}
                  placeholder="https://www.youtube.com/watch?v=…"
                  spellCheck={false}
                />
                <p className="field-note">
                  {selected.sourceType === "ad-link"
                    ? "Reklam/kampanya kuralları okundu. Şimdi yukarıdan yerel video seç veya kliplenecek kaynak videonun bağlantısını yapıştır (reklam sayfası değil)."
                    : "Kampanya sayfasındaki referans/örnek bağlantılar otomatik listelenir; yerel video da seçebilir veya kendi bağlantını yapıştırabilirsin."}
                </p>
              </div>

              {selectedLinks.length ? (
                <div className="camp-links">
                  <small>Bulunan bağlantılar</small>
                  {selectedLinks.map((link, i) => (
                    <button
                      key={link}
                      type="button"
                      className={`camp-link ${sourceUrl === link ? "active" : ""}`}
                      onClick={() => setSourceUrl(link)}
                      title={link}
                    >
                      <Icon name="link" size={12} /> <span>{i + 1}. {link.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="camp-detail-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || runBusy || (!sourceUrl.trim() && !localVideo?.path)}
                  onClick={() => produce(selected)}
                >
                  <Icon name="play" size={15} /> Kampanya için klip üret
                </button>
                <button
                  type="button"
                  className="btn subtle"
                  disabled={busy || (!sourceUrl.trim() && !localVideo?.path)}
                  onClick={() => produce(selected, true)}
                >
                  <Icon name="settings" size={15} /> Ayarlara uygula
                </button>
              </div>
              <div className="camp-assistant card panel">
                <div className="panel-head">
                  <h3><Icon name="spark" size={16} /> Kampanya Asistanı</h3>
                  <span className="tiny-badge">yerel</span>
                </div>
                <p className="panel-copy">Kuralları özetler, en çok izlenen örnekleri çıkarır ve 5 video planı üretir. Hesap/API gerekmez.</p>
                <div className="camp-ask-row">
                  <input
                    value={ask}
                    onChange={(e) => setAsk(e.target.value)}
                    placeholder="Örn: Bu kampanyanın kurallarını özetle ve 5 video fikri ver"
                    onKeyDown={(e) => { if (e.key === "Enter") runAssistant(); }}
                  />
                  <button type="button" className="btn primary" onClick={() => runAssistant()}>Sor</button>
                </div>
                <div className="camp-quick-asks">
                  {[
                    "Kuralları özetle",
                    "En çok kazandıran videoları analiz et",
                    "Bana 5 video ver",
                    "Başlık açıklama hashtag üret",
                  ].map((q) => (
                    <button key={q} type="button" className="chip" onClick={() => runAssistant(q)}>{q}</button>
                  ))}
                </div>

                {answer?.sections?.map((section, idx) => (
                  <div className="camp-answer-section" key={`${section.type}-${idx}`}>
                    <b>{section.title}</b>
                    {section.lines ? <ul className="camp-answer-lines">{section.lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : null}
                    {section.brief ? <details className="camp-brief-details"><summary>Tam brief</summary><p>{section.brief}</p></details> : null}
                    {section.type === "top" ? (
                      section.items?.length ? (
                        <div className="camp-top-clips">
                          {section.items.map((c) => (
                            <button key={`${c.rank}-${c.postUrl}`} type="button" className="camp-link" onClick={() => { if (c.videoUrl || c.postUrl) setSourceUrl(c.videoUrl || c.postUrl); }} title={c.postUrl || c.videoUrl || ""}>
                              <span className="camp-rank">#{c.rank}</span>
                              <span>{c.title}</span>
                              <small>{compact(c.views)} izlenme</small>
                            </button>
                          ))}
                        </div>
                      ) : <p className="field-note">{section.note}</p>
                    ) : null}
                    {section.note && section.items?.length ? <p className="field-note">{section.note}</p> : null}
                    {section.type === "find" && section.items?.length ? (
                      <div className="camp-top-clips">
                        {section.items.map((c) => (
                          <button key={c.id} type="button" className="camp-link" onClick={() => { const found = items.find((x) => x.id === c.id); if (found) openCampaign(found); }}>
                            <span className="camp-rank">{c.score || ""}</span>
                            <span>{c.title}</span>
                            <small>{c.rate} · {c.left}</small>
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {section.type === "plans" ? (
                      <div className="camp-plans">
                        {(section.items || []).map((plan) => (
                          <div className="camp-plan" key={plan.id}>
                            <div className="camp-plan-head">
                              <strong>{plan.name}</strong>
                              <span>{plan.duration} sn</span>
                            </div>
                            <p className="camp-plan-why">{plan.why}</p>
                            <p><b>Hook:</b> {plan.hook}</p>
                            <p><b>Başlık:</b> {plan.title}</p>
                            <p><b>Açıklama:</b> {plan.caption}</p>
                            <p><b>Hashtag:</b> {(plan.hashtags || []).join(" ")}</p>
                            {plan.sourceUrl ? <p className="camp-plan-source" title={plan.sourceUrl}><b>Kaynak:</b> {plan.sourceUrl.replace(/^https?:\/\/(www\.)?/, "").slice(0, 56)}</p> : null}
                            <div className="camp-plan-actions">
                              <button type="button" className="btn tiny subtle" onClick={() => copyPlan(plan)}>Kopyala</button>
                              <button type="button" className="btn tiny ghost" onClick={() => applyPlan(plan)}>Ayarları uygula</button>
                              {plan.sourceUrl ? <button type="button" className="btn tiny primary" disabled={busy || runBusy} onClick={() => produce(selected, false, plan.sourceUrl)}>Bu kaynakla üret</button> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section className="card panel camp-empty">
              <Icon name="spark" size={22} />
              <h3>Kampanya seç</h3>
              <p>İncelemek ve kliplerini üretmek için listeden bir kampanya seç. Aşağıdan asistanla da kampanya arayabilirsin.</p>
              <div className="camp-assistant camp-assistant-inline">
                <div className="camp-ask-row">
                  <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Örn: oyun kampanyası bul / Whop linki yapıştır" onKeyDown={(e) => { if (e.key === "Enter") runAssistant(); }} />
                  <button type="button" className="btn primary" onClick={() => runAssistant()}>Sor</button>
                </div>
                {answer?.sections?.map((section, idx) => (
                  <div className="camp-answer-section" key={`${section.type}-${idx}`}>
                    <b>{section.title}</b>
                    {section.lines ? <ul className="camp-answer-lines">{section.lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : null}
                    {section.type === "find" && section.items?.length ? (
                      <div className="camp-top-clips">
                        {section.items.map((c) => (
                          <button key={c.id} type="button" className="camp-link" onClick={() => { const found = items.find((x) => x.id === c.id); if (found) openCampaign(found); }}>
                            <span>{c.title}</span>
                            <small>{c.rate} · {c.left}</small>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
      </>
      ) : null}

      {viewTab === "board" ? (
        <div className="board-wrap">
          <section className="card panel board-summary-panel">
            <div className="panel-head">
              <h3><Icon name="grid" size={16} /> Kampanya takip panosu</h3>
              <div className="camp-filter-head-actions">
                <button type="button" className="btn tiny ghost" onClick={loadBoard} disabled={boardBusy}>
                  <Icon name="refresh" size={12} /> Yenile
                </button>
                <button type="button" className="btn tiny subtle" onClick={() => setBoardCsvOpen((v) => !v)}>
                  <Icon name="upload" size={12} /> CSV içe aktar
                </button>
              </div>
            </div>
            <p className="panel-copy">
              Aşamalar: Keşif → Kuyrukta → Kesildi → Yüklendi → Ödeme bekleniyor → Ödendi / Reddedildi.
              Yayın linki, görüntülenme ve ödemeyi sen girersin; “Senin skorun” bu gerçek verilerden hesaplanır. Otomatik yükleme yoktur.
            </p>
            {board?.summary ? (
              <div className="board-summary">
                <Stat label="Toplam kart" value={board.summary.total} hint={`${board.summary.postedCount || 0} yayında`} />
                <Stat
                  label="Onay oranı"
                  value={board.summary.approvalRate !== null && board.summary.approvalRate !== undefined ? `%${Math.round(board.summary.approvalRate * 100)}` : "—"}
                  hint={`${board.summary.approvedCount || 0} uygun · ${board.summary.rejectedCount || 0} red`}
                />
                <Stat label="Toplam görüntülenme" value={compact(board.summary.totalViews || 0)} hint={`ort. ${compact(Math.round(board.summary.avgViews || 0))}`} />
                <Stat label="Ödenen" value={`$${(board.summary.paidTotal || 0).toFixed(2)}`} hint="ödendi aşaması" />
                <Stat label="Bekleyen ödeme" value={`$${(board.summary.pendingTotal || 0).toFixed(2)}`} hint="ödeme bekleniyor" />
              </div>
            ) : null}
            <div className="board-manual-add">
              <input
                value={boardNewTitle}
                onChange={(e) => setBoardNewTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addManualBoardCard(); }}
                placeholder="Manuel kart ekle: kampanya adı yaz…"
              />
              <button type="button" className="btn subtle" onClick={addManualBoardCard} disabled={!boardNewTitle.trim()}>
                <Icon name="plus" size={14} /> Keşif aşamasına ekle
              </button>
            </div>
            {boardCsvOpen ? (
              <div className="board-csv-box">
                <textarea
                  rows={4}
                  value={boardCsv}
                  onChange={(e) => setBoardCsv(e.target.value)}
                  placeholder={"Kampanya; Link; Görüntülenme; Ödeme; Aşama\nÖrnek Kampanya; https://tiktok.com/@ben/video/123; 25000; 25; Yüklendi"}
                  spellCheck={false}
                />
                <div className="camp-import-actions">
                  <button type="button" className="btn primary" onClick={importBoardCsv} disabled={boardBusy || !boardCsv.trim()}>
                    {boardBusy ? "Aktarılıyor…" : "CSV'yi içe aktar"}
                  </button>
                </div>
              </div>
            ) : null}
            {boardMsg ? <p className="data-message">{boardMsg}</p> : null}
          </section>

          <div className="board-grid">
            {(board?.stages || []).map((stage) => {
              const colItems = (board?.items || []).filter((i) => i.stage === stage.id);
              return (
                <div key={stage.id} className="board-col">
                  <div className="board-col-head" style={{ borderTopColor: stage.color || "var(--accent)" }}>
                    <span className="board-col-dot" style={{ background: stage.color || "#8b95a5" }} />
                    <b>{stage.label}</b>
                    <span className="board-count">{colItems.length}</span>
                  </div>
                  <div className="board-col-body">
                    {colItems.length ? colItems.map((item) => (
                      <BoardCard
                        key={item.id}
                        item={item}
                        stages={board?.stages || []}
                        onPatch={patchBoardItem}
                        onRemove={removeBoardItem}
                        onOpenCampaign={openCampaignById}
                      />
                    )) : <p className="board-empty">Boş</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <DiffModal modal={diffModal} onClose={() => setDiffModal(null)} />
    </div>
  );
}
