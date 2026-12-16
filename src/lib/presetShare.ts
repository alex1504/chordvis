import {
  BackgroundStyle,
  ColorMode,
  KeyLabelMode,
  KeyRangeMode,
  NoteStyle,
  PackagingBackgroundMode,
  ParticleShape,
  StageAspectRatio,
  TitleCardPosition,
  VisualizerConfig,
  VisualizerLayoutMode,
} from '../types/visualizer';
import { PRESET_FAMILIES, VISUALIZER_PRESETS, ensureTeachingWidgets } from './presets';
import { normalizeInstrumentId } from './instruments';

export interface SharedPresetRecipe {
  name: string;
  config: VisualizerConfig;
}

const VALID_LAYOUT_MODES = new Set<string>(PRESET_FAMILIES.map((f) => f.layoutMode));
const VALID_COLOR_MODES = new Set<string>([
  'dual-hand',
  'pitch-spectrum',
  'monochrome-glow',
  'velocity-heat',
]);
const VALID_NOTE_STYLES = new Set<string>(['solid-glow', 'hollow-neon', 'capsule', 'led-bar']);
const VALID_PARTICLE_SHAPES = new Set<string>(['glow', 'star', 'shard', 'petal', 'ring']);
const VALID_KEY_RANGES = new Set<string>([
  'full88',
  'keys76',
  'keys61',
  'keys49',
  'keys37',
  'keys25',
  'auto',
  'custom',
]);
const VALID_KEY_LABEL_MODES = new Set<string>(['fixed', 'jianpu']);
const VALID_BG_STYLES = new Set<string>(['smooth-glow', 'horizon-wash', 'pure-solid']);
const VALID_ASPECT_RATIOS = new Set<string>(['16:9', '9:16', '1:1', 'auto']);
const VALID_TITLE_POSITIONS = new Set<string>(['top-left', 'top-center', 'bottom-left']);
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function safeBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function safeHex(val: unknown, fallback: string): string {
  return typeof val === 'string' && HEX_COLOR_RE.test(val.trim()) ? val.trim() : fallback;
}

