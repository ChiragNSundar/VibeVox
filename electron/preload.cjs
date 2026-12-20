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
  onSplitState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("split:state", listener);
    return () => ipcRenderer.removeListener("split:state", listener);
  },
});
