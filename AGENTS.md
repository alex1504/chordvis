# AGENTS.md — Chordvis MIDI Studio

Guidance for coding agents and contributors working in this repository.

## 1. Project Overview

**Chordvis MIDI Studio** is a 100% client-side React + TypeScript + Canvas web application for MIDI piano visualization, interactive USB MIDI live performance, guided practice / sight-reading drills, and up to 4K 60fps MP4 video export (via WebCodecs + `mp4-muxer`).

- **No backend required**: All MIDI parsing, Web Audio synthesis, Web MIDI input, IndexedDB storage, and MP4 rendering run directly in the browser.
- **Stack**: React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`, `motion`, `mp4-muxer`.

---

## 2. Commands & Runtime

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server on `0.0.0.0:3000` |
| `npm run build` | Production build (`vite build` → `dist/`) |
| `npm run lint` | TypeScript typecheck (`tsc --noEmit`) |
| `npm run preview` | Preview production build |

### Runtime Notes
- Dev server runs on port `3000`.
- `vite.config.ts` respects `DISABLE_HMR=true` (disables HMR and file watching when set). Do not remove those guards.
- Avoid `window.alert`, `window.confirm`, and `window.open` (the app may run inside sandboxed iframes).

---

## 3. Repository Structure

```text
/
├── index.html                  # App entry HTML & Google Fonts (Plus Jakarta Sans, Outfit, JetBrains Mono)
├── metadata.json               # App name & description metadata
├── vite.config.ts              # Vite + React + Tailwind v4 config (`@` alias -> repo root)
├── tsconfig.json               # TypeScript config (ES2022, react-jsx, noEmit)
├── public/                     # Static assets (favicon.svg, og-image.jpg, robots.txt, sitemap.xml, site.webmanifest)
└── src/
    ├── main.tsx                # React root mount wrapped in <I18nProvider>
    ├── index.css               # Tailwind v4 entry (`@import "tailwindcss";`) & theme tokens
    ├── App.tsx                 # Top-level hash router, project/preset state, dynamic SEO sync, CreateProjectModal orchestration
    ├── types/
    │   └── visualizer.ts       # Core domain types: ParsedMidi, VisualizerConfig, PresetFamily, SavedProject, TeachingWidgetsConfig, Drill types
    ├── components/
    │   ├── TopNavHeader.tsx          # Shared sticky top navigation bar + language toggle
    │   ├── LanguageToggle.tsx        # CN / EN session switcher
    │   ├── GalleryView.tsx           # Home landing page, hero preview, recent projects, quick actions
    │   ├── PresetGalleryView.tsx     # Full 21-family / 65-variant visual style gallery with category & search filters
    │   ├── StudioEditorView.tsx      # Main MIDI studio: timeline, playback, parameter controls, presets, teaching widget inspector
    │   ├── VisualizerCanvas.tsx      # Real-time 2D Canvas renderer wrapper + ResizeObserver management
    │   ├── StageScoreOverlays.tsx    # Interactive draggable/resizable overlays for Chord, Staff, and Jianpu widgets
    │   ├── TeachingScoreStage.tsx    # Pure Teaching Mode stage (chord card, grand staff, Jianpu bars, resizable piano keyboard)
    │   ├── TeachingWidgetHandles.tsx # Drag & resize handle overlays for Teaching Mode canvas widgets
    │   ├── LivePlayView.tsx          # Real-time USB Web MIDI performance & recording studio
    │   ├── PracticeLearnView.tsx     # Song follow-along practice + interval/chord/sight-reading drill hub
    │   ├── DrillPracticeStage.tsx    # Dedicated interactive sight-reading & ear/key drill canvas
    │   ├── CreateProjectModal.tsx    # New project modal (MIDI file upload or built-in demo tracks)
    │   └── ExportModal.tsx           # Video export configuration (720p–4K, 30/60fps, audio mix) & progress modal
    └── lib/
        ├── visualizerEngine.ts       # Core 2D Canvas rendering engine (21 layout modes, particles, piano keyboard, key labels)
        ├── stageWidgetsCanvas.ts     # Shared Canvas drawing for Chord, Staff, and Jianpu widgets (used both live & during MP4 export)
        ├── scoreNotation.ts          # Music theory engine: chord recognition, key signatures, staff spelling, Jianpu (numbered notation) conversion
        ├── presets.ts                # 21 PresetFamilies & 65 VisualizerPresets sorted by releaseOrder & category
        ├── presetI18n.ts             # Bilingual CN/EN display names & descriptions for preset families and variants
        ├── i18n.tsx                  # Bilingual context (`useI18n`, `L(cn, en)`, `tl(...)`), /en & /zh path + ?lang= detection, sessionStorage persistence, Geo-IP auto-init
        ├── seoData.ts                # Shared bilingual SEO copy, FAQs, and path-route helpers (used by both vite.config.ts static HTML generator and runtime)
        ├── seo.ts                    # Dynamic per-route bilingual SEO metadata, OpenGraph/Twitter cards, canonical/hreflang, and JSON-LD sync
        ├── midiParser.ts             # Standard MIDI File (.mid) binary parser (notes, tempo, time signature, sustain pedal, L/R hand split)
        ├── midiWriter.ts             # MIDI file encoder (used to save Live Play recordings as .mid projects)
        ├── midiInput.ts              # Web MIDI API device discovery & live note/sustain listener
        ├── audioEngine.ts            # Web Audio API polyphonic piano synthesizer & offline audio renderer for export
        ├── hardwareAudioRecorder.ts  # Optional external audio line-in capture alongside MIDI recording
        ├── mp4Exporter.ts            # Frame-by-frame Canvas + WebCodecs VideoEncoder/AudioEncoder + mp4-muxer exporter
        ├── drillEngine.ts            # Sight-reading & music theory drill generator + weak-spot weighting
        ├── demoMidis.ts              # Built-in programmatic demo MIDI tracks
        └── storage.ts                # IndexedDB (`lumiere-midi-studio-db` v3) + localStorage fallback for projects, custom presets, drill stats
