import React, { useCallback, useEffect, useState } from "react";
import Icon from "../lib/icons.jsx";
import { Toggle } from "../components/UI.jsx";

const api = window.kesit;

const TABS = [
  { id: "ai", label: "AI servisleri", icon: "spark" },
  { id: "publish", label: "Yayın hesapları", icon: "download" },
  { id: "browser", label: "Tarayıcı oturumları", icon: "link" },
  { id: "profiles", label: "Yerel profiller", icon: "settings" },
];

const AI_PROVIDERS = [
  { value: "local", name: "Gömülü ajan — kurulum yok (varsayılan)" },
  { value: "ollama", name: "Ollama — yerel, ücretsiz" },
  { value: "gemini", name: "Google Gemini — ücretsiz kota" },
  { value: "openai", name: "OpenAI" },
  { value: "openrouter", name: "OpenRouter" },
  { value: "groq", name: "Groq — ücretsiz kota" },
];

const PLATFORMS = [
  { value: "tiktok", name: "TikTok" },
  { value: "youtube", name: "YouTube Shorts" },
  { value: "instagram", name: "Instagram Reels" },
  { value: "facebook", name: "Facebook Reels" },
  { value: "x", name: "X" },
  { value: "other", name: "Diğer" },
];

const BROWSERS = [
  { value: "chrome", name: "Chrome" },
  { value: "edge", name: "Edge" },
  { value: "firefox", name: "Firefox" },
  { value: "brave", name: "Brave" },
];

const COLORS = ["#7c5cff", "#00c2a8", "#ff6b6b", "#f5b700", "#3b82f6", "#ec4899"];

const emptyFor = (kind) => {
  if (kind === "ai") return { provider: "gemini", name: "", apiKey: "", model: "", visionModel: "", url: "http://127.0.0.1:11434", enabled: true };
  if (kind === "publish") return { platform: "tiktok", name: "", handle: "", notes: "", enabled: true };
  if (kind === "browser") return { name: "", browser: "chrome", profile: "Default", enabled: true };
  return { name: "", color: COLORS[0] };
};

