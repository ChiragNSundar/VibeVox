// Shared Electron security helpers (pure functions where possible so Vitest can verify them).
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:", "http:"]);

const TAB_ALLOWED_HOSTS = {
  gemini: new Set([
    "gemini.google.com",
    "accounts.google.com",
    "myaccount.google.com",
    "oauth2.googleapis.com",
    "accounts.youtube.com",
    "consent.google.com",
    "gds.google.com",
  ]),
  chatgpt: new Set([
    "chatgpt.com",
    "chat.openai.com",
    "auth.openai.com",
    "auth0.openai.com",
    "openai.com",
    "platform.openai.com",
    "accounts.google.com",
    "myaccount.google.com",
    "appleid.apple.com",
    "login.microsoftonline.com",
  ]),
};

const TAB_POPUP_HOSTS = new Set([
  "accounts.google.com",
  "myaccount.google.com",
  "oauth2.googleapis.com",
  "accounts.youtube.com",
  "auth.openai.com",
  "auth0.openai.com",
  "openai.com",
  "gemini.google.com",
  "chatgpt.com",
  "chat.openai.com",
  "appleid.apple.com",
  "login.microsoftonline.com",
]);

const VIBEVOX_ALLOWED_PERMISSIONS = new Set([
  "media",
  "clipboard-read",
  "clipboard-sanitized-write",
  "notifications",
]);

const AI_TAB_ALLOWED_PERMISSIONS = new Set([
  "media",
  "clipboard-sanitized-write",
]);

function parseSafeUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function isSafeExternalUrl(rawUrl) {
  const parsed = parseSafeUrl(rawUrl);
  return Boolean(parsed && ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol));
}

function getOrigin(rawUrl) {
  const parsed = parseSafeUrl(rawUrl);
  return parsed ? parsed.origin : null;
}

function hostMatchesSet(hostname, allowedSet) {
  const lower = String(hostname || "").toLowerCase();
  if (!lower) return false;
  if (allowedSet.has(lower)) return true;
  for (const allowed of allowedSet) {
    if (lower.endsWith("." + allowed)) return true;
  }
  return false;
}

/**
 * Decide whether a tab may navigate in-place to `rawUrl`.
 * @param {string} tabId
 * @param {string} rawUrl
 * @param {string} vibevoxBaseUrl
 */
function isAllowedTabNavigation(tabId, rawUrl, vibevoxBaseUrl) {
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed) return false;
  if (parsed.protocol === "about:" && rawUrl === "about:blank") return true;

  if (tabId === "vibevox") {
    const allowedOrigin = getOrigin(vibevoxBaseUrl);
    return Boolean(allowedOrigin && parsed.origin === allowedOrigin);
  }

  if (parsed.protocol !== "https:") return false;
  const hostSet = TAB_ALLOWED_HOSTS[tabId];
  if (!hostSet) return false;
  return hostMatchesSet(parsed.hostname, hostSet);
}

/**
 * Decide whether a popup window (e.g., OAuth sign-in) should open inside Electron
 * under the same isolated partition rather than in the external OS browser.
 */
function isAllowedPopupUrl(tabId, rawUrl) {
  if (tabId === "vibevox") return false;
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed || parsed.protocol !== "https:") return false;
  return hostMatchesSet(parsed.hostname, TAB_POPUP_HOSTS);
}

/**
 * Check whether a browser permission request is allowed for a given tab and requesting origin.
 */
function isAllowedPermission(tabId, permission, requestingUrl, vibevoxBaseUrl) {
  if (typeof permission !== "string") return false;

  if (tabId === "vibevox") {
    if (!VIBEVOX_ALLOWED_PERMISSIONS.has(permission)) return false;
    if (!requestingUrl) return true;
    const reqOrigin = getOrigin(requestingUrl);
    const vibeOrigin = getOrigin(vibevoxBaseUrl);
    return Boolean(reqOrigin && vibeOrigin && reqOrigin === vibeOrigin);
  }

  if (!AI_TAB_ALLOWED_PERMISSIONS.has(permission)) return false;
  if (!requestingUrl) return false;
  const parsed = parseSafeUrl(requestingUrl);
  if (!parsed || parsed.protocol !== "https:") return false;
  const hostSet = TAB_ALLOWED_HOSTS[tabId];
  return Boolean(hostSet && hostMatchesSet(parsed.hostname, hostSet));
}

/**
 * Validate that an IPC event originated strictly from the trusted local shell.html file.
 */
function isTrustedShellSender(event, mainWindow, shellHtmlPath) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (!event || event.sender !== mainWindow.webContents) return false;
  const frameUrl = event.senderFrame?.url || event.sender.getURL?.() || "";
  const expectedFileUrl = pathToFileURL(path.resolve(shellHtmlPath)).href.toLowerCase();
  const actualUrl = String(frameUrl).split("#")[0].split("?")[0].toLowerCase();
  return actualUrl === expectedFileUrl;
}

function sanitizeRatio(ratio) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return null;
  return Math.max(0.25, Math.min(0.75, ratio));
}

function sanitizeWindowBounds(saved, displays) {
  const defaults = { width: 1480, height: 920 };
  if (!saved || typeof saved !== "object") return defaults;
  const width = Number.isFinite(saved.width) ? Math.max(960, Math.round(saved.width)) : defaults.width;
  const height = Number.isFinite(saved.height) ? Math.max(640, Math.round(saved.height)) : defaults.height;
  if (!Number.isFinite(saved.x) || !Number.isFinite(saved.y) || !Array.isArray(displays) || displays.length === 0) {
    return { width, height };
  }
  const x = Math.round(saved.x);
  const y = Math.round(saved.y);
  const visible = displays.some((d) => {
    const wa = d.workArea || d.bounds;
    if (!wa) return false;
    const overlapX = Math.min(x + width, wa.x + wa.width) - Math.max(x, wa.x);
    const overlapY = Math.min(y + height, wa.y + wa.height) - Math.max(y, wa.y);
    return overlapX >= 120 && overlapY >= 80;
  });
  return visible ? { x, y, width, height } : { width, height };
}

const DANGEROUS_DOWNLOAD_EXTS = new Set([
  ".exe", ".msi", ".msp", ".bat", ".cmd", ".ps1", ".psm1", ".vbs", ".vbe",
  ".js", ".jse", ".wsf", ".wsh", ".hta", ".scr", ".pif", ".com", ".dll",
  ".reg", ".lnk", ".jar", ".app", ".dmg", ".sh",
]);

function isDangerousDownloadFilename(filename) {
  if (typeof filename !== "string" || !filename.trim()) return true;
  const base = path.basename(filename.trim()).toLowerCase();
  const ext = path.extname(base);
  return DANGEROUS_DOWNLOAD_EXTS.has(ext);
}

module.exports = {
  TAB_ALLOWED_HOSTS,
  TAB_POPUP_HOSTS,
  DANGEROUS_DOWNLOAD_EXTS,
  isSafeExternalUrl,
  isAllowedTabNavigation,
  isAllowedPopupUrl,
  isAllowedPermission,
  isTrustedShellSender,
  isDangerousDownloadFilename,
  sanitizeRatio,
  sanitizeWindowBounds,
  getOrigin,
};
