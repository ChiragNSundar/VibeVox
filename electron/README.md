# VibeVox Desktop (Electron)

Standalone desktop app for **VibeVox Studio** with real logged-in tabs for `gemini.google.com` and `chatgpt.com` in isolated persistent sessions (`persist:vibevox`, `persist:gemini`, `persist:chatgpt`).

## Security

See [SECURITY.md](../SECURITY.md) for the full threat model and protections (strict sandboxing, IPC sender checks, navigation & OAuth popup allowlists, scoped permissions, single-instance lock, loopback-only embedded server, hardened CSP, and SHA-512 verified updates).

## Development

```bash
npm run desktop
```

`electron/launch.mjs` clears `ELECTRON_RUN_AS_NODE`, starts the Vite dev server if `:8080` isn't listening, and launches Electron.

## Build Windows Installer (`setup.exe` + Portable)

```bash
npm run dist:win
```

Outputs into `release/`:
- `VibeVox-Setup-<version>.exe` (NSIS installer with desktop/Start Menu shortcuts & auto-update support)
- `VibeVox-Portable-<version>.exe` (standalone single-file executable)
- `latest.yml` + `.blockmap` (consumed by `electron-updater` for auto-updates)

## Publish a GitHub Release (with Auto-Update)

1. Bump `"version"` in `package.json` (e.g. `"1.0.1"`).
2. Commit and tag:
   ```bash
   git tag v1.0.1
   git push origin main --tags
   ```
3. GitHub Actions (`.github/workflows/release.yml`) builds the Windows installer, runs tests, and publishes the GitHub Release with `latest.yml` and `.blockmap`.
4. Installed copies automatically detect the new release, verify its SHA-512 hash, download it in the background, and show **Restart to update** in the top bar.

## Shortcuts

- `Ctrl+1` — VibeVox
- `Ctrl+2` — Gemini (web)
- `Ctrl+3` — ChatGPT (web)
- `Ctrl+\` — Toggle **split-screen** (draggable divider)
- `Ctrl+R` — Reload active tab
- `Ctrl++` / `Ctrl+-` / `Ctrl+0` — Zoom active tab
- **Copy Context** — Copies enabled VibeVox Memory notes + active VibeLyrics draft
- **System Tray** — Quick tab switch, manual update check, show/hide
