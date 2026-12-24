# Changelog

All notable changes to **CRODS STUDIO** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.4] - 2026-12-24

60 FPS direct-DOM canvas pan/zoom architecture, local **`Whisper`** speech-to-text (`whisper.cpp` / `faster-whisper` / `whisper CLI`) with RouterAI cloud fallback in **`Script Splitter`**, video input support on `Script Splitter`, and 1-click Whisper installer inside **`? Quick Start`**.

### Added

- **Local `Whisper` STT + Cloud Fallback (`POST /api/transcribe`):** Extracts audio via FFmpeg and prefers local **`whisper.cpp`** (`bin/whisper/whisper-cli.exe` / `main.exe` + `ggml-base.bin` / `ggml-small.bin`) or system **`faster-whisper`** / **`whisper` CLI** (0 ₽, offline), falling back to RouterAI **`openai/whisper-1`** (`response_format: "verbose_json"`) if no local engine is installed.
- **Video / `.mp4` Input & Auto-Transcribe on `Script Splitter`:** Connect either `Audio` (orange pin) or `Video / MP4` (white `exec` pin) to **`Script Splitter`**. Clicking **`Split Script`** with empty text or clicking **`🎙️ Transcribe Speech`** automatically transcribes, fills the script, and slices clips by real phrase timestamps.
- **`Whisper (Local STT)` Row & 1-Click Installer (`POST /api/install-whisper`):** Added a 4th row inside **`? Quick Start`** (`System Check`) showing the detected local engine or a neutral fallback notice with a **`⚡ Install Local Whisper (1-Click)`** button that downloads `whisper.cpp` + multilingual `ggml-base.bin` (~142 MB) into `bin/whisper/`.

### Changed & Fixed

- **60 FPS Zero-Re-Render Canvas Pan & Zoom:** Panning (`pointermove`) and wheel zooming (`onWheel`) now update `worldLayerRef.current.style.transform = translate3d(...) scale(...)` and grid background directly without calling React `setState` per frame. React state commits once on pointer release or after a `150ms` wheel debounce.
- **GPU Containment:** Added `contain: layout style paint; will-change: transform;` to the canvas world container and every node card while keeping `preload="metadata"` on all `<video>`/`<audio>` tags and zero `backdrop-blur` / wire SVG `drop-shadow` filters on moving elements.

## [1.2.3] - 2026-12-24

Unified **`Generator`** node with embedded prompt & batch scene pipeline, radical 60 FPS audio/canvas optimizations, active canvas DOM isolation, exact `FFmpeg silencedetect` pause-midpoint audio slicing, flicker-free glass side panels, and guaranteed CSS `@keyframes modalEnter` animations.

### Added

- **Unified `Generator` Node (Merged `Prompt (Director)`):** Removed the standalone `Prompt (Director)` node from the library and merged all orchestration features into **`Generator`**:
  - Output mode selector (`Video`, `Image`, `Prompt / Script (.txt)`, `Rule (.md)`), embedded prompt textarea inside the card, **`Select`** (to write in the left chat), and **`⚡ Generate`**.
  - **Right yellow `data` output pin:** Connecting one or more **`Empty Scene`** nodes automatically expands the bottom batch pipeline panel (**`Sequential (Style 1→2→3)`** vs **`Parallel (3 streams)`** + **`Auto-Render Sequence when done`**) and switches the button label to **`⚡ Generate All`**.
  - Legacy `prompt` nodes saved in older `studio_state.json` files auto-migrate seamlessly into `generator` nodes on load with their prompt and pipeline settings preserved.
- **Guaranteed Smooth `@keyframes modalEnter` Animations:** Added an explicit CSS enter keyframe animation (`180ms cubic-bezier(0.16, 1, 0.3, 1)`, `scale(0.95) translateY(4px) → scale(1) translateY(0)`) applied to all modals (`? Quick Start`, `Settings`, `Preview`, delete confirmations) and the RMB context menu. Automatically disabled under `.perf-mode` and `prefers-reduced-motion`.

### Changed & Fixed

