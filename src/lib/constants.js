export const DEFAULT_SETTINGS = {
  model: "small",
  language: "tr",
  clipCount: 0,
  clipLength: 0,
  aspect: "9:16",
  resolution: "1080p",
  layout: "irl",
  camLayout: "top",
  signature: "off",
  captions: true,
  captionStyle: "punch",
  captionPosition: "bottom-center",
  captionSize: 1,
  captionOpacity: 1,
  faceFollow: true,
  look: "none",
  grain: 0,
  masterAudio: true,
  denoise: false,
  motion: "subtle",
  hookTitle: true,
  encoder: "auto",
  cacheTranscript: true,
  sceneDetect: true,
  sceneThreshold: 0.15,
  captionFont: "",
  captionColor: "",
  captionHighlight: "",
  captionShadow: true,
  coverTitle: false,
  coverTitleText: "",
  wordsPerLine: 4,
  exportPreset: "tiktok",
  exportQuality: "source",
  fileNameTemplate: "{platform}-{index}-{title}",
  lutFile: "",
  clipSpeed: 1,
  silenceTrim: true,
  silenceThresholdDb: -38,
  smartThumb: true,
  reframe: "auto",
  captionTiming: 0,
  captionTarget: "",
  logoFile: "",
  logoPosition: "top-right",
  logoScale: 0.12,
  logoOpacity: 0.85,
  endCard: true,
  endCardText: "Kesit",
  endCardSeconds: 1.2,
  musicFile: "",
  musicVolume: 0.18,
  musicDucking: true,
  spokenHook: false,
  chatSignal: true,
  campaignEnabled: false,
  campaignBrief: "",
  campaignKeywords: "",
  campaignHashtags: "",
  safeZone: true,
  safeZoneShiftCaptions: true,
  shieldOverlayCta: true,
  overlayCta: "",
  notifyOnCampaignChange: true,
  cleanupMinSilence: 0.8,
  // Yerel, ücretsiz ve sınırsız AI metadata ajanı (Ollama)
  metaAgentEnabled: true,
  metaAgentProvider: "ollama",
  metaAgentUrl: "http://127.0.0.1:11434",
  metaAgentModel: "",
  metaAgentVisionModel: "",
  metaAgentFrames: 2,
  metaAgentTimeoutMs: 45000,
  presets: [],
  mute: false,
  outputDir: "",
  theme: "dark",
  liveSeconds: 180,
  watchEnabled: true,
  watchInterval: 300,
  cookiesFromBrowser: "none",
  cookiesFile: "",
  proxy: "",
  referer: "",
  updateRepo: "",
  onboardingDone: false,
};

export const ENCODERS = [
  { value: "auto", name: "Otomatik — NVENC / QSV / AMF varsa" },
  { value: "cpu", name: "CPU (x264) — her yerde çalışır" },
];

/* Sık kullanılan ayar setleri. Klip ayarları ekranında tek tıkla uygulanır. */
export const PRESET_TEMPLATES = [
  {
    id: "podcast",
    name: "Podcast",
    patch: {
      layout: "podcast", clipCount: 5, clipLength: 45, aspect: "9:16",
      captions: true, captionStyle: "podcast", captionPosition: "bottom-center",
      motion: "none", look: "warm", masterAudio: true,
    },
  },
  {
    id: "gaming",
    name: "Oyun",
    patch: {
      layout: "gaming", clipCount: 5, clipLength: 30, aspect: "9:16",
      captions: true, captionStyle: "gaming", captionPosition: "bottom-center",
      motion: "subtle", look: "vivid", masterAudio: true,
    },
  },
  {
    id: "spor",
    name: "Spor",
    patch: {
      layout: "irl", clipCount: 5, clipLength: 20, aspect: "9:16",
      captions: true, captionStyle: "punch", captionPosition: "bottom-center",
      motion: "strong", look: "vivid", masterAudio: true,
    },
  },
  {
    id: "roportaj",
    name: "Röportaj",
    patch: {
      layout: "podcast", clipCount: 3, clipLength: 60, aspect: "9:16",
      captions: true, captionStyle: "clean", captionPosition: "bottom-center",
      motion: "none", look: "none", masterAudio: true,
    },
  },
  {
    id: "hizli",
    name: "Hızlı deneme",
    patch: {
      model: "small", resolution: "720p", clipCount: 3, clipLength: 15,
      captions: true, motion: "none",
    },
  },
];

