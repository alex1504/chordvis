# Chordvis MIDI Studio

English | [简体中文](./README.zh-CN.md)

**A browser-native MIDI piano visualizer, teaching studio, and 4K MP4 exporter.** Drop a `.mid` file—or plug in a USB MIDI keyboard—to drive 21 particle and score engines, display real-time chords, grand staff, and dual-line Jianpu notation, practice with wait-mode and adaptive sight-reading drills, and render frame-accurate MP4 videos up to 4K 60fps.

Everything runs 100% locally in one browser tab. No install, no upload, no server, no watermark.

![Chordvis MIDI Studio](./public/assets/aistudio/image_76e5b75f.png)

---

## Features

**Visualizer & Studio**
- **21 visual engines, 65 curated presets** across four categories (*Teaching*, *Stage*, *Ambient*, *Cosmic*)—including Pure Teaching Mode, Waterfall, Mirror, Radial, Aurora, Fountain, Constellation, Orbit, Scroll, Tunnel, Cascade, Ripple, Prism, Strings, Lightning, Spectrum, Kaleidoscope, Fireworks, Vortex, Ribbon, and Laser Stage.
- **88 / 76 / 61-key or Auto-fit piano keyboard** with adjustable height ratio, four note styles (`solid-glow`, `hollow-neon`, `capsule`, `led-bar`), four color modes (`dual-hand`, `pitch-spectrum`, `monochrome-glow`, `velocity-heat`), and five particle shapes with full physics controls.
- **Zero-banding stage backgrounds**—defaults to `pure-solid` for crisp dark output under H.264 compression, with optional dithered `smooth-glow` and `horizon-wash` ambience.
- **WYSIWYG stage aspect ratios** (`16:9`, `9:16`, `1:1`, `auto`), smooth rightward collapsible inspector panel, A–B clip brackets, undo/redo history, and portable JSON preset import/export.

**Teaching Mode & Score Notation**
- **Draggable, resizable canvas widgets** for:
  - **Chord Card** — live chord symbol, slash bass, Roman numeral degree, and constituent pitches.
  - **Grand / Treble / Bass Staff** — key-signature-aware enharmonic spelling and optional left-hand note labels.
  - **Jianpu (Numbered Musical Notation)** — dual-line melody + bass split (`grand` voice mode separates upper melody and lower bass onto two clean rows, alongside `melody`, `right`, and `all` modes), bar-aligned rhythm underlines, and chord headers.
- **Key & fingering transposition** — independent original MIDI key, fingering display key, octave shift (`-1 / 0 / +1`), and scalable keyboard labels (Fixed Pitch or Movable-Do Jianpu).
- **Preview-to-export parity** — real-time playback and offline MP4 export share the exact same Canvas rendering and widget pipeline.

**Live Performance & Loop Station**
- **Web MIDI API** auto-discovery with velocity sensitivity, sustain pedal (CC64), and real-time semitone transpose.
- **QWERTY piano fallback** (dual-manual FL-Studio layout, `Space` for sustain) plus touch/pointer keyboard input when no hardware controller is attached.
- **Metronome & loop station** — count-in, bar-snapped layered overdubs with undo, and full-session MIDI recording.
- **Optional external audio capture** — record hardware line-in audio alongside MIDI, then open any recorded take straight in the Studio for styling and 4K export.

**Practice & Adaptive Drills**
- **Song follow-along** — *Wait Mode* (pauses until you press the exact upcoming chord/notes), *Flow Mode*, *Watch Mode*, and *Teaching Sheet Mode*, with left/right/both hand isolation, accompaniment dimming, tempo scaling, and A–B section loops.
- **Interval & ear training** — *Ear Play*, *Read & Play*, and *Ear Choice* across ascending, descending, and harmonic intervals (`basic`, `diatonic`, `all` tiers).
- **Grand staff sight-reading** — *Flash* (single notes, dyads, triads), *Phrase Wait*, and *Metronome Sight-Reading* across 2- or 4-bar phrases, selectable clefs (`grand`, `treble`, `bass`), all 12 key signatures, diatonic/chromatic accidentals, optional 3-second gentle key hints, and **local weak-spot adaptive weighting**.

