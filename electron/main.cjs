// Hardened Electron desktop shell for VibeVox Studio.
// Features:
//   - Embedded offline Nitro node-server in packaged builds (127.0.0.1 ephemeral port)
//   - Isolated persistent sessions: VibeVox, Gemini (web), ChatGPT (web)
//   - Full security hardening: single-instance lock, strict navigation & popup allowlists,
//     per-partition permissions, IPC sender frame verification, blocked webviews, TLS strict
//   - Desktop polish: lazy tab loading, window state persistence, system tray,
//     native context menu (spellcheck + cut/copy/paste), zoom & keyboard shortcuts
//   - Auto-updater via GitHub Releases (electron-updater + SHA-512 verification)

const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const {
  app,
  BrowserWindow,
  WebContentsView,
  BrowserView,
  ipcMain,
  session,
  shell,
  clipboard,
  Tray,
  Menu,
  nativeImage,
  screen,
} = require("electron");

const {
  isSafeExternalUrl,
  isAllowedTabNavigation,
  isAllowedPopupUrl,
  isAllowedPermission,
  isTrustedShellSender,
  isDangerousDownloadFilename,
  sanitizeRatio,
  sanitizeWindowBounds,
} = require("./security.cjs");
const { startEmbeddedServer } = require("./server-host.cjs");
const {
  initAutoUpdater,
  checkForUpdates,
  quitAndInstallUpdate,
  getUpdaterState,
} = require("./updater.cjs");

const TAB_BAR_HEIGHT = 44;
const DIVIDER_WIDTH = 6;
const SHELL_HTML_PATH = path.join(__dirname, "shell.html");
const ICON_PATH = path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png");

// Force Chromium renderer sandboxing unconditionally before app ready.
if (typeof app.enableSandbox === "function") {
  app.enableSandbox();
}

// Enforce single instance so two processes never fight over IndexedDB / OPFS.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let vibevoxBaseUrl = process.env.VIBEVOX_URL || "http://localhost:8080";
let embeddedServer = null;
let mainWindow = null;
let tray = null;
let isQuitting = false;

let activeTabId = "vibevox";
let splitMode = false;
let splitRightTabId = "gemini";
let splitRatio = 0.5;
let lastAiStatus = { lmStudio: false, ollama: false, whisper: false, checkedAt: 0 };
/** @type {Map<string, any>} */
const views = new Map();
/** @type {Set<string>} */
const loadedTabs = new Set();

function probeLoopbackHttp(port, pathname, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: pathname, method: "GET", timeout: timeoutMs },
      (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 500);
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
    req.end();
  });
}

async function probeLocalServices() {
  const [lmStudio, ollama, whisper] = await Promise.all([
    probeLoopbackHttp(1234, "/v1/models"),
    probeLoopbackHttp(11434, "/api/tags"),
    probeLoopbackHttp(9000, "/health"),
  ]);
  lastAiStatus = { lmStudio, ollama, whisper, checkedAt: Date.now() };
  sendToShell("ai:status", lastAiStatus);
  return lastAiStatus;
}

function getTabs() {
  return [
    { id: "vibevox", label: "VibeVox", url: vibevoxBaseUrl, partition: "persist:vibevox" },
    { id: "gemini", label: "Gemini (web)", url: "https://gemini.google.com", partition: "persist:gemini" },
    { id: "chatgpt", label: "ChatGPT (web)", url: "https://chatgpt.com", partition: "persist:chatgpt" },
  ];
}

function getWindowStateFile() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowState() {
  try {
    const file = getWindowStateFile();
    const stat = fs.statSync(file);
    if (stat.size > 16 * 1024) return {};
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      if (typeof parsed.splitRatio === "number") {
        const clean = sanitizeRatio(parsed.splitRatio);
        if (clean !== null) splitRatio = clean;
      }
      if (parsed.splitRightTabId === "gemini" || parsed.splitRightTabId === "chatgpt") {
        splitRightTabId = parsed.splitRightTabId;
      }
      if (typeof parsed.splitMode === "boolean") {
        splitMode = parsed.splitMode;
      }
      return parsed;
    }
  } catch {
    // Missing or malformed state file falls back safely to defaults.
  }
  return {};
}