/* TikTok, Instagram, Facebook gibi giriş isteyen yayınlar için tarayıcı çerezleri. */
export const COOKIE_BROWSERS = [
  { value: "none", name: "Kapalı" },
  { value: "chrome", name: "Chrome" },
  { value: "edge", name: "Edge" },
  { value: "firefox", name: "Firefox" },
  { value: "brave", name: "Brave" },
  { value: "opera", name: "Opera" },
  { value: "vivaldi", name: "Vivaldi" },
  { value: "chromium", name: "Chromium" },
];

export const LIVE_PLATFORMS = [
  "YouTube", "Twitch", "Kick", "TikTok", "Instagram", "Facebook", "X",
  "Trovo", "Nimo", "Bigo", "Vimeo", "Rumble", "Bilibili", "DLive", "Chzzk", "SOOP",
];

export const MODELS = [
  { value: "small", name: "Small", tag: "Hızlı", size: "181 MB", ram: "922 MB", note: "Denemek için ideal" },
  { value: "medium", name: "Medium", tag: "Dengeli", size: "514 MB", ram: "1,8 GB", note: "İyi doğruluk" },
  { value: "large-v3-turbo", name: "Large v3 Turbo", tag: "En iyi Türkçe", size: "834 MB", ram: "3,6 GB", note: "Önerilen" },
  { value: "large-v3", name: "Large v3", tag: "En doğru", size: "1,5 GB", ram: "4,2 GB", note: "Yavaş ama net" },
];

/* Whisper'ın desteklediği dillerin büyük kısmı. Değerler Whisper dil kodlarıdır. */
export const LANGUAGES = [
  { value: "tr", name: "Türkçe" },
  { value: "auto", name: "Otomatik algıla" },
  { value: "en", name: "English" },
  { value: "de", name: "Deutsch" },
  { value: "fr", name: "Français" },
  { value: "es", name: "Español" },
  { value: "it", name: "Italiano" },
  { value: "pt", name: "Português" },
  { value: "ru", name: "Русский" },
  { value: "ar", name: "العربية" },
  { value: "zh", name: "中文" },
  { value: "ja", name: "日本語" },
  { value: "ko", name: "한국어" },
  { value: "hi", name: "हिन्दी" },
  { value: "ur", name: "اردو" },
  { value: "id", name: "Bahasa Indonesia" },
  { value: "ms", name: "Bahasa Melayu" },
  { value: "nl", name: "Nederlands" },
  { value: "pl", name: "Polski" },
  { value: "uk", name: "Українська" },
  { value: "el", name: "Ελληνικά" },
  { value: "sv", name: "Svenska" },
  { value: "no", name: "Norsk" },
  { value: "da", name: "Dansk" },
  { value: "fi", name: "Suomi" },
  { value: "cs", name: "Čeština" },
  { value: "sk", name: "Slovenčina" },
  { value: "ro", name: "Română" },
  { value: "hu", name: "Magyar" },
  { value: "bg", name: "Български" },
  { value: "hr", name: "Hrvatski" },
  { value: "sr", name: "Српски" },
  { value: "he", name: "עברית" },
  { value: "fa", name: "فارسی" },
  { value: "az", name: "Azərbaycanca" },
  { value: "kk", name: "Қазақша" },
  { value: "uz", name: "O‘zbekcha" },
  { value: "vi", name: "Tiếng Việt" },
  { value: "th", name: "ไทย" },
  { value: "bn", name: "বাংলা" },
  { value: "ta", name: "தமிழ்" },
  { value: "te", name: "తెలుగు" },
  { value: "ca", name: "Català" },
  { value: "sw", name: "Kiswahili" },
];

/* Altyazı büyük harf ve yerelleştirme için dil kodları. */
export const CAPTION_LOCALES = {
  tr: "tr-TR", en: "en-US", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", pt: "pt-BR",
  ru: "ru-RU", ar: "ar-SA", zh: "zh-CN", ja: "ja-JP", ko: "ko-KR", hi: "hi-IN", ur: "ur-PK",
  id: "id-ID", ms: "ms-MY", nl: "nl-NL", pl: "pl-PL", uk: "uk-UA", el: "el-GR", sv: "sv-SE",
  no: "nb-NO", da: "da-DK", fi: "fi-FI", cs: "cs-CZ", sk: "sk-SK", ro: "ro-RO", hu: "hu-HU",
  bg: "bg-BG", hr: "hr-HR", sr: "sr-RS", he: "he-IL", fa: "fa-IR", az: "az-AZ", kk: "kk-KZ",
  uz: "uz-UZ", vi: "vi-VN", th: "th-TH", bn: "bn-BD", ta: "ta-IN", te: "te-IN", ca: "ca-ES", sw: "sw-KE",
};

