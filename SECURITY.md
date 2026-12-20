# Security Policy

## Architecture & Protections

### Desktop App (Electron)
- **Process isolation:** Every renderer and embedded web view runs with `app.enableSandbox()`, `contextIsolation: true`, `nodeIntegration: false`, `nodeIntegrationInWorker: false`, `sandbox: true`, `webSecurity: true`, and `allowRunningInsecureContent: false`.
- **TLS & downloads:** `certificate-error` never bypasses invalid TLS certificates. `setDisplayMediaRequestHandler` denies silent screen capture across all tabs. `will-download` blocks executable/script drops (`.exe`, `.msi`, `.bat`, `.ps1`, `.dll`, `.hta`, etc.) inside embedded views.
- **Single-instance lock:** Prevents concurrent writes to IndexedDB/OPFS stores.
- **Navigation & popup allowlists:** `electron/security.cjs` restricts in-app navigation to each tab's exact origin/auth domain (`vibevox` loopback, Google/Gemini auth, OpenAI/ChatGPT auth). All other links open externally only after strict `http:`/`https:` protocol checks.
- **Permission scoping:** Microphone (`media`) and clipboard permissions are granted strictly on verified origins; geolocation, USB, serial, HID, Bluetooth, MIDI, and camera are denied.
- **IPC sender verification:** Every privileged `ipcMain` handler verifies both `event.sender === mainWindow.webContents` and the exact `file://` URL of `electron/shell.html`.
- **Webview blocking:** `will-attach-webview` is blocked globally.
- **Embedded server binding:** Packaged builds bind Nitro's Node server strictly to `127.0.0.1` on an ephemeral port (never exposed to the LAN). `window-state.json` reads are size-capped (`16 KB`).
- **Content Security Policy:** `electron/shell.html` enforces `default-src 'none'`, `object-src 'none'`, `base-uri 'none'`, and `form-action 'none'`. The `vibevox` partition also enforces `X-Content-Type-Options: nosniff` and `Referrer-Policy` headers even in dev mode.
- **Auto-update integrity:** Updates download exclusively from GitHub Releases (`ChiragNSundar/VibeVox`) with SHA-512 verification via `latest.yml`.
- **Secrets handling:** API keys stored in the client never leave the browser except directly to the user-configured LLM provider; `Copy Context` never reads credentials.

### Web App / SSR
- **SSRF protection:** `src/lib/url-security.ts` enforces strict public HTTP(S) checks in `src/lib/harvest.functions.ts` (blocks loopback, RFC1918 private ranges, link-local / cloud metadata `169.254.169.254`, IPv6 ULA, `.local`/`.internal`, manually validates up to 3 redirects, `10s` timeout, `2 MB` cap). Local LLM relays in `src/lib/llm.functions.ts` require HTTP(S) loopback (`localhost`/`127.0.0.1`/`::1`) with `redirect: "manual"`, timeouts, and payload caps.
- **XSS prevention:** `src/lib/rhyme-highlighter.ts` HTML-escapes all lyric tokens, `data-word`, `data-sound`, and `data-compound` attributes before rendering. `ScribbleResultView` renders plain text when highlights are absent, and `openPrintWindow` clears `w.opener = null`.
- `src/server.ts` attaches hardened HTTP response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`).
- `public/_headers` applies equivalent headers for static/Cloudflare deployments.
- `src/start.ts` enforces CSRF middleware on all `serverFn` RPC handlers.

## Reporting a Vulnerability

Please open a private security advisory on GitHub at:
https://github.com/ChiragNSundar/VibeVox/security/advisories/new
