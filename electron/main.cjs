// Minimal Electron desktop wrapper for VibeVox.
// Hosts three isolated tabs in a single window:
//   - VibeVox  (persist:vibevox)  → local dev server or deployed URL
//   - Gemini   (persist:gemini)   → https://gemini.google.com (real web login)
//   - ChatGPT  (persist:chatgpt)  → https://chatgpt.com (real web login)
//
// Each tab keeps its own persistent Chromium session across restarts.
// Usage: npm run desktop  (requires: npm install -D electron)

const path = require("node:path");
const { app, BrowserWindow, WebContentsView, BrowserView, ipcMain, session, shell } = require("electron");

const TAB_BAR_HEIGHT = 44;
const VIBEVOX_URL = process.env.VIBEVOX_URL || "http://localhost:8080";

const TABS = [
  { id: "vibevox", label: "VibeVox", url: VIBEVOX_URL, partition: "persist:vibevox" },
  { id: "gemini", label: "Gemini (web)", url: "https://gemini.google.com", partition: "persist:gemini" },
  { id: "chatgpt", label: "ChatGPT (web)", url: "https://chatgpt.com", partition: "persist:chatgpt" },
];

let mainWindow = null;
let activeTabId = "vibevox";
/** @type {Map<string, any>} */
const views = new Map();

function createView(tab) {
  const ViewClass = WebContentsView || BrowserView;
  const webPreferences = {
    partition: tab.partition,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  };
  return new ViewClass({ webPreferences });
}

function attachView(win, view) {
  if (win.contentView && typeof win.contentView.addChildView === "function") {
    win.contentView.addChildView(view);
  } else {
    win.addBrowserView(view);
  }
}

function setActiveView(win, tabId) {
  const view = views.get(tabId);
  if (!view || !win) return;
  activeTabId = tabId;

  const [width, height] = win.getContentSize();
  const bounds = { x: 0, y: TAB_BAR_HEIGHT, width, height: Math.max(0, height - TAB_BAR_HEIGHT) };

  if (win.contentView && typeof win.contentView.addChildView === "function") {
    for (const [id, v] of views.entries()) {
      v.setVisible(id === tabId);
    }
    view.setBounds(bounds);
  } else {
    win.setBrowserView(view);
    view.setBounds(bounds);
  }

  win.webContents.send("tabs:active", tabId);
}

function configureSessions() {
  // Remove the `Electron/<version>` token on external chat sessions so standard
  // browser sign-in flows work cleanly inside the desktop window.
  const baseUa = session.defaultSession.getUserAgent();
  const chromeUa = baseUa.replace(/\s+Electron\/[\d.]+/i, "");

  for (const tab of TABS) {
    if (tab.id === "vibevox") continue;
    const ses = session.fromPartition(tab.partition);
    ses.setUserAgent(chromeUa);
  }
}

function createWindow() {
  configureSessions();

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#1b1b1f",
    title: "VibeVox Studio",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "shell.html"));

  for (const tab of TABS) {
    const view = createView(tab);
    attachView(mainWindow, view);
    view.webContents.loadURL(tab.url);

    // Keep OAuth login popups inside the same partition session; send unrelated
    // target=_blank links to the OS browser.
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (/accounts\.google\.com|auth\.openai\.com|openai\.com|gemini\.google\.com|chatgpt\.com/i.test(url)) {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            width: 520,
            height: 700,
            webPreferences: {
              partition: tab.partition,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    });

    // Support Ctrl+1 / Ctrl+2 / Ctrl+3 tab switching from inside any webview.
    view.webContents.on("before-input-event", (_event, input) => {
      if ((input.control || input.meta) && !input.alt && !input.shift && input.type === "keyDown") {
        if (input.key === "1") setActiveView(mainWindow, "vibevox");
        if (input.key === "2") setActiveView(mainWindow, "gemini");
        if (input.key === "3") setActiveView(mainWindow, "chatgpt");
      }
    });

    views.set(tab.id, view);
  }

  mainWindow.on("resize", () => {
    if (mainWindow) setActiveView(mainWindow, activeTabId);
  });

  mainWindow.webContents.once("did-finish-load", () => {
    setActiveView(mainWindow, "vibevox");
  });

  mainWindow.on("closed", () => {
    views.clear();
    mainWindow = null;
  });
}

ipcMain.handle("tabs:list", () => TABS.map(({ id, label }) => ({ id, label })));
ipcMain.on("tabs:switch", (_event, tabId) => {
  if (mainWindow && views.has(tabId)) {
    setActiveView(mainWindow, tabId);
  }
});
ipcMain.on("tabs:back", () => {
  const wc = views.get(activeTabId)?.webContents;
  if (wc && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
  else if (wc && wc.canGoBack?.()) wc.goBack();
});
ipcMain.on("tabs:forward", () => {
  const wc = views.get(activeTabId)?.webContents;
  if (wc && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
  else if (wc && wc.canGoForward?.()) wc.goForward();
});
ipcMain.on("tabs:reload", () => {
  views.get(activeTabId)?.webContents?.reload();
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
