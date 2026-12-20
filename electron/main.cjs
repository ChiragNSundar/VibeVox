// Electron desktop wrapper for VibeVox Studio.
// Hosts three isolated, persistent Chromium tabs in one window:
//   - VibeVox  (persist:vibevox)  → local dev server or VIBEVOX_URL
//   - Gemini   (persist:gemini)   → https://gemini.google.com (real web login)
//   - ChatGPT  (persist:chatgpt)  → https://chatgpt.com (real web login)
//
// Features:
//   - Split-screen mode (Ctrl+\): VibeVox left + Gemini or ChatGPT right
//   - Draggable split divider (pointer drag via shell.html)
//   - 1-click "Copy Context": reads enabled Memory notes + VibeLyrics draft
//     from the VibeVox tab and writes a formatted Markdown brief to clipboard.

const path = require("node:path");
const {
  app,
  BrowserWindow,
  WebContentsView,
  BrowserView,
  ipcMain,
  session,
  shell,
  clipboard,
} = require("electron");

const TAB_BAR_HEIGHT = 44;
const DIVIDER_WIDTH = 6;
const VIBEVOX_URL = process.env.VIBEVOX_URL || "http://localhost:8080";

const TABS = [
  { id: "vibevox", label: "VibeVox", url: VIBEVOX_URL, partition: "persist:vibevox" },
  { id: "gemini", label: "Gemini (web)", url: "https://gemini.google.com", partition: "persist:gemini" },
  { id: "chatgpt", label: "ChatGPT (web)", url: "https://chatgpt.com", partition: "persist:chatgpt" },
];

let mainWindow = null;
let activeTabId = "vibevox";
let splitMode = false;
let splitRightTabId = "gemini";
let splitRatio = 0.5;
/** @type {Map<string, any>} */
const views = new Map();

function isModernViewSupported(win) {
  return Boolean(win && win.contentView && typeof win.contentView.addChildView === "function");
}