export const CAPTION_FONTS = [
  { value: "", name: "Stil varsayılanı (Arial)" },
  { value: "Impact", name: "Impact" },
  { value: "Arial Black", name: "Arial Black" },
  { value: "Verdana", name: "Verdana" },
  { value: "Tahoma", name: "Tahoma" },
  { value: "Trebuchet MS", name: "Trebuchet MS" },
  { value: "Segoe UI", name: "Segoe UI" },
  { value: "Georgia", name: "Georgia" },
  { value: "Times New Roman", name: "Times New Roman" },
  { value: "Comic Sans MS", name: "Comic Sans MS" },
];

export const CAPTION_STYLES = [
  { id: "punch", name: "Vurucu", cls: "cap-punch", sample: "BÜYÜK HABER" },
  { id: "clean", name: "Sade", cls: "cap-clean", sample: "Sade ve net" },
  { id: "box", name: "Kutu", cls: "cap-box", sample: "KUTU İÇİ" },
  { id: "neon", name: "Neon", cls: "cap-neon", sample: "NEON" },
  { id: "karaoke", name: "Karaoke", cls: "cap-karaoke", sample: "kelime kelime" },
  { id: "gold", name: "Altın", cls: "cap-gold", sample: "ALTIN" },
  { id: "fire", name: "Ateş", cls: "cap-fire", sample: "ATEŞ" },
  { id: "rainbow", name: "Gökkuşağı", cls: "cap-rainbow", sample: "RENKLİ" },
  { id: "minimal", name: "Minimal", cls: "cap-minimal", sample: "minimal" },
  { id: "gaming", name: "Oyun", cls: "cap-gaming", sample: "CLUTCH!" },
  { id: "podcast", name: "Podcast", cls: "cap-podcast", sample: "konuşma" },
  { id: "documentary", name: "Belgesel", cls: "cap-doc", sample: "anlatı" },
  { id: "cinematic", name: "Sinematik", cls: "cap-cinematic", sample: "SAHNE" },
  { id: "blue", name: "Mavi", cls: "cap-blue", sample: "MAVİ" },
  { id: "yellow", name: "Sarı", cls: "cap-yellow", sample: "SARI" },
  { id: "red", name: "Kırmızı", cls: "cap-red", sample: "KIRMIZI" },
  { id: "electric", name: "Elektrik", cls: "cap-electric", sample: "ELEKTRİK" },
  { id: "pop", name: "Pop", cls: "cap-pop", sample: "POP!" },
  { id: "typewriter", name: "Daktilo", cls: "cap-typewriter", sample: "daktilo" },
  { id: "glitch", name: "Glitch", cls: "cap-glitch", sample: "GLITCH" },
  { id: "tiktok", name: "TikTok vurgu", cls: "cap-punch", sample: "DUR! BAK BU" },
  { id: "karaoke-pro", name: "Karaoke Pro", cls: "cap-karaoke", sample: "kelime kelime" },
  { id: "premium", name: "Premium kutu", cls: "cap-box", sample: "ÖZEL İÇERİK" },
  { id: "news", name: "Haber", cls: "cap-doc", sample: "GÜNDEM" },
];

