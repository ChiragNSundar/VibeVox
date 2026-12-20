# VibeVox

<p align="center">
  <img src="https://img.shields.io/badge/Status-100%25%20Local--First-emerald?style=for-the-badge" alt="Local First" />
  <img src="https://img.shields.io/badge/React-19-blue?style=for-the-badge&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/TanStack-Start%20v1-orange?style=for-the-badge" alt="TanStack Start" />
  <img src="https://img.shields.io/badge/Vite-8-purple?style=for-the-badge&logo=vite" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind-v4-cyan?style=for-the-badge&logo=tailwindcss" alt="Tailwind v4" />
  <img src="https://img.shields.io/badge/Tests-197%20Passing-brightgreen?style=for-the-badge" alt="Tests" />
  <img src="https://img.shields.io/badge/Desktop-Windows%20Installer-f2a65a?style=for-the-badge" alt="Windows Installer" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License MIT" />
</p>

<p align="center">
  <a href="https://github.com/ChiragNSundar/VibeVox/releases/latest"><strong>⬇ Download VibeVox Studio for Windows (Setup.exe &amp; Portable)</strong></a>
  &nbsp;·&nbsp;
  <a href="SECURITY.md"><strong>Security Policy</strong></a>
  &nbsp;·&nbsp;
  <a href="electron/README.md"><strong>Desktop Guide</strong></a>
</p>

An open-source, local-first studio workspace for vocalists, songwriters, and producers. **VibeVox** turns **raw vocal mumbles, hummed melodies, and freestyles** into Drake/Kendrick-tier polished lyrics, maps audio cadences in real-time, powers multi-level artistic RAG, and tracks your lyrical evolution—all running **100% offline** on your machine with zero cloud lock-in.

> **💡 The Hitmaker Secret:** Every major artist starts by humming or mumbling a melody into their phone. **VibeVox** captures that raw vocal take, extracts your exact cadence and syllable rhythm, and writes hit-ready lyrics that lock directly into your vocal pocket.

---

## 🎙️ The Flagship Superpower: Vocal Mumbling to Polished Lyrics

Most lyricists don't start with a blank page; they start with a **vocal melody or rhythm pocket**. VibeVox automates the journey from spontaneous vocal sketch to radio-ready song:

```mermaid
flowchart LR
    A["🎤 1. Mumble & Hum\n(Raw vocal freestyle take)"] --> B["⏱️ 2. Cadence Slicing\n(Extracts syllables, pauses & BPM)"]
    B --> C["🧠 3. Style RAG & Memory\n(Fuses your slang & journal mood)"]
    C --> D["🔥 4. Finished Lyrics\n(Locked into your vocal pocket)"]
```

### The Mumble-to-Masterpiece Workflow:
1. **Hum or Mumble Freely:** Hit record in the **Live Punch-In Studio** or **New Track Wizard**. Mumble gibberish, hum the flow, or drop loose words (`"mhm da-da-dum in the night... mm yeah tryna get the bag right..."`).
2. **Real-Time Cadence Extraction:** The local audio pipeline runs through latency-compensated bar slicing and Whisper STT to calculate the exact syllable count per bar, stress envelope (`/` vs `x`), and breath caesuras.
3. **Ghostwriter Pocket Locking:** The AI Ghostwriter (or Zero-LLM POS engine) takes the extracted syllable envelope and replaces the mumble with authentic, hard-hitting lyrics that match your vocal cadence note-for-note.

| Raw Vocal Mumble Take | VibeVox Synthesized Studio Bar | Cadence Pocket |
|---|---|---|
| *"mhm da-da-dum in the backseat... mm yeah..."* | *"Heavy bass humming in the backseat, neon on the glass"* | 14 Syllables · Locked |
| *"da-da running from the clock man... no cap..."* | *"Racing every minute till the shadow of the past has passed"* | 14 Syllables · Locked |

---

## 💡 Inspiration: VoxSketch AI & VibeLyrics