function maskKey(key) {
  const s = String(key || "");
  if (!s) return "—";
  return s.length <= 8 ? "••••" : `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export default function Accounts({ notify }) {
  const [tab, setTab] = useState("ai");
  const [data, setData] = useState({ ai: [], publish: [], browser: [], profiles: [], activeProfileId: "" });
  const [draft, setDraft] = useState(emptyFor("ai"));
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const list = await api.accountsList();
      setData(list || {});
    } catch (error) {
      notify?.(error?.message || "Hesaplar okunamadı", "bad");
    }
  }, [notify]);

  useEffect(() => { refresh(); }, [refresh]);

  const switchTab = (id) => {
    setTab(id);
    setDraft(emptyFor(id));
    setEditing(null);
    setTestResult(null);
  };

  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const save = async () => {
    setBusy(true);
    try {
      if (tab === "ai") {
        if (!draft.name?.trim()) { notify?.("Hesap adı gir", "bad"); return; }
        if (draft.provider !== "ollama" && draft.provider !== "local" && !draft.apiKey?.trim()) {
          notify?.("API anahtarı gir", "bad"); return;
        }
      } else if (!draft.name?.trim()) {
        notify?.("Ad gir", "bad"); return;
      }
      const response = await api.accountsSave(tab, editing ? { ...draft, id: editing } : draft);
      if (!response?.ok) throw new Error(response?.message || "Kaydedilemedi");
      if (tab === "publish" || tab === "browser") {
        const check = await api.accountsValidate(tab, response.item);
        if (!check?.ok) notify?.(check?.message || "Doğrulanamadı", "bad");
      }
      notify?.(editing ? "Hesap güncellendi" : "Hesap eklendi", "ok");
      setDraft(emptyFor(tab));
      setEditing(null);
      await refresh();
    } catch (error) {
      notify?.(String(error?.message || error), "bad");
    } finally {
      setBusy(false);
    }
  };

  const edit = (item) => {
    setEditing(item.id);
    setDraft({ ...emptyFor(tab), ...item });
    setTestResult(null);
  };

  const remove = async (id) => {
    await api.accountsRemove(tab, id);
    if (editing === id) { setEditing(null); setDraft(emptyFor(tab)); }
    await refresh();
    notify?.("Hesap silindi", "ok");
  };

  const test = async (account) => {
    setBusy(true);
    try {
      const result = await api.accountsTest(account);
      setTestResult(result);
      notify?.(result?.message || "Test tamamlandı", result?.ok ? "ok" : "bad");
    } catch (error) {
      setTestResult({ ok: false, message: String(error?.message || error) });
    } finally {
      setBusy(false);
    }
  };

  const items = data[tab] || [];

  return (
    <div className="settings-page-app">
      <header className="page-head simple">
        <div className="page-head-titles">
          <span className="eyebrow"><Icon name="settings" size={14} /> Bağlantılar</span>
          <h1>Hesaplar</h1>
          <p>AI servisleri, yayın hesapları ve oturumlar. Tüm bilgiler yalnızca bu bilgisayarda saklanır.</p>
        </div>
      </header>

      <div className="settings-tabs">
        {TABS.map((item) => (
          <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => switchTab(item.id)}>
            <Icon name={item.icon} size={15} /> {item.label}
          </button>
        ))}
      </div>

      <div className="settings-pane">
        <section className="card">
          <div className="panel-head">
            <h3><Icon name={TABS.find((t) => t.id === tab)?.icon || "plus"} size={16} />
              {editing ? "Hesabı düzenle" : "Yeni hesap ekle"}</h3>
          </div>

          {tab === "ai" ? (
            <>
              <div className="two-col">
                <div className="field">
                  <label>Sağlayıcı</label>
                  <select value={draft.provider} onChange={(e) => update({ provider: e.target.value })}>
                    {AI_PROVIDERS.map((p) => <option key={p.value} value={p.value}>{p.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Hesap adı</label>
                  <input value={draft.name || ""} placeholder="örn. Kişisel Gemini" onChange={(e) => update({ name: e.target.value })} />
                </div>
              </div>
              {(draft.provider === "ollama" || draft.provider === "local") ? (
                <div className="field">
                  <label>Ollama adresi</label>
                  <input value={draft.url || ""} placeholder="http://127.0.0.1:11434" onChange={(e) => update({ url: e.target.value })} />
                  <p className="field-note">Gömülü ajan seçilirse kurulum gerekmez; Ollama varsa otomatik kullanılır.</p>
                </div>
              ) : (
                <>
                  <div className="field">
                    <label>API anahtarı</label>
                    <input type="password" value={draft.apiKey || ""} placeholder="••••••••" onChange={(e) => update({ apiKey: e.target.value })} />
                    <p className="field-note">Anahtar yalnızca bu bilgisayardaki accounts.json dosyasında tutulur.</p>
                  </div>
                  <div className="two-col">
                    <div className="field">
                      <label>Metin modeli</label>
                      <input value={draft.model || ""} placeholder="gemini-2.0-flash / gpt-4o-mini" onChange={(e) => update({ model: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>Görüntü modeli <small>(opsiyonel)</small></label>
                      <input value={draft.visionModel || ""} placeholder="görüntü destekleyen model" onChange={(e) => update({ visionModel: e.target.value })} />
                    </div>
                  </div>
                </>
              )}
              <Toggle label="Etkin" hint="Kapalı hesaplar ajan tarafından kullanılmaz." checked={draft.enabled !== false} onChange={(v) => update({ enabled: v })} />
            </>
          ) : null}

          {tab === "publish" ? (
            <>
              <div className="two-col">
                <div className="field">
                  <label>Platform</label>
                  <select value={draft.platform} onChange={(e) => update({ platform: e.target.value })}>
                    {PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Hesap adı</label>
                  <input value={draft.name || ""} placeholder="örn. Ana kanal" onChange={(e) => update({ name: e.target.value })} />
                </div>
              </div>
              <div className="field">
                <label>Kullanıcı adı / bağlantı</label>
                <input value={draft.handle || ""} placeholder="@kullanadi" onChange={(e) => update({ handle: e.target.value })} />
              </div>
              <div className="field">
                <label>Not</label>
                <input value={draft.notes || ""} placeholder="Yükleme tercihleri, marka adı…" onChange={(e) => update({ notes: e.target.value })} />
              </div>
              <p className="field-note">Kesit otomatik yükleme yapmaz; klibi ve yayın kitini hazırlar, hesap bilgisini paylaşımda kullanır.</p>
            </>
          ) : null}

          {tab === "browser" ? (
            <>
              <div className="two-col">
                <div className="field">
                  <label>Profil adı</label>
                  <input value={draft.name || ""} placeholder="örn. TikTok girişli oturum" onChange={(e) => update({ name: e.target.value })} />
                </div>
                <div className="field">
                  <label>Tarayıcı</label>
                  <select value={draft.browser} onChange={(e) => update({ browser: e.target.value })}>
                    {BROWSERS.map((b) => <option key={b.value} value={b.value}>{b.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Tarayıcı profili</label>
                <input value={draft.profile || ""} placeholder="Default / Profile 1" onChange={(e) => update({ profile: e.target.value })} />
                <p className="field-note">Giriş isteyen canlı yayınlar için yt-dlp bu oturumun çerezlerini otomatik kullanır. Kaydettiğinde ayarlara da işlenir; çerezler dışarı gönderilmez.</p>
              </div>
            </>
          ) : null}

          {tab === "profiles" ? (
            <>
              <div className="field">
                <label>Profil adı</label>
                <input value={draft.name || ""} placeholder="örn. Kişisel / İş" onChange={(e) => update({ name: e.target.value })} />
              </div>
              <div className="field">
                <label>Renk</label>
                <div className="color-row">
                  {COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`color-dot ${draft.color === color ? "active" : ""}`}
                      style={{ background: color }}
                      onClick={() => update({ color })}
                      aria-label={color}
                    />
                  ))}
                </div>
              </div>
              <p className="field-note">Profiller yalnızca bu bilgisayardadır; bulut senkronu veya giriş yoktur.</p>
            </>
          ) : null}

          <div className="row-actions">
            <button type="button" className="btn primary" onClick={save} disabled={busy}>
              <Icon name="check" size={15} /> {editing ? "Güncelle" : "Ekle"}
            </button>
            {editing ? (
              <button type="button" className="btn ghost" onClick={() => { setEditing(null); setDraft(emptyFor(tab)); }}>Vazgeç</button>
            ) : null}
          </div>
        </section>

        {testResult ? (
          <section className={`card ${testResult.ok ? "ok-card" : "danger-card"}`}>
            <div className="kv-list"><div><span>Bağlantı testi</span><b>{testResult.message}</b></div></div>
          </section>
        ) : null}

        <section className="card">
          <div className="panel-head">
            <h3>Kayıtlı hesaplar</h3>
            <span className="tiny-badge">{items.length}</span>
          </div>
          {items.length ? (
            <div className="account-list">
              {items.map((item) => (
                <div className="account-row" key={item.id}>
                  <span className="account-avatar" style={{ background: item.color || undefined }}>
                    {item.color ? item.name?.[0]?.toLocaleUpperCase("tr-TR") : <Icon name={tab === "ai" ? "spark" : tab === "publish" ? "download" : "link"} size={15} />}
                  </span>
                  <div className="account-main">
                    <b>{item.name || item.provider || item.platform || "Hesap"}</b>
                    <small>
                      {tab === "ai" ? `${item.provider} · ${maskKey(item.apiKey)} · ${item.enabled === false ? "kapalı" : "etkin"}`
                        : tab === "publish" ? `${item.platform} · ${item.handle || "—"}`
                          : tab === "browser" ? `${item.browser} · ${item.profile || "Default"}`
                            : data.activeProfileId === item.id ? "aktif profil" : "profils"}
                    </small>
                  </div>
                  <div className="account-actions">
                    {tab === "ai" ? (
                      <button type="button" className="btn tiny ghost" onClick={() => test(item)} disabled={busy}>Test et</button>
                    ) : null}
                    {tab === "profiles" && data.activeProfileId !== item.id ? (
                      <button type="button" className="btn tiny subtle" onClick={async () => { await api.accountsActive(item.id); await refresh(); }}>Aktif yap</button>
                    ) : null}
                    <button type="button" className="btn tiny ghost" onClick={() => edit(item)}>Düzenle</button>
                    <button type="button" className="btn tiny ghost danger-text" onClick={() => remove(item.id)}>Sil</button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="panel-copy">Henüz hesap eklenmedi. Yukarıdaki formu kullanarak ekleyebilirsin.</p>
          )}
        </section>
      </div>
    </div>
  );
}