- **60 FPS Long Audio Optimization:** Replaced 64 DOM `<div>` waveform bars with **48 bars** rendered once into a static offscreen `<canvas>` data URL cached in module-level memory outside React state (`renderWaveformDataUrl`), clipped via CSS `clip-path` during playback scrubbing so pan/zoom never redraws waveforms.
- **Zero Blur on Movable Canvas Cards:** Removed `backdrop-blur` from node card headers (`crods-glass-header` now uses solid `#101014`) and card overlays so dragging nodes never triggers Chromium blur recomputation.
- **Strict Active Canvas Isolation:** Mounted `<InfiniteCanvas key={activeCanvasId} />` so switching or creating multi-canvas tabs completely unmounts all `<video>`, `<audio>`, and nodes from inactive canvases.
- **Exact `FFmpeg silencedetect` Audio Slicing (`Script Splitter`):** Switched `/api/split-audio` to `detectSilenceMidpoints` running `ffmpeg -af silencedetect=noise=-35dB:d=0.35 -f null -`, ignoring short `~0.1s` breaths inside phrases and cutting strictly at the midpoint `(silence_start + silence_end) / 2` of real inter-phrase pauses `>= 0.35s`.
- **Flicker-Free Glass Side Panels:** Increased left chat sidebar and right `Library` drawer opacity to **`bg-[#0f0f12]/92`** with `backdrop-blur-md` and GPU layer isolation (`isolation: isolate; transform: translateZ(0)`) to prevent canvas bleed-through.

## [1.2.2] - 2026-12-24

Starting `Prompt (Director)` node with sequential/parallel orchestration, autonomous audio slicing in `Script Splitter`, `Prompt / Script (.txt)` generator mode, inline file preview/editing, automatic music ducking in `Sequence`, Glassmorphism UI with Maximum Performance mode, and fail-safe canvas panning.

### Added

- **New `Prompt (Director)` Starting Node:** Moved multi-scene chain generation out of `Sequence` into a dedicated starting `Prompt` node supporting **Sequential** (`1→2→3` with scene-to-scene context) and **Parallel** (concurrency `3`) modes, optional **Auto-Render Sequence**, and a live progress/elapsed/cost log message inside the left chat.
- **Autonomous Audio-Only Slicing (`Script Splitter`):** `Split Script` now slices connected audio at natural pauses even without text, generating `Scene 1..N` chunks with exact timecodes, full-text multi-line preview, and inline mini audio players (`▶`/`■`). Auto-fills `rawText` when connecting an audio card that has a transcript.
- **`Prompt / Script (.txt)` Mode in `Generator`:** Added plain-text `.txt` output mode with a toggleable **CRODS STUDIO Node Architecture** rule so generated prompts and scripts are immediately structured for `Script Splitter`, `Style Variables`, `Subtitles`, and `Sequence` nodes.
- **Expandable Inline `.txt` / `.md` Preview & Editor:** File cards on the canvas can now be expanded and edited directly with automatic in-place disk persistence via `POST /api/workspace/save-file`.
- **RMB Context Menu & Multi-Select Auto-Grouping:** Short right-click (`< 5px`) opens a translucent animated context menu (`Group Selected (N)`, `Delete Selected (N)`, `Delete Node`, `Add Text`, `Create Group`), while dragging (`>= 5px`) continues panning seamlessly. Added `Shift+Click` multi-selection.
- **Smooth Edge Auto-Pan While Wiring:** Dragging a wire within `50px` of any viewport edge smoothly pans the canvas automatically.
- **Auto-Ducking Inside `Sequence`:** Background global audio tracks are now automatically sidechain-ducked against combined scene speech audio (`[0:a]`) during `Sequence` renders when no explicit `Audio Ducking` node is wired.
- **Glassmorphism UI & Smooth Modal/Menu Animations:** Applied translucent frosted-glass styling (`backdrop-blur-md`) to the chat sidebar, `Library` drawer, top tab bar, bottom zoom HUD, node headers, toasts, and floating popovers. Added smooth `fade + scale (0.96 -> 1.0, 180ms cubic-bezier(0.16, 1, 0.3, 1))` enter/exit animations across all modals (including **`? Quick Start`**) and the RMB context menu.
- **Visual Effects & Glass Toggle (Max Performance Mode):** Added a persisted **Visual Effects & Glass (Glass & Animations)** switch in **Settings** (saved in `localStorage` and `data/studio_state.json`). When turned off, `body.perf-mode` disables all `backdrop-filter` blurs, shadows, animations, and the rotating generation glow contour, replacing translucent panels with solid `#121215` surfaces for low-end PCs.

### Changed & Fixed

