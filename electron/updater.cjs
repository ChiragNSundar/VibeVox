// GitHub Releases auto-updater powered by electron-updater.
// Automatically checks for updates on packaged builds, downloads them in the
// background with SHA-512 verification (via latest.yml), and notifies shell.html.

const { app } = require("electron");

let autoUpdater = null;
let initialized = false;
let currentState = { status: "idle", version: app.getVersion?.() || "1.0.0" };
let onStatusCallback = () => {};

function setState(next) {
  currentState = { ...next, currentVersion: app.getVersion?.() || "1.0.0" };
  try {
    onStatusCallback(currentState);
  } catch {
    // Ignore renderer push failures during window teardown.
  }
}

function getUpdaterState() {
  return currentState;
}

function initAutoUpdater(onStatus) {
  if (initialized) return;
  initialized = true;
  if (typeof onStatus === "function") onStatusCallback = onStatus;

  if (!app.isPackaged) {
    setState({ status: "dev", message: "Auto-update active in installed builds" });
    return;
  }

  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (err) {
    setState({
      status: "error",
      message: err instanceof Error ? err.message : "Updater unavailable",
    });
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on("checking-for-update", () => {
    setState({ status: "checking" });
  });

  autoUpdater.on("update-available", (info) => {
    setState({
      status: "available",
      version: info?.version || "",
    });
  });

  autoUpdater.on("update-not-available", () => {
    setState({ status: "up-to-date" });
  });

  autoUpdater.on("download-progress", (progress) => {
    setState({
      status: "downloading",
      percent: Math.round(progress?.percent || 0),
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    setState({
      status: "downloaded",
      version: info?.version || "",
    });
  });

  autoUpdater.on("error", (err) => {
    const msg = err instanceof Error ? err.message : "Update check failed";
    setState({ status: "error", message: msg });
  });

  // Delay initial check so startup stays instantaneous and responsive.
  setTimeout(() => {
    checkForUpdates();
  }, 6000);

  // Re-check every 6 hours while the studio stays open.
  setInterval(() => {
    checkForUpdates();
  }, 6 * 60 * 60 * 1000).unref?.();
}

async function checkForUpdates() {
  if (!app.isPackaged || !autoUpdater) {
    return currentState;
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    setState({
      status: "error",
      message: err instanceof Error ? err.message : "Could not check for updates",
    });
  }
  return currentState;
}

function quitAndInstallUpdate() {
  if (app.isPackaged && autoUpdater && currentState.status === "downloaded") {
    autoUpdater.quitAndInstall(false, true);
    return true;
  }
  return false;
}

module.exports = {
  initAutoUpdater,
  checkForUpdates,
  quitAndInstallUpdate,
  getUpdaterState,
};