let saveTimer = null;
function scheduleSaveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      const isMaximized = mainWindow.isMaximized();
      const bounds = isMaximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
      const payload = {
        ...bounds,
        isMaximized,
        splitMode,
        splitRightTabId,
        splitRatio,
      };
      fs.writeFileSync(getWindowStateFile(), JSON.stringify(payload), "utf8");
    } catch {
      // Ignore write failures (read-only profile, etc.).
    }
  }, 250);
}

function openExternalSafely(url) {
  if (!isSafeExternalUrl(url)) return;
  shell.openExternal(url).catch(() => {});
}

function isModernViewSupported(win) {
  return Boolean(win && win.contentView && typeof win.contentView.addChildView === "function");
}

function ensureTabLoaded(tabId) {
  if (loadedTabs.has(tabId)) return;
  const view = views.get(tabId);
  const tab = getTabs().find((t) => t.id === tabId);
  if (!view || !tab) return;
  loadedTabs.add(tabId);
  view.webContents.loadURL(tab.url).catch(() => {
    loadedTabs.delete(tabId);
  });
}

function createHardenedWebPrefs(partition) {
  return {
    partition,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    spellcheck: true,
    devTools: !app.isPackaged,
  };
}

function createView(tab) {
  const ViewClass = WebContentsView || BrowserView;
  return new ViewClass({
    webPreferences: createHardenedWebPrefs(tab.partition),
  });
}

function attachView(win, view) {
  if (isModernViewSupported(win)) {
    win.contentView.addChildView(view);
  } else {
    win.addBrowserView(view);
  }
}

function sendToShell(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send(channel, payload);
  } catch {
    // Window may be tearing down.
  }
}

function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const availH = Math.max(0, height - TAB_BAR_HEIGHT);

  if (isModernViewSupported(mainWindow)) {
    if (splitMode) {
      ensureTabLoaded("vibevox");
      ensureTabLoaded(splitRightTabId);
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
      sendToShell("split:state", {
        splitMode,
        splitRightTabId,
        splitRatio,
        dividerLeft: leftW,
        dividerWidth: DIVIDER_WIDTH,
        activeTabId,
      });
      return;
    }

    ensureTabLoaded(activeTabId);
    for (const [id, v] of views.entries()) {
      const visible = id === activeTabId;
      v.setVisible(visible);
      if (visible) {
        v.setBounds({ x: 0, y: TAB_BAR_HEIGHT, width, height: availH });
      }
    }
  } else {
    ensureTabLoaded(activeTabId);
    const view = views.get(activeTabId);
    if (view) {
      mainWindow.setBrowserView(view);
      view.setBounds({ x: 0, y: TAB_BAR_HEIGHT, width, height: availH });
    }
  }

  sendToShell("split:state", {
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
  }
  layoutViews();
  scheduleSaveWindowState();
}

function toggleSplit() {
  splitMode = !splitMode;
  if (splitMode && activeTabId !== "vibevox") {
    splitRightTabId = activeTabId;
  }
  layoutViews();
  scheduleSaveWindowState();
}

function getFocusedTabView() {
  const targetId = splitMode ? splitRightTabId : activeTabId;
  return views.get(targetId) || views.get("vibevox");
}

function adjustZoom(delta) {
  const wc = getFocusedTabView()?.webContents;
  if (!wc) return;
  if (delta === 0) {
    wc.setZoomFactor(1);
    return;
  }
  const current = wc.getZoomFactor();
  wc.setZoomFactor(Math.max(0.6, Math.min(2.0, Math.round((current + delta) * 10) / 10)));
}