- **Rock-Solid RMB / MMB Panning Fix:** Added immediate `if (e.buttons === 0)` release checks on canvas `onMouseMove`/`onPointerMove` and global `mouseup`, `pointerup`, `pointercancel`, and `blur` listeners across panning, wire dragging, group dragging, and marquee selection so controls never stick after fast flicks or context menu transitions.
- **Simplified `Sequence` Node:** Streamlined `Sequence` to pure timeline rendering and assembly (chain generation now lives in `Prompt`).
- **Cleaner Cards, File Renaming & Wires:** Kept direct on-disk file renaming (`POST /api/rename-file`) integrated with live scene reference updates; upgraded `.rendering-glow-border` to a rotating animated perimeter glow; minimized audio cards to a sleek `328×152` waveform player; removed `Folder not connected` notices from image/file cards; left user-drawn wires clean without auto-labels (keeping Quick Start example labels); locked the `9:16 ⌄` header format selector position against hover shifts; moved the `1 audio` badge into the video card footer; removed `Text Note` and `Group Frame` from `Library` (moved to RMB context menu) and pinned `Prompt (Director)` first.

## [1.2.1] - 2026-12-23

One-click FFmpeg auto-installation, visual wire distinction, compact preset tutorials, resilient asset recovery, 60 FPS waveforms, and direct file/format controls.

### Added

- **1-Click `FFmpeg` & `FFprobe` Auto-Install:** Added `POST /api/install-ffmpeg` and an integrated install button in **Quick Start (`?`)** that downloads and extracts `ffmpeg-release-essentials.zip` directly into `<APP_ROOT>/bin/`, prioritizing bundled binaries ahead of system `PATH`.
- **Two Compact 100%-Wired Tutorial Examples:** Replaced the single Quick Start example with **`⚡ Example 1: Quick Shorts (5 Nodes)`** and **`✂️ Example 2: Trim & Audio (4 Nodes)`**, spawning fully wired, zero-dangling graphs framed neatly on free canvas space.
- **Inline Aspect Ratio Switcher:** Added a quick header pill (`9:16` / `16:9` / `1:1`) on `Empty Scene`, AI `video` cards, and `Generator` (`video` mode) that updates the card layout immediately and keeps the active chat format selector in sync.
- **Real On-Disk File Renaming (`POST /api/rename-file`):** Double-clicking or clicking the pencil icon on `audio`, `file`, and disk-backed `video` cards now renames the underlying file on disk (preserving extension, guarding conflicts, handling Windows case-only renames) and updates all connected scene references and wire labels live.

### Changed & Fixed

- **Visual Wire Distinction:** Rendered `Sequence` assembly wires (`Scene / Generator -> Sequence` and `Sequence -> output`) in solid bright white (`#F8FAFC`), while upstream inheritance `exec` wires (`Scene -> Filter -> Scene`, `Scene 1 -> Scene 2`) render in dashed cyan (`#38BDF8`) unless manually recolored.
- **Auto-Recovery & Live Image Swap:** Added basename/stem media fallback across studio and workspace folders (`/api/media`, `/api/images/*`, linked image resolution), normalized loopback URLs to relative `/api/...` inside scene iframes, added `<img onError>` fallback to `/api/media?path=...`, and swapped `<img src>` tags live inside generated scenes when rewiring purple `image` pins.
- **60 FPS Waveform Rendering:** Standardized audio waveforms to 64 cached bars (`WAVEFORM_BAR_COUNT = 64`) with legacy array resampling and memoized `WaveformBars` / `AudioCardPlayer` components.
- **Fixed Pin Sticking During Panning:** Restricted `exec` and typed pin pointer handlers strictly to primary button (`e.button === 0`) and ensured `draftWire` clears cleanly on pan start, `mouseup`, `pointercancel`, and window `blur`.

## [1.1.6] - 2026-12-23

Canvas ergonomics, multi-canvas workflows, pinned `Library` items, redo history, and strict end-to-end node parameter enforcement.

### Added