**VibeVox** merges two powerful paradigms:
1. **[VoxSketch AI](https://voxsketch.com/)**: Turning raw vocal mumble recordings and spontaneous freestyles into structured, cadence-matched song lyrics.
2. **VibeLyrics**: Advanced rap analytics, private emotional headspace RAG journaling, intelligent punchline/double-entendre generation, and anthemic hook synthesis.

While cloud-based tools rely on remote APIs and monthly credits, **VibeVox** brings this complete workflow to your device as a **100% local-first application**. Your recordings, private diary reflections, and lyrical style memories never leave your machine.

---

## ✨ Features & Studio Superpowers

### 1. 🎙️ Vocal Mumble-to-Lyrics Conversion & Cadence Mapping
- **Mumble-to-Bar Synthesis**: Hum a melody, mumble gibberish rhythms, or drop spontaneous flows. VibeVox extracts the rhythmic envelope and writes hit-tier lyrics matching your voice.
- **Latency-Compensated Bar Slicing**: Record vocal takes bar-by-bar with automatic delay compensation and sub-millisecond audio alignment.
- **Live Punch-In Studio**: Web Audio oscilloscope waveform visualizer, tempo metronome pulse ring, and OPFS audio persistence.

### 2. ⚡ VibeLyrics Studio & Flagship Polish Enhancements
- **Scribble-to-Song Synthesizer**: Paste fragments, ideas, or half-baked punchlines. Select a structure mode (*Full Song*, *16-Bar Verse*, *Hook Anthem*, *Rhyme Couplets*) with toggle-to-deselect support to instantly generate structured song blueprints.
- **Dual-Pane Cursor Tracking & Cadence Deltas**: Typing or clicking in the notepad dynamically highlights the corresponding bar in the phonetic inspector, smoothly auto-scrolls it into view, and displays syllable delta badges (`+2 syl`, `-1 syl`) relative to previous bars.
- **Inline Non-Blocking Rhyme Dock**: Zero-latency rhyme suggestions positioned directly beneath the notepad, filtering across *All*, *AI*, *Perfect*, *Near*, and *Multi-syllable* rhymes with 1-click word insertion and deep-linking into RhymeWave.
- **AI Ghostwrite Next Bar Dock**: 1-click continuation bar recommendations tailored to active rhyme families with instant `+ Insert` controls.
- **Decorative Dark PDF & Word (.doc) Export**: Export print-ready studio manuscripts locked in high-contrast dark aesthetic with native 6-channel phonetic rhyme scheme preservation and color legends.
- **Zero-GPU Health Checks & In-Memory Deduplication**: Universal OpenAI `GET /models` pinging with 60-second module deduplication to eliminate spurious in-flight inference queueing on reloads.
- **Flow Metronome Bar**: Hover over the BPM box to adjust tempo with your mouse wheel (±1 step, Shift ±5, safely clamped 40–240 BPM). Includes Web Audio tick synthesis, 4-beat visual LED meter, tap tempo, and mute toggling.
- **Seamless "Use in Track Studio"**: 1-click conversion from synthesized scribbles into persistent `LocalTrack` and `LocalBar[]` records in IndexedDB, navigating directly to `/track/:id`.
- **6-Channel Phonetic Rhyme Vision**: Real-time phoneme clustering coloring assonance, consonants, and compound family rhymes directly as you type.
- **Matra Prosody & Stress Matrix**: Indian classical Matra counting alongside English metrical foot stress analysis (`/` stressed, `x` unstressed) for precise cadence pocket locking.
- **Permanent Background Auto-Sync**: Synthesized lyrics and rhyme clusters automatically sync to your local brain with zero UI clutter.

### 3. 📚 Track Library Multi-Track Batch Operations & MultiSelect
- **Multi-Track Selection Mode**: Toggle selection mode in `/library` to select multiple tracks with card checkboxes.
- **Batch Export Suite**: Export selected tracks to VibeVox portable `.json` bundles, printable multi-page PDF songbooks, Genius-style Markdown (`.md`), or plain text compilation (`.txt`).
- **Bulk Safe Deletion**: Multi-track deletion with safety confirmation modal clearing local IndexedDB, OPFS audio takes, and cloud records in a single batch.
- **Multi-Status Filtering**: Filter the library by combining multiple statuses (e.g. *Ready* + *In Progress*) simultaneously.
- **Reusable `MultiSelect` Component**: Searchable combobox with interactive tag badges, tooltip overflow folding (`+N more`), and full keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Backspace`/`Escape`).
- **Multi-Option Style Blending**: Select multiple musical genres and regional slang dialects in `StyleBriefForm`, and combine multiple moods in `StudioArsenalDrawer`.

### 4. 📓 Writer's Headspace (Private Emotional State RAG)
- **100% Local-First IndexedDB Journal**: Private diary capturing raw emotions, late-night reflections, and unfiltered thoughts (*Raw, Introspective, Aggressive, Melancholic, Triumphant, Late Night*).
- **Semantic RAG Ingestion**: Automatically retrieves relevant diary thoughts matching your track's mood and theme, feeding real-life emotion into the AI ghostwriter without cliché imitation.
- **In-Studio Headspace Drawer**: Slide-out drawer accessible directly inside the lyrics editor and scribble pad to jot thoughts or drop reflections into active bars.

### 5. 🎯 Studio Arsenal: Punchlines & Hooks
- **Punchline & Double Entendre Engine**: Scores punchline potential (0–100 pts) based on contrast keywords, wordplay, reversals, and alliteration. Dual-engine: uses active LLM with zero-LLM algorithmic fallback (rhymes + sensory metaphors).
- **Hook & Anthem Builder**: Crafts catchy 2-to-4-line choruses, trap pockets, and chants with matching syllable counts per line.
- **Multi-Mood Blending**: Combine multiple moods simultaneously (e.g. *Confident* + *Witty* or *Anthemic* + *Melodic*).
- **Unified Slide-Over Drawer**: 1-click copy or direct insertion into the active writing pad.

### 6. 📊 Lyrical Evolution & Stats Dashboard (`/stats`)
- **Cadence Pocket Distribution**: Interactive **Recharts** bar chart showing syllable frequencies (6 to 18 syllables/bar).
- **Session Progression**: Area chart displaying bar volume and pacing over time.
- **Vocabulary Diversity Ratio**: Tracks unique word percentage and vocabulary expansion.
- **Dominant Rhyme Sound Families**: Detects recurring phonetic anchors (`/aɪ/`, `/eː/`, etc.).
- **Writing Activity Streak**: Tracks consecutive studio days.

### 7. 🧠 Indic Poetics Engine & Multi-Level Hybrid RAG 2.0
- **Classical & DHH Poetics**:
  - **Dwitiyakshara Prasa (ದ್ವಿತೀಯಾಕ್ಷರ ಪ್ರಾಸ)**: 2nd consonant cluster matching for classical and street Kannada rap (*Ma-cha / Pa-cha*, *Ka-stoori / Ni-steja*).
  - **Qafiya & Radif (क़ाफ़िया & रदीफ़)**: Couplet rhyming core and repeating refrain parallelism for Desi Hip-Hop (*naseeb hai yahan pe* / *kareeb hai yahan pe*).
  - **Antyaprasa & Multisyllabic Rimes**: Suffix rhyming chains (`-aagi`, `-odu`, `-illa`, `-beku`, `-aoon`, `-aan`, `-eeb`, `-ehra`, `-aani`, `-aana`, `-aar`).
  - **Matra Prosodic Balancing**: Laghu ($1$) and Guru ($2$) rhythmic weight calculation to ensure breath balance across bars.
- **Curated Indic Lexicons (Zero Pronunciation Marks)**:
  - **400+ DHH Words**: Curated street nouns, flow verbs, adjectives, and authentic slang in pure colloquial Latin script.
  - **31,000+ Kannada KEED 2018 + Bengaluru Street Rap**: Vernacular terms (*macha, magane, bisi oota, scene-u, paata, saaku, kirik, bombaat*).
- **4-Stream Reciprocal Rank Fusion ($RRF$)**:
  - Combines: (1) Semantic Vector Similarity, (2) Cadence Pocket Alignment, (3) POS & Lexical Rimes, and (4) Indic Poetics Stream.
  - Supports **Bilingual Code-Switching ("blend")**: fuses dual Indic streams when both Kanglish and Hinglish are selected.
- **Sensory & Metaphor Synthesizer**: Concrete Bengaluru streetscapes (Majestic neon, filter coffee, Western Ghats petrichor) and DHH realism (Mumbai local train rattle, cutting chai, Kurla alleys).
- **Zero-LLM Offline RAG Mode**: Even with no LLM connected, assembles rhythmic lines using POS grammars, style memory, and phonetics.
- **Critic Council**: Multi-critic evaluation of pocket rhythm, wordplay quality, authenticity, and Indic poetics.

### 8. 💬 AI Lyric Chat with Persistent Memory (`/chat`)
- **Back-and-Forth Songwriting Threads**: Dedicated IndexedDB-backed chat tab (`src/lib/chat-store.ts`) for iterating on bars, concepts, and hooks with SSE streaming and a **Stop** button.
- **Persistent Artist Memory & Rules**: Sidebar notes stay attached across conversations so you never have to re-explain your voice, style rules, or slang.
- **Live Context Attach Bar**: Attach your active VibeLyrics draft, Journal mood entries, or Track lyrics in one click—or copy a formatted Markdown **Context Pack** to paste into web Gemini or ChatGPT.
- **1-Click Actions**: Save standout lines, send bars to VibeLyrics, or copy formatted outputs straight from any reply.

---

## 🖥️ VibeVox Desktop App (Windows Installer & Auto-Update)

Download the standalone Windows build from **[GitHub Releases](https://github.com/ChiragNSundar/VibeVox/releases/latest)**:
- **`VibeVox-Setup-1.0.0.exe`** — NSIS installer (custom folder, Desktop & Start Menu shortcuts, uninstaller, automatic background updates)
- **`VibeVox-Portable-1.0.0.exe`** — single-file portable executable (no installation required)

### Desktop Highlights
- **Zero External Setup**: Packaged builds bundle Nitro's `node-server` output and run it offline inside Electron's built-in Node runtime, bound strictly to `127.0.0.1` on an ephemeral port.
- **Real Web AI Tabs in One Window**: Switch between **VibeVox** (`Ctrl+1`), **Gemini (web)** (`Ctrl+2`), and **ChatGPT (web)** (`Ctrl+3`) with isolated persistent login sessions (`persist:vibevox`, `persist:gemini`, `persist:chatgpt`).
- **Split-Screen Studio (`Ctrl+\`)**: View VibeVox alongside Gemini or ChatGPT with a draggable divider and persisted split layout.
- **1-Click Copy Context**: Grabs enabled VibeVox Memory notes and your active VibeLyrics draft straight to the clipboard for instant pasting.
- **Built-in Auto-Updater**: Checks GitHub Releases automatically on launch and every 6 hours, verifies SHA-512 checksums via `latest.yml`, downloads updates silently in the background, and displays a **`Restart to update`** pill in the top bar.
- **System Tray, Spellcheck & Polish**: Lazy tab loading for low startup RAM, window state persistence, native right-click spellcheck/edit menu, zoom shortcuts (`Ctrl++` / `Ctrl+-` / `Ctrl+0`), and quick tab switching from the tray.

> **Windows SmartScreen note:** Unsigned community builds show *"Unknown publisher"* on first run (*More info → Run anyway*). Auto-updates remain SHA-512 verified via `latest.yml`.

---

## 🔒 Security

VibeVox is hardened across both the desktop shell and web/SSR server — see **[SECURITY.md](SECURITY.md)** for full details:
- Strict Electron sandboxing (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, blocked `will-attach-webview`, disabled DevTools in packaged builds).
- Per-tab navigation and OAuth popup allowlists, safe `http:`/`https:` external URL checks, and origin-scoped permission handlers (`electron/security.cjs`).
- IPC sender frame validation (`shell.html` exact URL verification) and strict Content Security Policy.
- Single-instance lock to prevent concurrent IndexedDB/OPFS writes.
- Hardened HTTP response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`) in `src/server.ts` and `public/_headers`.
- Automated CI security & test workflow (`.github/workflows/security.yml`).

