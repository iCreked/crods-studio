<div align="center">

# CRODS STUDIO

**v1.2.4** · Local node-based production studio inspired by **Unreal Engine Blueprints** for generating interactive motion scenes, TTS voiceovers, and frame-accurate MP4 renders with real-time token cost tracking.

[![Release](https://img.shields.io/badge/Release-v1.2.4-38BDF8?style=flat-square)](https://github.com/iCreked/crods-studio/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-zinc?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-MP4_Render-007808?style=flat-square&logo=ffmpeg&logoColor=white)](https://ffmpeg.org/)
[![Platform](https://img.shields.io/badge/OS-Windows_10%2F11-0078D6?style=flat-square&logo=windows&logoColor=white)](#installation--quick-start)

[Releases](https://github.com/iCreked/crods-studio/releases) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [License](LICENSE)

</div>

---

## Overview

CRODS STUDIO pairs a collapsible LLM chat workspace with an infinite vector node graph served by a local Node.js/Express backend. Scene generation streams over Server-Sent Events (SSE) into live sandboxed previews (`9:16`, `16:9`, or `1:1`). Final exports drive headless Chrome or Edge via the Chrome DevTools Protocol (CDP) to capture deterministic frame sequences, mix external and embedded Web Audio SFX tracks (`OfflineAudioContext`), automatically duck background music under speech, and encode frame-accurate `.mp4` videos with FFmpeg.

![CRODS STUDIO Interface](docs/screenshots/preview.png)

---

## Installation & Quick Start

### Option 1: 1-Click Windows Desktop Installer (Recommended)

1. Download **`CRODS-STUDIO-Setup.exe`** from **[GitHub Releases](https://github.com/iCreked/crods-studio/releases)**.
2. Run the installer — it installs cleanly to **`C:\CRODS STUDIO`** by default (custom directory supported) and creates a Desktop shortcut.
3. Launch **CRODS STUDIO** — it opens in a **dedicated native app window** without browser tabs or console clutter (`launcher.vbs` runs the local server silently on `http://127.0.0.1:3005`).
4. Open **`? Quick Start`** in the top-right toolbar to verify your environment and install **`FFmpeg + FFprobe` in 1 click** directly into the app's local `bin/` folder (no manual `PATH` setup required).

> **Windows Prerequisites:** **Node.js 22+** ([nodejs.org](https://nodejs.org/)) and **Google Chrome** or **Microsoft Edge** (used for the native app window and headless CDP frame capture). The launcher automatically prompts you if Node.js is missing.

### Option 2: Get a Unified API Key (`LLM + TTS`)

1. Register on **[RouterAI](https://routerai.ru/p/66FSDES3)** to obtain a single API key covering both LLM models and TTS voiceover synthesis.
2. Paste your key in **Settings** on first launch — or copy `.env.example` to `.env` inside `C:\CRODS STUDIO` (or the repo root) and set `ROUTERAI_API_KEY` / `TTS_API_KEY`.
3. You can also configure up to **5 OpenAI-compatible providers** simultaneously (RouterAI, OpenAI, Google Gemini API, OpenRouter, or local Ollama without a key).

### Option 3: Run From Source (Developers)

```bash
git clone https://github.com/iCreked/crods-studio.git
cd crods-studio
copy .env.example .env   # Optional — keys can also be entered in Settings
npm install
npm run dev              # Express + Vite dev server on http://localhost:3005
```

Production build & bundle commands:

```bash
npm run build         # Build production frontend into dist/
npm run build:bundle  # Build frontend + single-file server bundle into dist-server/server.mjs
npm run start         # Run production server (node server.ts)
npm run lint          # TypeScript type-check (tsc --noEmit)
```

---

## Portable Backup & Migration (`data/` & `.env`)

Everything CRODS STUDIO stores lives locally in the root directory of your installation (e.g., `C:\CRODS STUDIO`):

- **`data/studio_state.json`** — All multi-canvas tabs, nodes, wires, text notes, group frames, chat sessions, model selections, language, and UI performance settings.
- **`data/audio/`**, **`data/media/`**, **`data/images/`**, **`data/files/`**, **`data/renders/`** — Synthesized TTS voiceovers, pause-sliced audio clips, imported assets, generated `.txt`/`.md`/`.xml` files, and exported `.mp4` renders.
- **`.env`** — Optional local API key configuration (never committed to Git).

To back up or migrate your entire studio to another PC, simply copy the **`data/`** folder and **`.env`** file into the new installation root.

---

## Node Architecture (`v1.2.3`)

### Typed Blueprint Pins & Visual Wire Distinction

Nodes expose directional ports enforcing strict type compatibility across live previews, LLM context injection, and FFmpeg rendering:

| Color | Hex | Pin Type | Purpose |
| :--- | :---: | :--- | :--- |
| **White** | `#F8FAFC` | `exec` | Scene execution flow & `Sequence` assembly (solid white for Sequence outputs; dashed cyan `#38BDF8` for upstream inheritance) |
| **Orange** | `#F97316` | `audio` | Voiceover, music, and SFX tracks (many-to-many routing into MP4 mix) |
| **Purple** | `#A855F7` | `image` | Raster/vector image assets (`.png`, `.jpg`, `.jpeg`, `.webp`) with live `<img src>` swap on rewire |
| **Yellow** | `#FACC15` | `data` | Scripts, prompts, briefs, and structured data (`.txt`, `.md`, `.xml`, `.json`, `.srt`) |

User-drawn wires remain clean with no distracting auto-labels (click any wire to inspect, recolor, label, or delete), while Quick Start tutorial examples include explanatory labels.

### Core Production Nodes

| Category | Node | Function |
| :--- | :--- | :--- |
| **Scenes** | **`Empty Scene`** | Placeholder video node (`9:16`, `16:9`, `1:1`) with an inline header format dropdown (fixed position, zero hover overlap), linked-audio count badge in the footer, and animated perimeter glow while generating. |
| **Scenes** | **`Generator`** | Universal generator & director node supporting **`Video`**, **`Image`**, **`Prompt / Script (.txt)`**, and **`Rule (.md)`** modes with an embedded prompt box, **`Select`** (chat editing), and **`⚡ Generate`**. Wiring one or more `Empty Scene` nodes to its right yellow `data` pin automatically expands the batch pipeline panel (**Sequential** `1→2→3` vs **Parallel** `3` streams + **Auto-Render Sequence**) and switches the action to **`⚡ Generate All`**. |
| **Scenes** | **`Sequence`** | Pure timeline assembly and `.mp4` renderer for wired scenes (`Then 0..N`) + global audio. Automatically applies **sidechain auto-ducking** to background global tracks against combined scene speech (`[0:a]`) when no explicit `Audio Ducking` node is wired. |
| **Scenes** | **`Video Trim / Speed`** | Configures start/end trim range, playback speed (`0.75x–1.5x`), and mute flag across both single-scene and `Sequence` exports. |
| **Inheritance** | **`Inheritance Filter`** | Selective pass-through gate on inheritance wires to include/exclude `images`, `audio`, `files`, or individual ancestor assets before reaching downstream prompts, previews, or renders. |
| **Data & Audio** | **`Script Splitter`** | Strips Markdown, splits scripts into timed chunks (`4s`/`6s`/`8s`/`10s`), supports **autonomous audio-only slicing** using exact **`FFmpeg silencedetect` (`-35dB`, `>= 0.35s`)** pause midpoints so neighboring phrases never clip, auto-fills `rawText` when connecting an audio card with a transcript, and displays full multi-line chunk previews with inline mini audio players (`▶`/`■`). |
| **Data & Audio** | **`Style Variables`** | Global visual tokens (background/accent/text HEX colors, font family, and animation tempo) strictly enforced in the LLM system instruction directly or via `Inheritance Filter`. |
| **Data & Audio** | **`Subtitles Style`** | Global caption style (`Active Word Karaoke`, `Phrases`, `Big Title`, `No Subtitles`, position, HEX accent, size) enforced across generated scenes even when omitted from the prompt. |
| **Data & Audio** | **`Audio Ducking`** | Dedicated dual-input sidechain processor (`Voice` / `Music`, including sliced `Script Splitter` clips) for explicit ducking depth control (`10%–50%`). |
| **Data & Audio** | **`Image Prep`** | Mandatory CSS pre-processing directives (`B&W contrast`, `Film grain`, `Vignette`, `Rounded frame`) applied to wired images during scene generation. |
| **Data & Audio** | **`Premiere XML Cut`** | Generates local Adobe Premiere Pro FCP7 `.xml` rough-cut timelines from silence-detected media tracks and optional scripts. |

### Inline `.txt` / `.md` Cards & Minimalist Audio Player

- **Expandable Text Cards:** `.txt` and `.md` cards expand directly on the canvas for reading and inline editing, automatically saving edits back to disk via `POST /api/workspace/save-file`.
- **Minimalist Audio Cards (`328×152`):** 48-bar static offscreen `<canvas>` waveform cached in module memory outside React state with CSS `clip-path` playback scrubbing for 60 FPS even with 5+ long tracks on the canvas.

---

## Canvas Ergonomics, Glass UI & Shortcuts

- **Multi-Canvas Tabs with Strict DOM Isolation:** Work across independent canvases from the top bar (`+` create, double-click or pencil to rename, `×` delete with confirmation). Switching tabs unmounts all `<video>`, `<audio>`, and nodes from inactive canvases immediately for clean 60 FPS performance.
- **Quick RMB Context Menu & Auto-Grouping:** Short right-click (`< 5px`) opens a translucent animated context menu with **`Add Text`**, **`Create Group`**, **`Delete Node`**, **`Group Selected (N)`** (automatically wraps selected nodes with padding), and **`Delete Selected (N)`**. Holding and dragging (`>= 5px`) pans smoothly with fail-safe release guards (`e.buttons === 0` + global `mouseup`/`pointerup`/`pointercancel`/`blur`).
- **Edge Auto-Pan While Wiring:** Dragging a wire within `50px` of any viewport edge smoothly pans the canvas automatically.
- **On-Disk File Renaming (`POST /api/rename-file`):** Rename `audio`, `file`, and disk-backed `video` cards directly from the card header with automatic conflict checks and live propagation to connected scenes.
- **Glassmorphism UI, GPU Isolation & Smooth Animations:** Side panels use flicker-free dark frosted glass (`bg-[#0f0f12]/92`, `backdrop-blur-md`, `isolation: isolate; transform: translateZ(0)`), movable node cards stay blur-free (`#101014`) for 60 FPS dragging, and all modals and context menus use explicit CSS `@keyframes modalEnter` (`180ms cubic-bezier(0.16, 1, 0.3, 1)`). Toggle **Visual Effects & Glass (Glass & Animations)** off in **Settings** to enable `.perf-mode` (solid `#121215` surfaces, zero blur/shadows/animations) for maximum speed on low-end PCs — persisted in `localStorage` and `data/studio_state.json`.
- **Keyboard Shortcuts:**
  - `Ctrl+Z` — Undo (up to 30 steps per canvas)
  - `Ctrl+Shift+Z` / `Ctrl+Y` — Redo
  - `Ctrl+C` / `Ctrl+V` — Copy & paste selected nodes, notes, and internal wires (`+40px` offset)
  - `Ctrl+A` — Select all on active canvas
  - `Shift+Click` — Multi-select nodes
  - `Delete` / `Backspace` — Delete selection (`Enter` confirms deletion modals)
  - `RMB` / `MMB` / `Space + LMB` — Pan canvas · Mouse wheel — Vector zoom (`10%–300%`)
- **Quick Start & Diagnostics (`?`):** Checks `FFmpeg`, `FFprobe`, and `Chrome / Edge`, installs FFmpeg in 1 click, explains pin colors & wire legend, and spawns two 100%-wired tutorial graphs (**`Example 1: Quick Shorts`** and **`Example 2: Trim & Audio`**).
- **Localization:** Built-in `English` and `Russian` interface switching inside **Settings**.

---

## API Endpoints

All provider, filesystem, TTS, and render calls run strictly on the local Express backend (`server.ts`):

| Method & Path | Description |
| :--- | :--- |
| `GET /api/health` | Server liveness check |
| `GET /api/config` | Presence flags for `.env` keys and default endpoints (never returns secrets) |
| `GET /api/state` | Read persisted studio state from `data/studio_state.json` |
| `PUT /api/state`, `POST /api/state` | Atomically write studio state to `data/studio_state.json` |
| `GET /api/models` | Fetch normalized model list using server-configured provider |
| `POST /api/provider/models` | Fetch model catalog and tariffs for any OpenAI-compatible provider |
| `POST /api/generate` | Stream scene or file generation (`video`, `image`, `markdown`, `txt`, `premiere-xml`) over SSE |
| `GET /api/tts/status` | Check server-side TTS key configuration |
| `POST /api/tts` | Synthesize speech (`.mp3`/`.wav`/`.pcm`) into `data/audio/` |
| `POST /api/render-video` | Render an HTML scene frame-by-frame to `.mp4` via headless CDP + FFmpeg (SSE progress) |
| `POST /api/render-sequence` | Concatenate wired scenes + global audio with automatic sidechain ducking |
| `POST /api/render-video/cancel` | Terminate active Chrome/FFmpeg render processes and clean temp files |
| `GET /api/system-check` | Verify `ffmpeg`, `ffprobe` (bundled `bin/` or `PATH`), and Chromium/Edge availability |
| `POST /api/install-ffmpeg` | Download and extract `ffmpeg` / `ffprobe` locally into `<APP_ROOT>/bin/` |
| `POST /api/rename-file` | Safely rename existing media/project files on disk with conflict checks |
| `POST /api/split-audio` | Slice linked audio at natural pauses (with or without script chunks) |
| `POST /api/workspace/scan` | Scan a local workspace folder for rule files (`DESIGN.md`, `RULES.md`, `CLAUDE.md`, `skills/`) |
| `POST /api/workspace/save-file` | Save generated files or update existing `.txt`/`.md` files in place on disk |

---

## Project Structure

```text
├── server.ts                         # Express backend: API proxy, TTS, CDP + FFmpeg renderer, state I/O
├── launcher.vbs                      # Silent Windows launcher (checks Node.js, starts server, opens app window)
├── installer.iss                     # Inno Setup Windows installer script (default: C:\CRODS STUDIO)
├── .github/workflows/build-windows.yml # Automated GitHub Actions Windows installer build
├── src/
│   ├── App.tsx                       # Root state, Prompt orchestration, generation, TTS, and render pipeline
│   ├── i18n.ts                       # EN / RU translation dictionary and context provider
│   ├── components/                   # InfiniteCanvas, CanvasCard, BlueprintExtraNodes, ChatPanel, modals
│   ├── hooks/                        # Multi-track audio sync and selected-node scroll guard
│   ├── data/presets.ts               # Default settings, TTS presets, and cost calculation helpers
│   ├── types/studio.ts               # TypeScript interfaces for nodes, wires, tabs, and persisted state
│   └── utils/                        # Pin compatibility, inheritance, script splitter, duration, waveforms
├── docs/screenshots/                 # Documentation assets
├── .env.example                      # Environment variable template (no secrets)
├── CHANGELOG.md                      # Release notes
├── CONTRIBUTING.md                   # Contribution guidelines
├── SECURITY.md                       # Security policy and credential model
├── CODE_OF_CONDUCT.md                # Contributor Covenant Code of Conduct
└── LICENSE                           # MIT License
```

---

## Privacy & Security

CRODS STUDIO runs 100% locally with no telemetry, analytics, or external CRODS backend:

- All canvas graphs, chat histories, audio, media, renders, and `studio_state.json` stay strictly inside `data/`.
- `data/`, `.env`, `.env.*`, rendered media, logs, `node_modules/`, and `dist/` are excluded via `.gitignore`.
- Prompts and media references are sent only to the API providers you explicitly configure.
- See [SECURITY.md](SECURITY.md) for credential handling details and vulnerability reporting.

---

## License

Released under the [MIT License](LICENSE).
