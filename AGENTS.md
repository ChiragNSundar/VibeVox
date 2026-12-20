<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

# VibeVox — Agent & IDE Guide

Optimized for Google Antigravity, Cursor, Claude Code, and any IDE agent that
picks up this codebase after `git clone`.

## Stack

- **TanStack Start v1** (React 19, Vite 8) — file-based routing under `src/routes/`.
- **Tailwind v4** via `src/styles.css` (native `@theme`, no `tailwind.config.js`).
- **Desktop Wrapper** — Electron (`electron/`) with embedded Nitro `node-server` runtime and `electron-updater` GitHub Releases auto-updates.
- **npm** (`package-lock.json` is committed and used by CI); `bun` / `pnpm` also work.
- **Cloud Backend (Supabase)** is optional. The app can run 100% locally.

## Quickstart

```bash
bun install
bun dev            # http://localhost:8080
bun run build      # production build
bun run typecheck  # tsgo (fast) — do not use tsc directly
bunx vitest run    # unit tests
```

No environment variables are required to run in local mode. The `.env`
committed here targets the cloud project;
delete or replace it for your own deployment.

## Fully-Local Mode

The `Live Punch-In` studio, style memory, transcription cache, and rhyme
lookups all work with zero backend:

- **Tracks / bars** → IndexedDB via `src/lib/local-store.ts`.
- **Audio takes** → Origin Private File System (OPFS) with an IDB fallback.
- **Style memory + embeddings** → IndexedDB via `src/lib/cache.ts` and
  `src/lib/style-memory.ts`.
- **Writer's Headspace (Journal)** → IndexedDB `journal` store via
  `src/lib/local-store.ts` and emotional state RAG via `src/lib/journal-rag.ts`.
- **Studio Arsenal (Punchlines & Hooks)** → `src/lib/punchline-engine.ts` and
  `src/lib/hook-engine.ts` (dual-engine LLM with zero-LLM algorithmic fallback).
- **Lyrical Evolution & Stats** → `src/lib/stats-analyzer.ts` and `src/routes/_app/stats.tsx`.
- **LLM** → Ollama / LM Studio / llama.cpp server (see `src/lib/llm-config.ts`).
  Hosted providers work through the same path — see below.
- **Transcription** → faster-whisper-server or whisper.cpp
  (`src/lib/local-transcribe.ts`).