function configureSessions() {
  const baseUa = session.defaultSession.getUserAgent();
  const chromeUa = baseUa.replace(/\s+Electron\/[\d.]+/i, "");

  for (const tab of getTabs()) {
    const ses = session.fromPartition(tab.partition);
    if (tab.id !== "vibevox") {
      ses.setUserAgent(chromeUa);
    }

    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const requestingUrl = details?.requestingUrl || webContents?.getURL?.() || "";
      callback(isAllowedPermission(tab.id, permission, requestingUrl, vibevoxBaseUrl));
    });

    ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
      const url = requestingOrigin || webContents?.getURL?.() || "";
      return isAllowedPermission(tab.id, permission, url, vibevoxBaseUrl);
    });

    // Block silent screen/display capture requests from all embedded tabs.
    if (typeof ses.setDisplayMediaRequestHandler === "function") {
      ses.setDisplayMediaRequestHandler((_request, callback) => {
        callback({});
      });
    }

    // Block executable/script downloads inside embedded views to prevent drive-by drops.
    ses.on("will-download", (event, item) => {
      if (isDangerousDownloadFilename(item.getFilename())) {
        event.preventDefault();
      }
    });

    // Ensure baseline security headers on VibeVox tab even during local dev mode.
    if (tab.id === "vibevox") {
      ses.webRequest.onHeadersReceived((details, callback) => {
        const headers = { ...(details.responseHeaders || {}) };
        if (!headers["X-Content-Type-Options"] && !headers["x-content-type-options"]) {
          headers["X-Content-Type-Options"] = ["nosniff"];
        }
        if (!headers["Referrer-Policy"] && !headers["referrer-policy"]) {
          headers["Referrer-Policy"] = ["strict-origin-when-cross-origin"];
        }
        callback({ responseHeaders: headers });
      });
    }
  }
}

function attachContextMenu(wc) {
  wc.on("context-menu", (_event, params) => {
    const template = [];

    if (params.misspelledWord && params.dictionarySuggestions?.length) {
      for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
        template.push({
          label: suggestion,
          click: () => wc.replaceMisspelling(suggestion),
        });
      }
      template.push({ type: "separator" });
    }

    if (params.isEditable) {
      template.push(
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      );
    } else if (params.selectionText) {
      template.push({ role: "copy" }, { role: "selectAll" });
    } else {
      template.push(
        { label: "Reload", click: () => wc.reload() },
        { label: "Back", enabled: wc.navigationHistory?.canGoBack?.() ?? wc.canGoBack?.(), click: () => wc.goBack() },
        { label: "Forward", enabled: wc.navigationHistory?.canGoForward?.() ?? wc.canGoForward?.(), click: () => wc.goForward() },
      );
    }

    if (template.length > 0 && mainWindow && !mainWindow.isDestroyed()) {
      Menu.buildFromTemplate(template).popup({ window: mainWindow });
    }
  });
}

async function copyContextFromVibeVox() {
  ensureTabLoaded("vibevox");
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
          parts.push("## Artist Memory & Rules\\n" + enabled.map((n) => "- **" + String(n.title || "Note").slice(0, 120) + ":** " + String(n.content).trim().slice(0, 2000)).join("\\n"));
        }
        if (draft.trim()) {
          parts.push("## Active VibeLyrics Draft\\n" + draft.trim().slice(0, 12000));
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
  if (input.type !== "keyDown") return false;
  const mod = input.control || input.meta;
  if (!mod || input.alt) return false;

  if (!input.shift) {
    if (input.key === "1") { setActiveTab("vibevox"); return true; }
    if (input.key === "2") { setActiveTab("gemini"); return true; }
    if (input.key === "3") { setActiveTab("chatgpt"); return true; }
    if (input.key === "\\") { toggleSplit(); return true; }
    if (input.key.toLowerCase() === "r") { getFocusedTabView()?.webContents?.reload(); return true; }
    if (input.key === "=" || input.key === "+") { adjustZoom(0.1); return true; }
    if (input.key === "-") { adjustZoom(-0.1); return true; }
    if (input.key === "0") { adjustZoom(0); return true; }
  } else if (input.key.toLowerCase() === "c") {
    // Only trigger quick context copy if no text is selected, preserving normal copy.
    return false;
  }
  return false;
}

