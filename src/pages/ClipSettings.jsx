import React, { useMemo, useState } from "react";
import Icon from "../lib/icons.jsx";
import { Phone, Chips, Toggle, Slider } from "../components/UI.jsx";
import {
  ASPECTS, CAPTION_FONTS, CAPTION_PRESETS, CAPTION_STYLES, COUNTS, EXPORT_PRESETS, LANGUAGES, LAYOUTS, LENGTHS, LIVE_LENGTHS, LOOKS, MODELS, POSITIONS, PRESET_TEMPLATES,
} from "../lib/constants.js";
import { baseName, fmtDuration, shortName } from "../lib/format.js";

const CAM_LAYOUTS = [
  { value: "top", label: "Kam üstte" },
  { value: "bottom", label: "Kam altta" },
  { value: "only", label: "Sadece oyun" },
];

const SIGNATURES = [
  { value: "off", label: "Kapalı" },
  { value: "text", label: "Metin" },
  { value: "logo", label: "Logo" },
];

const LOGO_POSITIONS = [
  { value: "top-left", label: "Üst sol" },
  { value: "top-right", label: "Üst sağ" },
  { value: "bottom-left", label: "Alt sol" },
  { value: "bottom-right", label: "Alt sağ" },
];

export default function ClipSettings({ source, settings, update, onBack, onStart, onNewVideo, env, onPickAsset }) {
  const [tab, setTab] = useState(settings.layout || "irl");
  const [playing, setPlaying] = useState(true);
  const [zones, setZones] = useState(false);
  const [modelBusy, setModelBusy] = useState("");

  const model = MODELS.find((item) => item.value === settings.model) || MODELS[0];
  const aspect = settings.aspect;
  const previewVideo = source?.kind === "file" && source?.path && window.kesit
    ? window.kesit.mediaUrl(source.path)
    : null;

  const captionText = useMemo(() => {
    if (settings.captionStyle === "karaoke" || settings.captionStyle === "karaoke-pro") return "bu cümle kelime kelime";
    if (settings.captionStyle === "minimal" || settings.captionStyle === "documentary") return "Sade bir cümle görünümü";
    return "BÜYÜK HABER BURADA";
  }, [settings.captionStyle]);

  const activeCaptionPreset = CAPTION_PRESETS.find((preset) =>
    Object.entries(preset.patch).every(([key, value]) => settings[key] === value)
  )?.id;

  const summary = [
    ...(source?.platform?.name ? [source.platform.name] : []),
    ...(source?.kind === "live" ? [`Canlı · ${Math.max(1, Math.round((Number(settings.liveSeconds) || 180) / 60))} dk kayıt`] : []),
    settings.clipLength ? `${settings.clipLength} sn` : "Otomatik uzunluk",
    settings.clipCount ? `${settings.clipCount} klip` : "Otomatik sayı",
    aspect,
    settings.resolution,
  ];

  const pickLayout = (id) => {
    setTab(id);
    update({ layout: id });
  };

  const pickAsset = async (kind, key) => {
    const file = await onPickAsset?.(kind);
    if (file) update({ [key]: file });
  };

  const allPresets = [...PRESET_TEMPLATES, ...(settings.presets || [])];

  const applyPreset = (patch) => {
    if (patch.layout) setTab(patch.layout);
    update(patch);
  };

  const PRESET_KEYS = [
    "model", "language", "clipCount", "clipLength", "aspect", "resolution", "layout",
    "captions", "captionStyle", "captionPosition", "captionSize", "captionOpacity",
    "captionFont", "captionColor", "captionHighlight", "captionShadow", "captionTarget",
    "wordsPerLine", "coverTitle", "coverTitleText", "endCard", "endCardText", "endCardSeconds",
    "faceFollow", "look", "grain", "masterAudio", "denoise", "motion", "hookTitle", "encoder",
    "sceneDetect", "sceneThreshold", "silenceTrim", "silenceThresholdDb",
  ];

  const savePreset = () => {
    const fallback = `Şablon ${(settings.presets || []).length + 1}`;
    const name = (window.prompt("Şablon adı", fallback) || "").trim();
    if (!name) return;
    const patch = {};
    for (const key of PRESET_KEYS) {
      if (settings[key] !== undefined) patch[key] = settings[key];
    }
    const preset = { id: `p-${Date.now()}`, name: name.slice(0, 24), patch };
    update({ presets: [...(settings.presets || []), preset] });
  };

  const removePreset = (id) => {
    update({ presets: (settings.presets || []).filter((preset) => preset.id !== id) });
  };

  const installModel = async (name) => {
    if (!window.kesit?.modelInstall) return;
    setModelBusy(name);
    try {
      const response = await window.kesit.modelInstall(name);
      if (!response?.ok) window.alert(response?.message || "Model indirilemedi.");
    } finally {
      setModelBusy("");
    }
  };

  return (
    <div className="settings-page">
      <header className="page-head">
        <button type="button" className="btn ghost round" onClick={onBack} aria-label="Geri">
          <Icon name="chevron" size={18} className="flip" />
        </button>
        <div className="page-head-titles">
          <h1>Klip ayarları</h1>
          <p>Telefonun üstündeki şablonu seç, gerisini istersen elle ayarla.</p>
        </div>
        <div className="page-head-actions">
          <span className="source-chip" title={source?.title || source?.name}>
            <Icon name={source?.kind === "file" ? "film" : source?.kind === "live" ? "zap" : "link"} size={14} />
            {shortName(source?.title || source?.name || "Video", 34)}
          </span>
          <button type="button" className="btn ghost" onClick={onNewVideo}>
            <Icon name="plus" size={15} /> Yeni video
          </button>
        </div>
      </header>

      {source?.kind === "live" ? (
        <div className="card live-banner">
          <span className="live-dot" />
          <div className="live-banner-copy">
            <b>Canlı yayın modu</b>
            <span>Yayın anlık olarak kaydedilir; kayıt bitince klipler ve metinler otomatik hazırlanır.</span>
          </div>
          <div className="live-banner-chips">
            <label>Kayıt süresi</label>
            <Chips
              options={LIVE_LENGTHS}
              value={Number(settings.liveSeconds) || 180}
              onChange={(value) => update({ liveSeconds: value })}
            />
          </div>
        </div>
      ) : null}

      <section className="card preset-bar">
        <div className="preset-bar-head">
          <h3><Icon name="grid" size={16} /> Hazır şablon</h3>
          <div className="preset-head-actions">
            <span className="tiny-badge">Tek tıkla</span>
            <button type="button" className="btn tiny ghost" onClick={savePreset}>
              <Icon name="plus" size={13} /> Şablon olarak kaydet
            </button>
          </div>
        </div>
        <div className="preset-chips">
          {allPresets.map((preset) => (
            preset.id.startsWith("p-") ? (
              <span key={preset.id} className="preset-chip custom">
                <button
                  type="button"
                  className="preset-apply"
                  onClick={() => applyPreset(preset.patch)}
                  title="Kendi şablonunu uygula"
                >
                  <Icon name="spark" size={13} />
                  {preset.name}
                </button>
                <button
                  type="button"
                  className="preset-del"
                  onClick={() => removePreset(preset.id)}
                  aria-label="Şablonu sil"
                  title="Şablonu sil"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            ) : (
              <button
                key={preset.id}
                type="button"
                className="preset-chip"
                onClick={() => applyPreset(preset.patch)}
                title="Hazır şablon"
              >
                {preset.name}
              </button>
            )
          ))}
        </div>
      </section>

      <section className="card preset-bar export-preset-bar">
        <div className="preset-bar-head">
          <h3><Icon name="sparkle" size={16} /> Yayın platformu</h3>
          <div className="preset-head-actions">
            <span className="tiny-badge">Render öncesi uygulanır</span>
          </div>
        </div>
        <div className="preset-chips">
          {EXPORT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-chip ${settings.exportPreset === preset.id ? "active" : ""}`}
              title={preset.hint}
              onClick={() => {
                update({ ...preset.patch, exportPreset: preset.id });
                if (preset.patch.layout) setTab(preset.patch.layout);
              }}
            >
              {preset.name}
            </button>
          ))}
        </div>
        <p className="field-note">
          Seçim oranı, çözünürlüğü, altyazı stilini ve kapak ayarını birlikte değiştirir. Dosya adı şablonu Sonuçlar sayfasındadır.
        </p>
      </section>

      <div className="settings-grid">
        <div className="settings-col">
          <section className="card panel">
            <div className="panel-head">
              <h3><Icon name="cpu" size={16} /> Motor</h3>
              <span className="tiny-badge">Yerel PC</span>
            </div>

            <div className="field">
              <label>Konuşma modeli</label>
              <select value={settings.model} onChange={(event) => update({ model: event.target.value })}>
                {MODELS.map((item) => (
                  <option key={item.value} value={item.value}>{item.name} — {item.tag}</option>
                ))}
              </select>
              <p className="field-note">{model.size} indirme · ~{model.ram} RAM · {model.note}</p>
              {env?.models?.[settings.model] === false ? (
                <div className="model-missing">
                  <span>Bu model pakette yok. Kullanmak için indir (internet gerekir).</span>
                  <button
                    type="button"
                    className="btn tiny subtle"
                    onClick={() => installModel(settings.model)}
                    disabled={Boolean(modelBusy)}
                  >
                    {modelBusy === settings.model ? "İndiriliyor…" : "Modeli indir"}
                  </button>
                </div>
              ) : null}
            </div>

            <div className="field">
              <label>Konuşulan dil</label>
              <select value={settings.language} onChange={(event) => update({ language: event.target.value })}>
                {LANGUAGES.map((item) => (
                  <option key={item.value} value={item.value}>{item.name}</option>
                ))}
              </select>
            </div>

            <div className="engine-status">
              <span className={`dot ${env?.ffmpeg?.ok ? "ok" : "bad"}`} />
              FFmpeg {env?.ffmpeg?.ok ? "hazır" : "bulunamadı"}
              <span className="sep" />
              <span className={`dot ${env?.python?.ok ? "ok" : "bad"}`} />
              Whisper {env?.python?.ok ? "hazır" : "eksik"}
            </div>
          </section>

          <section className="card panel">
            <div className="panel-head">
              <h3><Icon name="grid" size={16} /> Düzen</h3>
            </div>

            <div className="template-tabs">
              {LAYOUTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={tab === item.id ? "active" : ""}
                  onClick={() => pickLayout(item.id)}
                >
                  <b>{item.name}</b>
                  <span>{item.desc}</span>
                </button>
              ))}
            </div>

            <div className="field">
              <label>Kamera yerleşimi</label>
              <Chips
                options={CAM_LAYOUTS}
                value={settings.camLayout || "top"}
                onChange={(value) => update({ camLayout: value })}
              />
            </div>

            <div className="field">
              <label>Şekil</label>
              <div className="shape-grid">
                {ASPECTS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`shape ${settings.aspect === item.value ? "active" : ""}`}
                    onClick={() => update({ aspect: item.value })}
                  >
                    <span className={`shape-box s-${item.value.replace(":", "-")}`} />
                    <b>{item.label}</b>
                    <small>{item.hint}</small>
                  </button>
                ))}
              </div>
            </div>

            <Toggle
              label="Yüzü takip et"
              hint="Kadraj konuşan kişiye ortalanır."
              checked={settings.faceFollow}
              onChange={(value) => update({ faceFollow: value })}
            />

            <div className="field">
              <label>Aktif konuşmacı kadrajı</label>
              <select
                value={settings.reframe || "auto"}
                onChange={(event) => update({ reframe: event.target.value })}
              >
                <option value="auto">Otomatik — konuşan kişiye yakınlaş</option>
                <option value="speaker">Konuşmacıya odaklan (güçlü)</option>
                <option value="split">Bölünmüş ekran — konuşmacı + içerik</option>
                <option value="off">Kapalı — sabit kadraj</option>
              </select>
              <p className="field-note">Yüz algılama açıkken konuşan kişiyi takip eder; sohbet sinyaliyle birlikte kullanılabilir.</p>
            </div>
          </section>
        </div>

        <div className="settings-col">
          <section className="card panel">
            <div className="panel-head">
              <h3><Icon name="scissors" size={16} /> Klipler</h3>
            </div>

            <div className="field">
              <label>Uzunluk</label>
              <Chips options={LENGTHS} value={settings.clipLength} onChange={(value) => update({ clipLength: value })} />
            </div>

            <div className="field">
              <label>Kaç klip</label>
              <Chips options={COUNTS} value={settings.clipCount} onChange={(value) => update({ clipCount: value })} />
            </div>

            <div className="field">
              <label>Konuşulan dil</label>
              <select value={settings.language} onChange={(event) => update({ language: event.target.value })}>
                {LANGUAGES.map((item) => (
                  <option key={item.value} value={item.value}>{item.name}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>İmza</label>
              <Chips options={SIGNATURES} value={settings.signature || "off"} onChange={(value) => update({ signature: value })} />
              <p className="field-note">Metin ve logo imzası bir sonraki sürümde.</p>
            </div>

            <div className="field">
              <label>Arka plan müziği</label>
              {settings.musicFile ? (
                <div className="folder-row">
                  <span className="folder-path" title={settings.musicFile}>{shortName(baseName(settings.musicFile), 32)}</span>
                  <button type="button" className="btn tiny" onClick={() => pickAsset("audio", "musicFile")}>Değiştir</button>
                  <button type="button" className="btn tiny ghost" onClick={() => update({ musicFile: "" })}>Kaldır</button>
                </div>
              ) : (
                <button type="button" className="btn subtle" onClick={() => pickAsset("audio", "musicFile")}>
                  <Icon name="music" size={15} /> Müzik ekle
                </button>
              )}
              <p className="field-note">Seçtiğin parça klip boyunca döngüde çalar.</p>
            </div>
            {settings.musicFile ? (
              <>
                <Slider
                  label="Müzik sesi"
                  value={Math.round((Number(settings.musicVolume) || 0.18) * 100)}
                  min={0}
                  max={60}
                  suffix="%"
                  onChange={(value) => update({ musicVolume: value / 100 })}
                />
                <Toggle
                  label="Konuşurken müziği kıs"
                  hint="Ses gelince müzik otomatik alçalır."
                  checked={settings.musicDucking !== false}
                  onChange={(value) => update({ musicDucking: value })}
                />
              </>
            ) : null}

            <Toggle
              label="Videonun sesini kapat"
              hint="Sadece klibin kendi görüntüsü kalır."
              checked={Boolean(settings.mute)}
              onChange={(value) => update({ mute: value })}
            />
          </section>

          <section className="card panel">
            <div className="panel-head">
              <h3><Icon name="palette" size={16} /> Görünüm</h3>
            </div>
            <div className="look-grid">
              {LOOKS.map((look) => (
                <button
                  key={look.id}
                  type="button"
                  className={`look ${look.css} ${settings.look === look.id ? "active" : ""}`}
                  onClick={() => update({ look: look.id })}
                >
                  <span className="look-swatch" />
                  <b>{look.name}</b>
                </button>
              ))}
            </div>
            <Slider
              label="Film greni"
              value={Number(settings.grain) || 0}
              min={0}
              max={30}
              suffix="%"
              onChange={(value) => update({ grain: value })}
            />
          </section>

          <section className="card panel">
            <div className="panel-head">
              <h3><Icon name="capture" size={16} /> Filigran ve kapanış</h3>
            </div>

            <div className="field">
              <label>Logo / filigran</label>
              {settings.logoFile ? (
                <div className="folder-row">
                  <span className="folder-path" title={settings.logoFile}>{shortName(baseName(settings.logoFile), 30)}</span>
                  <button type="button" className="btn tiny" onClick={() => pickAsset("image", "logoFile")}>Değiştir</button>
                  <button type="button" className="btn tiny ghost" onClick={() => update({ logoFile: "" })}>Kaldır</button>
                </div>
              ) : (
                <button type="button" className="btn subtle" onClick={() => pickAsset("image", "logoFile")}>
                  <Icon name="plus" size={15} /> Logo seç (PNG/JPG)
                </button>
              )}
              <p className="field-note">Saydam PNG en iyi sonucu verir. Logo her klibin seçtiğin köşesine eklenir.</p>
            </div>

            {settings.logoFile ? (
              <>
                <div className="field">
                  <label>Logo konumu</label>
                  <Chips
                    options={LOGO_POSITIONS}
                    value={settings.logoPosition || "top-right"}
                    onChange={(value) => update({ logoPosition: value })}
                  />
                </div>
                <Slider
                  label="Logo boyutu"
                  value={Math.round((Number(settings.logoScale) || 0.12) * 100)}
                  min={5}
                  max={40}
                  suffix="%"
                  onChange={(value) => update({ logoScale: value / 100 })}
                />
                <Slider
                  label="Logo opaklığı"
                  value={Math.round((Number(settings.logoOpacity) || 0.85) * 100)}
                  min={20}
                  max={100}
                  suffix="%"
                  onChange={(value) => update({ logoOpacity: value / 100 })}
                />
              </>
            ) : null}

            <Toggle
              label="Kapağa başlık yaz"
              hint="Kapak görselinin altına klip başlığı yazılır. Video içine girmez."
              checked={Boolean(settings.coverTitle)}
              onChange={(value) => update({ coverTitle: value })}
            />

            {settings.coverTitle ? (
              <div className="field">
                <label>Kapak metni</label>
                <input
                  value={settings.coverTitleText || ""}
                  maxLength={48}
                  placeholder="Boş bırakırsan klip başlığı kullanılır"
                  onChange={(event) => update({ coverTitleText: event.target.value })}
                />
                <p className="field-note">Özel kapak metni tüm kliplerde kullanılır; klibi düzenleyerek değiştirebilirsin.</p>
              </div>
            ) : null}

              <Toggle
                label="Kapanış yazısı"
              hint="Klibin son saniyelerinde ortada kısa bir yazı görünür."
              checked={settings.endCard !== false}
              onChange={(value) => update({ endCard: value })}
            />

            {settings.endCard !== false ? (
              <>
                <div className="field">
                  <label>Kapanış metni</label>
                  <input
                    value={settings.endCardText || ""}
                    maxLength={48}
                    placeholder="Kesit"
                    onChange={(event) => update({ endCardText: event.target.value })}
                  />
                </div>
                <Slider
                  label="Kapanış süresi"
                  value={Number(settings.endCardSeconds) || 1.2}
                  min={0.5}
                  max={4}
                  step={0.5}
                  suffix=" sn"
                  onChange={(value) => update({ endCardSeconds: value })}
                />
              </>
            ) : null}
            <Toggle
              label="Konuşan giriş (sesli hook)"
              hint="Klibin ilk saniyelerine yerel Windows sesiyle kısa bir giriş cümlesi eklenir."
              checked={Boolean(settings.spokenHook)}
              onChange={(value) => update({ spokenHook: value })}
            />

            <div className="field">
              <label>LUT (.cube) renk tonu</label>
              {settings.lutFile ? (
                <div className="folder-row">
                  <span className="folder-path" title={settings.lutFile}>{shortName(baseName(settings.lutFile), 32)}</span>
                  <button type="button" className="btn tiny" onClick={() => pickAsset("lut", "lutFile")}>Değiştir</button>
                  <button type="button" className="btn tiny ghost" onClick={() => update({ lutFile: "" })}>Kaldır</button>
                </div>
              ) : (
                <button type="button" className="btn subtle" onClick={() => pickAsset("lut", "lutFile")}>
                  <Icon name="folder" size={15} /> LUT seç
                </button>
              )}
              <p className="field-note">Hazır tonların üstüne uygulanır. .cube biçimi desteklenir.</p>
            </div>
          </section>

          <section className="card panel">
            <div className="panel-head">
              <h3><Icon name="check" size={16} /> Kampanya modu</h3>
            </div>
            <Toggle
              label="Kampanya modu"
              hint="Brief kurallarını kliplere uygular: süre, zorunlu kelime ve sabit hashtag."
              checked={Boolean(settings.campaignEnabled)}
              onChange={(value) => update({ campaignEnabled: value })}
            />
            {settings.campaignEnabled ? (
              <>
                <div className="field">
                  <label>Brief</label>
                  <textarea
                    rows={2}
                    value={settings.campaignBrief || ""}
                    placeholder="Örn: Klipler 20-45 saniye olsun, ilk hashtag #Ad olsun."
                    onChange={(event) => update({ campaignBrief: event.target.value })}
                  />
                  <p className="field-note">Brief'teki "20-45" gibi bir süre aralığı, uzunluk otomatikteyken hedef süre olur.</p>
                </div>
                <div className="field">
                  <label>Zorunlu kelimeler</label>
                  <input
                    value={settings.campaignKeywords || ""}
                    placeholder="marka, ürün adı, kod"
                    onChange={(event) => update({ campaignKeywords: event.target.value })}
                  />
                  <p className="field-note">Virgülle ayır. Bu kelimeleri içeren adaylar öne çıkar.</p>
                </div>
                <div className="field">
                  <label>Sabit hashtag'ler</label>
                  <input
                    value={settings.campaignHashtags || ""}
                    placeholder="#Ad, #Kampanya"
                    onChange={(event) => update({ campaignHashtags: event.target.value })}
                  />
                  <p className="field-note">Her klibin hashtag listesinin başına eklenir.</p>
                </div>
              </>
            ) : null}
          </section>
        </div>

        <section className="card panel captions-panel">
          <div className="panel-head">
            <h3><Icon name="text" size={16} /> Altyazılar</h3>
            <button
              type="button"
              role="switch"
              aria-checked={settings.captions}
              className={`switch small ${settings.captions ? "on" : ""}`}
              onClick={() => update({ captions: !settings.captions })}
            >
              <span className="knob" />
            </button>
          </div>

          <div className="caption-presets">
            <div className="caption-presets-head">
              <b>Hazır görünümler</b>
              <small>Stil, konum, boyut ve renk birlikte uygulanır.</small>
            </div>
            <div className="caption-preset-row">
              {CAPTION_PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset.id}
                  className={`caption-preset ${activeCaptionPreset === preset.id ? "active" : ""}`}
                  onClick={() => update(preset.patch)}
                >
                  <span className={`style-text ${preset.cls}`}>{preset.sample}</span>
                  <small>{preset.name}</small>
                </button>
              ))}
            </div>
          </div>

          <div className={`caption-gallery ${settings.captions ? "" : "muted"}`}>
            {CAPTION_STYLES.map((style) => (
              <button
                key={style.id}
                type="button"
                className={`style-card ${settings.captionStyle === style.id ? "active" : ""}`}
                onClick={() => update({ captionStyle: style.id })}
                disabled={!settings.captions}
              >
                <span className="style-stage">
                  <span className={`style-text ${style.cls}`}>{style.sample}</span>
                </span>
                <span className="style-name">{style.name}</span>
                {settings.captionStyle === style.id ? <span className="style-check"><Icon name="check" size={11} /></span> : null}
              </button>
            ))}
          </div>

          <div className="field">
            <label>Konum</label>
            <div className="position-grid">
              {POSITIONS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={settings.captionPosition === value ? "active" : ""}
                  title={label}
                  aria-label={label}
                  onClick={() => update({ captionPosition: value })}
                >
                  <span />
                </button>
              ))}
            </div>
          </div>

          <Slider
            label="Boyut"
            value={Math.round((Number(settings.captionSize) || 1) * 100)}
            min={60}
            max={150}
            suffix="%"
            onChange={(value) => update({ captionSize: value / 100 })}
          />

          <Slider
            label="Opaklık"
            value={Math.round((Number(settings.captionOpacity) || 1) * 100)}
            min={30}
            max={100}
            suffix="%"
            onChange={(value) => update({ captionOpacity: value / 100 })}
          />

          <Slider
            label="Satır başına kelime"
            value={Number(settings.wordsPerLine) || 4}
            min={2}
            max={7}
            suffix=" kelime"
            onChange={(value) => update({ wordsPerLine: value })}
          />

          <div className="field">
            <label>Yazı tipi</label>
            <select
              value={settings.captionFont || ""}
              onChange={(event) => update({ captionFont: event.target.value })}
              disabled={!settings.captions}
            >
              {CAPTION_FONTS.map((font) => (
                <option key={font.value} value={font.value}>{font.name}</option>
              ))}
            </select>
          </div>

          <div className="caption-colors">
            <label className="field">
              <span>Yazı rengi</span>
              <input
                type="color"
                value={settings.captionColor || "#ffffff"}
                onChange={(event) => update({ captionColor: event.target.value })}
                disabled={!settings.captions}
              />
            </label>
            <label className="field">
              <span>Vurgu rengi</span>
              <input
                type="color"
                value={settings.captionHighlight || "#ffd400"}
                onChange={(event) => update({ captionHighlight: event.target.value })}
                disabled={!settings.captions}
              />
            </label>
            <button
              type="button"
              className="btn tiny ghost caption-color-reset"
              onClick={() => update({ captionColor: "", captionHighlight: "" })}
              disabled={!settings.captions}
            >
              Renkleri sıfırla
            </button>
          </div>

          <Toggle
            label="Yazı gölgesi"
            hint="Kapatınca altyazının arkasındaki koyu gölge kalkar."
            checked={settings.captionShadow !== false}
            onChange={(value) => update({ captionShadow: value })}
          />

          <div className="field">
            <label>Altyazıyı çevir</label>
            <select
              value={settings.captionTarget || ""}
              onChange={(event) => update({ captionTarget: event.target.value })}
              disabled={!settings.captions}
            >
              <option value="">Çeviri yok — özgün dil</option>
              {LANGUAGES.filter((item) => item.value && item.value !== "auto").map((item) => (
                <option key={item.value} value={item.value}>{item.name}</option>
              ))}
            </select>
            <p className="field-note">
              Altyazılar seçtiğin dile yerel olarak çevrilir (ücretsiz, sınırsız). Çeviri motoru kurulu değilse özgün metin kalır.
            </p>
          </div>
        </section>

        <aside className="preview-col">
          <div className="card preview-card sticky">
            <div className="preview-top">
              <span className="preview-eyebrow"><Icon name="eye" size={14} /> Önizleme</span>
              <span className="preview-badge">{source?.kind === "live" ? "Canlı" : fmtDuration(source?.duration)}</span>
            </div>

            <div className="phone-stage">
              <Phone
                src={previewVideo}
                poster={source?.thumbnail || null}
                aspect={aspect}
                captionStyle={settings.captionStyle}
                captionText={settings.captions ? captionText : ""}
                captionPosition={settings.captionPosition}
                captionSize={settings.captionSize}
                captionOpacity={settings.captionOpacity}
                captionColor={settings.captionColor || ""}
                captionHighlight={settings.captionHighlight || ""}
                captionFont={settings.captionFont || ""}
                playing={playing && Boolean(previewVideo)}
                label={`${aspect} · ${settings.resolution}`}
              >
                {zones ? (
                  <div className={`safe-overlay ${aspect === "16:9" ? "wide" : "vertical"}`} aria-hidden="true">
                    <span className="safe-top" />
                    <span className="safe-bottom" />
                    <span className="safe-right" />
                  </div>
                ) : null}
              </Phone>
            </div>

            <div className="phone-controls">
              <button type="button" className="icon-btn" onClick={() => setPlaying((value) => !value)}>
                <Icon name={playing ? "pause" : "play"} size={15} />
              </button>
              <div className="phone-track"><span style={{ width: playing ? "42%" : "0%" }} /></div>
              <span className="phone-time">0:{playing ? "12" : "00"}</span>
              <button
                type="button"
                className={`safe-toggle ${zones ? "on" : ""}`}
                onClick={() => setZones((value) => !value)}
                title="TikTok / Shorts / Reels arayüzünün kapattığı alanları göster"
              >
                <Icon name="grid" size={13} /> Güvenli alan
              </button>
            </div>

            <div className="preview-summary">
              {summary.map((item) => <span key={item}>{item}</span>)}
            </div>

            <div className="preview-actions">
              <button type="button" className="btn ghost" onClick={onBack}>
                <Icon name="chevron" size={16} className="flip" /> Geri
              </button>
              <button type="button" className="btn primary" onClick={onStart}>
                Kliplerimi bul <Icon name="spark" size={16} />
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