**Audio & 13 Built-In Instruments**
- **13 switchable voices** across Studio, Live Play, Practice, and MP4 export: **HD sampled** *Piano (Grand)*, *Upright Piano*, *Acoustic Nylon Guitar*, *Violin*, and *Flute* (MIT-licensed local samples, lazy-loaded on demand), plus **synthesized** *Digital Stage Piano*, *Rhodes*, *Marimba*, *Bells*, *Strings*, *Pad*, *Pluck*, and *Bass*.
- **Full export parity** — the selected instrument renders identically in real-time playback and offline 4K MP4 export.

**4K 60fps MP4 Export**
- **720p, 1080p, 2K (1440p), and 4K UHD (2160p)** at **30 fps or 60 fps**, in **16:9**, **9:16** (Shorts / Reels / TikTok), or **1:1**, for either the full piece or an **A–B clip range**.
- **Rendered locally via WebCodecs (`VideoEncoder` / `AudioEncoder`) + `mp4-muxer`** — no `ffmpeg.wasm`, no `COOP/COEP` headers, no server round-trips, no watermark.
- **Quality-first H.264 VBR encoding** with 60fps bitrate headroom, baked-in offline multi-instrument synthesis/sampling, or user-attached custom audio (`.mp3` / `.wav` / `.m4a`) with millisecond sync offset, plus silent video export.

**Polish & Privacy**
- **Bilingual (`EN` / `中文`)** across UI, preset catalog, music theory labels, and canvas notation, with static multi-route SEO generation (`dist/en/**` and `dist/zh/**`).
- **Built-in demo tracks** to test every visual engine, teaching widget, and export pipeline immediately.
- **Zero telemetry, zero uploads** — projects, custom presets, audio blobs, and drill analytics stay strictly in your browser's IndexedDB.

---

## Why

Existing MIDI video and piano-learning tools force a tradeoff:

| Tool | Tradeoff |
| --- | --- |
| SeeMusic | Polished particle visuals — paid desktop software, no Jianpu or sight-reading drills. |
| Synthesia | Mature practice mode — paid desktop app, no particle video studio or MP4 export. |
| MIDIano | Free and browser-native — basic visuals, no teaching overlays or local 4K video export. |
| Server converters | Upload required, slow queues, watermarks, no live editing or WYSIWYG notation. |

