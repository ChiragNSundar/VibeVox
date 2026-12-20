# VibeVox Desktop Wrapper (Electron)

Runs VibeVox alongside **real logged-in web tabs** for `gemini.google.com` and `chatgpt.com` in one window with persistent login sessions (`persist:vibevox`, `persist:gemini`, `persist:chatgpt`).

## Setup & Launch

1. Install Electron as a dev dependency (one time):
   ```bash
   npm install -D electron
   ```
2. Make sure VibeVox is running (`npm run dev`), or point to your deployed URL with `VIBEVOX_URL`.
3. Launch the desktop shell:
   ```bash
   npm run desktop
   ```

## Shortcuts

- `Ctrl+1` — VibeVox
- `Ctrl+2` — Gemini (web)
- `Ctrl+3` — ChatGPT (web)
