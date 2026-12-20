# VibeVox Desktop Wrapper (Electron)

Runs VibeVox alongside **real logged-in web tabs** for `gemini.google.com` and `chatgpt.com` in one window with persistent login sessions (`persist:vibevox`, `persist:gemini`, `persist:chatgpt`).

## One-time Setup

```bash
npm install -D electron
npx install-electron
```

## Launch

- **Double-click** `VibeVox Studio.bat` in the project root (or create a Desktop shortcut to it), **or**
- Run from any terminal:
  ```bash
  npm run desktop
  ```

`electron/launch.mjs` automatically clears `ELECTRON_RUN_AS_NODE` and starts `npm run dev` on `:8080` if it isn't already running (and shuts it down when you close the window). To target a deployed URL instead, set `VIBEVOX_URL`.

## Features & Shortcuts

- `Ctrl+1` — VibeVox
- `Ctrl+2` — Gemini (web)
- `Ctrl+3` — ChatGPT (web)
- `Ctrl+\` — Toggle **split-screen** (VibeVox left + Gemini or ChatGPT right with a draggable divider)
- **Copy Context** — Grabs your enabled VibeVox **Memory** notes and active **VibeLyrics** draft into the clipboard for 1-second pasting into web Gemini or ChatGPT
