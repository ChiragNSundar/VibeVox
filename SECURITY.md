# Security Policy

## Architecture & Protections

### Desktop App (Electron)
- **Process isolation:** Every renderer and embedded web view runs with `contextIsolation: true`, `nodeIntegration: false`, `nodeIntegrationInWorker: false`, `sandbox: true`, `webSecurity: true`, and `allowRunningInsecureContent: false`.
- **Single-instance lock:** Prevents concurrent writes to IndexedDB/OPFS stores.
- **Navigation & popup allowlists:** `electron/security.cjs` restricts in-app navigation to each tab's exact origin/auth domain (`vibevox` loopback, Google/Gemini auth, OpenAI/ChatGPT auth). All other links open externally only after strict `http:`/`https:` protocol checks.
- **Permission scoping:** Microphone (`media`) and clipboard permissions are granted strictly on verified origins; geolocation, USB, serial, HID, Bluetooth, MIDI, and camera are denied.
- **IPC sender verification:** Every privileged `ipcMain` handler verifies both `event.sender === mainWindow.webContents` and the exact `file://` URL of `electron/shell.html`.
- **Webview blocking:** `will-attach-webview` is blocked globally.
- **Embedded server binding:** Packaged builds bind Nitro's Node server strictly to `127.0.0.1` on an ephemeral port (never exposed to the LAN).
- **Content Security Policy:** `electron/shell.html` enforces `default-src 'none'`, `object-src 'none'`, `base-uri 'none'`, and `form-action 'none'`.
- **Auto-update integrity:** Updates download exclusively from GitHub Releases (`ChiragNSundar/VibeVox`) with SHA-512 verification via `latest.yml`.
- **Secrets handling:** API keys stored in the client never leave the browser except directly to the user-configured LLM provider; `Copy Context` never reads credentials.

### Web App / SSR
- `src/server.ts` attaches hardened HTTP response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`).
- `public/_headers` applies equivalent headers for static/Cloudflare deployments.
- `src/start.ts` enforces CSRF middleware on all `serverFn` RPC handlers.

## Reporting a Vulnerability

Please open a private security advisory on GitHub at:
https://github.com/ChiragNSundar/VibeVox/security/advisories/new