Chordvis brings cinematic particle rendering, grand staff + dual-line Jianpu teaching overlays, USB MIDI live looping, adaptive sight-reading drills, and local 4K 60fps WebCodecs export into one open-source web app.

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # static bundle + bilingual SEO pages → dist/
```

**Requirements:** Node 18+ and a modern browser supporting [WebCodecs](https://caniuse.com/webcodecs) and [Web MIDI](https://caniuse.com/midi) (Chrome / Edge recommended for USB MIDI + hardware-accelerated 4K export; Safari 16.4+ and Firefox 130+ supported for visualization and playback).

**Optional build environment variables:**
- `VITE_SITE_URL` — canonical domain injected into generated `dist/en/**`, `dist/zh/**`, `sitemap.xml`, and `robots.txt` during `npm run build`.
- `DISABLE_OBFUSCATION=true` — skip the production JS obfuscation pass for faster local/CI production builds.

---

## Keyboard

**Studio Editor**

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `←` / `→` | Seek backward / forward 5s (`Shift` for ±1s) |
| `0` / `Home` | Jump to beginning |
| `[` / `]` | Set A / B clip start & end points |
| `M` | Toggle mute |
| `F` | Collapse / expand right inspector panel |
| `H` | Toggle teaching widget drag/resize handles |
| `Alt + Drag` | Temporarily disable widget snap alignment |
| `Ctrl/⌘ + Z` · `Shift + Z` | Undo / redo parameter changes |
| `?` | Open keyboard shortcuts guide |

**Live Play & Practice (QWERTY Piano)**

| Key | Action |
| --- | --- |
| `Z`–`/` (white) · `S D G H J L ;` (black) | Lower manual (`C3`–`E4`) |
| `Q`–`]` (white) · `2 3 5 6 7 9 0 =` (black) | Upper manual (`C4`–`G5`) |
| `Space` | Hold sustain pedal (Live Play) / Play or replay drill prompt (Practice) |

Drop any `.mid` / `.midi` file onto the create dialog or studio stage to load it immediately.

---

## Architecture

Single-page React 19 + TypeScript + Vite 8 + Tailwind CSS v4 application with zero backend dependencies.

```text
src/
├── App.tsx                   # Bilingual path/hash router, project & preset orchestration
├── types/
│   └── visualizer.ts         # Core MIDI, preset, teaching widget, export & drill types
├── components/
│   ├── GalleryView.tsx       # Landing stage, quick actions, local project library
│   ├── PresetGalleryView.tsx # 21-family / 65-variant live-preview style gallery
│   ├── StudioEditorView.tsx  # Main MIDI studio, collapsible inspector, timeline, undo/redo, A-B clips
│   ├── VisualizerCanvas.tsx  # Real-time 2D Canvas loop + rAF-coalesced ResizeObserver
│   ├── InstrumentSelector.tsx# 13-voice HD sampled & synthesized instrument picker
│   ├── StageScoreOverlays.tsx / TeachingScoreStage.tsx / TeachingWidgetHandles.tsx
│   ├── LivePlayView.tsx      # USB MIDI live stage, loop station, MIDI + audio recorder
│   ├── PracticeLearnView.tsx # Wait/Flow/Watch/Sheet song practice & drill hub
│   ├── DrillPracticeStage.tsx# Zero-particle sight-reading & interval drill canvas
│   ├── StudioLoadingScreen.tsx # Piano-waterfall animated loading screen
│   └── ExportModal.tsx       # 720p–4K, 30/60fps, aspect ratio, audio mix & progress UI
└── lib/
    ├── visualizerEngine.ts   # 21-mode 2D Canvas engine, particles, keyboard & key labels
    ├── stageWidgetsCanvas.ts # Shared Canvas renderer for Chord, Staff & dual-line Jianpu
    ├── scoreNotation.ts      # Chord detection, key signatures, staff spelling & Jianpu engine
    ├── instruments.ts        # 13-instrument registry, lazy HD sample loader & decoded buffer cache
    ├── presets.ts / presetI18n.ts
    ├── midiParser.ts / midiWriter.ts / midiInput.ts
    ├── audioEngine.ts        # 13-voice Web Audio sampler/synth & zero-node offline PCM renderer
    ├── hardwareAudioRecorder.ts
    ├── mp4Exporter.ts        # Deterministic Canvas + WebCodecs + mp4-muxer pipeline
    ├── drillEngine.ts        # Sight-reading & interval generator + weak-spot weighting
    ├── storage.ts            # IndexedDB v4 (projects, lazy audio blobs, presets, drill stats)
    └── i18n.tsx / seo.ts / seoData.ts
```

**Rendering** — Custom HTML5 2D Canvas engine (`visualizerEngine.ts`) paired with a shared score widget renderer (`stageWidgetsCanvas.ts`). Both live playback and offline MP4 export invoke the exact same frame renderer so typography, Jianpu spacing, keyboard geometry, and particles match pixel-for-pixel.

**Music theory & notation** — Pure TypeScript engine (`scoreNotation.ts`) handling chord recognition with slash bass and Roman numeral degrees, key-signature-aware enharmonic spelling for grand staff rendering, and dual-line melody/bass Jianpu layout with rhythm underlines and anti-overlap spacing.

**MIDI & audio** — Zero-dependency binary `.mid` parser (`midiParser.ts`) and encoder (`midiWriter.ts`) with sustain pedal (CC64) and hand splitting, paired with a 13-voice hybrid Web Audio engine (`instruments.ts` + `audioEngine.ts`: 5 lazy-loaded MIT-licensed HD sampled instruments + 8 multi-timbre synthesizers) supporting both low-latency live playback and zero-AudioNode offline PCM rendering for MP4 export.

**Video export** — Frame-by-frame deterministic stepping via WebCodecs (`VideoEncoder` + `AudioEncoder`) muxed directly in memory with [`mp4-muxer`](https://github.com/Vanilagy/mp4-muxer). Queue backpressure, abort cancellation, and automatic H.264 profile/level negotiation keep 4K 60fps exports stable across browsers.

**Persistence & static SEO** — Local data is stored in IndexedDB v4 (`lumiere-midi-studio-db`) with a dedicated lazy-loaded `project_audio` blob store and `localStorage` fallback. At build time, a custom Vite plugin (`vite.config.ts`) emits 8 localized static HTML entry points (`dist/en/**` and `dist/zh/**`) plus a bidirectional `hreflang` `sitemap.xml` with zero SSR required.

---

## Scripts

```bash
npm run dev          # start Vite dev server on port 3000
npm run lint         # TypeScript typecheck (tsc --noEmit)
npm run build        # production bundle + static bilingual SEO pages
npm run preview      # preview production build locally
npm run clean        # remove dist/
```

---

## License

Licensed under the [GNU Affero General Public License v3.0](./LICENSE) (`AGPL-3.0-only`).