---

## 🏗️ End-to-End System Architecture

```mermaid
flowchart TD
    subgraph StudioSurfaces["Client Studio Surfaces (Browser / Local Workspace)"]
        LiveStudio["🎙️ Live Punch-In Studio\n(Web Audio & Oscilloscope)"]
        LyricEditor["📝 Track Studio & Bar Editor\n(PocketGrid & VirtualizedList)"]
        VibeStudio["⚡ VibeLyrics Studio\n(Scribble Synthesizer & 6-Ch Rhyme Vision)"]
        JournalPage["📓 Writer's Headspace\n(/journal & In-Studio Drawer)"]
        StatsDashboard["📊 Lyrical Evolution & Stats\n(/stats with Recharts)"]
    end

    subgraph StudioArsenalLayer["Studio Arsenal Drawer"]
        PunchlineEngine["🎯 Punchline Engine\n(Double Entendres & Metaphor Twists)"]
        HookEngine["🔥 Hook & Anthem Builder\n(Chants & Syllable Pocket Locks)"]
    end

    subgraph IntelligenceEngine["Lyric Intelligence & Local RAG Core"]
        JournalRAG["🧠 Emotional State RAG\n(Token Overlap + Mood Bias)"]
        HybridRAG["⚡ Multi-Level Hybrid RAG 2.0\n(Semantic + Cadence + POS + Indic Poetics RRF)"]
        IndicPoetics["🇮🇳 Indic Poetics Engine\n(Dwitiyakshara, Qafiya-Radif & Matra)"]
        MetaphorSynth["🎨 Sensory Metaphor Synthesizer\n(Bengaluru & DHH Realism)"]
        RhymePlanner["🎵 Rhyme Ladder Planner\n(2-3 Syl Rimes & Blend Mode)"]
        DictEngine["📚 Indic Dictionary Engine\n(31k+ KEED Kannada & 400+ DHH)"]
        StatsEngine["📈 Local Stats Analyzer\n(IndexedDB Aggregator)"]
    end

    subgraph ExecutionModes["Ghostwriter Execution Modes"]
        PipelineWorker["⚡ Web Worker Bridge\n(pipeline.worker.ts)"]
        LocalLLM["🤖 Local/Cloud LLM\n(Ollama / LM Studio / OpenRouter)"]
        ZeroLLMRAG["🛡️ Zero-LLM Offline Engine\n(Algorithmic Fallback)"]
        CriticCouncil["⚖️ Critic Council\n(Pocket, Rhyme, Authenticity, Indic)"]
    end

    subgraph StorageLayer["100% Local Persistence"]
        IndexedDB[("💾 IndexedDB (voxscript-local)\nTracks, Bars, Style Memory, Journal")]
        OPFS[("📂 OPFS Storage\nVocal Audio Takes")]
        GraphifyKG[("🕸️ Graphify Knowledge Graph\n1108 Nodes · 3073 Edges · 55 Communities")]
    end

    LiveStudio --> OPFS
    LiveStudio --> PipelineWorker
    LyricEditor --> IndexedDB
    JournalPage --> IndexedDB

    JournalPage --> JournalRAG
    JournalRAG --> PipelineWorker
    JournalRAG --> VibeStudio

    PunchlineEngine --> LyricEditor
    PunchlineEngine --> VibeStudio
    HookEngine --> LyricEditor
    HookEngine --> VibeStudio

    VibeStudio --> LocalLLM
    VibeStudio --> ZeroLLMRAG

    PipelineWorker --> HybridRAG
    DictEngine --> HybridRAG
    HybridRAG --> MetaphorSynth
    MetaphorSynth --> RhymePlanner

    RhymePlanner --> LocalLLM
    RhymePlanner --> ZeroLLMRAG
    LocalLLM --> CriticCouncil
    CriticCouncil --> LyricEditor

    IndexedDB --> StatsEngine
    StatsEngine --> StatsDashboard
```

