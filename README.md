<div align="center">

# CRODS STUDIO

Local node-based production studio inspired by **Unreal Engine Blueprints** for generating interactive motion scenes, TTS voiceovers, and frame-accurate MP4 renders with real-time token cost tracking.

[![License: MIT](https://img.shields.io/badge/License-MIT-zinc?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-MP4_Render-007808?style=flat-square&logo=ffmpeg&logoColor=white)](https://ffmpeg.org/)
[![Platform](https://img.shields.io/badge/OS-Windows_10%2F11-0078D6?style=flat-square&logo=windows&logoColor=white)](#quick-start-windows)

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [License](LICENSE)

</div>

---

## Architecture Overview

CRODS STUDIO pairs a split-pane LLM chat workspace with an infinite vector node graph served by a local Node.js/Express backend. Scene generation streams over Server-Sent Events (SSE) into live sandboxed previews (`9:16`, `16:9`, or `1:1`). Final exports drive headless Chrome or Edge via the Chrome DevTools Protocol (CDP) to capture deterministic frame sequences, mix audio tracks (including embedded Web Audio SFX captured through `OfflineAudioContext`), and encode `.mp4` output with FFmpeg.

![CRODS STUDIO Interface](docs/screenshots/preview.png)

---

## What CRODS STUDIO does

### Typed Blueprint Pins

Nodes expose directional input and output ports that enforce type compatibility and pass structured context directly into LLM prompts, live previews, and the FFmpeg render pipeline:

| Color | Hex | Pin Type | Purpose |
| :--- | :---: | :--- | :--- |
| **White** | `#F8FAFC` | `exec` | Scene execution and sequence flow (`v1 -> v2 -> v3`) |
| **Orange** | `#F97316` | `audio` | Voiceover, music, and SFX tracks (many-to-many routing into MP4 mix) |
| **Purple** | `#A855F7` | `image` | Raster/vector image assets (`.png`, `.jpg`, `.jpeg`, `.webp`) |
| **Yellow** | `#FACC15` | `data` | Project documents and structured data (`.xml`, `.json`, `.srt`, `.md`) |

### Transitive Asset Inheritance & `Inheritance Filter`

Assets connected upstream along incoming white `exec` wires are inherited transitively from ancestor scenes (`v1 -> v2 -> v3`) with deduplication by node ID. Inserting an **`Inheritance Filter`** node between scenes allows selective pass-through by category (`images`, `audio`, `files`) or per individual asset ID before reaching downstream prompts, previews, or renders.

### Multi-Provider API Support

Connect up to **5 OpenAI-compatible API providers** simultaneously (e.g., RouterAI, OpenAI, Google Gemini API, OpenRouter, or local Ollama without a key). Supports Chat Completions and automatic fallback to the OpenAI Responses API (`/v1/responses`), searchable paginated model catalogs (50 rows per page, enabled models pinned first), and real-time cost tracking across input, cached, output, and per-unit pricing in `RUB` (`₽`) or `USD` (`$`).

### Pre-Render Audio Mixer & Web Audio SFX

Before exporting a scene to `.mp4`, the pre-render mixer allows per-track start offset (`startSec`) and gain adjustment for every linked/inherited audio node. Embedded scene SFX synthesized via the Web Audio API are rendered deterministically with `OfflineAudioContext` and mixed alongside external audio files through FFmpeg (`adelay` + `amix`), with instant render cancellation via `/api/render-video/cancel`.

### Library (Nodes, Notes & Frames)

Open the collapsible **`Library`** drawer to browse, search, favorite, and drag elements onto the canvas with **Ghost Drag & Drop**. Under **`All`** (default sort), **`Text Note`** and **`Group Frame`** are pinned at the very top for instant access without scrolling. Use the **`Favorites ★`** tab, category pill filters (including **`Layout & Notes`**), and the compact sort dropdown beside search (`Default`, `A–Z`, `Favorites first`).

| Category | Item | Function |
| :--- | :--- | :--- |
| **Layout & Notes** | **Text Note** | Resizable canvas heading/note sticker pinned at the top of `Library` for workflow documentation |
| **Layout & Notes** | **Group Frame** | Color-coded stage container pinned at the top of `Library`; dragging moves only explicitly owned member nodes (`groupId`) |
| **Scenes** | **Empty Scene** | Placeholder video node (`9:16`, `16:9`, `1:1`) ready to receive wired assets and generate animated HTML/GSAP scenes |
| **Scenes** | **Generator** | Universal content generator accepting the same inputs as `Empty Scene` to produce `Video`, `Image`, or `Markdown` outputs |
| **Scenes** | **Sequence** | Chains wired scenes (`Then 0..N`) + global audio, runs sequential batch generation (**`⚡ Generate Chain`** / **`Stop`**), renders final `.mp4`, and auto-spawns the output video node connected via a white `exec` wire |
| **Scenes** | **Video Trim / Speed** | Configures start/end trim range, playback speed (`0.75x–1.5x`), and mute flag applied in both single-scene and `Sequence` FFmpeg exports |
| **Inheritance** | **Inheritance Filter** | Selective pass-through gate between white `exec` wires to include/exclude inherited `images`, `audio`, `files`, or individual upstream assets |
| **Data & Audio** | **Style Variables** | Global visual tokens (HEX background, accent, text colors, font family, and tempo) strictly enforced in the LLM system instruction directly or through `Inheritance Filter` |
| **Data & Audio** | **Subtitles Style** | Global caption rules (`Active Word Karaoke` / `Phrases` / `Big Title` / `No Subtitles`, position, HEX accent, size) enforced in generated HTML scenes even when unmentioned in the prompt |
| **Data & Audio** | **Script Splitter** | Strips Markdown (`#`, tables, code blocks, emphasis), splits scripts into timed chunks (`6s`/`8s`/`10s`/`12s`), and slices wired audio tracks locally at detected pauses into individual yellow text + orange audio outputs |
| **Data & Audio** | **Audio Ducking** | Dual-input audio processor (`Voice` / `Music`, including sliced `Script Splitter` audio chunks) that automatically attenuates background music under speech via FFmpeg sidechain compression |
| **Data & Audio** | **Image Prep** | Pre-processes wired image assets with mandatory CSS directives (`B&W contrast`, `Film grain`, `Vignette`, `Rounded frame`) passed into scene generation |
| **Data & Audio** | **Premiere XML Cut** | Generates local Adobe Premiere Pro FCP7 `.xml` rough-cut timelines from silence-detected media tracks and optional scripts |

### Quick Start & Diagnostics (`?`)

Click the **`?`** button in the top-right toolbar to open the **Quick Start & System Check** modal (`v1.2.1`). It verifies local availability of `FFmpeg`, `FFprobe`, and `Chrome / Edge`, offers a **1-click Install FFmpeg & FFprobe** button (installing into the app's local `bin/` folder) alongside a manual builds link, documents the wire distinction (**solid white** for Sequence assembly vs. **dashed cyan** for upstream inheritance) and 4-color pin legend, and provides two compact 100%-wired tutorial graphs (**`⚡ Example 1: Quick Shorts`** and **`✂️ Example 2: Trim & Audio`**) that spawn cleanly on free canvas space and frame smoothly in the viewport.

### Multi-Canvas Tabs, Shortcuts & Localization

- **Multi-Canvas Tabs:** Manage multiple independent canvases from the top tab bar (`+` to create, double-click or pencil icon to rename, `×` to delete with confirmation when more than one tab exists). Each canvas persists its own camera (`pan`/`zoom`), nodes, wires, stickers, and group frames in `data/studio_state.json`.
- **Inline Card Controls:** Cycle aspect ratios (`9:16` / `16:9` / `1:1`) directly from the header pill on `Empty Scene`, AI `video`, and `Generator` (`video`) cards, rename `audio` / `file` / disk `video` cards directly on disk with live scene link propagation, and swap connected `image` pins live inside generated scenes.
- **Keyboard Shortcuts:** `Ctrl+Z` (Undo, up to 30 steps per canvas), `Ctrl+Shift+Z` / `Ctrl+Y` (Redo), `Ctrl+C` / `Ctrl+V` (copy/paste selected nodes, stickers, and internal wires offset by `+40px`), `Ctrl+A` (select all on active canvas), `Delete`/`Backspace` to remove selections, and `Enter` to confirm deletion modals. Shortcuts are automatically ignored when typing inside form fields.
- **Navigation:** `LMB` marquee selection on empty canvas (mutually exclusive for nodes or wires), `RMB` / `MMB` / `Space + LMB` pan, crisp vector zoom (`100%–300%`) with click-to-unlock inner scrolling for selected node lists and expanded audio transcripts.
- **Organization:** Collapsible **`Library`** drawer with pinned `Text Note` and `Group Frame` cards, explicit group ownership (`groupId`) preventing accidental capture of unrelated cards, multi-chat sessions, and drag-and-drop import for media and project files.
- **Localization:** Built-in `English` (default) and `Russian` UI language switcher in Settings, persisted with workspace state.

---

## Quick Start (Windows)

### Prerequisites

- **Node.js 22+** ([nodejs.org](https://nodejs.org/))
- **Google Chrome** or **Microsoft Edge** (used for app-window launch and headless CDP frame capture)
- **FFmpeg & FFprobe** (required for `.mp4` rendering, `Audio Ducking` music attenuation, pause-aligned voiceover slicing in `Script Splitter`, and local `Premiere XML Cut` rough-cut generation — can be installed in 1 click inside **Quick Start (`?`)** or via `winget`):

```bat
winget install Gyan.FFmpeg
```

### Steps

1. **Get a unified API key:** Register on **[RouterAI](https://routerai.ru/p/66FSDES3)** and issue an API key covering both LLM models and TTS voiceover.
2. **Download the release ZIP archive** from **[GitHub Releases](https://github.com/iCreked/crods-studio/releases)** and extract it (or clone the repository):

```bat
git clone https://github.com/iCreked/crods-studio.git
cd crods-studio
```

3. **Configure credentials and launch:**
   - Copy `.env.example` to `.env` and set your key (`ROUTERAI_API_KEY` / `TTS_API_KEY`), **or** leave `.env` unset and enter the key directly in **Settings** on first launch.
   - Start the studio with **`start_crods_ai_live.vbs`** (silent launch with automatic dependency install & build delegation) or **`start.bat`** (console window with diagnostic logs).

```bat
copy .env.example .env
```

The server listens on <http://localhost:3005> by default (`PORT=3005`).

### Manual Development Commands

```bat
npm install    # Install dependencies
npm run dev    # Start Express + Vite dev server (tsx server.ts)
npm run build  # Build production frontend bundle into dist/
npm run start  # Run production server (node server.ts)
npm run lint   # TypeScript type-check (tsc --noEmit)
```

---

## API Endpoints

All provider, filesystem, TTS, and render calls are handled exclusively by the local backend (`server.ts`):

| Method & Path | Description |
| :--- | :--- |
| `GET /api/health` | Server liveness check |
| `GET /api/config` | Presence flags for `.env` keys and default endpoint URLs (never returns secret values) |
| `GET /api/state` | Read persisted canvas and settings from `data/studio_state.json` |
| `PUT /api/state`, `POST /api/state` | Atomically write studio state to `data/studio_state.json` |
| `GET /api/models` | Fetch normalized model list using server-configured provider |
| `POST /api/provider/models` | Fetch model catalog and tariffs for a specified OpenAI-compatible provider |
| `POST /api/generate` | Stream scene or file generation over SSE (with Responses API fallback) |
| `GET /api/tts/status` | Check whether a server-side TTS key is configured |
| `POST /api/tts` | Synthesize speech (`.mp3`/`.wav`/`.pcm`) and save output under `data/audio/` |
| `POST /api/render-video` | Render an HTML scene frame-by-frame to `.mp4` via headless CDP + FFmpeg (SSE progress) |
| `POST /api/render-video/cancel` | Terminate active Chrome/FFmpeg render processes and clean temp files |
| `GET /api/render-video/browser-check` | Diagnostic check for headless Chromium launch compatibility |
| `GET /api/system-check` | Diagnostics endpoint verifying `ffmpeg`, `ffprobe` (bundled `bin/` or `PATH`), and Chromium/Edge availability |
| `POST /api/install-ffmpeg` | Download and extract `ffmpeg` / `ffprobe` binaries locally into `<APP_ROOT>/bin/` |
| `POST /api/rename-file` | Safely rename an existing audio, image, video, or project file on disk with conflict checks |
| `POST /api/split-audio` | Slice a linked audio file locally at detected pauses to align with `Script Splitter` chunks |
| `POST /api/workspace/scan` | Scan a local workspace folder for rule files (`DESIGN.md`, `RULES.md`, `CLAUDE.md`, `skills/`) |
| `POST /api/workspace/save-file` | Persist generated project/media files to the active workspace directory |

---

## Project Structure

```text
├── server.ts                  # Express backend: API proxy, TTS cascade, CDP + FFmpeg renderer, state I/O
├── src/
│   ├── App.tsx                # Root studio state, hydration, generation, TTS, and render orchestration
│   ├── i18n.ts                # EN / RU UI translation dictionary and context provider
│   ├── components/            # InfiniteCanvas, CanvasCard, ChatPanel, NodeLibraryDrawer, modals
│   ├── hooks/                 # Multi-track audio sync and selected-node scroll guard
│   ├── data/presets.ts        # Default settings, TTS presets, and cost calculation helpers
│   ├── types/studio.ts        # TypeScript interfaces for nodes, connections, sessions, and state
│   └── utils/                 # Pin compatibility, transitive inheritance, duration parsing, waveform
├── docs/screenshots/          # Documentation assets
├── start_crods_ai_live.vbs    # Silent Windows launcher (delegates first-time setup to start.bat)
├── start.bat                  # Windows launcher with dependency install, build check, and console logs
├── .env.example               # Environment variable template (no secrets)
├── CHANGELOG.md               # Release notes
├── CONTRIBUTING.md            # Contribution guidelines
├── SECURITY.md                # Security policy and credential model
├── CODE_OF_CONDUCT.md         # Contributor Covenant Code of Conduct
└── LICENSE                    # MIT License
```

---

## Privacy & Local Storage

CRODS STUDIO runs entirely on your local machine. There is no telemetry, analytics, or external CRODS backend:

- All canvas graphs, chat histories, generated audio (`data/audio/`), uploaded media (`data/media/`), rendered videos (`data/renders/`), and `data/studio_state.json` stay strictly inside the local `data/` directory.
- `data/`, `.env`, `.env.*`, rendered media (`*.mp4`, `*.mov`, `*.mp3`, `*.wav`), logs (`*.log`), `node_modules/`, and `dist/` are excluded in `.gitignore`.
- Prompts and media references are sent directly from your local server only to the API providers you explicitly configure.
- See [SECURITY.md](SECURITY.md) for credential handling details and vulnerability reporting.

---

## License

Released under the [MIT License](LICENSE).