- **Multi-Canvas Tabs:** Independent canvas tabs in the top bar with creation (`+`), inline rename (double-click or pencil icon), confirmed deletion when more than one tab exists, and isolated per-canvas persistence (`camera`, nodes, wires, stickers, and group frames) in `data/studio_state.json`.
- **Keyboard Shortcuts (Undo / Redo / Clipboard / Selection):** Added `Ctrl+Z` (Undo, up to 30 steps per canvas), `Ctrl+Shift+Z` / `Ctrl+Y` (Redo), `Ctrl+C` / `Ctrl+V` (copy/paste selected nodes, stickers, and internal wires offset by `+40px`), `Ctrl+A` (select all on active canvas), and `Enter` to confirm deletion in confirmation modals (ignored while typing inside inputs).
- **`Text Note` & `Group Frame` in `Library` with Ghost Drag & Drop:** Moved annotation and frame creation out of the bottom floating canvas HUD into the **`Library`** drawer under a new **`Layout & Notes`** category and pinned both cards at the very top of **`All`** (default sort) for immediate access.

### Changed & Fixed

- **Concise `Library` Branding:** Renamed the right-side drawer header and toggle tooltip from `Node Library` / `Библиотека нод` to `Library` / `Библиотека`.
- **Explicit `Group` Membership:** Dragging a `Group Frame` now moves only nodes and stickers explicitly owned by that group (`groupId`), preventing unrelated cards from being swept up accidentally.
- **Guaranteed Node Context & Render Propagation:** Audited and fixed parameter propagation across direct and inherited (`Inheritance Filter`) connections:
  - **`Subtitles Style`:** Fixed `mode` and `fontSize` payload field mapping in `server.ts`, added fallback defaults in `getInheritedAssets`, injected mandatory system-level caption instructions even when subtitles are omitted from the user prompt, and forwarded linked voiceover transcripts automatically when subtitles are active.
  - **`Style Variables`:** Enforced exact HEX palette, font family, and animation tempo directly inside the system instruction for both direct and inherited scenes.
  - **`Image Prep`:** Fixed `frameRadius` mapping in `server.ts` alongside `bwContrast`, `filmGrain`, and `vignette`, and added default config fallback when wired through `image-prep`.
  - **`Video Trim / Speed`:** Forwarded per-scene `videoTrim` settings during `Sequence` renders in addition to single-scene MP4 exports.
  - **`Audio Ducking` & `Script Splitter`:** Enabled direct routing of sliced `Script Splitter` audio chunks into `Audio Ducking` inputs alongside existing segment text and duration propagation.
- **UI Polish:** Kept `Sequence` action buttons cleanly contained within card borders and hid native browser spin-buttons on numeric inputs.

## [1.1.5] - 2026-12-23

Feature release adding sequential chain generation, full pre-production node tooling, pause-aligned audio slicing, system diagnostics, and 60 FPS canvas optimizations.

### Added

- **Sequential Batch Generation (`⚡ Generate Chain`):** Added `⚡ Generate Chain` and `Stop` controls on the `Sequence` node to generate all empty wired video scenes (`Then 0`, `Then 1`, …) sequentially with per-scene context inheritance, live progress (`current / total`), and safe abort handling.
- **Auto-Spawn Rendered `.mp4` Node:** Completed `Sequence` renders now automatically spawn a ready `media-video` card beside the `Sequence` node (`x + 420, y`) connected via a white `exec` wire.
- **New Production & Prep Nodes:** Added **`Premiere XML Cut`** (local rough-cut XML generation from silence detection), **`Subtitles Style`**, **`Image Prep`**, and **`Video Trim / Speed`** nodes, alongside full input parity for **`Generator`** nodes.
- **Pause-Aligned Audio Slicing in `Script Splitter`:** Added an orange `Audio Track` input pin (`audio-in`), Markdown stripping before splitting, and local FFmpeg `silencedetect` slicing (`POST /api/split-audio`) into `data/audio/splits/` exposing per-chunk yellow text and orange audio output pins.
- **`Favorites ★` Tab & Compact Filters:** Added star toggles persisted in studio state, a `Favorites ★` filter tab, pill-style category chips, and a compact dark sort dropdown (`Default`, `A–Z`, `Favorites first`) beside the search input in `Node Library`.
- **Quick Start & System Diagnostics (`?`):** Added a top-bar `?` button opening a modal powered by `GET /api/system-check` (`FFmpeg`, `FFprobe`, `Chrome / Edge`), copyable `winget install Gyan.FFmpeg` guidance, RouterAI setup link, pin legend, and a **Load Example Pipeline** generator that builds a 3-column production graph on free canvas space inside a group frame with 4 bilingual (`EN` / `RU`) sticky notes and smoothly pans/zooms to fit.

### Changed & Fixed