function createTray() {
  if (tray) return;
  try {
    const img = nativeImage.createFromPath(ICON_PATH);
    tray = new Tray(img.isEmpty() ? ICON_PATH : img);
    tray.setToolTip(`VibeVox Studio v${app.getVersion()}`);

    const showWindow = () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    };

    const menu = Menu.buildFromTemplate([
      { label: "Show VibeVox Studio", click: showWindow },
      { type: "separator" },
      { label: "VibeVox", click: () => { showWindow(); setActiveTab("vibevox"); } },
      { label: "Gemini (web)", click: () => { showWindow(); setActiveTab("gemini"); } },
      { label: "ChatGPT (web)", click: () => { showWindow(); setActiveTab("chatgpt"); } },
      { label: "Toggle Split-Screen", click: () => { showWindow(); toggleSplit(); } },
      { type: "separator" },
      { label: "Copy Context to Clipboard", click: () => { copyContextFromVibeVox(); } },
      { label: "Check for Updates", click: () => { checkForUpdates(); } },
      { type: "separator" },
      { label: "Quit", click: () => { isQuitting = true; app.quit(); } },
    ]);

    tray.setContextMenu(menu);
    tray.on("click", showWindow);
  } catch {
    // Tray is optional on environments without system tray support.
  }
}

function attachNavigationGuards(view, tab) {
  const wc = view.webContents;

  wc.on("will-navigate", (event, url) => {
    if (!isAllowedTabNavigation(tab.id, url, vibevoxBaseUrl)) {
      event.preventDefault();
      openExternalSafely(url);
    }
  });

  wc.setWindowOpenHandler(({ url }) => {
    if (isAllowedPopupUrl(tab.id, url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 700,
          backgroundColor: "#1b1b1f",
          icon: ICON_PATH,
          webPreferences: createHardenedWebPrefs(tab.partition),
        },
      };
    }
    openExternalSafely(url);
    return { action: "deny" };
  });

  wc.on("before-input-event", (event, input) => {
    if (handleShortcut(input)) event.preventDefault();
  });

  attachContextMenu(wc);
}

function createWindow() {
  configureSessions();

  const saved = loadWindowState();
  const bounds = sanitizeWindowBounds(saved, screen.getAllDisplays());

  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 960,
    minHeight: 640,
    show: false,
    frame: false,
    backgroundColor: "#1b1b1f",
    title: "VibeVox Studio",
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  if (saved.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.setMenuBarVisibility(false);

  // Shell window must never navigate away from shell.html or open popups.
  mainWindow.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: "deny" };
  });

  mainWindow.loadFile(SHELL_HTML_PATH);

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (handleShortcut(input)) event.preventDefault();
  });

  for (const tab of getTabs()) {
    const view = createView(tab);
    attachView(mainWindow, view);
    attachNavigationGuards(view, tab);
    views.set(tab.id, view);
  }

  // Only load VibeVox immediately; Gemini & ChatGPT load lazily on first switch.
  ensureTabLoaded("vibevox");
  if (splitMode) ensureTabLoaded(splitRightTabId);

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.on("resize", () => {
    layoutViews();
    scheduleSaveWindowState();
  });
  mainWindow.on("move", scheduleSaveWindowState);
  mainWindow.on("maximize", () => {
    sendToShell("window:maximized", true);
    scheduleSaveWindowState();
  });
  mainWindow.on("unmaximize", () => {
    sendToShell("window:maximized", false);
    scheduleSaveWindowState();
  });

  mainWindow.webContents.once("did-finish-load", () => {
    layoutViews();
    sendToShell("updater:state", getUpdaterState());
    sendToShell("window:maximized", mainWindow.isMaximized());
    sendToShell("ai:status", lastAiStatus);
  });

  mainWindow.on("closed", () => {
    views.clear();
    loadedTabs.clear();
    mainWindow = null;
  });

  createTray();
}

