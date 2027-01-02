import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "./lib/icons.jsx";
import { Modal, CaptionSample } from "./components/UI.jsx";
import { DEFAULT_SETTINGS, AGENT_INFO, LANGUAGES, MODELS, STAGES, STAGE_ORDER, SUPPORT_HANDLE, SUPPORT_LINKS } from "./lib/constants.js";
import { fmtDuration, fmtSize, shortName } from "./lib/format.js";
import Home from "./pages/Home.jsx";
import ClipSettings from "./pages/ClipSettings.jsx";
import Progress from "./pages/Progress.jsx";
import Results from "./pages/Results.jsx";
import Editor from "./pages/Editor.jsx";
import Projects from "./pages/Projects.jsx";
import Watchers from "./pages/Watchers.jsx";
import Downloader from "./pages/Downloader.jsx";
import Campaigns from "./pages/Campaigns.jsx";
import { campaignPatch, campaignInfoFrom } from "./lib/campaign-helpers.js";
import Guide from "./pages/Guide.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import Accounts from "./pages/Accounts.jsx";

const api = window.kesit;

const NAV = [
  { id: "home", label: "Ana sayfa", icon: "home" },
  { id: "downloader", label: "Tam Video İndir", icon: "download" },
  { id: "projects", label: "Projeler", icon: "folder" },
  { id: "campaigns", label: "Kampanya Keşfi", icon: "spark" },
  { id: "watch", label: "Canlı izleme", icon: "zap" },
  { id: "guide", label: "Rehber", icon: "guide" },
  { id: "settings", label: "Ayarlar", icon: "settings" },
  { id: "accounts", label: "Hesaplar", icon: "user" },
];

const emptyRun = () => ({
  running: false,
  percent: 0,
  stages: {},
  clips: [],
  logs: [],
  error: "",
  errorStage: null,
  errorCode: "",
  errorDetail: "",
  errorList: null,
  startedAt: 0,
  expected: 0,
  queue: null,
});

function queueItemFromSource(src) {
  const id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (src.kind === "file") {
    return { id, kind: "file", path: src.path, title: src.title || src.name || "Video" };
  }
  return {
    id,
    kind: src.kind === "live" ? "live" : "url",
    url: src.url,
    title: src.title || src.url,
    platform: src.platform || null,
  };
}

function sourceFromQueueItem(item) {
  if (item.kind === "file") {
    return { kind: "file", path: item.path, title: item.title, name: item.title, duration: 0 };
  }
  return {
    kind: item.kind,
    url: item.url,
    title: item.title,
    name: item.title,
    platform: item.platform || null,
    isLive: item.kind === "live",
    duration: 0,
  };
}