- **Guaranteed `Style Variables` Propagation:** Fixed upstream inheritance so `Style Variables` and `Subtitles Style` propagate consistently both directly and through `Inheritance Filter` nodes.
- **60 FPS Performance & Crisp Zoom:** Added `animation-play-state: paused` for inactive unhovered scene iframes, increased `studio_state.json` auto-save debounce to `1000ms`, and removed `will-change: transform` / `translate3d` rasterization on the canvas world layer to keep text, borders, and icons sharp at `100%–300%` zoom.
- **`Audio Ducking` Row Layout:** Shortened slot labels to `Voice` / `Music` (`Голос` / `Музыка`) with `shrink-0 whitespace-nowrap` and truncated connected track titles (`flex-1 min-w-0 truncate`) to prevent border and pin overlaps.

## [1.1.0] - 2026-12-22

### Added

- **Universal `Generator` Node:** Added the `Generator` node supporting `Video`, `Image`, and `File .md` output modes, spawning generated results cleanly to the right of the node (`x + 420, y`).
- **Two-Column `Node Library` Grid:** Upgraded the Node Library drawer layout to a compact two-column grid with full unclipped scaled previews and hover tooltips.

### Changed

- **Custom Dark Dropdowns:** Replaced native browser `<select>` elements inside Blueprint nodes with custom dark studio-styled dropdown menus.
- **On-Hover / Drag Pin Visibility:** Hidden unconnected node pins at rest so they reveal smoothly on hover or while dragging a wire.
- **Automatic Duration Inheritance from `Script Splitter`:** Propagated chunk target durations directly from `Script Splitter` into connected downstream scene nodes.

## [1.0.0] - 2026-12-22

First public GitHub release of CRODS STUDIO as a lightweight local web studio.

### Added

- **Infinite Blueprint Canvas:** Vector node canvas with `LMB` marquee selection (mutually exclusive for nodes or wires), `RMB` / `MMB` / `Space + LMB` panning, smooth wheel zooming, smart inner-scroll locking for selected nodes, color-coded group frames, resizable text stickers, and drag-and-drop file import.
- **Typed Directional Pins (4 Channels):** Enforced Blueprint connections for `exec` (white), `audio` (orange), `image` (purple), and `data` (yellow) ports with bulk wire selection and break confirmation.
- **Transitive Inheritance & `Inheritance Filter`:** Recursive upstream asset resolution along white `exec` wires (`v1 -> v2 -> v3`) with ID deduplication, plus a dedicated `Inheritance Filter` controller node for toggling categories or individual inherited assets.
- **Collapsible Node Library & Empty Scene Nodes:** Slide-out Node Library drawer supporting instant creation of empty scene placeholders (`9:16`, `16:9`, `1:1`) and `Inheritance Filter` nodes.
- **Multi-Provider API Support:** Up to **5** simultaneous OpenAI-compatible API providers with searchable paginated model catalogs (50 items per page, enabled models pinned first), real-time token/unit cost accounting (`RUB` / `USD`), and automatic OpenAI Responses API (`/v1/responses`) fallback where required.
- **Pre-Render Audio Mixer & MP4 Rendering:** Frame-by-frame headless Chrome/Edge capture via CDP encoded with FFmpeg, per-track timing (`startSec`) and gain controls, deterministic Web Audio SFX capture via `OfflineAudioContext`, live SSE progress reporting, and instant render cancellation.
- **TTS Voiceover Integration:** Speech synthesis via `/api/tts` with ProxyAPI / ElevenLabs / OpenAI-compatible endpoint support, waveform previews, and direct wiring to scene nodes.
- **Multi-Chat Sessions & Workspace Rules:** Shared canvas with independent chat histories, per-chat cost totals, and local folder scanning for Markdown rule files (`DESIGN.md`, `RULES.md`, `CLAUDE.md`, `skills/`).
- **EN / RU Localization:** Runtime interface language switcher in Settings (`English` default, `Russian`) persisted in `data/studio_state.json`.
- **Clean First-Run Experience:** Empty initial canvas and single blank chat when no `data/studio_state.json` exists, plus a first-run welcome modal when no API key is configured.
- **One-Click Windows Launchers:** `start_crods_ai_live.vbs` (silent launch) and `start.bat` (auto-install, auto-build, and console diagnostics).

### Removed

- Removed legacy Electron desktop wrapper (`electron/`), `update_exe.bat`, `electron`/`electron-builder` dependencies, and `dist:win` packaging configuration to keep the repository lean and strictly web-based.