function createView(tab) {
  const ViewClass = WebContentsView || BrowserView;
  return new ViewClass({
    webPreferences: {
      partition: tab.partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
}

function attachView(win, view) {
  if (isModernViewSupported(win)) {
    win.contentView.addChildView(view);
  } else {
    win.addBrowserView(view);
  }
}

function layoutViews() {
  if (!mainWindow) return;
  const [width, height] = mainWindow.getContentSize();
  const availH = Math.max(0, height - TAB_BAR_HEIGHT);

  if (isModernViewSupported(mainWindow)) {
    if (splitMode) {
      const leftW = Math.max(320, Math.min(width - 320 - DIVIDER_WIDTH, Math.round(width * splitRatio)));
      const rightX = leftW + DIVIDER_WIDTH;
      const rightW = Math.max(0, width - rightX);

      for (const [id, v] of views.entries()) {
        if (id === "vibevox") {
          v.setVisible(true);
          v.setBounds({ x: 0, y: TAB_BAR_HEIGHT, width: leftW, height: availH });
        } else if (id === splitRightTabId) {
          v.setVisible(true);
          v.setBounds({ x: rightX, y: TAB_BAR_HEIGHT, width: rightW, height: availH });
        } else {
          v.setVisible(false);
        }
      }
      mainWindow.webContents.send("split:state", {
        splitMode,
        splitRightTabId,
        splitRatio,
        dividerLeft: leftW,
        dividerWidth: DIVIDER_WIDTH,
        activeTabId,
      });
      return;
    }

    for (const [id, v] of views.entries()) {
      const visible = id === activeTabId;
      v.setVisible(visible);
      if (visible) {
        v.setBounds({ x: 0, y: TAB_BAR_HEIGHT, width, height: availH });
      }
    }
  } else {
    const view = views.get(activeTabId);
    if (view) {
      mainWindow.setBrowserView(view);
      view.setBounds({ x: 0, y: TAB_BAR_HEIGHT, width, height: availH });
    }
  }

  mainWindow.webContents.send("split:state", {
    splitMode,
    splitRightTabId,
    splitRatio,
    dividerLeft: 0,
    dividerWidth: 0,
    activeTabId,
  });
}

function setActiveTab(tabId) {
  if (!views.has(tabId)) return;
  activeTabId = tabId;
  if (splitMode && tabId !== "vibevox") {
    splitRightTabId = tabId;
  } else if (splitMode && tabId === "vibevox") {
    // Switching directly to VibeVox stays in split mode unless toggled off
  }
  layoutViews();
}

function toggleSplit() {
  splitMode = !splitMode;
  if (splitMode && activeTabId !== "vibevox") {
    splitRightTabId = activeTabId;
  }
  layoutViews();
}

function configureSessions() {
  const baseUa = session.defaultSession.getUserAgent();
  const chromeUa = baseUa.replace(/\s+Electron\/[\d.]+/i, "");

  for (const tab of TABS) {
    if (tab.id === "vibevox") continue;
    session.fromPartition(tab.partition).setUserAgent(chromeUa);
  }
}

async function copyContextFromVibeVox() {
  const vibeView = views.get("vibevox");
  if (!vibeView) return { ok: false, error: "VibeVox tab unavailable" };

  try {
    const script = `
      (async () => {
        const draft = localStorage.getItem("vibevox:scribble-draft") || localStorage.getItem("voxscript:scribble-draft") || "";
        const notes = await new Promise((resolve) => {
          try {
            const req = indexedDB.open("vibevox-chat", 1);
            req.onerror = () => resolve([]);
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains("notes")) { resolve([]); return; }
              const tx = db.transaction("notes", "readonly");
              const getAll = tx.objectStore("notes").getAll();
              getAll.onsuccess = () => resolve(Array.isArray(getAll.result) ? getAll.result : []);
              getAll.onerror = () => resolve([]);
            };
          } catch {
            resolve([]);
          }
        });
        const enabled = notes.filter((n) => n && n.enabled && String(n.content || "").trim());
        const parts = ["# VibeVox Studio Context"];
        if (enabled.length > 0) {
          parts.push("## Artist Memory & Rules\\n" + enabled.map((n) => "- **" + (n.title || "Note") + ":** " + String(n.content).trim()).join("\\n"));
        }
        if (draft.trim()) {
          parts.push("## Active VibeLyrics Draft\\n" + draft.trim());
        }
        return { text: parts.join("\\n\\n"), notesCount: enabled.length, hasDraft: Boolean(draft.trim()) };
      })()
    `;
    const result = await vibeView.webContents.executeJavaScript(script, true);
    if (!result || (!result.notesCount && !result.hasDraft)) {
      return { ok: false, error: "No memory notes or VibeLyrics draft to copy yet" };
    }
    clipboard.writeText(result.text);
    return { ok: true, notesCount: result.notesCount, hasDraft: result.hasDraft };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to read VibeVox context" };
  }
}

function handleShortcut(input) {
  if ((input.control || input.meta) && !input.alt && !input.shift && input.type === "keyDown") {
    if (input.key === "1") { setActiveTab("vibevox"); return true; }
    if (input.key === "2") { setActiveTab("gemini"); return true; }
    if (input.key === "3") { setActiveTab("chatgpt"); return true; }
    if (input.key === "\\") { toggleSplit(); return true; }
  }
  return false;
}

function createWindow() {
  configureSessions();

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#1b1b1f",
    title: "VibeVox Studio",
    icon: path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "shell.html"));

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (handleShortcut(input)) event.preventDefault();
  });

  for (const tab of TABS) {
    const view = createView(tab);
    attachView(mainWindow, view);
    view.webContents.loadURL(tab.url);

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

    view.webContents.on("before-input-event", (event, input) => {
      if (handleShortcut(input)) event.preventDefault();
    });

    views.set(tab.id, view);
  }

  mainWindow.on("resize", () => layoutViews());

  mainWindow.webContents.once("did-finish-load", () => {
    layoutViews();
  });

  mainWindow.on("closed", () => {
    views.clear();
    mainWindow = null;
  });
}

ipcMain.handle("tabs:list", () => TABS.map(({ id, label }) => ({ id, label })));
ipcMain.on("tabs:switch", (_event, tabId) => setActiveTab(tabId));
ipcMain.on("split:toggle", () => toggleSplit());
ipcMain.on("split:setRatio", (_event, ratio) => {
  if (typeof ratio === "number" && Number.isFinite(ratio)) {
    splitRatio = Math.max(0.25, Math.min(0.75, ratio));
    layoutViews();
  }
});
ipcMain.handle("context:copy", () => copyContextFromVibeVox());
ipcMain.on("tabs:back", () => {
  const targetId = splitMode ? splitRightTabId : activeTabId;
  const wc = views.get(targetId)?.webContents;
  if (wc && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
  else if (wc && wc.canGoBack?.()) wc.goBack();
});
ipcMain.on("tabs:forward", () => {
  const targetId = splitMode ? splitRightTabId : activeTabId;
  const wc = views.get(targetId)?.webContents;
  if (wc && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
  else if (wc && wc.canGoForward?.()) wc.goForward();
});
ipcMain.on("tabs:reload", () => {
  const targetId = splitMode ? splitRightTabId : activeTabId;
  views.get(targetId)?.webContents?.reload();
});

app.whenReady().then(() => {
  if (process.platform === "win32") {
    app.setAppUserModelId("com.vibevox.studio");
  }
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