```

---

## 4. Key Architectural Invariants

### Routing (`src/App.tsx` & `src/lib/seoData.ts`)
Pure-static bilingual path routing (with physical pre-generated `dist/en/**/index.html` & `dist/zh/**/index.html` files at build time and backward compatibility for legacy `#/...` hashes):
- `/` (root auto-detect), `/en/`, `/zh/` → `gallery`
- `/en/#my-projects`, `/zh/#my-projects` → `gallery` (auto-scrolls to projects section)
- `/en/presets/`, `/zh/presets/` → `preset-gallery`
- `/en/live/`, `/zh/live/` → `live-play`
- `/en/practice/`, `/zh/practice/` → `practice`
- `/en/#studio/:projectId`, `/zh/#studio/:projectId` → `editor` (local IndexedDB studio, `noindex`)

### Bilingual i18n (`src/lib/i18n.tsx` & `src/lib/presetI18n.ts`)
- Every user-visible string across navigation, modals, tooltips, validation errors, empty states, canvas labels, and preset cards must support both `cn` and `en`.
- In React components, use `const { locale, L } = useI18n();` and `L('中文文案', 'English copy')`.
- In non-React modules (e.g. canvas renderers, parsers, exporters), use `tl('中文', 'English')` / `getCurrentLocale()`.
- On first load in a fresh session (no `chordvis_session_lang_v1` in `sessionStorage`), Geo-IP lookup sets `cn` for China regions (`CN`, `HK`, `MO`, `TW`) and `en` for all other regions or on network failure.
- Once the user manually toggles language (`chordvis_session_lang_manual_v1 = '1'`), that session choice must take precedence and must not be overwritten by async Geo-IP responses.

### Rendering & Export Parity
- `visualizerEngine.ts` and `stageWidgetsCanvas.ts` are the single source of truth for both real-time stage rendering and offline MP4 export (`mp4Exporter.ts`).
- When modifying keyboard rendering, key labels (`showKeyLabels`, `keyLabelMode`, `keyLabelScale`, `keyboardHeightRatio`), or Teaching Mode widgets (`teachingWidgets`), ensure changes flow cleanly through `VisualizerConfig` so exported MP4 videos match the Studio preview.
- Keep Jianpu accidentals (`♯`/`♭`) and octave dots cleanly spaced so dense passages never overlap digits.

### Canvas & `ResizeObserver` Discipline
- Never mutate `<canvas>` `width`/`height` attributes or call React `setState` synchronously inside a `ResizeObserver` callback—always coalesce and defer into `requestAnimationFrame` and cancel the pending rAF on cleanup. This prevents `ResizeObserver loop completed with undelivered notifications` runtime errors inside flex/grid layouts.

### Persistence (`src/lib/storage.ts`)
- IndexedDB database: `lumiere-midi-studio-db` (version `3`) with object stores:
  - `projects` (`SavedProject`)
  - `custom_presets` (`VisualizerPreset`)
  - `drill_stats` (`DrillWeakStat`)
- Always preserve backward compatibility with existing stored `SavedProject` and `VisualizerConfig` records by treating newly added `VisualizerConfig` fields as optional with safe defaults.

---

## 5. Coding & UI Conventions

- **TypeScript**: Keep all code strictly typed; avoid `any` where practical; place imports at the top of files.
- **Styling**: Use Tailwind CSS utility classes directly. Avoid inline CSS files or unnecessary inline `style` blocks (except dynamic pixel geometry/positioning such as canvas overlays, progress bars, or color swatches).
- **Dark Studio Aesthetic**: Maintain the established dark palette (`#08090D` canvas base, high-contrast typography, warm gold `#F2B705` primary accent).
- **No Unrequested AI Features**: Do not introduce chatbots or external LLM calls unless explicitly requested.

---

## 6. Verification Before Finishing

After any code changes, always verify both compilation and TypeScript typechecking pass cleanly:

```bash
npm run lint
npm run build
```
