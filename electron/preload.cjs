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
  getVersion: () => ipcRenderer.invoke("app:getVersion"),
  getUpdaterState: () => ipcRenderer.invoke("updater:getState"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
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
});