function registerIpcHandlers() {
  const verify = (event) => isTrustedShellSender(event, mainWindow, SHELL_HTML_PATH);

  ipcMain.handle("tabs:list", (event) => {
    if (!verify(event)) return [];
    return getTabs().map(({ id, label }) => ({ id, label }));
  });

  ipcMain.on("tabs:switch", (event, tabId) => {
    if (!verify(event)) return;
    if (tabId === "vibevox" || tabId === "gemini" || tabId === "chatgpt") {
      setActiveTab(tabId);
    }
  });

  ipcMain.on("split:toggle", (event) => {
    if (!verify(event)) return;
    toggleSplit();
  });

  ipcMain.on("split:setRatio", (event, ratio) => {
    if (!verify(event)) return;
    const clean = sanitizeRatio(ratio);
    if (clean !== null) {
      splitRatio = clean;
      layoutViews();
      scheduleSaveWindowState();
    }
  });

  ipcMain.handle("context:copy", (event) => {
    if (!verify(event)) return { ok: false, error: "Unauthorized IPC sender" };
    return copyContextFromVibeVox();
  });

  ipcMain.on("tabs:back", (event) => {
    if (!verify(event)) return;
    const wc = getFocusedTabView()?.webContents;
    if (wc && wc.navigationHistory?.canGoBack?.()) wc.navigationHistory.goBack();
    else if (wc && wc.canGoBack?.()) wc.goBack();
  });

  ipcMain.on("tabs:forward", (event) => {
    if (!verify(event)) return;
    const wc = getFocusedTabView()?.webContents;
    if (wc && wc.navigationHistory?.canGoForward?.()) wc.navigationHistory.goForward();
    else if (wc && wc.canGoForward?.()) wc.goForward();
  });

  ipcMain.on("tabs:reload", (event) => {
    if (!verify(event)) return;
    getFocusedTabView()?.webContents?.reload();
  });

  ipcMain.handle("app:getVersion", (event) => {
    if (!verify(event)) return "";
    return app.getVersion();
  });

  ipcMain.handle("updater:getState", (event) => {
    if (!verify(event)) return { status: "idle" };
    return getUpdaterState();
  });

  ipcMain.handle("updater:check", (event) => {
    if (!verify(event)) return { status: "idle" };
    return checkForUpdates();
  });

  ipcMain.handle("updater:install", (event) => {
    if (!verify(event)) return false;
    isQuitting = true;
    return quitAndInstallUpdate();
  });

  ipcMain.on("window:minimize", (event) => {
    if (!verify(event) || !mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.minimize();
  });

  ipcMain.on("window:toggleMaximize", (event) => {
    if (!verify(event) || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  ipcMain.on("window:close", (event) => {
    if (!verify(event) || !mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.close();
  });

  ipcMain.handle("window:isMaximized", (event) => {
    if (!verify(event) || !mainWindow || mainWindow.isDestroyed()) return false;
    return mainWindow.isMaximized();
  });

  ipcMain.handle("ai:getStatus", (event) => {
    if (!verify(event)) return lastAiStatus;
    return lastAiStatus;
  });

  ipcMain.handle("ai:refreshStatus", (event) => {
    if (!verify(event)) return lastAiStatus;
    return probeLocalServices();
  });

  ipcMain.on("tabs:openConnect", (event) => {
    if (!verify(event)) return;
    setActiveTab("vibevox");
    const vibeView = views.get("vibevox");
    if (vibeView) {
      vibeView.webContents.loadURL(`${vibevoxBaseUrl.replace(/\/+$/, "")}/connect`).catch(() => {});
    }
  });
}

// Never bypass TLS certificate errors anywhere in the desktop app.
app.on("certificate-error", (event, _webContents, _url, _error, _certificate, callback) => {
  event.preventDefault();
  callback(false);
});

// Global defense-in-depth across every WebContents created by Electron.
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
});

app.on("second-instance", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  if (!gotLock) return;

  if (process.platform === "win32") {
    app.setAppUserModelId("com.vibevox.studio");
  }

  // In packaged installs, boot the bundled Nitro server on 127.0.0.1 ephemeral port.
  if (app.isPackaged && !process.env.VIBEVOX_URL) {
    try {
      embeddedServer = await startEmbeddedServer();
      vibevoxBaseUrl = embeddedServer.url;
    } catch (err) {
      console.error("[VibeVox Desktop] Embedded server failed to start:", err);
    }
  }

  registerIpcHandlers();
  createWindow();

  initAutoUpdater((state) => {
    sendToShell("updater:state", state);
  });

  // Probe local AI / Whisper ports cleanly without GPU inference.
  setTimeout(() => probeLocalServices(), 1500);
  setInterval(() => probeLocalServices(), 30_000).unref?.();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  isQuitting = true;
  if (embeddedServer) {
    embeddedServer.stop();
    embeddedServer = null;
  }
});

app.on("window-all-closed", () => {
  if (isQuitting || process.platform !== "darwin") {
    app.quit();
  }
});