- **Rhymes** → Datamuse (free, keyless) plus deep-link into
  [RhymeWave](https://www.rhymewave.com/) for phonetic exploration.

Toggle local mode with `setLocalOnly(true)` from `src/lib/local-store.ts`
or via Settings once wired in the UI. Single and batch bundle export/import
(`exportBundle` / `importBundle` / `downloadBundle` in `src/lib/local-store.ts`,
with optional `trackIds` filtering) and multi-track document exports
(`toMultiTrackPlainText`, `toMultiTrackGeniusMarkdown`, `toMultiTrackPrintableHtml`
in `src/lib/exports.ts`) roundtrip songs to portable formats.

## UI Primitives & Studio Instruments

- **MultiSelect Combobox** → `src/components/ui/multi-select.tsx` (accessible popover with live search, chip badges, `+N more` tooltip folding, and keyboard navigation).
- **Flow Metronome Bar** → `src/components/scribble/FlowMetronomeBar.tsx` (Web Audio synthesized click, hover-and-mouse-wheel BPM control clamped 40–240 BPM with `preventDefault()`, visual 4-LED meter, tap tempo).
- **Inline Rhyme Dock** → `src/components/scribble/InlineRhymeDock.tsx` (zero-latency phonetic rhyme lookup beneath notepad with categorized tabs and 1-click word insertion).
- **VibeLyrics Studio** → `src/routes/_app/scribble.tsx` (dual-pane cursor tracking, auto-scrolling phonetic inspector, cadence delta indicators, toggle-deselect structure modes, AI Ghostwrite Next Bar dock, and seamless conversion to Track Studio projects).
- **Aesthetic Lyric Sheet Export** → `src/lib/aesthetic-export.ts` (Zero-LLM dark-only PDF print manuscript and color-preserved Word `.doc` generation with 6-channel phonetic scheme legends).

## LLM Providers

`src/lib/providers.ts` is the single registry of OpenAI-compatible backends —
local servers and hosted gateways (OpenRouter, OpenAI, Groq, DeepSeek,
Mistral, Together, Gemini). Everything downstream speaks one wire format, so
provider differences live only here:

- `resolveTarget(input)` → `{ baseUrl, model, headers, strictBody }`. The three
  fetch call sites (`rawChat` in `local-pipeline.ts`, `pingLlm` in
  `llm-config.ts`, `callLocal` in `embeddings.ts`) all go through it. Add new
  call sites the same way rather than reading config fields directly.
- `pingLlm(config)` checks availability via lightweight, zero-inference `GET /models`
  with 60-second module-level promise deduplication. Never queue chat completions
  during health checks, preventing GPU slot lockouts on local servers (Unsloth, Ollama, LM Studio).
- `applyBodyCompat(body, target)` strips Ollama's nested `options` for
  providers that reject unknown params, and renames `max_tokens` →
  `max_completion_tokens` for o-series/gpt-5.
- `fetchCatalog(input)` lists models. OpenRouter's catalog is public and
  carries `context_length` + pricing; picking from it fills in the real
  context window, which is what drives writer chunk sizing.

Keys are stored per-provider in `LlmConfig.apiKeys` so switching backends
doesn't lose credentials, and they go from the browser straight to the
provider (`routing: "direct"`). A `"proxy"` value is reserved for a
server-side relay; if you implement it, the base URL must come from a
server-side allowlist, never from the client request body.

Embeddings are configured independently (`embedProviderId`) because several
chat providers have no `/embeddings` endpoint. `resolveEmbedContext` reports
`supported: false` in that case and recall degrades to its lexical signals.

Hosted model ids carry no parameter count, so `detectModel` matches them by
family first and pins them to the `large` tier — otherwise a frontier model
falls through to `other`/`paramsB: 0`, reads as mid-tier, and gets 8K of
assumed context.

## Rhyme & Language Intelligence

`src/lib/rhymes.ts` is a small provider abstraction. Out of the box:

- `datamuse` — free HTTP API, CORS-friendly, no key.
- `custom` — any endpoint accepting `POST { word }` and returning
  `{ rhymes: string[] | { word, score?, kind? }[] }`. Point this at a local
  Ollama function-calling model to layer LLM-generated rhyme suggestions on
  top of phonetic ones.

Every result is cached in IndexedDB (`chat` namespace) keyed by
provider + endpoint + word, so second lookups are instant and offline-safe.

## Desktop App, Security & Releases

- `electron/main.cjs` — hardened Electron shell (single-instance lock, lazy Gemini/ChatGPT web tabs, split-screen, system tray, spellcheck context menu, window state persistence).
- `electron/security.cjs` — shared URL, OAuth popup, permission allowlists, and IPC sender checks (unit-tested in `src/lib/__tests__/electron-security.test.ts`).
- `electron/server-host.cjs` — runs Nitro's `node-server` output strictly on `127.0.0.1` (ephemeral port) in packaged builds.
- `electron/updater.cjs` — `electron-updater` GitHub Releases auto-updater with SHA-512 verification via `latest.yml`.
- `scripts/build-desktop-web.mjs` — sets `VIBEVOX_DESKTOP_BUILD=1` so `vite.config.ts` compiles Nitro with `preset: "node-server"` without affecting web/Cloudflare builds.
- `electron-builder.yml` — produces Windows NSIS `VibeVox-Setup-<version>.exe` and `VibeVox-Portable-<version>.exe`.
- `.github/workflows/release.yml` — publishes GitHub Releases automatically when pushing a `v*` tag.
- `.github/workflows/security.yml` — runs Vitest and `npm audit --omit=dev --audit-level=high` on pushes/PRs to `main`.
- `SECURITY.md` — full security model, HTTP headers (`src/server.ts`, `public/_headers`), and vulnerability disclosure.

## Architecture Landmarks

- `src/routes/__root.tsx` — shell, app icons, PWA manifest, and head metadata (SSR-safe).
- `src/routes/_app/*` — app surface (studio, library, live, scribble, chat, journal, stats).
- `src/server.ts` — SSR wrapper adding hardened HTTP security headers.
- `src/lib/chat-store.ts` + `src/lib/chat-client.ts` — IndexedDB lyric chat threads, persistent Memory notes, and SSE streaming client.
- `src/components/ui/multi-select.tsx` — reusable multi-select combobox with keyboard navigation.
- `src/components/scribble/*` — VibeLyrics studio instruments (FlowMetronomeBar, InlineRhymeDock, ScribbleResultView).
- `src/lib/aesthetic-export.ts` — dark-mode decorative PDF and Word (.doc) sheet export engine.
- `src/lib/exports.ts` — single and multi-track batch export helpers (JSON, PDF, MD, TXT).
- `src/lib/*.functions.ts` — TanStack `createServerFn` RPC handlers.
- `src/lib/*.server.ts` — server-only helpers; never imported from client code.
- `src/lib/live-capture.ts` + `src/lib/live.functions.ts` — real-time punch-in
  capture pipeline with latency-compensated bar slicing.
- `src/lib/local-*.ts` — offline-first modules (store, transcribe, discovery,
  pipeline, profiles).

## Conventions for Agents

- Prefer `search-replace` edits over full-file rewrites.
- Never edit `src/routeTree.gen.ts`, `src/integrations/supabase/*` (except
  human-authored files), or `.env` values marked auto-generated.
- New public-schema Supabase tables **must** ship with GRANTs and RLS in
  the same migration.
- All browser-only APIs (`window`, `localStorage`, OPFS, `navigator.storage`)
  must run inside `useEffect`, event handlers, `<ClientOnly>`, or behind
  `useHydrated()` — never at module scope.
- Server functions live in `*.functions.ts(x)` under `src/lib/` or
  co-located with routes. Never place them under `src/server/*`.

## Knowledge Graph (Graphify)

The codebase has a persistent AST knowledge graph with Louvain community detection:

- **Update Graph**: `& (Get-Content graphify-out\.graphify_python) graphify-out\update_graph.py` (executes in ~6s, extracts all TypeScript/Python modules).
- **Interactive Visualizer**: `graphify-out/graph.html` (D3 force-directed visualizer).
- **Report & God Nodes**: `graphify-out/GRAPH_REPORT.md` (detailed architectural analysis).
- **GraphRAG JSON**: `graphify-out/graph.json` (node and edge dataset).

## Antigravity / IDE Tips

- The dev server listens on port `8080`. Add
  `"portsAttributes": { "8080": { "onAutoForward": "notify" } }` to a
  devcontainer if you build one.
- `package-lock.json` is committed and authoritative for CI (`npm ci`). `bun.lock` is gitignored.
- Tests use Vitest + jsdom; run via `npm test` (on Windows, invoke from canonical uppercase drive path `E:\GitHub\VibeVox` to avoid duplicate runner instances).
- Desktop packaging: `npm run dist:win` builds local installers into `release/` (gitignored).
- Never run `tsc --noEmit` manually — the build harness uses `tsgo`.

## RhymeWave

RhymeWave has no public API. The integration is a deep-link:
`https://www.rhymewave.com/#/{word}` opens the target word directly in
RhymeWave's phonetic explorer. Combine with the local Datamuse lookup for
fast in-app suggestions.