function sanitizeSharedConfig(raw: Record<string, unknown>): VisualizerConfig {
  const base = structuredClone(VISUALIZER_PRESETS[0].config);
  const layoutMode =
    typeof raw.layoutMode === 'string' && VALID_LAYOUT_MODES.has(raw.layoutMode)
      ? (raw.layoutMode as VisualizerLayoutMode)
      : base.layoutMode;
  const aspectRatio =
    typeof raw.aspectRatio === 'string' && VALID_ASPECT_RATIOS.has(raw.aspectRatio)
      ? (raw.aspectRatio as StageAspectRatio)
      : base.aspectRatio;
  const colorMode =
    typeof raw.colorMode === 'string' && VALID_COLOR_MODES.has(raw.colorMode)
      ? (raw.colorMode as ColorMode)
      : base.colorMode;
  const backgroundStyle =
    typeof raw.backgroundStyle === 'string' && VALID_BG_STYLES.has(raw.backgroundStyle)
      ? (raw.backgroundStyle as BackgroundStyle)
      : base.backgroundStyle;
  const noteStyle =
    typeof raw.noteStyle === 'string' && VALID_NOTE_STYLES.has(raw.noteStyle)
      ? (raw.noteStyle as NoteStyle)
      : base.noteStyle;
  const particleShape =
    typeof raw.particleShape === 'string' && VALID_PARTICLE_SHAPES.has(raw.particleShape)
      ? (raw.particleShape as ParticleShape)
      : base.particleShape;
  const keyRangeMode =
    typeof raw.keyRangeMode === 'string' && VALID_KEY_RANGES.has(raw.keyRangeMode)
      ? (raw.keyRangeMode as KeyRangeMode)
      : base.keyRangeMode;
  const keyLabelMode =
    typeof raw.keyLabelMode === 'string' && VALID_KEY_LABEL_MODES.has(raw.keyLabelMode)
      ? (raw.keyLabelMode as KeyLabelMode)
      : base.keyLabelMode;

  const merged: VisualizerConfig = {
    ...base,
    layoutMode,
    aspectRatio,
    instrumentId: normalizeInstrumentId(
      typeof raw.instrumentId === 'string' ? raw.instrumentId : base.instrumentId
    ),
    colorMode,
    primaryColor: safeHex(raw.primaryColor, base.primaryColor),
    secondaryColor: safeHex(raw.secondaryColor, base.secondaryColor),
    backgroundColor: safeHex(raw.backgroundColor, base.backgroundColor),
    backgroundStyle,
    glowColor: safeHex(raw.glowColor, base.glowColor),
    showKeyboard: safeBool(raw.showKeyboard, base.showKeyboard),
    keyboardHeightRatio: clampNum(raw.keyboardHeightRatio, base.keyboardHeightRatio, 0.08, 0.38),
    keyRangeMode,
    customKeyCount:
      typeof raw.customKeyCount === 'number' && Number.isFinite(raw.customKeyCount)
        ? Math.round(clampNum(raw.customKeyCount, 61, 12, 88))
        : undefined,
    customKeyStartMidi:
      typeof raw.customKeyStartMidi === 'number' && Number.isFinite(raw.customKeyStartMidi)
        ? Math.round(clampNum(raw.customKeyStartMidi, 36, 21, 96))
        : undefined,
    noteFallSpeed: clampNum(raw.noteFallSpeed, base.noteFallSpeed, 120, 900),
    noteCornerRadius: clampNum(raw.noteCornerRadius, base.noteCornerRadius, 0, 20),
    noteGlowIntensity: clampNum(raw.noteGlowIntensity, base.noteGlowIntensity, 0, 3),
    noteStyle,
    showNoteBars: safeBool(raw.showNoteBars, base.showNoteBars ?? true),
    particlesEnabled: safeBool(raw.particlesEnabled, base.particlesEnabled ?? true),
    particleShape,
    particleDensity: clampNum(raw.particleDensity, base.particleDensity, 0, 3),
    particleSize: clampNum(raw.particleSize, base.particleSize, 0.2, 3),
    particleSpeed: clampNum(raw.particleSpeed, base.particleSpeed, 0.2, 3),
    particleGravity: clampNum(raw.particleGravity, base.particleGravity, -2, 2),
    particleTrail: clampNum(raw.particleTrail, base.particleTrail, 0, 1),
    shockwaveEnabled: safeBool(raw.shockwaveEnabled, base.shockwaveEnabled),
    ambientDustEnabled: safeBool(raw.ambientDustEnabled, base.ambientDustEnabled),
    lightBeamEnabled: safeBool(raw.lightBeamEnabled, base.lightBeamEnabled),
    velocitySensitivity: clampNum(raw.velocitySensitivity, base.velocitySensitivity, 0, 2),
    triggerThreshold: clampNum(raw.triggerThreshold, base.triggerThreshold, 0, 1),
    decaySpeed: clampNum(raw.decaySpeed, base.decaySpeed, 0.1, 3),
    midiOriginalKey: Math.round(clampNum(raw.midiOriginalKey, base.midiOriginalKey ?? 0, 0, 11)),
    fingeringDisplayKey: Math.round(
      clampNum(raw.fingeringDisplayKey, base.fingeringDisplayKey ?? 0, 0, 11)
    ),
    fingeringOctaveShift: Math.round(
      clampNum(raw.fingeringOctaveShift, base.fingeringOctaveShift ?? 0, -1, 1)
    ),
    showKeyLabels: safeBool(raw.showKeyLabels, base.showKeyLabels ?? true),
    keyLabelMode,
    keyLabelScale: clampNum(raw.keyLabelScale, base.keyLabelScale ?? 1, 0.6, 2.2),
    handSplitMidi:
      typeof raw.handSplitMidi === 'number' && Number.isFinite(raw.handSplitMidi)
        ? Math.round(clampNum(raw.handSplitMidi, 60, 21, 108))
        : undefined,
  };

  if (raw.teachingWidgets && typeof raw.teachingWidgets === 'object') {
    const tw = ensureTeachingWidgets(raw.teachingWidgets as VisualizerConfig['teachingWidgets']);
    merged.teachingWidgets = {
      chord: {
        ...tw.chord,
        visible: safeBool(tw.chord.visible, false),
        x: clampNum(tw.chord.x, 0.04, 0, 0.9),
        y: clampNum(tw.chord.y, 0.06, 0, 0.9),
        width: clampNum(tw.chord.width, 0.26, 0.14, 0.96),
        height: clampNum(tw.chord.height, 0.19, 0.1, 0.8),
      },
      staff: {
        ...tw.staff,
        visible: safeBool(tw.staff.visible, false),
        x: clampNum(tw.staff.x, 0.34, 0, 0.9),
        y: clampNum(tw.staff.y, 0.06, 0, 0.9),
        width: clampNum(tw.staff.width, 0.5, 0.2, 0.96),
        height: clampNum(tw.staff.height, 0.36, 0.14, 0.8),
      },
      jianpu: {
        ...tw.jianpu,
        visible: safeBool(tw.jianpu.visible, false),
        x: clampNum(tw.jianpu.x, 0.06, 0, 0.9),
        y: clampNum(tw.jianpu.y, 0.45, 0, 0.9),
        width: clampNum(tw.jianpu.width, 0.78, 0.24, 0.96),
        height: clampNum(tw.jianpu.height, 0.28, 0.12, 0.8),
      },
    };
  }

  if (raw.creatorPackaging && typeof raw.creatorPackaging === 'object') {
    const pkg = raw.creatorPackaging as Record<string, unknown>;
    const bgMode: PackagingBackgroundMode =
      pkg.backgroundMode === 'chroma-green' || pkg.backgroundMode === 'chroma-blue'
        ? pkg.backgroundMode
        : 'default';
    let titleCard: NonNullable<VisualizerConfig['creatorPackaging']>['titleCard'] = undefined;
    if (pkg.titleCard && typeof pkg.titleCard === 'object') {
      const tc = pkg.titleCard as Record<string, unknown>;
      const pos: TitleCardPosition =
        typeof tc.position === 'string' && VALID_TITLE_POSITIONS.has(tc.position)
          ? (tc.position as TitleCardPosition)
          : 'top-left';
      titleCard = {
        enabled: safeBool(tc.enabled, false),
        title: typeof tc.title === 'string' ? tc.title.slice(0, 80) : '',
        subtitle: typeof tc.subtitle === 'string' ? tc.subtitle.slice(0, 120) : '',
        position: pos,
        opacity: clampNum(tc.opacity, 0.9, 0.3, 1),
        fadeAfterSec: clampNum(tc.fadeAfterSec, 0, 0, 30),
      };
    }
    merged.creatorPackaging = {
      backgroundMode: bgMode,
      backgroundBlur: clampNum(pkg.backgroundBlur, 0, 0, 24),
      backgroundDim: clampNum(pkg.backgroundDim, 0.35, 0, 0.92),
      titleCard,
      showBrandBadge: safeBool(pkg.showBrandBadge, false),
    };
  }

  return merged;
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64Url: string): string {
  const padded = b64Url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64Url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes a visual style preset into a compact shareable URL (?recipe=...).
 * Strips large inline background images so the link stays short and shareable.
 */
export function encodePresetRecipeToUrl(name: string, config: VisualizerConfig): string {
  const cleanConfig: VisualizerConfig = structuredClone(config);
  if (cleanConfig.creatorPackaging?.backgroundImageDataUrl) {
    cleanConfig.creatorPackaging = {
      ...cleanConfig.creatorPackaging,
      backgroundImageDataUrl: undefined,
      backgroundMode:
        cleanConfig.creatorPackaging.backgroundMode === 'image'
          ? 'default'
          : cleanConfig.creatorPackaging.backgroundMode,
    };
  }
  // Drop track-specific overrides and transient PiP media settings
  delete cleanConfig.hiddenTracks;
  delete cleanConfig.trackHandOverrides;
  delete cleanConfig.handPip;

  const payload = {
    v: 1,
    n: name.trim().slice(0, 60) || 'Shared Preset',
    c: cleanConfig,
  };
  const encoded = utf8ToBase64Url(JSON.stringify(payload));
  const url = new URL(window.location.href);
  url.hash = '';
  url.searchParams.set('recipe', encoded);
  return url.toString();
}

export function parseSharedPresetRecipeFromUrl(search?: string): SharedPresetRecipe | null {
  try {
    const params = new URLSearchParams(search ?? window.location.search);
    const raw = params.get('recipe');
    if (!raw || raw.length > 16000) return null;
    const parsed = JSON.parse(base64UrlToUtf8(raw)) as {
      v?: number;
      n?: unknown;
      c?: Record<string, unknown>;
    };
    if (!parsed || typeof parsed !== 'object' || !parsed.c || typeof parsed.c !== 'object') {
      return null;
    }
    const merged = sanitizeSharedConfig(parsed.c);
    const name =
      typeof parsed.n === 'string' && parsed.n.trim().length > 0
        ? parsed.n.trim().slice(0, 60)
        : 'Shared Recipe';
    return { name, config: merged };
  } catch {
    return null;
  }
}

export function clearRecipeParamFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('recipe')) return;
    url.searchParams.delete('recipe');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // ignore history errors in sandboxed iframes
  }
}
