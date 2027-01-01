"use strict";

const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("kesit", {
  // Electron 32+ sürümlerinde File.path kaldırıldı; sürükle-bırak için gerçek yol.
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },

  info: () => ipcRenderer.invoke("app:info"),
  checkEnv: () => ipcRenderer.invoke("env:check"),
  sysInfo: () => ipcRenderer.invoke("sys:info"),
  updateCheck: (repo) => ipcRenderer.invoke("update:check", repo),
  updateOpen: (url) => ipcRenderer.invoke("update:open", url),
  supportOpen: (url) => ipcRenderer.invoke("support:open", url),
  modelInstall: (model) => ipcRenderer.invoke("model:install", model),

  loadSettings: () => ipcRenderer.invoke("settings:load"),
  saveSettings: (settings) => ipcRenderer.invoke("settings:save", settings),

  pickVideo: () => ipcRenderer.invoke("dialog:video"),
  pickVideos: () => ipcRenderer.invoke("dialog:videos"),
  pickFolder: () => ipcRenderer.invoke("dialog:folder"),
  pickAsset: (kind) => ipcRenderer.invoke("dialog:asset", kind),
  probe: (file) => ipcRenderer.invoke("source:probe", file),

  linkStatus: () => ipcRenderer.invoke("link:status"),
  linkInstall: (force) => ipcRenderer.invoke("link:install", Boolean(force)),
  linkProbe: (url) => ipcRenderer.invoke("link:probe", url),
  toolVersion: () => ipcRenderer.invoke("tool:version"),

  dlState: () => ipcRenderer.invoke("dl:state"),
  dlSavePrefs: (patch) => ipcRenderer.invoke("dl:prefs", patch),
  dlProbe: (input) => ipcRenderer.invoke("dl:probe", input),
  dlAdd: (input) => ipcRenderer.invoke("dl:add", input),
  dlStart: () => ipcRenderer.invoke("dl:start"),
  dlCancel: (id) => ipcRenderer.invoke("dl:cancel", id),
  dlCancelAll: () => ipcRenderer.invoke("dl:cancelAll"),
  dlRetry: (id) => ipcRenderer.invoke("dl:retry", id),
  dlRemove: (id) => ipcRenderer.invoke("dl:remove", id),
  dlClearFinished: () => ipcRenderer.invoke("dl:clearFinished"),
  dlInstallTool: () => ipcRenderer.invoke("dl:installTool"),
  dlPickFolder: () => ipcRenderer.invoke("dl:pickFolder"),
  dlPickCookies: () => ipcRenderer.invoke("dl:pickCookies"),
  dlOpenFolder: (dir) => ipcRenderer.invoke("dl:openFolder", dir),

  libraryList: () => ipcRenderer.invoke("library:list"),
  libraryDelete: (dir, removeFiles) => ipcRenderer.invoke("library:delete", dir, Boolean(removeFiles)),
  libraryUpdate: (dir, patch) => ipcRenderer.invoke("library:update", dir, patch),
  loadProject: (dir) => ipcRenderer.invoke("project:load", dir),
  loadDemoProject: () => ipcRenderer.invoke("project:demo"),

  accountsList: () => ipcRenderer.invoke("accounts:list"),
  accountsSave: (kind, item) => ipcRenderer.invoke("accounts:save", kind, item),
  accountsRemove: (kind, id) => ipcRenderer.invoke("accounts:remove", kind, id),
  accountsActive: (id) => ipcRenderer.invoke("accounts:active", id),
  accountsTest: (account) => ipcRenderer.invoke("accounts:test", account),
  accountsValidate: (kind, item) => ipcRenderer.invoke("accounts:validate", kind, item),
  clipboardRead: () => ipcRenderer.invoke("clipboard:read"),
  clipboardWrite: (text) => ipcRenderer.invoke("clipboard:write", text),

  start: (payload) => ipcRenderer.invoke("pipeline:start", payload),
  cancel: () => ipcRenderer.invoke("pipeline:cancel"),

  exportClips: (files) => ipcRenderer.invoke("clips:export", files),
  projectKit: (dir) => ipcRenderer.invoke("project:kit", dir),
  fixRules: (dir, index) => ipcRenderer.invoke("project:fixRules", dir, index ?? null),
  cleanupPreview: (dir, index, options) => ipcRenderer.invoke("clip:cleanupPreview", dir, index, options || {}),
  cleanupApply: (dir, index, payload) => ipcRenderer.invoke("clip:cleanupApply", dir, index, payload || {}),
  reRender: (dir, index, edit) => ipcRenderer.invoke("clip:rerender", dir, index, edit),
  rerenderClip: (dir, index, edit) => ipcRenderer.invoke("clip:rerender", dir, index, edit),
  deleteClip: (dir, index) => ipcRenderer.invoke("clip:delete", dir, index),
  manualClip: (dir, payload) => ipcRenderer.invoke("clip:manual", dir, payload),
  bulkReplace: (dir, find, replace) => ipcRenderer.invoke("project:bulkReplace", dir, find, replace),
  projectRules: (dir) => ipcRenderer.invoke("project:rules", dir),
  projectCaptions: (dir) => ipcRenderer.invoke("project:captions", dir),
  refreshMeta: (dir) => ipcRenderer.invoke("project:refreshMeta", dir),
  sceneList: (dir) => ipcRenderer.invoke("scene:list", dir),
  sceneThumbs: (dir, ids) => ipcRenderer.invoke("scene:thumbs", dir, ids),
  sceneRender: (dir, ids, options) => ipcRenderer.invoke("scene:render", dir, ids, options),

  watchList: () => ipcRenderer.invoke("watch:list"),
  watchAdd: (input) => ipcRenderer.invoke("watch:add", input),
  watchUpdate: (id, patch) => ipcRenderer.invoke("watch:update", id, patch),
  watchRemove: (id) => ipcRenderer.invoke("watch:remove", id),
  watchCheck: (id) => ipcRenderer.invoke("watch:check", id),
  watchGrab: (id) => ipcRenderer.invoke("watch:grab", id),

  campaignsLoad: () => ipcRenderer.invoke("campaigns:load"),
  campaignsRefresh: (options) => ipcRenderer.invoke("campaigns:refresh", options || {}),
  campaignsChanges: () => ipcRenderer.invoke("campaigns:changes"),
  campaignsDetail: (id) => ipcRenderer.invoke("campaigns:detail", id),
  campaignsImport: (text) => ipcRenderer.invoke("campaigns:import", text),
  campaignsAdLink: (text) => ipcRenderer.invoke("campaigns:ad-link", text),
  campaignsFavorite: (id, value) => ipcRenderer.invoke("campaigns:favorite", id, value),
  campaignsWatch: (id, value) => ipcRenderer.invoke("campaigns:watch", id, value),
  campaignsCheckWatched: () => ipcRenderer.invoke("campaigns:checkWatched"),
  campaignsReread: (id) => ipcRenderer.invoke("campaigns:reread", id),
  campaignsClear: () => ipcRenderer.invoke("campaigns:clear"),
  campaignsStart: (payload) => ipcRenderer.invoke("campaigns:start", payload),

  submissionsList: () => ipcRenderer.invoke("submissions:list"),
  submissionsAdd: (payload) => ipcRenderer.invoke("submissions:add", payload),
  submissionsUpdate: (id, patch) => ipcRenderer.invoke("submissions:update", id, patch),
  submissionsRemove: (id) => ipcRenderer.invoke("submissions:remove", id),
  submissionsCsv: () => ipcRenderer.invoke("submissions:csv"),
  submissionsBoard: () => ipcRenderer.invoke("submissions:board"),
  submissionsUpsert: (payload) => ipcRenderer.invoke("submissions:upsert", payload),
  submissionsImportCsv: (text) => ipcRenderer.invoke("submissions:importCsv", text),

  dataStats: () => ipcRenderer.invoke("data:stats"),
  dataBackup: () => ipcRenderer.invoke("data:backup"),
  dataRestore: (file) => ipcRenderer.invoke("data:restore", file),
  dataOpenFolder: () => ipcRenderer.invoke("data:open-folder"),
  dataSupportPackage: (opts) => ipcRenderer.invoke("data:supportPackage", opts || {}),

  reveal: (file) => ipcRenderer.invoke("shell:reveal", file),
  openLink: (url) => ipcRenderer.invoke("shell:open-link", url),
  openFile: (file) => ipcRenderer.invoke("shell:open", file),

  mediaUrl: (file) => `kesit://media/?p=${encodeURIComponent(file)}`,
  toFileUrl: (file) => `kesit://media/?p=${encodeURIComponent(file)}`,

  onEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("pipeline:event", handler);
    return () => ipcRenderer.removeListener("pipeline:event", handler);
  },

  onToolEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("tool:event", handler);
    return () => ipcRenderer.removeListener("tool:event", handler);
  },

  onDownloadEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("download:event", handler);
    return () => ipcRenderer.removeListener("download:event", handler);
  },

  onWatchEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("watch:event", handler);
    return () => ipcRenderer.removeListener("watch:event", handler);
  },

  onCampaignEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("campaigns:event", handler);
    return () => ipcRenderer.removeListener("campaigns:event", handler);
  },
});
