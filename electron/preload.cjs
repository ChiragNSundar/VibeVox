const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("vibevoxDesktop", {
  getTabs: () => ipcRenderer.invoke("tabs:list"),
  switchTab: (tabId) => ipcRenderer.send("tabs:switch", tabId),
  toggleSplit: () => ipcRenderer.send("split:toggle"),
  setSplitRatio: (ratio) => ipcRenderer.send("split:setRatio", ratio),
  copyContext: () => ipcRenderer.invoke("context:copy"),
  goBack: () => ipcRenderer.send("tabs:back"),
  goForward: () => ipcRenderer.send("tabs:forward"),
  reload: () => ipcRenderer.send("tabs:reload"),
  openConnect: () => ipcRenderer.send("tabs:openConnect"),
  getVersion: () => ipcRenderer.invoke("app:getVersion"),
  getUpdaterState: () => ipcRenderer.invoke("updater:getState"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  minimizeWindow: () => ipcRenderer.send("window:minimize"),
  toggleMaximizeWindow: () => ipcRenderer.send("window:toggleMaximize"),
  closeWindow: () => ipcRenderer.send("window:close"),
  isMaximized: () => ipcRenderer.invoke("window:isMaximized"),
  getAiStatus: () => ipcRenderer.invoke("ai:getStatus"),
  refreshAiStatus: () => ipcRenderer.invoke("ai:refreshStatus"),
  onSplitState: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("split:state", listener);
    return () => ipcRenderer.removeListener("split:state", listener);
  },
  onUpdaterState: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("updater:state", listener);
    return () => ipcRenderer.removeListener("updater:state", listener);
  },
  onMaximized: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, isMax) => callback(Boolean(isMax));
    ipcRenderer.on("window:maximized", listener);
    return () => ipcRenderer.removeListener("window:maximized", listener);
  },
  onAiStatus: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("ai:status", listener);
    return () => ipcRenderer.removeListener("ai:status", listener);
  },
});