export default function App() {
  const [page, setPage] = useState("home");
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [source, setSource] = useState(null);
  const [env, setEnv] = useState(null);
  const [info, setInfo] = useState(null);
  const [sys, setSys] = useState(null);
  const [tool, setTool] = useState({ installed: false, version: null });
  const [toolBusy, setToolBusy] = useState(false);
  const [toolPct, setToolPct] = useState(0);
  const [modelTool, setModelTool] = useState({ busy: false, pct: 0, message: "", error: "" });
  const [run, setRun] = useState(emptyRun);
  const [result, setResult] = useState({ clips: [], agents: [], projectDir: "", sourceName: "", elapsedMs: 0 });
  const [library, setLibrary] = useState([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [watchers, setWatchers] = useState([]);
  const [watchersLoading, setWatchersLoading] = useState(true);
  const [player, setPlayer] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);
  const [notice, setNotice] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [queue, setQueue] = useState([]);
  const [kitBusy, setKitBusy] = useState(false);
  const [fixBusy, setFixBusy] = useState(false);
  const [editor, setEditor] = useState(null);
  const [editorRules, setEditorRules] = useState(null);
  const [editorBusy, setEditorBusy] = useState(false);
  const [sceneModal, setSceneModal] = useState(null);
  const [onboardingReady, setOnboardingReady] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);

  const settingsRef = useRef(settings);
  const toastTimer = useRef(null);
  const queueRunRef = useRef(null);
  const jobWaiterRef = useRef(null);
  const lastJobRef = useRef(null);
  const updateCheckedRef = useRef(false);

  const notify = useCallback((text, kind = "ok") => {
    setToast({ text, kind, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(toastTimer.current);
  }, [toast]);

  const refreshLibrary = useCallback(async () => {
    if (!api) return;
    try {
      const list = await api.libraryList();
      setLibrary(Array.isArray(list) ? list : []);
    } catch {
      setLibrary([]);
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  const refreshWatchers = useCallback(async () => {
    if (!api) return;
    try {
      const list = await api.watchList();
      setWatchers(Array.isArray(list) ? list : []);
    } catch {
      setWatchers([]);
    } finally {
      setWatchersLoading(false);
    }
  }, []);

  const refreshTool = useCallback(async () => {
    if (!api) return;
    try {
      const status = await api.toolVersion();
      setTool({ installed: Boolean(status?.installed), version: status?.version || null });
    } catch {
      /* yoksay */
    }
  }, []);

  const checkEnv = useCallback(async () => {
    if (!api) return;
    try {
      setEnv(await api.checkEnv());
    } catch {
      setEnv(null);
    }
  }, []);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (!api) {
      setLoaded(true);
      setOnboardingReady(true);
      return;
    }
    api
      .loadSettings()
      .then((loadedSettings) => {
        setSettings({ ...DEFAULT_SETTINGS, ...loadedSettings });
        setLoaded(true);
        setOnboardingReady(true);
      })
      .catch(() => {
        setLoaded(true);
        setOnboardingReady(true);
      });
    api.info().then(setInfo).catch(() => {});
    checkEnv();
    refreshTool();
    refreshLibrary();
    refreshWatchers();
  }, [checkEnv, refreshTool, refreshLibrary, refreshWatchers]);

  useEffect(() => {
    if (!api) return undefined;
    const timer = setInterval(() => {
      api.sysInfo().then(setSys).catch(() => {});
    }, 4000);
    api.sysInfo().then(setSys).catch(() => {});
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!loaded || !api) return undefined;
    const timer = setTimeout(() => {
      api.saveSettings(settingsRef.current).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [settings, loaded]);

  useEffect(() => {
    if (!loaded || !api || updateCheckedRef.current || !settings.updateRepo) return;
    updateCheckedRef.current = true;
    api.updateCheck(settings.updateRepo)
      .then((response) => {
        if (response?.ok && response.updateAvailable) {
          notify(`Yeni sürüm var: v${response.latest} — Ayarlar > Güncelleme`, "warn");
        }
      })
      .catch(() => {});
  }, [loaded, settings.updateRepo, notify]);

  useEffect(() => {
    if (!api) return undefined;
    return api.onEvent((event) => {
      if (!event || !event.type) return;
      let navigate = null;

      if (event.type === "stage") {
        setRun((prev) => ({ ...prev, stages: { ...prev.stages, [event.stage]: event.status } }));
      } else if (event.type === "progress") {
        setRun((prev) => ({
          ...prev,
          percent: Math.max(0, Math.min(100, Number(event.percent) || 0)),
        }));
      } else if (event.type === "source") {
        setSource((prev) => {
          if (!prev) return { kind: "file", ...event.source };
          if (prev.kind === "url") {
            return { ...prev, ...event.source, name: prev.name, title: prev.title };
          }
          return { ...prev, ...event.source };
        });
      } else if (event.type === "clip") {
        setRun((prev) => ({
          ...prev,
          clips: [...prev.clips.filter((clip) => clip.index !== event.clip.index), event.clip].sort((a, b) => a.index - b.index),
        }));
      } else if (event.type === "log") {
        setRun((prev) => ({
          ...prev,
          logs: [...prev.logs, `${new Date().toLocaleTimeString("tr-TR")}  ${event.message}`].slice(-300),
        }));
      } else if (event.type === "done") {
        setRun((prev) => ({ ...prev, running: false, percent: 100 }));
        setResult({
          clips: event.clips || [],
          agents: event.agents || [],
          projectDir: event.projectDir || "",
          sourceName: event.sourceName || "",
          campaignInfo: event.campaignInfo || null,
          elapsedMs: event.elapsedMs || 0,
        });
        if (queueRunRef.current?.active) {
          /* Kuyruk sıradaki işe geçmeden önce Sonuçlar'a atlamayalım. */
          refreshLibrary();
          jobWaiterRef.current?.(event);
          return;
        }
        setPage("results");
        refreshLibrary();
        notify(`${(event.clips || []).length} klip hazır. İyi seyirler!`);
      } else if (event.type === "error") {
        if (queueRunRef.current?.active) {
          jobWaiterRef.current?.(event);
          return;
        }
        setRun((prev) => {
          const rawStage = event.stage || prev.errorStage || STAGE_ORDER.find((id) => prev.stages?.[id] === "running") || null;
          const failedStage = STAGE_ORDER.includes(rawStage) ? rawStage : null;
          const stages = { ...prev.stages };
          for (const id of STAGE_ORDER) {
            if (stages[id] === "running") stages[id] = id === failedStage ? "error" : "pending";
          }
          if (failedStage) stages[failedStage] = "error";
          return {
            ...prev,
            running: false,
            error: event.message || "Bilinmeyen hata",
            errorDetail: event.detail || "",
            errorCode: event.errorCode || "",
            errorStage: failedStage,
            stages,
          };
        });
        navigate = "progress";
      } else if (event.type === "cancelled") {
        if (queueRunRef.current?.active) {
          jobWaiterRef.current?.(event);
          return;
        }
        setRun((prev) => ({ ...prev, running: false, error: "", errorStage: null, errorList: null, stages: Object.fromEntries(Object.entries(prev.stages || {}).map(([k, v]) => [k, v === "running" ? "pending" : v])) }));
        notify("İşlem durduruldu.", "warn");
      }

      if (navigate) setPage(navigate);
    });
  }, [notify, refreshLibrary]);

  useEffect(() => {
    if (!api) return undefined;
    return api.onToolEvent((event) => {
      if (!event) return;
      /* Model kurulum olayları yt-dlp/indirici durumuyla karıştırılmaz. */
      if (event.scope === "model" || event.type === "model-error") {
        if (event.type === "status" || event.type === "progress") {
          setModelTool((prev) => ({
            ...prev,
            busy: true,
            pct: Number.isFinite(Number(event.percent)) ? Math.max(0, Math.min(100, Number(event.percent))) : prev.pct,
            message: event.message || prev.message,
            error: "",
          }));
        } else if (event.type === "done") {
          setModelTool({ busy: false, pct: 100, message: event.message || "Model hazır.", error: "" });
          checkEnv();
        } else if (event.type === "error" || event.type === "model-error") {
          setModelTool({ busy: false, pct: 0, message: "", error: event.message || "Model indirilemedi." });
          notify(`Model indirilemedi: ${event.message || "bilinmeyen hata"}`, "bad");
        }
        return;
      }
      if (event.type === "progress") setToolPct(event.percent || 0);
      if (event.type === "done") {
        setToolBusy(false);
        setToolPct(100);
        refreshTool();
      }
      if (event.type === "error") {
        setToolBusy(false);
        notify(`İndirici kurulamadı: ${event.message}`, "bad");
      }
    });
  }, [notify, refreshTool, checkEnv]);

  useEffect(() => {
    if (!api?.onWatchEvent) return undefined;
    return api.onWatchEvent((event) => {
      if (!event) return;
      refreshWatchers();
      if (event.type === "live") {
        notify(`Canlı yayın algılandı: ${shortName(event.title || "Kanal", 44)}. Klip işi başlatılıyor.`, "warn");
      } else if (event.type === "error" && event.message) {
        notify(`Canlı izleme: ${event.message}`, "bad");
      }
    });
  }, [notify, refreshWatchers]);

  useEffect(() => {
    if (!api?.onCampaignEvent) return undefined;
    return api.onCampaignEvent((event) => {
      if (!event || event.type !== "changes" || !Array.isArray(event.changes) || !event.changes.length) return;
      const first = event.changes[0];
      const title = String(first?.title || "Kampanya").slice(0, 38);
      const extra = event.count > 1 ? ` (+${event.count - 1} kampanya daha)` : "";
      notify(`Kampanya değişikliği: ${title}${extra} — Değişim Merkezi'nde incele.`, "warn");
    });
  }, [api, notify]);

  const update = (patch) => setSettings((prev) => ({ ...prev, ...patch }));

  const useFile = useCallback(async (file) => {
    if (!api) return;
    setNotice("");
    try {
      const probed = await api.probe(file);
      setSource({ kind: "file", ...probed });
      notify("Video hazır. Ayarlara geçebilirsin.");
      return probed;
    } catch (error) {
      notify(`Video okunamadı: ${error.message || error}`, "bad");
      throw error;
    }
  }, [notify]);

  const pickFile = useCallback(async () => {
    if (!api) return;
    const file = await api.pickVideo();
    if (!file) return;
    await useFile(file);
  }, [useFile]);

  const addFiles = useCallback(async (files) => {
    if (!api || !files?.length) return 0;
    let added = 0;
    for (const file of files) {
      try {
        const probed = await api.probe(file);
        addToQueue({
          kind: "file",
          path: probed?.path || file,
          title: probed?.title || probed?.name || shortName(file, 56),
        });
        added += 1;
      } catch {
        notify(`Okunamayan dosya atlandı: ${shortName(file, 40)}`, "warn");
      }
    }
    if (added) notify(`${added} video kuyruğa eklendi.`, "ok");
    return added;
  }, [notify]);

  const pickManyFiles = useCallback(async () => {
    if (!api?.pickVideos) return;
    const files = await api.pickVideos();
    if (!files?.length) return;
    await addFiles(files);
  }, [addFiles]);

  const resolveUrl = useCallback(async (url, liveMode = false) => {
    if (!api) return null;
    let status = await api.linkStatus();
    if (!status?.installed) {
      setToolBusy(true);
      setToolPct(0);
      const installed = await api.linkInstall(false);
      setToolBusy(false);
      if (!installed?.ok) {
        notify(`Bağlantı indirici kurulamadı: ${installed?.message || "bilinmeyen hata"}`, "bad");
        return null;
      }
      status = await api.linkStatus();
      await refreshTool();
    }

    const response = await api.linkProbe(url);
    if (!response?.ok) {
      if (response?.needsInstall) {
        notify("Bağlantı indirici hazır değil. Ayarlar'dan kurabilirsin.", "warn");
      } else {
        notify(`Bağlantı okunamadı: ${response?.message || "bilinmeyen hata"}`, "bad");
      }
      return null;
    }

    const data = response.info;
    const isLive = Boolean(data.isLive || liveMode);
    setSource({
      kind: isLive ? "live" : "url",
      url: data.url || url,
      title: data.title,
      name: data.title,
      duration: isLive ? 0 : data.duration,
      thumbnail: data.thumbnail,
      uploader: data.uploader,
      extractor: data.extractor,
      platform: data.platform || null,
      isLive,
      liveStatus: data.liveStatus || null,
    });
    if (isLive) {
      const seconds = Math.round(Number(settingsRef.current.liveSeconds) || 180);
      notify(data.isLive
        ? `${data.platform?.name ? `${data.platform.name} canlı yayını` : "Canlı yayın"} algılandı: ${seconds} saniyelik kayıttan klipler çıkarılacak.`
        : `Canlı mod: yayının ${seconds} saniyelik bölümü kaydedilip kliplenecek.`, "warn");
    } else {
      notify(`Bağlantı hazır: ${shortName(data.title, 48)}`);
    }
    return data;
  }, [notify, refreshTool]);

  /* Kampanya Keşfi: seçilen kampanyanın kurallarını uygula, istenirse doğrudan klip üret. */
  const prepareCampaign = useCallback(async ({ campaign, detail, sourceUrl, sourcePath, sourceName }) => {
    const next = { ...settingsRef.current, ...campaignPatch(campaign, detail) };
    setSettings(next);
    settingsRef.current = next;
    await api.saveSettings(next);
    /* Bağlantıyı çözümlemeden uygula: çevrimdışıyken veya yt-dlp kurulmamışken de
       kampanya kuralları kaydedilir; indirme gerekiyorsa üretim aşamasında yapılır. */
    return {
      url: String(sourceUrl || "").trim(),
      sourcePath: String(sourcePath || "").trim(),
      sourceName: String(sourceName || "").trim(),
      title: campaign?.title || "",
    };
  }, []);

  const applyCampaignSettings = useCallback(async (payload) => {
    const info = await prepareCampaign(payload);
    if (info.sourcePath) {
      setSource({
        kind: "file",
        path: info.sourcePath,
        name: info.sourceName,
        title: info.sourceName,
        duration: 0,
      });
    }
    setPage("clip-settings");
    notify(`Kampanya kuralları uygulandı: ${shortName(payload.campaign.title || info.title, 42)}`);
  }, [notify, prepareCampaign]);

  const produceCampaignClips = useCallback(async (payload) => {
    if (run.running) {
      setPage("progress");
      notify("Zaten çalışan bir iş var.", "warn");
      return;
    }
    const info = await prepareCampaign(payload);
    setRun({
      ...emptyRun(),
      running: true,
      startedAt: Date.now(),
      expected: settingsRef.current.clipCount || 5,
    });
    setResult({ clips: [], projectDir: "", sourceName: "", elapsedMs: 0 });
    setPage("progress");
    const response = await api.campaignsStart({
      url: info.url || payload.sourceUrl,
      sourcePath: info.sourcePath || "",
      title: info.sourcePath ? (info.sourceName || payload.campaign.title || info.title) : (payload.campaign.title || info.title),
      platform: info.platform || null,
      campaignId: payload.campaign.id || null,
      campaignTitle: payload.campaign.title || "",
      campaignInfo: campaignInfoFrom(payload.campaign, payload.detail),
    });
    if (!response?.ok) {
      const message = response?.message || "Klip işi başlatılamadı.";
      setRun((prev) => ({ ...prev, running: false, error: message }));
      throw new Error(message);
    }
    notify("Kampanya kuralları uygulandı; klipler hazırlanıyor.", "warn");
  }, [notify, prepareCampaign, run.running]);

  const executeItems = useCallback(async (items, sequential) => {
    if (!api || !items?.length) return;

    if (!sequential) {
      setSource(sourceFromQueueItem(items[0]));
      setRun({
        ...emptyRun(),
        running: true,
        startedAt: Date.now(),
        expected: settingsRef.current.clipCount || 5,
      });
      setResult({ clips: [], projectDir: "", sourceName: "", elapsedMs: 0 });
      setPage("progress");

      const payload = items[0].kind === "file"
        ? { sourcePath: items[0].path, title: items[0].title || items[0].name }
        : {
          url: items[0].url,
          title: items[0].title,
          live: items[0].kind === "live",
          platform: items[0].platform || null,
        };

      try {
        await api.saveSettings(settingsRef.current);
        const response = await api.start(payload);
        if (!response?.ok) {
          throw new Error(response?.message || "İş başlatılamadı.");
        }
      } catch (error) {
        setRun((prev) => ({ ...prev, running: false, error: error.message || String(error), errorStage: prev.errorStage || null }));
      }
      return;
    }

    /* Toplu kuyruk: videoları sırayla işle, biri hata verirse sonrakine geç. */
    queueRunRef.current = { active: true, cancelled: false };
    setResult({ clips: [], projectDir: "", sourceName: "", elapsedMs: 0 });
    setPage("progress");
    let success = 0;
    let lastDone = null;
    const failures = [];

    for (let i = 0; i < items.length; i += 1) {
      if (queueRunRef.current.cancelled) break;
      const item = items[i];
      setSource(sourceFromQueueItem(item));
      setRun({
        ...emptyRun(),
        running: true,
        startedAt: Date.now(),
        expected: settingsRef.current.clipCount || 5,
        queue: { index: i + 1, total: items.length },
      });

      const wait = new Promise((resolve) => {
        jobWaiterRef.current = resolve;
      });
      try {
        await api.saveSettings(settingsRef.current);
        const response = await api.start({
          sourcePath: item.kind === "file" ? item.path : undefined,
          url: item.kind === "file" ? undefined : item.url,
          title: item.title,
          live: item.kind === "live",
          platform: item.platform || null,
        });
        if (!response?.ok) throw new Error(response?.message || "İş başlatılamadı.");
        const event = await wait;
        if (event?.type === "done") {
          success += 1;
          lastDone = event;
        } else if (event?.type === "error") {
          failures.push({ title: shortName(item.title, 48), message: event.message || "Bilinmeyen hata", stage: event.stage || null });
        } else {
          break;
        }
      } catch (error) {
        failures.push({ title: shortName(item.title, 48), message: error.message || String(error), stage: null });
      } finally {
        jobWaiterRef.current = null;
      }
    }

    const wasCancelled = Boolean(queueRunRef.current?.cancelled);
    queueRunRef.current = { active: false, cancelled: false };
    setQueue([]);

    if (lastDone) {
      setResult({
        clips: lastDone.clips || [],
        agents: lastDone.agents || [],
        projectDir: lastDone.projectDir || "",
        sourceName: lastDone.sourceName || "",
        elapsedMs: lastDone.elapsedMs || 0,
      });
      if (failures.length) {
        setRun((prev) => ({
          ...prev,
          running: false,
          logs: [...(prev.logs || []), ...failures.map((f) => `Atlanan video — ${f.title}: ${f.message}`)],
        }));
        notify(
          `${success}/${items.length} video tamamlandı. Atlananlar: ${failures.slice(0, 2).map((f) => `${f.title} (${String(f.message).slice(0, 60)})`).join("; ")}`,
          "warn"
        );
      } else {
        notify(`${success}/${items.length} video tamamlandı.`);
      }
      setPage("results");
    } else if (wasCancelled) {
      setRun((prev) => ({ ...prev, running: false, error: "", errorStage: null, errorList: null }));
      setPage("home");
      notify("Kuyruk durduruldu.", "warn");
    } else {
      const allDownload = failures.length > 0 && failures.every((f) => f.stage === "download");
      setRun((prev) => ({
        ...prev,
        running: false,
        error: failures[0] ? `${failures[0].title}: ${failures[0].message}` : "Hiçbir video işlenemedi.",
        errorStage: allDownload ? "download" : (failures[0]?.stage || null),
        errorList: failures.map((f) => `${f.title}: ${f.message}`),
      }));
      setPage("progress");
    }
  }, [api, notify]);

  const startJob = useCallback(async () => {
    if (!api) return;
    if (run.running) {
      setPage("progress");
      notify("Zaten çalışan bir iş var.", "warn");
      return;
    }

    const sequential = queue.length > 0;
    const items = sequential ? queue : source ? [queueItemFromSource(source)] : [];
    if (!items.length) {
      notify("Önce bir video ekle.", "warn");
      return;
    }
    lastJobRef.current = { items, sequential };
    await executeItems(items, sequential);
  }, [api, executeItems, notify, queue, run.running, source]);

  const retryJob = useCallback(async () => {
    if (!api || run.running) return;
    const last = lastJobRef.current;
    if (last?.items?.length) {
      await executeItems(last.items, last.sequential);
      return;
    }
    if (source) {
      const items = [queueItemFromSource(source)];
      lastJobRef.current = { items, sequential: false };
      await executeItems(items, false);
      return;
    }
    setPage("home");
  }, [api, executeItems, run.running, source]);

  const installModel = useCallback(async (name) => {
    if (!api?.modelInstall || !name) return { ok: false };
    setModelTool((prev) => ({ ...prev, busy: true, pct: 0, message: `${name} modeli hazırlanıyor…`, error: "" }));
    try {
      const response = await api.modelInstall(name);
      if (!response?.ok) {
        setModelTool((prev) => ({ ...prev, busy: false, error: prev.error || response?.message || "Model indirilemedi." }));
      } else {
        await checkEnv();
      }
      return response;
    } catch (error) {
      const message = error?.message || String(error);
      setModelTool({ busy: false, pct: 0, message: "", error: message });
      return { ok: false, message };
    }
  }, [api, checkEnv]);

  const cancelJob = async () => {
    if (!api) return;
    if (queueRunRef.current?.active) queueRunRef.current.cancelled = true;
    await api.cancel();
    notify("Durduruluyor…", "warn");
  };

  const addToQueue = useCallback((item) => {
    const entry = { ...item, id: item.id || `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` };
    setQueue((prev) => [...prev, entry]);
    notify(`Kuyruğa eklendi: ${shortName(entry.title || "Video", 42)}`);
  }, [notify]);

  const removeFromQueue = useCallback((id) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearQueue = useCallback(() => setQueue([]), []);

  const addWatcher = useCallback(async (input) => {
    if (!api) return { ok: false, message: "API hazır değil." };
    const response = await api.watchAdd(input);
    if (response?.ok) {
      setWatchers(Array.isArray(response.list) ? response.list : []);
      notify(`${shortName(response.item?.title || input.url, 40)} izleme listesine eklendi.`);
    }
    return response || { ok: false, message: "Kanal eklenemedi." };
  }, [notify]);

  const updateWatcher = useCallback(async (id, patch) => {
    if (!api) return { ok: false };
    const response = await api.watchUpdate(id, patch);
    if (response?.list) setWatchers(response.list);
    return response || { ok: false };
  }, []);

  const removeWatcher = useCallback(async (id) => {
    if (!api) return { ok: false };
    const response = await api.watchRemove(id);
    if (response?.list) setWatchers(response.list);
    notify("İzleme kaydı silindi.", "warn");
    return response || { ok: false };
  }, [notify]);

  const checkWatcher = useCallback(async (id) => {
    if (!api) return { ok: false };
    const response = await api.watchCheck(id);
    if (response?.list) setWatchers(response.list);
    if (response?.ok && response.result?.live) {
      notify(response.result.started
        ? "Yayın sürüyor; klipler hazırlanıyor."
        : "Yayın sürüyor. 'Şimdi klipleri al' ile kayıt başlatabilirsin.", "warn");
    }
    return response || { ok: false };
  }, [notify]);

  const grabWatcher = useCallback(async (id) => {
    if (!api) return { ok: false };
    const response = await api.watchGrab(id);
    if (response?.ok) {
      notify("Canlı yayından klipler hazırlanıyor.", "warn");
      setResult({ clips: [], agents: [], projectDir: "", sourceName: "", elapsedMs: 0 });
      setPage("progress");
    }
    return response || { ok: false };
  }, [notify]);

  const installTool = async (force) => {
    if (!api) return;
    setToolBusy(true);
    setToolPct(0);
    const response = await api.linkInstall(force);
    setToolBusy(false);
    if (response?.ok) {
      setTool({ installed: true, version: response.version || null });
      notify(force ? "yt-dlp güncellendi." : "yt-dlp kuruldu.");
    } else {
      notify(`Kurulum başarısız: ${response?.message || "hata"}`, "bad");
    }
  };

  const openProject = async (dir) => {
    const response = await api.loadProject(dir);
    if (!response?.ok) {
      notify(`Proje açılamadı: ${response?.message || "hata"}`, "bad");
      return;
    }
    setResult({
      clips: response.clips,
      agents: response.agents || [],
      projectDir: dir,
      sourceName: response.sourceName,
      sourcePath: response.sourcePath || "",
      sourceDuration: Number(response.sourceDuration) || 0,
      campaignInfo: response.campaignInfo || null,
      elapsedMs: 0,
    });
    if (response.settings) setSettings((prev) => ({ ...prev, ...response.settings }));
    if (response.sourcePath) {
      setSource((prev) => prev && prev.path === response.sourcePath ? prev : { kind: "file", path: response.sourcePath, title: response.sourceName, name: response.sourceName, duration: Number(response.sourceDuration) || 0 });
    }
    setPage("results");
  };

  const openDemoProject = async () => {
    const demo = await api.loadDemoProject();
    if (!demo?.ok || !demo.dir) {
      notify(demo?.message || "Demo proje bulunamadı.", "warn");
      return;
    }
    await openProject(demo.dir);
  };

  const toggleFavorite = async (entry) => {
    const next = !entry.favorite;
    setLibrary((prev) => prev.map((item) => (item.dir === entry.dir ? { ...item, favorite: next } : item)));
    try {
      const response = await api.libraryUpdate(entry.dir, { favorite: next });
      if (Array.isArray(response?.list)) setLibrary(response.list);
      notify(next ? "Favorilere eklendi." : "Favorilerden çıkarıldı.");
    } catch {
      setLibrary((prev) => prev.map((item) => (item.dir === entry.dir ? { ...item, favorite: !next } : item)));
      notify("Favori kaydedilemedi.", "bad");
    }
  };

  const deleteProject = async (entry) => {
    const list = await api.libraryDelete(entry.dir, true);
    setLibrary(Array.isArray(list) ? list : []);
    notify("Proje silindi.", "warn");
  };

  const deleteClip = async (clip) => {
    if (!api || !result.projectDir) return;
    const ok = window.confirm(`"${clip.title || 'Klip'}" silinsin mi? Bu işlem geri alınamaz.`);
    if (!ok) return;
    const res = await api.deleteClip(result.projectDir, clip.index);
    if (res?.ok) {
      setResult((prev) => ({ ...prev, clips: (prev.clips || []).filter((c) => c.index !== clip.index) }));
      notify("Klip silindi.", "warn");
      refreshLibrary();
    } else {
      notify(res?.message || "Klip silinemedi.", "bad");
    }
  };

  const manualClip = async () => {
    if (!result.projectDir) { notify("Önce bir proje aç.", "warn"); return; }
    let duration = Number(result.sourceDuration) || Number(source?.duration) || 60;
    let srcPath = result.sourcePath || source?.path || "";
    if (!srcPath) {
      const file = await api?.pickVideo?.();
      if (!file) return;
      const probed = await useFile(file);
      srcPath = probed?.path || file;
      duration = Number(probed?.duration) || duration;
    }
    setEditor({
      index: -1,
      title: "Manuel Klip",
      description: "",
      hashtags: [],
      start: 0,
      end: Math.min(duration, 30),
      duration: Math.min(duration, 30),
      words: [],
      sentences: [],
      captions: settings.captions !== false,
      captionTiming: 0,
      coverTime: null,
      speed: 1,
      output: srcPath,
      sourcePath: srcPath,
      _manual: true,
    });
  };
;

  const exportAll = async (options = {}) => {
    if (!result.clips?.length) return;
    if (options.preset || options.template) {
      update({
        exportPreset: options.preset || settings.exportPreset,
        fileNameTemplate: options.template || settings.fileNameTemplate,
      });
    }
    setExporting(true);
    try {
      const response = await api.exportClips({
        files: result.clips.map((clip) => clip.output),
        preset: options.preset || settings.exportPreset || "tiktok",
        template: options.template || settings.fileNameTemplate,
        projectDir: options.projectDir || result.projectDir,
      });
      if (response?.cancelled) return;
      if (response?.ok) notify(`${response.count} klip kaydedildi.`);
      else notify(response?.message || "Klipler kaydedilemedi.", "bad");
    } finally {
      setExporting(false);
    }
  };

  const exportOne = async (clip) => {
    const response = await api.exportClips({ files: [clip.output], preset: settings.exportPreset || "tiktok", template: settings.fileNameTemplate });
    if (response?.cancelled) return;
    if (response?.ok) notify("Klip kaydedildi.");
    else notify(response?.message || "Klip kaydedilemedi.", "bad");
  };

  const exportKit = async () => {
    if (!api || !result.projectDir) return;
    setKitBusy(true);
    try {
      const response = await api.projectKit(result.projectDir);
      if (response?.ok) {
        notify(`${response.count} klip için yayın kiti hazır.`);
        api.reveal(response.folder);
      } else {
        notify(response?.message || "Yayın kiti oluşturulamadı.", "bad");
      }
    } finally {
      setKitBusy(false);
    }
  };

  const fixRules = async (index = null) => {
    if (!api || !result.projectDir || fixBusy) return null;
    setFixBusy(true);
    try {
      const response = await api.fixRules(result.projectDir, index);
      if (!response?.ok) {
        notify(response?.message || "Kurallar uygulanamadı.", "bad");
        return response || null;
      }
      if (Array.isArray(response.clips) && response.clips.length) {
        setResult((prev) => ({ ...prev, clips: response.clips }));
      }
      notify(response.message || "Kampanya kuralları uygulandı.", response.failures?.length ? "warn" : "ok");
      return response;
    } catch (error) {
      notify(error?.message || "Kurallar uygulanamadı.", "bad");
      return null;
    } finally {
      setFixBusy(false);
    }
  };

  const onClipUpdated = (updatedClip, message) => {
    if (!updatedClip) return;
    setResult((prev) => ({
      ...prev,
      clips: (prev.clips || []).map((c) => (Number(c.index) === Number(updatedClip.index) ? { ...c, ...updatedClip } : c)),
    }));
    if (message) notify(message);
  };

  const refreshMeta = async () => {
    if (!api || !result.projectDir) return;
    try {
      const response = await api.refreshMeta(result.projectDir);
      if (!response?.ok) {
        notify(response?.message || "Metinler yenilenemedi.", "bad");
        return;
      }
      if (Array.isArray(response.clips) && response.clips.length) {
        setResult((prev) => ({ ...prev, clips: response.clips }));
      }
      notify(response.message || "Klip metinleri güncellendi.");
    } catch (error) {
      notify(error?.message || "Metinler yenilenemedi.", "bad");
    }
  };

  const deliveryStatus = async (status) => {
    if (!api || !result.projectDir || !result.campaignInfo) return;
    try {
      const listRes = await api.submissionsList();
      const found = (listRes?.items || []).find((x) => x.projectDir === result.projectDir);
      let item = found;
      if (!item) {
        const camp = result.campaignInfo;
        const added = await api.submissionsAdd({
          projectDir: result.projectDir,
          campaignId: camp.id || "",
          campaignTitle: camp.title || camp.brand || "Kampanya",
          campaignUrl: camp.url || "",
          publisherName: camp.publisherName || camp.brand || "",
          publisherUrl: camp.publisherUrl || "",
          bannerUrl: camp.bannerUrl || "",
          avatarUrl: camp.avatarUrl || "",
          clipCount: (result.clips || []).length,
          okCount: (result.clips || []).filter((c) => c.campaignRuleCheck?.ok).length,
        });
        item = added?.item;
      }
      if (item) {
        const res = await api.submissionsUpdate(item.id, { status });
        if (res?.ok) notify(status === "teslim-edildi" ? "Teslim geçmişine işaretlendi." : "Teslim işareti geri alındı.");
      }
    } catch (error) {
      notify(error?.message || "Teslim kaydı güncellenemedi.", "bad");
    }
  };

  const copyText = async (text, label = "Metin") => {
    try {
      await api?.clipboardWrite(String(text || ""));
      notify(`${label} kopyalandı.`);
    } catch {
      notify("Panoya kopyalanamadı.", "bad");
    }
  };

  const clipText = (clip) =>
    [clip.title, "", clip.description || "", "", (clip.hashtags || []).join(" ")]
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const newVideo = () => {
    setEditor(null);
    setSource(null);
    setQueue([]);
    setRun(emptyRun());
    setResult({ clips: [], agents: [], projectDir: "", sourceName: "", elapsedMs: 0 });
    setNotice("");
    setPage("home");
  };

  const pickFolder = async () => {
    if (!api) return;
    const folder = await api.pickFolder();
    if (folder) {
      update({ outputDir: folder });
      notify("Çıktı klasörü güncellendi.");
    }
  };

  const pickAsset = async (kind) => {
    if (!api?.pickAsset) return null;
    try {
      return await api.pickAsset(kind);
    } catch {
      return null;
    }
  };

  const openScenes = async () => {
    if (!api || !result.projectDir) { notify("Önce bir proje aç.", "warn"); return; }
    const response = await api.sceneList(result.projectDir);
    if (!response?.ok) { notify(response?.message || "Sahne listesi alınamadı.", "bad"); return; }
    const scenes = response.scenes || [];
    if (!scenes.length) {
      notify("Bu projede sahne bilgisi yok. Yeni bir klip üretirken sahne algılamayı açık tut.", "warn");
    }
    const thumbs = await api.sceneThumbs?.(result.projectDir, scenes.slice(0, 24).map((scene) => scene.index));
    setSceneModal({
      scenes,
      selected: scenes.map((scene) => scene.index),
      thumbs: thumbs?.thumbs || {},
      title: "Sahne Klibi",
      maxSeconds: 90,
      busy: false,
    });
  };

  const buildSceneClip = async () => {
    if (!sceneModal || !result.projectDir) return;
    const ids = sceneModal.selected;
    if (!ids.length) { notify("En az bir sahne seç.", "warn"); return; }
    setSceneModal((prev) => ({ ...prev, busy: true }));
    try {
      const response = await api.sceneRender(result.projectDir, ids, {
        title: sceneModal.title,
        maxSeconds: sceneModal.maxSeconds,
      });
      if (!response?.ok) throw new Error(response?.message || "Sahne klibi oluşturulamadı.");
      setResult((prev) => ({ ...prev, clips: [...(prev.clips || []), response.clip] }));
      refreshLibrary();
      notify(response.message || "Sahne klibi hazır.");
      setSceneModal(null);
    } catch (error) {
      notify(error.message || String(error), "bad");
      setSceneModal((prev) => ({ ...prev, busy: false }));
    }
  };

  const bulkReplace = async (find, replace) => {
    if (!api || !result.projectDir) return { ok: false, message: "Proje açık değil." };
    const response = await api.bulkReplace(result.projectDir, find, replace);
    if (response?.ok) {
      setResult((prev) => {
        const updated = new Map((response.clips || []).map((clip) => [Number(clip.index), clip]));
        return {
          ...prev,
          clips: (prev.clips || []).map((clip) => {
            const next = updated.get(Number(clip.index));
            if (!next) return clip;
            return {
              ...clip,
              title: next.title,
              description: next.description,
              hashtags: next.hashtags || [],
              altTitles: next.altTitles || [],
              reasons: next.reasons || [],
              words: next.words || [],
              sentences: next.sentences || [],
              campaignRuleCheck: next.campaignRuleCheck ?? clip.campaignRuleCheck,
            };
          }),
        };
      });
      refreshLibrary();
      notify(`${response.replacements} değişiklik uygulandı.`);
    } else {
      notify(response?.message || "Toplu düzeltme başarısız.", "bad");
    }
    return response;
  };

  const openEditor = async (clip) => {
    setEditor(clip);
    setEditorRules(null);
    if (!api?.projectRules || !result.projectDir) return;
    try {
      const res = await api.projectRules(result.projectDir);
      if (res?.ok) setEditorRules(res.rules || null);
    } catch { /* kural bilgisi yoksa canlı kontrol gizlenir */ }
  };

  const closeEditor = () => {
    setEditor(null);
    setEditorRules(null);
  };

  const finishEdit = (updated, meta = {}) => {
    if (!updated) {
      closeEditor();
      return;
    }
    setResult((prev) => {
      const exists = (prev.clips || []).some((clip) => clip.index === updated.index);
      return {
        ...prev,
        clips: exists
          ? (prev.clips || []).map((clip) => (clip.index === updated.index ? updated : clip))
          : [...(prev.clips || []), updated],
      };
    });
    closeEditor();
    notify(meta.manual ? "Yeni manuel klip oluşturuldu." : "Klip güncellendi.");
    refreshLibrary();
  };

  const finishWizard = () => {
    update({ onboardingDone: true });
    setWizardStep(0);
    notify("Kurulum tamam. İyi klipler!", "ok");
  };

  const resetSettings = () => {
    setSettings({ ...DEFAULT_SETTINGS });
    notify("Ayarlar varsayılana döndü.");
  };

  const deliveryNote = async (note) => {
    if (!api || !result.projectDir || !result.campaignInfo) return;
    try {
      const listRes = await api.submissionsList();
      const item = (listRes?.items || []).find((x) => x.projectDir === result.projectDir);
      if (!item) {
        const camp = result.campaignInfo;
        const added = await api.submissionsAdd({
          projectDir: result.projectDir,
          campaignId: camp.id || "",
          campaignTitle: camp.title || camp.brand || "Kampanya",
          campaignUrl: camp.url || "",
          publisherName: camp.publisherName || camp.brand || "",
          publisherUrl: camp.publisherUrl || "",
          bannerUrl: camp.bannerUrl || "",
          avatarUrl: camp.avatarUrl || "",
          clipCount: (result.clips || []).length,
          okCount: (result.clips || []).filter((c) => c.campaignRuleCheck?.ok).length,
          note,
        });
        if (added?.ok) notify("Teslim notu kaydedildi.");
      } else {
        const res = await api.submissionsUpdate(item.id, { note });
        if (res?.ok) notify("Teslim notu kaydedildi.");
      }
    } catch (error) {
      notify(error?.message || "Not kaydedilemedi.", "bad");
    }
  };

  const onDataRestore = async () => {
    try {
      const next = await api.loadSettings();
      if (next) {
        setSettings({ ...DEFAULT_SETTINGS, ...next });
        settingsRef.current = { ...DEFAULT_SETTINGS, ...next };
      }
      refreshLibrary();
      notify("Yedek geri yüklendi; yerel kayıtlar yenilendi.");
    } catch { /* yenileme başarısız olsa da yedek yazıldı */ }
  };

  const playerList = useMemo(
    () => [...(result.clips || [])].sort((a, b) => (b.score || 0) - (a.score || 0)),
    [result.clips]
  );
  const playerIndex = player ? playerList.findIndex((clip) => clip.output === player.output) : -1;

  useEffect(() => {
    if (!player) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") setPlayer(null);
      if (event.key === "ArrowRight" && playerIndex >= 0 && playerIndex < playerList.length - 1) {
        setPlayer(playerList[playerIndex + 1]);
      }
      if (event.key === "ArrowLeft" && playerIndex > 0) {
        setPlayer(playerList[playerIndex - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player, playerIndex, playerList]);

  const runningStage = STAGE_ORDER.find((id) => run.stages?.[id] === "running");
  const stageLabel = run.running
    ? (runningStage === "download" && source?.kind === "live"
      ? "Canlı yayın kaydediliyor"
      : STAGES[runningStage] || "Hazırlanıyor")
    : run.error
      ? "Hata"
      : "Hazır";

  const envMissing = env ? (!env.ffmpeg?.ok || !env.python?.ok) : false;
  const activeNav = page === "clip-settings" || page === "results" || page === "progress" ? "home" : page;
  const model = MODELS.find((item) => item.value === settings.model) || MODELS[0];
  const memUsed = sys ? sys.memUsedGb.toFixed(1) : "—";
  const memTotal = sys ? Math.round(sys.memTotalGb) : "—";
  const cpu = sys ? `${sys.cpuPercent}%` : "—";

  const go = (target) => {
    if (target === "home") {
      if (run.running) setPage("progress");
      else setPage("home");
      return;
    }
    setPage(target);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => go("home")}>
          <span className="logo" aria-hidden="true"><i /><i /><i /></span>
          <span className="brand-text">
            <b>Kesit</b>
            <small>uzun videodan short</small>
          </span>
        </button>

        <nav className="main-nav">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${activeNav === item.id ? "active" : ""}`}
              onClick={() => go(item.id)}
            >
              <Icon name={item.icon} size={16} />
              {item.label}
              {item.id === "projects" && library.length ? <span className="nav-count">{library.length}</span> : null}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          {run.running ? (
            <button type="button" className="run-pill" onClick={() => setPage("progress")}>
              <span className="spin tiny-spin" /> %{run.percent} işleniyor
            </button>
          ) : null}

          <button
            type="button"
            className={`env-chip ${envMissing ? "bad" : "ok"}`}
            onClick={() => setPage("settings")}
            title={envMissing ? "Eksik kurulum var — Ayarlar'a git" : "Sistem hazır"}
          >
            <span className="env-dot" />
            <span>{envMissing ? "Kurulum eksik" : env ? "Sistem hazır" : "Kontrol ediliyor"}</span>
          </button>

          <span className="free-badge"><Icon name="spark" size={13} /> Sınırsız · ücretsiz</span>
        </div>
      </header>

      <main className="app-main">
        <div className="page-wrap">
          {envMissing && page !== "settings" ? (
            <div className="env-banner">
              <Icon name="alert" size={16} />
              <span>
                {!env?.ffmpeg?.ok && !env?.python?.ok
                  ? "FFmpeg ve Python eksik. Klip oluşturmak için Ayarlar'dan kontrol et."
                  : !env?.ffmpeg?.ok
                    ? "FFmpeg bulunamadı. Klip oluşturmak için kurulum gerekiyor."
                    : "Python ve faster-whisper eksik. Altyazı için kurulum gerekiyor."}
              </span>
              <button type="button" className="btn tiny" onClick={() => setPage("settings")}>
                Ayarlar <Icon name="arrow" size={13} />
              </button>
            </div>
          ) : null}

          {editor ? (
            <Editor
              clip={editor}
              projectDir={result.projectDir}
              api={api}
              busy={editorBusy}
              setBusy={setEditorBusy}
              sourceDuration={result.sourceDuration || source?.duration || 0}
              rules={editorRules}
              settings={settings}
              onUpdateSettings={update}
              onBack={closeEditor}
              onDone={finishEdit}
            />
          ) : (
            <>
          {page === "home" ? (
            <Home
              source={source}
              settings={settings}
              update={update}
              onPickFile={pickFile}
              onDropFile={useFile}
              onDropFiles={addFiles}
              onPickVideos={pickManyFiles}
              onResolveUrl={resolveUrl}
              onClearSource={() => setSource(null)}
              onNext={() => {
                if (queue.length && !source) setSource(sourceFromQueueItem(queue[0]));
                setPage("clip-settings");
              }}
              queue={queue}
              onQueueAdd={addToQueue}
              onQueueRemove={removeFromQueue}
              onQueueClear={clearQueue}
              installing={toolBusy}
              toolProgress={toolPct}
              notice={notice}
           
                onOpenDemo={openDemoProject}
              />
          ) : null}

          {page === "downloader" ? (
            <Downloader onOpenSettings={() => setPage("settings")} />
          ) : null}

          {page === "clip-settings" ? (
            <ClipSettings
              source={source}
              settings={settings}
              update={update}
              env={env}
              onBack={() => setPage("home")}
              onStart={startJob}
              onNewVideo={newVideo}
              onPickAsset={pickAsset}
            />
          ) : null}

          {page === "progress" ? (
            <Progress
              run={run}
              source={source}
              result={result}
              onCancel={cancelJob}
              onRetry={retryJob}
              onHome={newVideo}
              onResults={() => setPage("results")}
            />
          ) : null}

          {page === "results" ? (
            <Results
              result={result}
              settings={settings}
              onOpenClip={setPlayer}
              onReveal={(target) => api?.reveal(target)}
              onOpenLink={(url) => api?.openLink(url)}
              onExport={exportAll}
              onKit={exportKit}
              kitBusy={kitBusy}
              onNewVideo={newVideo}
              onProjects={() => setPage("projects")}
              exporting={exporting}
              onEdit={openEditor}
              onDelete={deleteClip}
              onManual={manualClip}
              onScenes={openScenes}
              onBulkReplace={bulkReplace}
              onFixRules={fixRules}
              fixRulesBusy={fixBusy}
              onUpdateSettings={update}
              onClipUpdated={onClipUpdated}
              onRefreshMeta={refreshMeta}
              onDeliveryStatus={deliveryStatus}
              onDeliveryNote={deliveryNote}
            />
          ) : null}

          {page === "projects" ? (
            <Projects
              library={library}
              loading={libraryLoading}
              onOpen={openProject}
              onDelete={deleteProject}
              onToggleFavorite={toggleFavorite}
              onNew={newVideo}
              onRefresh={refreshLibrary}
            />
          ) : null}

          {page === "campaigns" ? (
            <Campaigns
              onProduce={produceCampaignClips}
              onApplySettings={applyCampaignSettings}
              onNotify={notify}
              runBusy={run.running}
            />
          ) : null}

          {page === "watch" ? (
            <Watchers
              watchers={watchers}
              loading={watchersLoading}
              settings={settings}
              update={update}
              onAdd={addWatcher}
              onRemove={removeWatcher}
              onUpdate={updateWatcher}
              onCheck={checkWatcher}
              onGrab={grabWatcher}
              onProjects={() => setPage("projects")}
              runBusy={run.running}
            />
          ) : null}

          {page === "guide" ? (
            <Guide onStart={() => go("home")} env={env} tool={tool} />
          ) : null}

          {page === "settings" ? (
            <SettingsPage
              settings={settings}
              update={update}
              env={env}
              tool={tool}
              toolBusy={toolBusy}
              toolPct={toolPct}
              onInstallTool={installTool}
              onPickFolder={pickFolder}
              onReset={resetSettings}
              onCheckEnv={checkEnv}
              onDataRestore={onDataRestore}
              info={info}
              modelTool={modelTool}
              onInstallModel={installModel}
            />
          ) : null}

          {page === "accounts" ? (
            <Accounts notify={notify} />
          ) : null}
            </>
          )}
        </div>
      </main>

      <footer className="statusbar">
        <span className={`status-item strong ${run.error ? "bad" : run.running ? "live" : "ok"}`}>
          <i className="status-dot" /> {stageLabel}{run.running ? ` · ${run.percent}%` : ""}
        </span>
        <span className="status-item">CPU {cpu}</span>
        <span className="status-item">RAM {memUsed} / {memTotal} GB</span>
        <span className="status-item">Model <b>{model.name}</b></span>
        <span className="status-item">Encoder <b>{settings.encoder === "cpu" ? "x264" : "Otomatik"}</b></span>
        <span className="status-item">AI <b>Yerel</b></span>
        <span className="status-grow" />
        <span className="status-support" title={`Destek ve iletişim: Telegram / Instagram: ${SUPPORT_HANDLE}`}>
          <Icon name="spark" size={11} />
          <span>Destek:</span>
          {SUPPORT_LINKS.map((link, index) => (
            <React.Fragment key={link.id}>
              {index ? <span className="status-support-sep">/</span> : null}
              <button
                type="button"
                className="status-support-link"
                onClick={() => api?.supportOpen?.(link.url)}
                title={`${link.label}: ${SUPPORT_HANDLE}`}
              >
                {link.label}
              </button>
            </React.Fragment>
          ))}
          <b>@{SUPPORT_HANDLE}</b>
        </span>
        <span className="status-item muted">v{info?.version || "0.6.0"}</span>
      </footer>

      {toast ? (
        <div className={`toast ${toast.kind}`} key={toast.id}>
          <Icon name={toast.kind === "bad" ? "alert" : toast.kind === "warn" ? "info" : "check"} size={16} />
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Kapat"><Icon name="x" size={14} /></button>
        </div>
      ) : null}

      <Modal open={onboardingReady && settings.onboardingDone !== true} onClose={finishWizard}>
        <div className="wizard">
          <div className="wizard-head">
            <span className="logo large" aria-hidden="true"><i /><i /><i /></span>
            <span className="eyebrow">Kesit’e hoş geldin</span>
            <h2>Üç adımda hazır</h2>
            <p>Her şey bu bilgisayarda çalışır. Ücretsiz, sınırsız ve hesapsız.</p>
            <div className="wizard-steps">
              {[0, 1, 2].map((step) => <i key={step} className={wizardStep >= step ? "on" : ""} />)}
            </div>
          </div>

          {wizardStep === 0 ? (
            <div className="wizard-body">
              <div className="wizard-feature"><Icon name="film" size={18} /><div><b>Video seç veya bırak</b><small>Yerel dosya, bağlantı ya da canlı yayın.</small></div></div>
              <div className="wizard-feature"><Icon name="spark" size={18} /><div><b>En iyi anlar otomatik</b><small>Yerel ajanlar klipleri puanlar, başlık yazar.</small></div></div>
              <div className="wizard-feature"><Icon name="text" size={18} /><div><b>Altyazı gömülü</b><small>Transkripsiyon ve metadata tamamen çevrimdışı.</small></div></div>
            </div>
          ) : null}

          {wizardStep === 1 ? (
            <div className="wizard-body">
              <p className="wizard-lead">Konuşma modelini seç. <b>Small</b> pakete dahil ve her PC’de çalışır.</p>
              <div className="wizard-models">
                {MODELS.map((item) => {
                  const available = env?.models?.[item.value] === true;
                  return (
                    <button
                      type="button"
                      key={item.value}
                      className={`wizard-model ${settings.model === item.value ? "active" : ""}`}
                      onClick={() => update({ model: item.value })}
                    >
                      <b>{item.name}</b>
                      <small>{item.tag} · {item.size}</small>
                      <span className={available ? "ready" : "download"}>{available ? "Cihazda hazır" : "İndirilecek"}</span>
                    </button>
                  );
                })}
              </div>
              {env?.models?.[settings.model] === false ? (
                <>
                  <button
                    type="button"
                    className="btn subtle"
                    disabled={Boolean(modelTool?.busy)}
                    onClick={() => installModel(settings.model)}
                  >
                    <Icon name="download" size={14} /> {modelTool?.busy ? `İndiriliyor${modelTool.pct ? ` %${modelTool.pct}` : "…"}` : "Seçili modeli şimdi indir"}
                  </button>
                  {modelTool?.error ? <p className="field-note" style={{ color: "#ffb0b0" }}>{modelTool.error}</p> : null}
                </>
              ) : null}
            </div>
          ) : null}

          {wizardStep === 2 ? (
            <div className="wizard-body">
              <div className="field">
                <label>Varsayılan dil</label>
                <select value={settings.language} onChange={(event) => update({ language: event.target.value })}>
                  {LANGUAGES.map((item) => <option key={item.value} value={item.value}>{item.name}</option>)}
                </select>
              </div>
              <button
                type="button"
                className={`wizard-toggle ${settings.captions !== false ? "on" : ""}`}
                onClick={() => update({ captions: settings.captions === false })}
              >
                <Icon name="text" size={15} /> Altyazılar {settings.captions !== false ? "açık" : "kapalı"}
              </button>
              <div className="field">
                <label>Güncelleme için GitHub deposu <small>(isteğe bağlı)</small></label>
                <input
                  value={settings.updateRepo || ""}
                  placeholder="kullanici/kesit"
                  spellCheck={false}
                  onChange={(event) => update({ updateRepo: event.target.value.trim() })}
                />
                <p className="field-note">Yeni sürüm yayınlanınca Ayarlar’da haber verir.</p>
              </div>
            </div>
          ) : null}

          <div className="wizard-actions">
            {wizardStep > 0 ? (
              <button type="button" className="btn ghost" onClick={() => setWizardStep((step) => step - 1)}>Geri</button>
            ) : <span />}
            {wizardStep < 2 ? (
              <button type="button" className="btn primary" onClick={() => setWizardStep((step) => step + 1)}>
                Devam <Icon name="arrow" size={15} />
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={finishWizard}>
                Başla <Icon name="check" size={15} />
              </button>
            )}
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(sceneModal)} onClose={() => !sceneModal?.busy && setSceneModal(null)} wide>
        {sceneModal ? (
          <div className="scene-modal">
            <div className="scene-modal-head">
              <div>
                <span className="eyebrow"><Icon name="grid" size={13} /> Sahne seçimi</span>
                <h2>Beğendiğin sahnelerden klip yap</h2>
                <p>İşaretini kaldırdığın sahneler klibe girmez. Seçilen sahneler sırayla birleştirilir.</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSceneModal(null)} disabled={sceneModal.busy} aria-label="Kapat">
                <Icon name="x" size={16} />
              </button>
            </div>

            {!sceneModal.scenes.length ? (
              <p className="scene-empty">Bu projenin sahne analizi bulunamadı. Yeni klip üretirken “Sahne analizi” ayarını açık bırak.</p>
            ) : (
              <>
                <div className="scene-toolbar">
                  <button
                    type="button"
                    className="btn tiny subtle"
                    onClick={() => setSceneModal((prev) => ({ ...prev, selected: prev.selected.length === prev.scenes.length ? [] : prev.scenes.map((s) => s.index) }))}
                  >
                    {sceneModal.selected.length === sceneModal.scenes.length ? "Hiçbirini seçme" : "Tümünü seç"}
                  </button>
                  <span>{sceneModal.selected.length} / {sceneModal.scenes.length} sahne seçili</span>
                  <label>
                    En fazla
                    <input
                      type="number"
                      min="5"
                      max="300"
                      value={sceneModal.maxSeconds}
                      onChange={(event) => setSceneModal((prev) => ({ ...prev, maxSeconds: Number(event.target.value) || 90 }))}
                    />
                    sn
                  </label>
                  <label className="scene-title-field">
                    Başlık
                    <input
                      value={sceneModal.title}
                      maxLength={90}
                      onChange={(event) => setSceneModal((prev) => ({ ...prev, title: event.target.value }))}
                    />
                  </label>
                </div>

                <div className="scene-grid">
                  {sceneModal.scenes.map((scene) => {
                    const selected = sceneModal.selected.includes(scene.index);
                    const thumb = sceneModal.thumbs[scene.index];
                    return (
                      <button
                        type="button"
                        key={scene.index}
                        className={`scene-card ${selected ? "selected" : ""}`}
                        onClick={() => setSceneModal((prev) => ({
                          ...prev,
                          selected: selected
                            ? prev.selected.filter((id) => id !== scene.index)
                            : [...prev.selected, scene.index].sort((a, b) => a - b),
                        }))}
                      >
                        <span className="scene-thumb">
                          {thumb ? <img src={api?.mediaUrl(thumb)} alt="" /> : <Icon name="film" size={20} />}
                          <b>{selected ? <Icon name="check" size={13} /> : scene.index + 1}</b>
                        </span>
                        <span className="scene-copy">
                          <strong>Sahne {scene.index + 1}</strong>
                          <small>{fmtDuration(scene.start)} – {fmtDuration(scene.end)} · {fmtDuration(scene.duration)}</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="scene-modal-actions">
              <button type="button" className="btn ghost" onClick={() => setSceneModal(null)} disabled={sceneModal.busy}>Vazgeç</button>
              <button type="button" className="btn primary" onClick={buildSceneClip} disabled={sceneModal.busy || !sceneModal.selected.length || !sceneModal.scenes.length}>
                {sceneModal.busy ? <><span className="spin tiny-spin" /> Birleştiriliyor…</> : <><Icon name="spark" size={15} /> Yeni klip oluştur</>}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={Boolean(player)} onClose={() => setPlayer(null)} wide>
        {player ? (
          <div className="player">
            <div className="player-video">
              <video key={player.output} src={api?.mediaUrl(player.output)} controls autoPlay playsInline />
            </div>
            <div className="player-side">
              <span className="eyebrow">
                <Icon name="scissors" size={13} />
                {playerIndex >= 0 ? `Klip ${playerIndex + 1} / ${playerList.length}` : "Klip"}
              </span>
              <h2>{player.title || `Klip ${player.index}`}</h2>
              <p className="player-meta">
                {fmtDuration(player.duration)} · {fmtSize(player.sizeBytes)} · {settings.aspect}
              </p>

              <div className="meta-block">
                <div className="meta-row">
                  <span className="meta-label">Başlık</span>
                  <div className="meta-line">
                    <p>{player.title || "—"}</p>
                    <button type="button" className="copy-btn" title="Başlığı kopyala" onClick={() => copyText(player.title, "Başlık")}>
                      <Icon name="copy" size={13} />
                    </button>
                  </div>
                </div>
                <div className="meta-row">
                  <span className="meta-label">Açıklama</span>
                  <div className="meta-line">
                    <p>{player.description || "Bu klip için açıklama yok."}</p>
                    <button type="button" className="copy-btn" title="Açıklamayı kopyala" onClick={() => copyText(player.description, "Açıklama")}>
                      <Icon name="copy" size={13} />
                    </button>
                  </div>
                </div>
                <div className="meta-row">
                  <span className="meta-label">Hashtag'ler</span>
                  <div className="hashtag-row">
                    {(player.hashtags || []).length
                      ? player.hashtags.map((tag) => <span key={tag}>{tag}</span>)
                      : <p className="muted">—</p>}
                  </div>
                </div>
                <button type="button" className="btn subtle copy-all" onClick={() => copyText(clipText(player), "Metin")}>
                  <Icon name="copy" size={14} /> Tüm metni kopyala
                </button>
              </div>

              <div className="agent-bars">
                <span className="meta-label">Ajan puanları</span>
                {Object.entries(AGENT_INFO).map(([id, agent]) => {
                  const value = Number(player.agentScores?.[id] || 0);
                  const width = Math.max(0, Math.min(1, value / agent.max));
                  return (
                    <div className="agent-bar-row" key={id} title={agent.note}>
                      <span>{agent.name.replace(" ajanı", "")}</span>
                      <div className="agent-bar"><i style={{ width: `${width * 100}%` }} className={value < 0 ? "bad" : ""} /></div>
                      <b>{value.toFixed(1)}</b>
                    </div>
                  );
                })}
              </div>

              <div className="player-actions">
                <button type="button" className="btn primary" onClick={() => exportOne(player)}>
                  <Icon name="download" size={15} /> Kaydet
                </button>
                <button type="button" className="btn subtle" onClick={() => api?.reveal(player.output)}>
                  <Icon name="folder" size={15} /> Klasörde göster
                </button>
              </div>

              <div className="player-nav">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={playerIndex <= 0}
                  onClick={() => setPlayer(playerList[playerIndex - 1])}
                >
                  <Icon name="chevron" size={15} className="flip" /> Önceki
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={playerIndex < 0 || playerIndex >= playerList.length - 1}
                  onClick={() => setPlayer(playerList[playerIndex + 1])}
                >
                  Sonraki <Icon name="chevron" size={15} />
                </button>
              </div>

              <div className="player-note">
                <CaptionSample
                  text={player.title || "KLİP"}
                  styleClass={`cap-${settings.captionStyle || "punch"}`}
                  size={1}
                  opacity={1}
                />
                <small>Altyazılar videoya gömülü olarak kaydedildi.</small>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