---

## 📸 Interface Showcase & Visual Tour

Explore the studios, creative instruments, and analytics dashboards inside **VibeVox**:

### 1. VibeLyrics Studio & 6-Channel Rhyme Vision (`/scribble`)
*Distraction-free typing notepad paired with real-time multi-syllabic phoneme clustering, Matra prosody analysis, bar-by-bar syllable counts, and 1-click structure blueprints.*

![VibeLyrics Studio Overview](public/screenshots/vibelyrics_studio.png)

#### 🔥 Active Multi-Syllabic Rhyme Highlighting & Phonetic Vision
*Watch as compound multisyllabic rhymes, assonance families, and internal rhythms illuminate in real-time across 6 distinct phonetic channels with live syllable counters (`16 syl`, `15 syl`, etc.) and rhyme scheme tracking (`ABBC`).*

![VibeLyrics 6-Channel Rhyme Vision](public/screenshots/vibelyrics_phonetic_rhymes.png)

### 2. Studio Arsenal: Punchline & Double Entendre Engine
*Generate witty setups, homophones, and metaphorical twists with scoring badges (0-100 pts) and 1-click drop into your writing pad.*

![Studio Arsenal Drawer](public/screenshots/studio_arsenal_drawer.png)

### 3. Writer's Headspace & Private Journal (`/journal`)
*100% local-first emotional state diary with mood categorization, hashtagging, and semantic RAG injection for your AI ghostwriter.*