/* Stil + konum + boyut + renk birlikte uygulanan hazır altyazı görünümleri. */
export const CAPTION_PRESETS = [
  {
    id: "viral",
    name: "Viral",
    sample: "DURUM BU!",
    cls: "cap-punch",
    patch: {
      captions: true, captionStyle: "punch", captionPosition: "bottom-center",
      captionSize: 1.08, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#ffd400", captionShadow: true,
    },
  },
  {
    id: "altyazili",
    name: "Altyazılı röportaj",
    sample: "sade ve okunaklı",
    cls: "cap-podcast",
    patch: {
      captions: true, captionStyle: "podcast", captionPosition: "bottom-center",
      captionSize: 0.95, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#8fd3ff", captionShadow: false,
    },
  },
  {
    id: "oyun",
    name: "Oyun / neon",
    sample: "CLUTCH!",
    cls: "cap-gaming",
    patch: {
      captions: true, captionStyle: "gaming", captionPosition: "bottom-center",
      captionSize: 1.05, captionOpacity: 1, captionColor: "#66f0ff",
      captionHighlight: "#ff4df0", captionShadow: true,
    },
  },
  {
    id: "karaoke",
    name: "Kelime karaoke",
    sample: "kelime kelime",
    cls: "cap-karaoke",
    patch: {
      captions: true, captionStyle: "karaoke", captionPosition: "bottom-center",
      captionSize: 1, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#4dd8ff", captionShadow: true,
    },
  },
  {
    id: "sinema",
    name: "Sinematik",
    sample: "SAHNE",
    cls: "cap-cinematic",
    patch: {
      captions: true, captionStyle: "cinematic", captionPosition: "bottom-center",
      captionSize: 0.92, captionOpacity: 0.95, captionColor: "#f5f0e6",
      captionHighlight: "#d9b26f", captionShadow: true,
    },
  },
  {
    id: "ust-altyazi",
    name: "Üstte güvenli",
    sample: "ÜSTTE",
    cls: "cap-minimal",
    patch: {
      captions: true, captionStyle: "clean", captionPosition: "top-center",
      captionSize: 0.9, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#ffffff", captionShadow: true,
    },
  },
  {
    id: "tiktok-pro",
    name: "TikTok / Reels",
    sample: "DUR! BAK BU",
    cls: "cap-punch",
    patch: {
      captions: true, captionStyle: "tiktok", captionPosition: "bottom-center",
      captionSize: 1.1, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#ffd400", captionShadow: true, coverTitle: true,
      hookTitle: true, wordsPerLine: 3,
    },
  },
  {
    id: "karaoke-pro",
    name: "Karaoke Pro",
    sample: "kelime kelime",
    cls: "cap-karaoke",
    patch: {
      captions: true, captionStyle: "karaoke-pro", captionPosition: "bottom-center",
      captionSize: 1.02, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#5ce1ff", captionShadow: true, wordsPerLine: 4,
    },
  },
  {
    id: "premium",
    name: "Premium kutu",
    sample: "ÖZEL İÇERİK",
    cls: "cap-box",
    patch: {
      captions: true, captionStyle: "premium", captionPosition: "bottom-center",
      captionSize: 0.98, captionOpacity: 1, captionColor: "#ffffff",
      captionHighlight: "#f5d67b", captionShadow: false, coverTitle: true,
      wordsPerLine: 4,
    },
  },
  {
    id: "haber",
    name: "Haber / belgesel",
    sample: "GÜNDEM",
    cls: "cap-doc",
    patch: {
      captions: true, captionStyle: "news", captionPosition: "bottom-left",
      captionSize: 0.94, captionOpacity: 0.96, captionColor: "#f2efe8",
      captionHighlight: "#d9b26f", captionShadow: true, wordsPerLine: 5,
    },
  },
];

/* Platform bazlı hazır ayarlar. Render öncesi uygulanır; dosya adı export sırasında kullanılır. */
export const EXPORT_PRESETS = [
  {
    id: "tiktok", name: "TikTok", folder: "tiktok",
    hint: "9:16 · 1080p · karaoke altyazı · kapak başlığı",
    patch: {
      aspect: "9:16", resolution: "1080p", captions: true,
      captionStyle: "karaoke-pro", captionPosition: "bottom-center",
      coverTitle: true, hookTitle: true, endCard: false, wordsPerLine: 3,
    },
  },
  {
    id: "reels", name: "Reels", folder: "reels",
    hint: "9:16 · 1080p · sade altyazı · güvenli kenar",
    patch: {
      aspect: "9:16", resolution: "1080p", captions: true,
      captionStyle: "premium", captionPosition: "bottom-center",
      coverTitle: true, hookTitle: true, endCard: false, wordsPerLine: 4,
    },
  },
  {
    id: "shorts", name: "Shorts", folder: "shorts",
    hint: "9:16 · 1080p · büyük altyazı",
    patch: {
      aspect: "9:16", resolution: "1080p", captions: true,
      captionStyle: "tiktok", captionPosition: "bottom-center",
      coverTitle: true, hookTitle: true, endCard: false, wordsPerLine: 3,
    },
  },
  {
    id: "youtube", name: "YouTube", folder: "youtube",
    hint: "16:9 · 1080p · sinematik altyazı",
    patch: {
      aspect: "16:9", resolution: "1080p", captions: true,
      captionStyle: "cinematic", captionPosition: "bottom-center",
      coverTitle: true, hookTitle: true, endCard: true, wordsPerLine: 5,
    },
  },
];

