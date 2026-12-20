const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("vibevoxDesktop", {
  getTabs: () => ipcRenderer.invoke("tabs:list"),
  switchTab: (tabId) => ipcRenderer.send("tabs:switch", tabId),
  goBack: () => ipcRenderer.send("tabs:back"),
  goForward: () => ipcRenderer.send("tabs:forward"),
  reload: () => ipcRenderer.send("tabs:reload"),
  onActiveTab: (callback) => {
    const listener = (_event, tabId) => callback(tabId);
    ipcRenderer.on("tabs:active", listener);
    return () => ipcRenderer.removeListener("tabs:active", listener);
  },
});