![Writer's Headspace](public/screenshots/writers_headspace_journal.png)

### 4. In-Studio Quick Headspace Drawer
*Slide-out thought-drop drawer accessible from any active studio session without breaking your creative flow.*

![Quick Headspace Drawer](public/screenshots/quick_headspace_drawer.png)

### 5. Lyrical Evolution & Stats Dashboard (`/stats`)
*Interactive Recharts visualizations of your cadence pocket distribution, session volume progression, vocabulary diversity ratio, and signature rhyme families.*

![Lyrical Evolution & Stats Dashboard](public/screenshots/lyrical_stats_dashboard.png)

### 6. Live Punch-In Studio (`/live`)
*Real-time vocal capture with latency-compensated bar slicing, Web Audio oscilloscope visualizer, and tempo metronome pulse ring.*

![Live Punch-In Studio](public/screenshots/live_punch_in.png)

### 7. Cadence Pocket Grid & Virtualized Lyrics Editor (`/track/:id`)
*Interactive lyric editor with real-time cadence density highlighting, syllable count matching, and rhyme scheme visualization.*

![Cadence Pocket Grid](public/screenshots/lyrics_pocket_grid.png)

### 8. Ghostwriter Scorecard & Critic Council
*Multi-pass cadence scorecard, radar chart breakdown (Pocket, Wordplay, Authenticity), and automated rewrite suggestions.*

![Ghostwriter Scorecard](public/screenshots/ghostwriter_scorecard.png)

### 9. Connect Hub: Local AI & Hosted Gateways (`/connect`)
*Auto-scan and connect local LLM servers (LM Studio, Ollama) and Whisper STT servers with zero cloud requirement.*

![Connect Local AI](public/screenshots/connect_local_ai.png)

---

## 📁 Codebase Structure & Directory Layout

```
VibeVox
├── .github/workflows/
│   ├── release.yml                     # Automated Windows installer build & GitHub Release publish
│   └── security.yml                    # CI tests & npm audit workflow
├── electron/                           # Hardened Electron desktop wrapper
│   ├── main.cjs                        # Main shell, window state, tray, context menu, lazy tabs
│   ├── preload.cjs                     # Minimal contextBridge API
│   ├── security.cjs                    # URL/popup/permission allowlists & IPC sender checks
│   ├── server-host.cjs                 # Embedded 127.0.0.1 Nitro node-server host
│   ├── updater.cjs                     # electron-updater GitHub Releases auto-updater
│   ├── shell.html                      # Top bar UI, split divider & update pill (strict CSP)
│   ├── launch.mjs                      # Dev launcher (auto-starts Vite on :8080)
│   ├── icon.ico / icon.png             # Desktop & taskbar app icons
│   └── README.md                       # Desktop setup, build & release guide
├── graphify-out/                       # Graphify Knowledge Graph (HTML, JSON, Report)
│   ├── graph.html                      # Interactive D3/WebGL architecture visualizer
│   ├── graph.json                      # GraphRAG-ready graph dataset
│   ├── GRAPH_REPORT.md                 # Complete god nodes & community report
│   └── update_graph.py                 # Fast AST rebuild script
├── public/
│   ├── _headers                        # Security headers for static/Cloudflare hosting
│   ├── data/                           # Dictionaries (KEED 2018 Kannada, Hinglish rap)
│   ├── icon.svg / favicon.ico / *.png  # Web & PWA icons
│   ├── manifest.webmanifest            # PWA web app manifest
│   └── screenshots/                    # Studio tour image assets
├── scripts/
│   ├── build-desktop-web.mjs           # Builds Nitro node-server for desktop packaging
│   └── build_dictionary_datasets.py    # Dictionary dataset compiler
├── src/
│   ├── components/                     # Modular Studio Components
│   │   ├── connect/                    # Barrel: LlmScanPanel, WhisperScanPanel
│   │   ├── journal/                    # Barrel: JournalDrawer
│   │   ├── scribble/                   # Barrel: SuperpowersBanner, ScribbleResultView, FlowMetronomeBar, InlineRhymeDock
│   │   ├── settings/                   # Barrel: StyleTrainingPanel, StyleMemoryPanel
│   │   ├── studio-arsenal/             # Barrel: StudioArsenalDrawer (Punchlines & Hooks)
│   │   ├── track/                      # Barrel: BarRow, TrackToolbar, TrackScorecard, etc.
│   │   ├── ui/                         # UI primitives including MultiSelect combobox
│   │   ├── NotificationCenter.tsx      # Real-time pipeline progress drawer
│   │   ├── PocketGrid.tsx              # Syllable cadence grid & rhyme scheme tagging
│   │   └── RhymeLookup.tsx             # Datamuse & CMUdict rhyme explorer
│   ├── hooks/                          # useShortcuts, useNotifications, useMobile
│   ├── lib/                            # Core Algorithms & Local Intelligence
│   │   ├── __tests__/                  # 32 Vitest test suites (197/197 passing)
│   │   │   ├── arsenal-and-stats.test.ts # Punchlines, hooks, and stats tests
│   │   │   ├── chat-store.test.ts      # AI chat threads & persistent memory tests
│   │   │   ├── electron-security.test.ts # Desktop URL/popup/permission/bounds security tests
│   │   │   ├── multi-export.test.ts    # Multi-track batch export tests
│   │   │   ├── journal.test.ts         # Journal storage and RAG recall tests
│   │   │   ├── scribble-synthesizer.test.ts
│   │   │   ├── cadence-flow.test.ts
│   │   │   ├── dhh-technicalities.test.ts
│   │   │   └── style-memory.merge.test.ts
│   │   ├── cadence-flow.ts             # Matra calculation & stress pattern analysis
│   │   ├── chat-client.ts              # SSE streaming chat client
│   │   ├── chat-store.ts               # IndexedDB threads & persistent memory notes
│   │   ├── cmudict-rhymes.ts           # Offline CMU phonetic dictionary
│   │   ├── exports.ts                  # Single and multi-track export helpers (JSON, PDF, MD, TXT)
│   │   ├── hook-engine.ts              # Anthemic chorus & chant builder
│   │   ├── journal-rag.ts              # Emotional state journal RAG retriever
│   │   ├── local-pipeline.ts           # Ghostwriter prompt building & multi-pass generation
│   │   ├── local-store.ts              # IndexedDB database (tracks, bars, journal) & OPFS
│   │   ├── punchline-engine.ts         # Wordplay, contrast, and double-entendre engine
│   │   ├── stats-analyzer.ts           # Local stats aggregation & evolution engine
│   │   ├── style-memory.ts             # Persona & style memory store
│   │   └── scribble-synthesizer.ts     # Scribble-to-song synthesis engine
│   ├── server.ts                       # SSR wrapper with security headers
│   └── routes/                         # TanStack Start File-Based Routes
│       ├── __root.tsx                  # Root shell, icons, manifest & SSR metadata
│       ├── _app.tsx                    # Shell layout with sticky nav & connection pill
│       ├── _app/
│       │   ├── library.tsx             # /library — Track library, batch selection & multi-export
│       │   ├── scribble.tsx            # /scribble — VibeLyrics studio, inline rhyme dock & flow metronome
│       │   ├── chat.tsx                # /chat — AI lyric chat with persistent memory & context bar
│       │   ├── journal.tsx             # /journal — Writer's Headspace & emotional diary
│       │   ├── stats.tsx               # /stats — Lyrical Evolution & Stats dashboard
│       │   ├── brain.tsx               # /brain — Local style memory & vector indexer
│       │   ├── references.tsx          # /references — Cadence fingerprints & references
│       │   ├── connect.tsx             # /connect — Local & cloud LLM/STT connection hub
│       │   ├── settings.tsx            # /settings — Audio calibration, OPFS & cache
│       │   ├── live.tsx                # /live — Real-time punch-in studio
│       │   └── track.$id.tsx           # /track/:id — Deep studio lyric editor & arsenal
│       ├── index.tsx                   # / — Landing page
│       └── onboarding.tsx              # /onboarding — First-time setup wizard
├── AGENTS.md                           # Comprehensive agent & IDE guide
├── SECURITY.md                         # Security architecture & disclosure policy
├── electron-builder.yml                # Windows NSIS/portable & GitHub Releases packaging config
└── README.md
```

---

## 🚀 Quickstart

```bash
# 1. Install dependencies
npm install   # or: bun install

# 2. Start web development server (http://localhost:8080)
npm run dev   # or: bun dev

# 3. Run full unit test suite (197 tests across 32 files)
npm test      # or: npx vitest run

# 4. Production web build
npm run build

# 5. Launch desktop app in dev mode (with Gemini & ChatGPT web tabs)
npm run desktop

# 6. Build standalone Windows installers (outputs to release/)
npm run dist:win
```

---

## 🕸️ Knowledge Graph (Graphify)

The entire codebase is indexed into a persistent, queryable knowledge graph powered by **Graphify**:
- **Interactive Visualization**: Open `graphify-out/graph.html` in your browser for an interactive D3 graph of all 1,108 nodes and 3,073 cross-module edges across 55 communities.
- **Architectural Report**: See [`graphify-out/GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md) for community detection breakdowns, cohesion metrics, and god nodes.
- **Fast AST Update**: Rebuild the graph anytime in ~6s using:
  ```powershell
  & (Get-Content graphify-out\.graphify_python) graphify-out\update_graph.py
  ```

---

## 📄 License & Acknowledgments

- **License**: Released under the **MIT License**.
- **Special Thanks**: Inspired by **[VoxSketch AI](https://voxsketch.com/)** and the **VibeLyrics** lyrical intelligence ecosystem.
- **Phonetics & Lexicons**: Powered by KEED 2018 Kannada-English Dictionary, Hinglish rap dataset, CMUdict, Datamuse, and RhymeWave.
