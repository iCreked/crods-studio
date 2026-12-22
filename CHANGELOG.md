# Changelog

All notable changes to **CRODS STUDIO** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