export const POSITIONS = [
  ["top-left", "Üst sol"], ["top-center", "Üst orta"], ["top-right", "Üst sağ"],
  ["middle-left", "Orta sol"], ["middle-center", "Orta"], ["middle-right", "Orta sağ"],
  ["bottom-left", "Alt sol"], ["bottom-center", "Alt orta"], ["bottom-right", "Alt sağ"],
];

export const ASPECTS = [
  { value: "9:16", label: "9:16", hint: "Reels / Shorts" },
  { value: "4:5", label: "4:5", hint: "Feed" },
  { value: "3:4", label: "3:4", hint: "Dikey" },
  { value: "16:9", label: "16:9", hint: "Yatay" },
];

export const LENGTHS = [
  { value: 0, label: "Oto" },
  { value: 15, label: "15 sn" },
  { value: 30, label: "30 sn" },
  { value: 45, label: "45 sn" },
  { value: 60, label: "60 sn" },
  { value: 90, label: "90 sn" },
];

export const COUNTS = [
  { value: 0, label: "Oto" },
  { value: 3, label: "3" },
  { value: 5, label: "5" },
  { value: 10, label: "10" },
];

/** Canlı yayından kaydedilecek süre seçenekleri. */
export const LIVE_LENGTHS = [
  { value: 60, label: "1 dk" },
  { value: 120, label: "2 dk" },
  { value: 180, label: "3 dk" },
  { value: 300, label: "5 dk" },
  { value: 600, label: "10 dk" },
];

export const LOOKS = [
  { id: "none", name: "Doğal", css: "" },
  { id: "warm", name: "Sıcak", css: "look-warm" },
  { id: "cool", name: "Soğuk", css: "look-cool" },
  { id: "mono", name: "Siyah-beyaz", css: "look-mono" },
  { id: "vivid", name: "Canlı", css: "look-vivid" },
];

/** Klipleri puanlayan yerel, ücretsiz ajanlar. */
export const AGENT_INFO = {
  hook: { name: "Hook ajanı", note: "İlk cümlede dikkat çekme gücü", max: 3.2, icon: "zap" },
  tempo: { name: "Tempo ajanı", note: "Konuşma hızı ve akış", max: 2.8, icon: "clock" },
  value: { name: "Değer ajanı", note: "Somut bilgi, sayı ve anahtar kelime", max: 6, icon: "spark" },
  curiosity: { name: "Merak ajanı", note: "Soru ve açık uçlu merak", max: 4.2, icon: "search" },
  emotion: { name: "Duygu ajanı", note: "Duygusal yoğunluk ve vurgu", max: 3.2, icon: "sun" },
  story: { name: "Hikaye ajanı", note: "Anlatı akışı ve geçmiş zaman izleri", max: 3, icon: "film" },
  retention: { name: "Tutma ajanı", note: "İzleyiciyi sonuna kadar tutma sinyali", max: 3.2, icon: "refresh" },
  structure: { name: "Yapı ajanı", note: "Cümle bütünlüğü ve süre", max: 2.6, icon: "grid" },
  clarity: { name: "Netlik ajanı", note: "Spam, tekrar ve dağınıklık cezası", max: 1.6, icon: "check" },
};

export const LAYOUTS = [
  { id: "gaming", name: "Oyun", desc: "Oyun + kamera" },
  { id: "irl", name: "IRL", desc: "Yüz odaklı" },
  { id: "podcast", name: "Podcast", desc: "Konuşma" },
];

export const STAGES = {
  download: "Video indiriliyor",
  probe: "Video okunuyor",
  audio: "Ses çıkarılıyor",
  transcribe: "Konuşma yazıya çevriliyor",
  faces: "Yüzler izleniyor",
  analyze: "Sahne ve sessizlik analizi",
  select: "Ajanlar klipleri seçiyor",
  render: "Klipler oluşturuluyor",
};

export const STAGE_ORDER = ["download", "probe", "audio", "transcribe", "faces", "analyze", "select", "render"];

/* Destek ve iletişim: yalnızca kullanıcının hesapları. */
export const SUPPORT_HANDLE = "josef_1510";
export const SUPPORT_LINKS = [
  { id: "telegram", label: "Telegram", url: "https://t.me/josef_1510" },
  { id: "instagram", label: "Instagram", url: "https://www.instagram.com/josef_1510" },
];
