import {
  LiveNoteBar,
  MidiNote,
  NoteStyle,
  ParsedMidi,
  ParticleShape,
  PracticeRenderOverlay,
  VisualizerConfig,
} from '../types/visualizer';
import { getKeyLabelText, getVisualSemitoneShift } from './presets';
import { LiveTeachingCanvasState, drawTeachingWidgetsOnCanvas } from './stageWidgetsCanvas';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  trailX: number;
  trailY: number;
  shape: ParticleShape;
  rotation: number;
  vRot: number;
  flutterPhase: number;
  bounced?: boolean;
  bounceY?: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

interface DustMote {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
}

interface KeyGeometry {
  midi: number;
  isBlack: boolean;
  x: number; // normalized 0..1 relative to canvas width
  w: number; // normalized width
  centerX: number;
}

interface KeyState {
  intensity: number; // 0..1
  color: string;
  beamAlpha: number;
  originalMidi: number;
}

function isBlackKey(midi: number): boolean {
  const n = ((midi % 12) + 12) % 12;
  return n === 1 || n === 3 || n === 6 || n === 8 || n === 10;
}

export function resolveKeyboardMidiRange(
  config: Pick<VisualizerConfig, 'keyRangeMode' | 'customKeyCount' | 'customKeyStartMidi'>,
  visualShift = 0,
  parsedMidi?: ParsedMidi | null
): { minMidi: number; maxMidi: number } {
  let minMidi = 21;
  let maxMidi = 108;
  switch (config.keyRangeMode) {
    case 'keys76':
      minMidi = 28; // E1
      maxMidi = 103; // G7
      break;
    case 'keys61':
      minMidi = 36; // C2
      maxMidi = 96; // C7
      break;
    case 'keys49':
      minMidi = 36; // C2
      maxMidi = 84; // C6
      break;
    case 'keys37':
      minMidi = 48; // C3
      maxMidi = 84; // C6
      break;
    case 'keys25':
      minMidi = 48; // C3
      maxMidi = 72; // C5
      break;
    case 'custom': {
      const count = Math.max(12, Math.min(88, Math.round(config.customKeyCount ?? 61)));
      const maxValidStart = 108 - count + 1;
      minMidi = Math.max(21, Math.min(maxValidStart, Math.round(config.customKeyStartMidi ?? 36)));
      maxMidi = Math.min(108, minMidi + count - 1);
      break;
    }
    case 'auto': {
      if (parsedMidi && parsedMidi.notes.length > 0) {
        minMidi = Math.max(21, parsedMidi.minNote + visualShift - 5);
        maxMidi = Math.min(108, parsedMidi.maxNote + visualShift + 5);
        if (maxMidi - minMidi < 28) {
          const center = Math.round((minMidi + maxMidi) / 2);
          minMidi = Math.max(21, center - 16);
          maxMidi = Math.min(108, center + 16);
        }
        while (minMidi > 21 && isBlackKey(minMidi)) minMidi--;
        while (maxMidi < 108 && isBlackKey(maxMidi)) maxMidi++;
      } else {
        minMidi = 36;
        maxMidi = 96;
      }
      break;
    }
    case 'full88':
    default:
      minMidi = 21;
      maxMidi = 108;
      break;
  }
  return { minMidi, maxMidi };
}

const hexRgbCache = new Map<string, [number, number, number]>();

function hexToRgb(hex: string): [number, number, number] {
  const cached = hexRgbCache.get(hex);
  if (cached) return cached;
  const clean = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex.replace('#', '');
  let rgb: [number, number, number];
  if (clean.length === 3) {
    rgb = [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  } else {
    const num = parseInt(clean.padEnd(6, '0').slice(0, 6), 16);
    rgb = [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }
  if (hexRgbCache.size > 512) hexRgbCache.clear();
  hexRgbCache.set(hex, rgb);
  return rgb;
}

function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = lNorm - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function lerpColor(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `rgb(${r},${g},${b})`;
}

function rgbaFromHex(hex: string, alpha: number): string {
  const clamped = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
  const a = clamped.toFixed(3);
  if (hex.charCodeAt(0) === 114 && hex.startsWith('rgb')) {
    const match = hex.match(/\d+/g);
    if (match && match.length >= 3) {
      return `rgba(${match[0]},${match[1]},${match[2]},${a})`;
    }
  }
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

const BG_EXP_LUT_SIZE = 1024;
const BG_EXP_LUT_MAX = 8.0;
const BG_EXP_LUT_SCALE = (BG_EXP_LUT_SIZE - 1) / BG_EXP_LUT_MAX;
const BG_EXP_LUT = new Float32Array(BG_EXP_LUT_SIZE);
for (let i = 0; i < BG_EXP_LUT_SIZE; i++) {
  BG_EXP_LUT[i] = Math.exp(-(i / BG_EXP_LUT_SCALE));
}

const packagingImageCache = new Map<string, HTMLImageElement>();
const packagingAssetListeners = new Set<() => void>();

export function subscribePackagingAssetLoaded(listener: () => void): () => void {
  packagingAssetListeners.add(listener);
  return () => {
    packagingAssetListeners.delete(listener);
  };
}

function notifyPackagingAssetLoaded(): void {
  packagingAssetListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

function getPackagingBackgroundImage(dataUrl?: string): HTMLImageElement | null {
  if (!dataUrl || typeof Image === 'undefined') return null;
  let img = packagingImageCache.get(dataUrl);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      notifyPackagingAssetLoaded();
    };
    img.src = dataUrl;
    if (packagingImageCache.size > 16) {
      packagingImageCache.clear();
    }
    packagingImageCache.set(dataUrl, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export async function preloadPackagingAssets(config: VisualizerConfig): Promise<void> {
  const pkg = config.creatorPackaging;
  if (!pkg || pkg.backgroundMode !== 'image' || !pkg.backgroundImageDataUrl) return;
  if (typeof Image === 'undefined') return;
  const dataUrl = pkg.backgroundImageDataUrl;
  let img = packagingImageCache.get(dataUrl);
  if (img && img.complete && img.naturalWidth > 0) return;
  await new Promise<void>((resolve) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      packagingImageCache.set(dataUrl, el);
      notifyPackagingAssetLoaded();
      resolve();
    };
    el.onerror = () => resolve();
    el.src = dataUrl;
  });
}

export class VisualizerEngine {
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private dust: DustMote[] = [];
  private keyStates: Map<number, KeyState> = new Map();
  private triggeredNotes: Set<number> = new Set();
  private glowSpriteCache: Map<string, HTMLCanvasElement> = new Map();
  private starSpriteCache: Map<string, HTMLCanvasElement> = new Map();
  private maxDurationCache: WeakMap<ParsedMidi, number> = new WeakMap();
  private bgCacheCanvas: HTMLCanvasElement | null = null;
  private bgCacheKey = '';
  private bgGrainCanvas: HTMLCanvasElement | null = null;
  private bgGrainPattern: CanvasPattern | null = null;
  private bgGrainPatternCtx: CanvasRenderingContext2D | null = null;
  private keyGeoCacheKey = '';
  private keyGeoCache: { keys: KeyGeometry[]; keyMap: Map<number, KeyGeometry> } | null = null;
  private kbBaseCanvas: HTMLCanvasElement | null = null;
  private kbBaseKey = '';
  private vkbBaseCanvas: HTMLCanvasElement | null = null;
  private vkbBaseKey = '';
  private lastTime = -999;
  private lastVisualShift: number | null = null;
  private lastHelixTimeSec = 0;

  constructor() {
    // Deterministic ambient dust motes
    for (let i = 0; i < 65; i++) {
      const seed = (i * 9301 + 49297) % 233280;
      const r1 = seed / 233280;
      const r2 = ((seed * 7 + 13) % 233280) / 233280;
      this.dust.push({
        x: (i * 0.6180339887) % 1,
        y: r1,
        vx: (r2 - 0.5) * 0.014,
        vy: -0.008 - r1 * 0.015,
        size: 1.0 + (i % 3) * 0.75,
        alpha: 0.14 + (i % 5) * 0.06,
        phase: i * 0.9,
      });
    }
  }

  public reset(songTime = 0): void {
    this.particles = [];
    this.shockwaves = [];
    this.keyStates.clear();
    this.triggeredNotes.clear();
    this.lastTime = songTime;
    this.lastHelixTimeSec = songTime;
  }

  /** Returns true while particles, shockwaves, or pressed-key glows are still decaying. */
  public hasActiveAnimations(): boolean {
    return this.particles.length > 0 || this.shockwaves.length > 0 || this.keyStates.size > 0;
  }

  private getGlowSprite(color: string): HTMLCanvasElement {
    let sprite = this.glowSpriteCache.get(color);
    if (sprite) return sprite;

    const size = 64;
    sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext('2d');
    if (sctx) {
      const half = size / 2;
      const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
      // Parse rgb(...) or hex
      let r = 255, g = 220, b = 130;
      if (color.startsWith('#')) {
        [r, g, b] = hexToRgb(color);
      } else if (color.startsWith('rgb')) {
        const match = color.match(/\d+/g);
        if (match && match.length >= 3) {
          r = Number(match[0]);
          g = Number(match[1]);
          b = Number(match[2]);
        }
      }
      grad.addColorStop(0, `rgba(255,255,255,0.95)`);
      grad.addColorStop(0.18, `rgba(${r},${g},${b},0.85)`);
      grad.addColorStop(0.5, `rgba(${r},${g},${b},0.25)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, size, size);
    }

    if (this.glowSpriteCache.size > 160) {
      this.glowSpriteCache.clear();
    }
    this.glowSpriteCache.set(color, sprite);
    return sprite;
  }

  private getStarSprite(color: string): HTMLCanvasElement {
    let sprite = this.starSpriteCache.get(color);
    if (sprite) return sprite;

    const size = 64;
    sprite = document.createElement('canvas');
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext('2d');
    if (sctx) {
      const half = size / 2;
      let r = 255, g = 220, b = 130;
      if (color.startsWith('#')) {
        [r, g, b] = hexToRgb(color);
      } else if (color.startsWith('rgb')) {
        const match = color.match(/\d+/g);
        if (match && match.length >= 3) {
          r = Number(match[0]);
          g = Number(match[1]);
          b = Number(match[2]);
        }
      }

      const halo = sctx.createRadialGradient(half, half, 0, half, half, half * 0.72);
      halo.addColorStop(0, 'rgba(255,255,255,0.95)');
      halo.addColorStop(0.25, `rgba(${r},${g},${b},0.65)`);
      halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = halo;
      sctx.fillRect(0, 0, size, size);

      // Crisp 4-point star flare
      sctx.fillStyle = 'rgba(255,255,255,0.96)';
      sctx.beginPath();
      sctx.moveTo(half, 3);
      sctx.lineTo(half + 4.5, half - 4.5);
      sctx.lineTo(size - 3, half);
      sctx.lineTo(half + 4.5, half + 4.5);
      sctx.lineTo(half, size - 3);
      sctx.lineTo(half - 4.5, half + 4.5);
      sctx.lineTo(3, half);
      sctx.lineTo(half - 4.5, half - 4.5);
      sctx.closePath();
      sctx.fill();
    }

    if (this.starSpriteCache.size > 160) {
      this.starSpriteCache.clear();
    }
    this.starSpriteCache.set(color, sprite);
    return sprite;
  }

  /**
   * Builds a 256x256 tileable achromatic micro-grain texture (values 0..3 LSB, mean ~1.0 LSB).
   * Overlaid with 'lighter' on pre-biased (-1.0 LSB) gradient backdrops so H.264 8-bit 4:2:0
   * deblocking & DCT quantization cannot flatten subtle gradients back into concentric rings.
   */
  private getBgGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (this.bgGrainPattern && this.bgGrainPatternCtx === ctx) {
      return this.bgGrainPattern;
    }
    if (!this.bgGrainCanvas) {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const gctx = canvas.getContext('2d');
      if (!gctx) return null;
      const img = gctx.createImageData(size, size);
      const data = img.data;
      for (let y = 0; y < size; y++) {
        const rowSeed = Math.imul(y + 1597334677, 3812015801);
        const rowBase = y * size * 4;
        for (let x = 0; x < size; x++) {
          let hash = Math.imul(x + 2246822519, 3266489917) ^ rowSeed;
          hash = Math.imul(hash ^ (hash >>> 15), 2246822519);
          hash ^= hash >>> 13;
          const u1 = (hash & 0xffff) * (1 / 65536);
          const u2 = ((hash >>> 16) & 0xffff) * (1 / 65536);
          // Triangular distribution in [0, 3], mean ≈ 1.0 (zero-cast achromatic film grain)
          const t = u1 + u2; // [0, 2)
          const level = t < 0.72 ? 0 : t < 1.38 ? 1 : t < 1.84 ? 2 : 3;
          const idx = rowBase + (x << 2);
          data[idx] = level;
          data[idx + 1] = level;
          data[idx + 2] = level;
          data[idx + 3] = 255;
        }
      }
      gctx.putImageData(img, 0, 0);
      this.bgGrainCanvas = canvas;
    }
    this.bgGrainPattern = ctx.createPattern(this.bgGrainCanvas, 'repeat');
    this.bgGrainPatternCtx = ctx;
    return this.bgGrainPattern;
  }

  /**
   * Renders the stage backdrop:
   * - 'pure-solid' (default): 100% pure uniform backgroundColor, mathematically zero banding in 8-bit H.264 MP4s.
   * - 'smooth-glow' / 'horizon-wash': cached floating-point Gaussian/horizon backdrop with TPDF dithering +
   *   subtle frame-varying achromatic cinema micro-grain to resist H.264 4:2:0 deblocking banding.
   */
  private drawStageBackground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    config: VisualizerConfig,
    particlesEnabled: boolean,
    timeSec: number
  ): void {
    ctx.globalCompositeOperation = 'source-over';
    const pkg = config.creatorPackaging;
    const bgMode = pkg?.backgroundMode ?? 'default';

    if (bgMode === 'chroma-green') {
      ctx.fillStyle = '#00FF00';
      ctx.fillRect(0, 0, width, height);
      return;
    }
    if (bgMode === 'chroma-blue') {
      ctx.fillStyle = '#0000FF';
      ctx.fillRect(0, 0, width, height);
      return;
    }
    if (bgMode === 'image' && pkg?.backgroundImageDataUrl) {
      const img = getPackagingBackgroundImage(pkg.backgroundImageDataUrl);
      if (img) {
        const w = Math.max(1, Math.round(width));
        const h = Math.max(1, Math.round(height));
        const blurPx = Math.max(0, Math.min(24, pkg.backgroundBlur ?? 6));
        const dim = Math.max(0, Math.min(0.92, pkg.backgroundDim ?? 0.55));
        const imgKey = `img|${w}|${h}|${blurPx.toFixed(1)}|${dim.toFixed(3)}|${pkg.backgroundImageDataUrl.length}|${pkg.backgroundImageDataUrl.slice(0, 48)}|${pkg.backgroundImageDataUrl.slice(-32)}`;

        if (!this.bgCacheCanvas || this.bgCacheKey !== imgKey) {
          if (!this.bgCacheCanvas) {
            this.bgCacheCanvas = document.createElement('canvas');
          }
          if (this.bgCacheCanvas.width !== w || this.bgCacheCanvas.height !== h) {
            this.bgCacheCanvas.width = w;
            this.bgCacheCanvas.height = h;
          }
          const bctx = this.bgCacheCanvas.getContext('2d', { alpha: false });
          if (bctx) {
            const scaleOverscan =
              blurPx > 0 ? 1 + (blurPx * 2.5) / Math.max(300, Math.min(w, h)) : 1;
            const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
            const canvasAspect = w / Math.max(1, h);
            let drawW = w * scaleOverscan;
            let drawH = h * scaleOverscan;
            if (imgAspect > canvasAspect) {
              drawW = drawH * imgAspect;
            } else {
              drawH = drawW / imgAspect;
            }
            const drawX = (w - drawW) * 0.5;
            const drawY = (h - drawH) * 0.5;

            bctx.save();
            bctx.fillStyle = config.backgroundColor || '#08090D';
            bctx.fillRect(0, 0, w, h);
            if (blurPx > 0) {
              bctx.filter = `blur(${(blurPx * (w / 1920)).toFixed(1)}px)`;
            }
            bctx.drawImage(img, drawX, drawY, drawW, drawH);
            bctx.restore();

            if (dim > 0.005) {
              bctx.fillStyle = `rgba(5, 6, 10, ${dim.toFixed(3)})`;
              bctx.fillRect(0, 0, w, h);
            }
            this.bgCacheKey = imgKey;
          }
        }
        if (this.bgCacheCanvas && this.bgCacheKey === imgKey) {
          ctx.drawImage(this.bgCacheCanvas, 0, 0, width, height);
          return;
        }
      }
    }

    const style = config.backgroundStyle ?? 'pure-solid';

    if (!particlesEnabled || style === 'pure-solid') {
      ctx.fillStyle = config.backgroundColor;
      ctx.fillRect(0, 0, width, height);
      return;
    }

    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const layoutGroup =
      config.layoutMode === 'radial' ||
      config.layoutMode === 'orbit' ||
      config.layoutMode === 'tunnel' ||
      config.layoutMode === 'kaleidoscope' ||
      config.layoutMode === 'vortex'
        ? 'center'
        : config.layoutMode === 'scroll'
        ? 'left'
        : 'stage';

    const cacheKey = `${w}|${h}|${config.backgroundColor}|${config.primaryColor}|${config.secondaryColor}|${layoutGroup}|${style}`;
    if (!this.bgCacheCanvas || this.bgCacheKey !== cacheKey) {
      if (!this.bgCacheCanvas) {
        this.bgCacheCanvas = document.createElement('canvas');
      }
      if (this.bgCacheCanvas.width !== w || this.bgCacheCanvas.height !== h) {
        this.bgCacheCanvas.width = w;
        this.bgCacheCanvas.height = h;
      }

      const bctx = this.bgCacheCanvas.getContext('2d', { alpha: false });
      if (!bctx) {
        ctx.fillStyle = config.backgroundColor;
        ctx.fillRect(0, 0, width, height);
        return;
      }

      const img = bctx.createImageData(w, h);
      const data = img.data;

      const [baseR, baseG, baseB] = hexToRgb(config.backgroundColor);
      const [primR, primG, primB] = hexToRgb(config.primaryColor);
      const [secR, secG, secB] = hexToRgb(config.secondaryColor);

      // Compensate for the +1.0 LSB mean of the overlaid 'lighter' film micro-grain
      const grainBiasR = baseR >= 2 ? -1.0 : 0;
      const grainBiasG = baseG >= 2 ? -1.0 : 0;
      const grainBiasB = baseB >= 2 ? -1.0 : 0;

      // Precompute delta from base so blending stays smooth across both dark and custom light backgrounds
      const dPrimR = primR - baseR;
      const dPrimG = primG - baseG;
      const dPrimB = primB - baseB;
      const dSecR = secR - baseR;
      const dSecG = secG - baseG;
      const dSecB = secB - baseB;

      if (style === 'horizon-wash') {
        const isHorizontal = layoutGroup === 'left';
        for (let y = 0; y < h; y++) {
          const yNorm = h > 1 ? y / (h - 1) : 0;
          const rowSeed = Math.imul(y + 1274126177, 2246822519);
          let w1Row = 0;
          let w2Row = 0;
          if (!isHorizontal) {
            const t1 = Math.max(0, Math.min(1, (yNorm - 0.12) / 0.88));
            const s1 = t1 * t1 * (3 - 2 * t1);
            w1Row = s1 * 0.075;
            const midDist = (yNorm - 0.55) / 0.48;
            const u2 = midDist * midDist * 1.4;
            w2Row = u2 < BG_EXP_LUT_MAX ? BG_EXP_LUT[(u2 * BG_EXP_LUT_SCALE) | 0] * 0.028 : 0;
          }

          const rowBase = y * w * 4;
          for (let x = 0; x < w; x++) {
            let w1 = w1Row;
            let w2 = w2Row;
            if (isHorizontal) {
              const xNorm = w > 1 ? x / (w - 1) : 0;
              const t1 = Math.max(0, Math.min(1, 1 - xNorm / 0.85));
              const s1 = t1 * t1 * (3 - 2 * t1);
              w1 = s1 * 0.075;
              const midDist = (xNorm - 0.35) / 0.5;
              const u2 = midDist * midDist * 1.4;
              w2 = u2 < BG_EXP_LUT_MAX ? BG_EXP_LUT[(u2 * BG_EXP_LUT_SCALE) | 0] * 0.028 : 0;
            }

            let hash = Math.imul(x + 374761393, 668265263) ^ rowSeed;
            hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
            hash ^= hash >>> 16;
            const u1 = (hash & 0xffff) * (1 / 65536);
            const u2 = ((hash >>> 16) & 0xffff) * (1 / 65536);
            const amp = 0.75 + 0.75 * Math.min(1, (w1 + w2) * 14);
            const tpdf = (u1 + u2 - 1.0) * amp;

            const idx = rowBase + (x << 2);
            data[idx] = baseR + grainBiasR + dPrimR * w1 + dSecR * w2 + tpdf;
            data[idx + 1] = baseG + grainBiasG + dPrimG * w1 + dSecG * w2 + tpdf;
            data[idx + 2] = baseB + grainBiasB + dPrimB * w1 + dSecB * w2 + tpdf;
            data[idx + 3] = 255;
          }
        }
      } else {
        // 'smooth-glow': Smooth C-infinity Gaussian stage lift (no harsh outer black vignette ring)
        let cx1: number;
        let cy1: number;
        let invRx1: number;
        let invRy1: number;
        let cx2: number;
        let cy2: number;
        let invRx2: number;
        let invRy2: number;

        if (layoutGroup === 'center') {
          const minDim = Math.min(w, h);
          const maxDim = Math.max(w, h);
          cx1 = w * 0.5;
          cy1 = h * 0.5;
          invRx1 = 1 / Math.max(1, minDim * 0.54);
          invRy1 = invRx1;
          cx2 = w * 0.5;
          cy2 = h * 0.5;
          invRx2 = 1 / Math.max(1, maxDim * 0.66);
          invRy2 = invRx2;
        } else if (layoutGroup === 'left') {
          cx1 = w * 0.12;
          cy1 = h * 0.5;
          invRx1 = 1 / Math.max(1, w * 0.52);
          invRy1 = 1 / Math.max(1, h * 0.78);
          cx2 = w * 0.46;
          cy2 = h * 0.5;
          invRx2 = 1 / Math.max(1, w * 0.74);
          invRy2 = 1 / Math.max(1, h * 0.86);
        } else {
          cx1 = w * 0.5;
          cy1 = h * 0.88;
          invRx1 = 1 / Math.max(1, w * 0.72);
          invRy1 = 1 / Math.max(1, h * 0.58);
          cx2 = w * 0.5;
          cy2 = h * 0.44;
          invRx2 = 1 / Math.max(1, w * 0.88);
          invRy2 = 1 / Math.max(1, h * 0.78);
        }

        const dx1Sq = new Float32Array(w);
        const dx2Sq = new Float32Array(w);
        for (let x = 0; x < w; x++) {
          const d1 = (x - cx1) * invRx1;
          const d2 = (x - cx2) * invRx2;
          dx1Sq[x] = d1 * d1;
          dx2Sq[x] = d2 * d2;
        }

        const k1 = 1.45;
        const k2 = 1.35;
        const strength1 = 0.082;
        const strength2 = 0.026;

        for (let y = 0; y < h; y++) {
          const dy1 = (y - cy1) * invRy1;
          const dy2 = (y - cy2) * invRy2;
          const dy1Sq = dy1 * dy1;
          const dy2Sq = dy2 * dy2;
          const rowSeed = Math.imul(y + 1274126177, 2246822519);
          const rowBase = y * w * 4;

          for (let x = 0; x < w; x++) {
            const u1 = (dx1Sq[x] + dy1Sq) * k1;
            const u2 = (dx2Sq[x] + dy2Sq) * k2;
            const w1 = u1 < BG_EXP_LUT_MAX ? BG_EXP_LUT[(u1 * BG_EXP_LUT_SCALE) | 0] * strength1 : 0;
            const w2 = u2 < BG_EXP_LUT_MAX ? BG_EXP_LUT[(u2 * BG_EXP_LUT_SCALE) | 0] * strength2 : 0;

            let hash = Math.imul(x + 374761393, 668265263) ^ rowSeed;
            hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
            hash ^= hash >>> 16;
            const n1 = (hash & 0xffff) * (1 / 65536);
            const n2 = ((hash >>> 16) & 0xffff) * (1 / 65536);
            const amp = 0.75 + 0.75 * Math.min(1, (w1 + w2) * 14);
            const tpdf = (n1 + n2 - 1.0) * amp;

            const idx = rowBase + (x << 2);
            data[idx] = baseR + grainBiasR + dPrimR * w1 + dSecR * w2 + tpdf;
            data[idx + 1] = baseG + grainBiasG + dPrimG * w1 + dSecG * w2 + tpdf;
            data[idx + 2] = baseB + grainBiasB + dPrimB * w1 + dSecB * w2 + tpdf;
            data[idx + 3] = 255;
          }
        }
      }

      bctx.putImageData(img, 0, 0);
      this.bgCacheKey = cacheKey;
    }

    ctx.drawImage(this.bgCacheCanvas, 0, 0, width, height);

    // Subtle deterministic frame-varying cinema grain (30Hz cadence) prevents H.264 deblocking from flattening dark gradients
    const grainPattern = this.getBgGrainPattern(ctx);
    if (grainPattern) {
      const grainStep = Math.floor(timeSec * 30);
      const ox = ((grainStep * 79) % 256 + 256) % 256;
      const oy = ((grainStep * 151) % 256 + 256) % 256;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(-ox, -oy);
      ctx.fillStyle = grainPattern;
      ctx.fillRect(ox, oy, width, height);
      ctx.restore();
    }
  }

  private resolveNoteColor(note: MidiNote, displayMidi: number, config: VisualizerConfig): string {
    switch (config.colorMode) {
      case 'dual-hand':
        return note.hand === 'right' ? config.primaryColor : config.secondaryColor;
      case 'pitch-spectrum': {
        const norm = (displayMidi - 21) / 87;
        const hue = (200 + norm * 185) % 360;
        return hslToHex(hue, 88, 62);
      }
      case 'monochrome-glow':
        return note.velocity > 0.65 ? config.primaryColor : config.secondaryColor;
      case 'velocity-heat':
        return lerpColor(config.secondaryColor, config.primaryColor, note.velocity);
      default:
        return config.primaryColor;
    }
  }

  private getCachedKeyGeometries(
    minMidi: number,
    maxMidi: number
  ): { keys: KeyGeometry[]; keyMap: Map<number, KeyGeometry> } {
    const cacheKey = `${minMidi}:${maxMidi}`;
    if (this.keyGeoCache && this.keyGeoCacheKey === cacheKey) {
      return this.keyGeoCache;
    }
    const keys = this.buildKeyGeometries(minMidi, maxMidi);
    const keyMap = new Map<number, KeyGeometry>();
    for (let i = 0; i < keys.length; i++) {
      keyMap.set(keys[i].midi, keys[i]);
    }
    this.keyGeoCacheKey = cacheKey;
    this.keyGeoCache = { keys, keyMap };
    return this.keyGeoCache;
  }

  private getMaxNoteDuration(parsedMidi: ParsedMidi): number {
    let maxDur = this.maxDurationCache.get(parsedMidi);
    if (maxDur === undefined) {
      maxDur = 0;
      const arr = parsedMidi.notes;
      for (let j = 0; j < arr.length; j++) {
        if (arr[j].duration > maxDur) maxDur = arr[j].duration;
      }
      this.maxDurationCache.set(parsedMidi, maxDur);
    }
    return maxDur;
  }

  private findFirstCandidateNoteIndex(notesArr: MidiNote[], minStartTime: number): number {
    if (notesArr.length <= 64) return 0;
    let lo = 0;
    let hi = notesArr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (notesArr[mid].time < minStartTime) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private buildKeyGeometries(minMidi: number, maxMidi: number): KeyGeometry[] {
    let whiteCount = 0;
    for (let m = minMidi; m <= maxMidi; m++) {
      if (!isBlackKey(m)) whiteCount++;
    }
    whiteCount = Math.max(1, whiteCount);
    const whiteW = 1 / whiteCount;
    const blackW = whiteW * 0.62;

    const keys: KeyGeometry[] = [];
    let whiteIndex = 0;
    for (let m = minMidi; m <= maxMidi; m++) {
      const black = isBlackKey(m);
      if (!black) {
        const x = whiteIndex * whiteW;
        keys.push({
          midi: m,
          isBlack: false,
          x,
          w: whiteW,
          centerX: x + whiteW * 0.5,
        });
        whiteIndex++;
      } else {
        const x = Math.max(0, Math.min(1 - blackW, whiteIndex * whiteW - blackW * 0.5));
        keys.push({
          midi: m,
          isBlack: true,
          x,
          w: blackW,
          centerX: x + blackW * 0.5,
        });
      }
    }
    return keys;
  }

  private resolvePitchWindow(
    config: VisualizerConfig,
    visualShift: number,
    parsedMidi?: ParsedMidi | null
  ): { minMidi: number; maxMidi: number } {
    return resolveKeyboardMidiRange(config, visualShift, parsedMidi);
  }

  private getLayoutGeometry(
    width: number,
    height: number,
    config: VisualizerConfig
  ): {
    usesBottomKeyboard: boolean;
    usesLeftKeyboard: boolean;
    keyboardHeight: number;
    leftKeyboardWidth: number;
    strikeX: number;
    strikeY: number;
  } {
    const layout = config.layoutMode;
    const usesBottomKeyboard =
      config.showKeyboard &&
      layout !== 'radial' &&
      layout !== 'mirror' &&
      layout !== 'orbit' &&
      layout !== 'scroll' &&
      layout !== 'tunnel' &&
      layout !== 'kaleidoscope' &&
      layout !== 'vortex' &&
      layout !== 'helix';
    const usesLeftKeyboard = config.showKeyboard && layout === 'scroll';
    const keyboardHeight = usesBottomKeyboard ? Math.round(height * config.keyboardHeightRatio) : 0;
    const leftKeyboardWidth = usesLeftKeyboard
      ? Math.round(width * Math.min(0.14, config.keyboardHeightRatio * 0.72))
      : 0;
    const strikeX =
      layout === 'scroll'
        ? usesLeftKeyboard
          ? leftKeyboardWidth
          : Math.round(width * 0.08)
        : width * 0.5;
    const strikeY =
      layout === 'mirror' ||
      layout === 'radial' ||
      layout === 'orbit' ||
      layout === 'scroll' ||
      layout === 'tunnel' ||
      layout === 'kaleidoscope' ||
      layout === 'vortex' ||
      layout === 'helix'
        ? height * 0.5
        : layout === 'ripple' && !config.showKeyboard
        ? height * 0.74
        : height - keyboardHeight;

    return {
      usesBottomKeyboard,
      usesLeftKeyboard,
      keyboardHeight,
      leftKeyboardWidth,
      strikeX,
      strikeY,
    };
  }

  private resolveStrikeOrigin(
    displayMidi: number,
    geom: KeyGeometry,
    minMidi: number,
    maxMidi: number,
    width: number,
    height: number,
    strikeX: number,
    strikeY: number,
    config: VisualizerConfig
  ): { originX: number; originY: number; baseAngle: number; spread: number } {
    if (config.layoutMode === 'radial') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const baseRadius = Math.min(width, height) * 0.19;
      const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
      const angle = -Math.PI * 0.85 + normPos * Math.PI * 1.7;
      return {
        originX: cx + Math.cos(angle) * baseRadius,
        originY: cy + Math.sin(angle) * baseRadius,
        baseAngle: angle,
        spread: 1.5,
      };
    }

    if (config.layoutMode === 'tunnel') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const outerR = Math.min(width, height) * 0.45;
      const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
      const angle = -Math.PI * 0.5 + (normPos - 0.5) * Math.PI * 1.92;
      return {
        originX: cx + Math.cos(angle) * outerR,
        originY: cy + Math.sin(angle) * outerR,
        baseAngle: angle,
        spread: 1.45,
      };
    }

    if (config.layoutMode === 'orbit') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const minR = Math.min(width, height) * 0.11;
      const maxR = Math.min(width, height) * 0.45;
      const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
      const r = minR + normPos * (maxR - minR);
      return {
        originX: cx,
        originY: cy - r,
        baseAngle: Math.PI,
        spread: 1.35,
      };
    }

    if (config.layoutMode === 'scroll') {
      return {
        originX: strikeX,
        originY: (1 - geom.centerX) * height,
        baseAngle: 0,
        spread: Math.PI * 0.95,
      };
    }

    if (config.layoutMode === 'mirror') {
      return {
        originX: geom.centerX * width,
        originY: strikeY,
        baseAngle: -Math.PI / 2,
        spread: Math.PI * 2,
      };
    }

    if (config.layoutMode === 'fountain') {
      return {
        originX: geom.centerX * width,
        originY: strikeY,
        baseAngle: -Math.PI / 2,
        spread: Math.PI * 0.72,
      };
    }

    if (config.layoutMode === 'cascade') {
      return {
        originX: geom.centerX * width,
        originY: strikeY,
        baseAngle: -Math.PI * 0.34,
        spread: Math.PI * 0.85,
      };
    }

    if (config.layoutMode === 'kaleidoscope') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const baseRadius = Math.min(width, height) * 0.14;
      const pc = ((displayMidi % 12) + 12) % 12;
      const armIdx = pc % 8;
      const angle = (armIdx / 8) * Math.PI * 2 - Math.PI * 0.5;
      return {
        originX: cx + Math.cos(angle) * baseRadius,
        originY: cy + Math.sin(angle) * baseRadius,
        baseAngle: angle,
        spread: Math.PI * 0.55,
      };
    }

    if (config.layoutMode === 'vortex') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const innerR = Math.min(width, height) * 0.11;
      const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
      const angle = -Math.PI * 0.5 + normPos * Math.PI * 2;
      return {
        originX: cx + Math.cos(angle) * innerR,
        originY: cy + Math.sin(angle) * innerR,
        baseAngle: angle + Math.PI * 0.42,
        spread: 1.25,
      };
    }

    if (config.layoutMode === 'fireworks') {
      return {
        originX: geom.centerX * width,
        originY: strikeY,
        baseAngle: -Math.PI / 2,
        spread: Math.PI * 0.85,
      };
    }

    if (config.layoutMode === 'helix') {
      const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
      const xStart = width * 0.08;
      const xSpan = width * 0.84;
      const strandOffset = displayMidi >= 60 ? 0 : Math.PI;
      const theta = normPos * Math.PI * 3.2 - this.lastHelixTimeSec * 1.15 + strandOffset;
      const originX = xStart + normPos * xSpan;
      const originY = height * 0.5 + Math.sin(theta) * height * 0.25;
      return {
        originX,
        originY,
        baseAngle: strandOffset === 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        spread: Math.PI * 1.6,
      };
    }

    return {
      originX: geom.centerX * width,
      originY: strikeY,
      baseAngle: -Math.PI / 2,
      spread: Math.PI * 1.15,
    };
  }

  public hitTestKeyboard(
    normX: number,
    normY: number,
    config: VisualizerConfig,
    parsedMidi?: ParsedMidi | null
  ): number | null {
    if (
      !config.showKeyboard ||
      config.layoutMode === 'radial' ||
      config.layoutMode === 'mirror' ||
      config.layoutMode === 'orbit' ||
      config.layoutMode === 'tunnel' ||
      config.layoutMode === 'kaleidoscope' ||
      config.layoutMode === 'vortex' ||
      config.layoutMode === 'helix'
    ) {
      return null;
    }

    const visualShift = getVisualSemitoneShift(config);
    const { minMidi, maxMidi } = this.resolvePitchWindow(config, visualShift, parsedMidi);
    const { keys } = this.getCachedKeyGeometries(minMidi, maxMidi);

    if (config.layoutMode === 'scroll') {
      const kbWidthRatio = Math.min(0.14, config.keyboardHeightRatio * 0.72);
      if (normX < 0 || normX > kbWidthRatio || normY < 0 || normY > 1) return null;
      const relKbX = normX / Math.max(0.01, kbWidthRatio);
      if (relKbX <= 0.64) {
        for (const k of keys) {
          if (!k.isBlack) continue;
          const yTop = 1 - k.x - k.w;
          const yBot = 1 - k.x;
          if (normY >= yTop && normY <= yBot) return k.midi;
        }
      }
      for (const k of keys) {
        if (k.isBlack) continue;
        const yTop = 1 - k.x - k.w;
        const yBot = 1 - k.x;
        if (normY >= yTop && normY <= yBot) return k.midi;
      }
      return null;
    }

    const kbRatio = config.keyboardHeightRatio;
    if (normY < 1 - kbRatio || normY > 1 || normX < 0 || normX > 1) return null;

    const relKbY = (normY - (1 - kbRatio)) / Math.max(0.01, kbRatio);
    // Check black keys first (occupying top 62% of keyboard height)
    if (relKbY <= 0.64) {
      for (const k of keys) {
        if (!k.isBlack) continue;
        if (normX >= k.x && normX <= k.x + k.w) {
          return k.midi;
        }
      }
    }
    for (const k of keys) {
      if (k.isBlack) continue;
      if (normX >= k.x && normX <= k.x + k.w) {
        return k.midi;
      }
    }
    return null;
  }

  public hitTestCleanKeyboard(
    normX: number,
    normY: number,
    config: VisualizerConfig,
    parsedMidi?: ParsedMidi | null
  ): number | null {
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return null;
    const visualShift = getVisualSemitoneShift(config);
    const { minMidi, maxMidi } = this.resolvePitchWindow(config, visualShift, parsedMidi);
    const keys = this.buildKeyGeometries(minMidi, maxMidi);

    const labelScale = Math.max(0.6, Math.min(2.2, config.keyLabelScale ?? 1));
    const topStripRatio = (config.showKeyLabels ?? true)
      ? Math.min(0.42, 0.22 * (0.55 + 0.45 * labelScale))
      : 0;
    const relKbY =
      normY <= topStripRatio
        ? 0
        : (normY - topStripRatio) / Math.max(0.05, 1 - topStripRatio);

    if (relKbY <= 0.64) {
      for (const k of keys) {
        if (!k.isBlack) continue;
        if (normX >= k.x && normX <= k.x + k.w) {
          return k.midi;
        }
      }
    }
    for (const k of keys) {
      if (k.isBlack) continue;
      if (normX >= k.x && normX <= k.x + k.w) {
        return k.midi;
      }
    }
    return null;
  }

  public renderCleanKeyboardFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    parsedMidi: ParsedMidi,
    config: VisualizerConfig,
    songTime: number,
    practiceOverlay?: PracticeRenderOverlay
  ): void {
    const scale = Math.max(0.45, width / 1920);
    const visualShift = getVisualSemitoneShift(config);
    const { minMidi, maxMidi } = this.resolvePitchWindow(config, visualShift, parsedMidi);
    const { keys, keyMap } = this.getCachedKeyGeometries(minMidi, maxMidi);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#08090D';
    ctx.fillRect(0, 0, width, height);

    this.keyStates.clear();

    // Highlight active notes from the score at songTime using binary search (O(log N + K))
    const notesArr = parsedMidi.notes;
    const maxNoteDur = this.getMaxNoteDuration(parsedMidi);
    const startIdx = this.findFirstCandidateNoteIndex(notesArr, songTime - maxNoteDur - 0.05);
    for (let i = startIdx; i < notesArr.length; i++) {
      const note = notesArr[i];
      if (note.time > songTime) break;
      if (songTime <= note.time + note.duration) {
        const displayMidi = note.midi + visualShift;
        if (displayMidi < minMidi || displayMidi > maxMidi) continue;
        const isAccompaniment =
          Boolean(practiceOverlay?.dimAccompanimentHand) &&
          practiceOverlay?.activeHand !== 'both' &&
          note.hand !== practiceOverlay?.activeHand;
        const color = isAccompaniment
          ? '#64748B'
          : this.resolveNoteColor(note, displayMidi, config);
        this.keyStates.set(displayMidi, {
          intensity: isAccompaniment ? 0.35 : 0.85,
          color,
          beamAlpha: 0,
          originalMidi: note.midi,
        });
      }
    }

    // Apply interactive practice highlights (wait targets, matched notes, user pressed keys)
    if (practiceOverlay) {
      for (const rawTarget of practiceOverlay.waitTargetMidis) {
        const displayMidi = rawTarget + visualShift;
        const isMatched = practiceOverlay.matchedTargetMidis.includes(rawTarget);
        const existing = this.keyStates.get(displayMidi);
        this.keyStates.set(displayMidi, {
          intensity: Math.max(existing?.intensity ?? 0, isMatched ? 0.95 : 0.75),
          color: isMatched ? '#34D399' : '#F2B705',
          beamAlpha: 0,
          originalMidi: rawTarget,
        });
      }
      practiceOverlay.userHeldMidis.forEach((isCorrect, rawMidi) => {
        const displayMidi = rawMidi + visualShift;
        this.keyStates.set(displayMidi, {
          intensity: 0.95,
          color: isCorrect ? '#34D399' : '#F43F5E',
          beamAlpha: 0,
          originalMidi: rawMidi,
        });
      });
    }

    const labelScale = Math.max(0.6, Math.min(2.2, config.keyLabelScale ?? 1));
    const topStripRatio = (config.showKeyLabels ?? true)
      ? Math.min(0.42, 0.22 * (0.55 + 0.45 * labelScale))
      : 0;
    const strikeY = Math.round(height * topStripRatio);
    const keyboardHeight = Math.max(40, height - strikeY);

    this.drawPianoKeyboard(ctx, keys, width, height, keyboardHeight, strikeY, scale, config);
    if (config.showKeyLabels ?? true) {
      this.drawActiveKeyLabels(ctx, keys, keyMap, width, strikeY, scale, config);
    }
    ctx.restore();
  }

  public triggerLiveStrike(
    midi: number,
    velocity: number,
    config: VisualizerConfig,
    width: number,
    height: number,
    originalMidiOverride?: number
  ): string {
    const { minMidi, maxMidi } = this.resolvePitchWindow(config, 0, null);
    const { keyMap } = this.getCachedKeyGeometries(minMidi, maxMidi);

    const displayMidi = midi;
    const originalMidi = originalMidiOverride ?? midi;
    const syntheticNote: MidiNote = {
      id: Date.now(),
      midi: originalMidi,
      time: 0,
      duration: 0.25,
      velocity,
      track: 0,
      channel: 0,
      hand: displayMidi >= 60 ? 'right' : 'left',
    };
    const color = this.resolveNoteColor(syntheticNote, displayMidi, config);
    const scale = Math.max(0.4, width / 1920);
    const { strikeX, strikeY } = this.getLayoutGeometry(width, height, config);

    const effVel = Math.min(1.4, velocity * config.velocitySensitivity);
    this.keyStates.set(displayMidi, {
      intensity: Math.min(1, 0.65 + effVel * 0.35),
      color,
      beamAlpha: Math.min(1, 0.45 + effVel * 0.5),
      originalMidi,
    });

    const geom = keyMap.get(displayMidi);
    if (config.layoutMode !== 'teaching' && geom && velocity >= config.triggerThreshold) {
      this.spawnNoteBurst(
        syntheticNote,
        displayMidi,
        geom,
        minMidi,
        maxMidi,
        color,
        width,
        height,
        strikeX,
        strikeY,
        scale,
        config
      );
    }
    return color;
  }

  public renderLiveFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    config: VisualizerConfig,
    liveTime: number,
    dt: number,
    heldNotes: Map<number, { velocity: number; color: string; originalMidi?: number }>,
    ascendingBars: LiveNoteBar[],
    loopParsedMidi?: ParsedMidi | null,
    loopTime = 0,
    isLoopPlaying = false,
    liveTeachingState?: LiveTeachingCanvasState | null,
    pipVideo?: HTMLVideoElement | null
  ): void {
    const scale = width / 1920;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const isTeaching = config.layoutMode === 'teaching';
    const showNoteBars = isTeaching ? false : (config.showNoteBars ?? true);
    const particlesEnabled = !isTeaching;
    if (!particlesEnabled) {
      this.particles = [];
      this.shockwaves = [];
    }
    const renderConfig: VisualizerConfig = particlesEnabled
      ? config
      : {
          ...config,
          ambientDustEnabled: false,
          shockwaveEnabled: false,
          lightBeamEnabled: false,
          noteGlowIntensity: 0,
        };

    const { minMidi, maxMidi } = this.resolvePitchWindow(config, 0, loopParsedMidi);
    const { keys, keyMap } = this.getCachedKeyGeometries(minMidi, maxMidi);

    // 1. Background stage (pure solid by default, or cached TPDF-dithered + micro-grain backdrop)
    this.drawStageBackground(ctx, width, height, config, particlesEnabled, liveTime);

    if (particlesEnabled && config.ambientDustEnabled) {
      this.updateAndDrawDust(ctx, width, height, scale, clampedDt, config, liveTime);
    }

    const {
      usesBottomKeyboard,
      usesLeftKeyboard,
      keyboardHeight,
      leftKeyboardWidth,
      strikeX,
      strikeY,
    } = this.getLayoutGeometry(width, height, config);

    // Decay existing key states and refresh currently held live notes
    const decayRate = 4.2 * config.decaySpeed;
    this.keyStates.forEach((state, midi) => {
      state.intensity = Math.max(0, state.intensity - clampedDt * decayRate);
      state.beamAlpha = Math.max(0, state.beamAlpha - clampedDt * decayRate * 0.75);
      if (state.intensity <= 0.005 && state.beamAlpha <= 0.005) {
        this.keyStates.delete(midi);
      }
    });

    heldNotes.forEach((info, rawMidi) => {
      const displayMidi = rawMidi;
      const geom = keyMap.get(displayMidi);
      this.keyStates.set(displayMidi, {
        intensity: Math.min(1, 0.65 + info.velocity * 0.35),
        color: info.color,
        beamAlpha: Math.min(1, 0.4 + info.velocity * 0.5),
        originalMidi: info.originalMidi ?? rawMidi,
      });
      if (
        particlesEnabled &&
        geom &&
        Math.random() < Math.min(0.55, 0.16 * config.particleDensity * clampedDt * 60)
      ) {
        this.spawnSustainSpark(
          displayMidi,
          geom,
          minMidi,
          maxMidi,
          info.color,
          width,
          height,
          strikeX,
          strikeY,
          scale,
          config
        );
      }
    });

    this.lastHelixTimeSec = liveTime;

    // Lane guides (hidden in teaching mode or when note bars are turned off)
    if (showNoteBars) {
      if (config.layoutMode === 'aurora') {
        this.drawAuroraStrings(ctx, keys, width, strikeY, scale, config);
      } else if (config.layoutMode === 'strings') {
        this.drawVibratingStrings(ctx, keys, width, strikeY, scale, liveTime, renderConfig);
      } else if (config.layoutMode === 'spectrum') {
        this.drawSpectrumRidges(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
      } else if (config.layoutMode === 'stainedglass') {
        this.drawStainedGlassBackdrop(ctx, keyMap, width, strikeY, scale, renderConfig);
      } else if (config.layoutMode === 'inkwash') {
        this.drawInkWashBackdrop(ctx, width, strikeY, scale, liveTime, renderConfig);
      } else if (config.layoutMode === 'scroll') {
        this.drawHorizontalLaneGuides(ctx, keys, width, height, strikeX, scale);
      } else if (config.layoutMode === 'cascade') {
        this.drawCascadeGuides(ctx, keys, width, strikeY, scale);
      } else if (
        config.layoutMode !== 'radial' &&
        config.layoutMode !== 'orbit' &&
        config.layoutMode !== 'tunnel' &&
        config.layoutMode !== 'kaleidoscope' &&
        config.layoutMode !== 'vortex' &&
        config.layoutMode !== 'helix'
      ) {
        ctx.strokeStyle = 'rgba(255,255,255,0.035)';
        ctx.lineWidth = Math.max(1, 1 * scale);
        for (const k of keys) {
          if (!k.isBlack && k.midi % 12 === 0) {
            const lx = k.x * width;
            ctx.beginPath();
            ctx.moveTo(lx, 0);
            ctx.lineTo(lx, strikeY);
            ctx.stroke();
          }
        }
      }
    }

    const fallSpeedPx = config.noteFallSpeed * scale;
    const liveConstellationNodes: {
      x: number;
      y: number;
      time: number;
      color: string;
      isActive: boolean;
    }[] = [];

    // Optional loop-station falling playback layer (binary-searched for long loops)
    if (loopParsedMidi && isLoopPlaying) {
      const leadTime =
        config.layoutMode === 'scroll'
          ? (width - strikeX) / fallSpeedPx + 0.4
          : strikeY / fallSpeedPx + 0.4;
      const loopNotes = loopParsedMidi.notes;
      const maxLoopDur = this.getMaxNoteDuration(loopParsedMidi);
      const startIdx = this.findFirstCandidateNoteIndex(loopNotes, loopTime - maxLoopDur - 0.2);
      for (let i = startIdx; i < loopNotes.length; i++) {
        const note = loopNotes[i];
        const noteEnd = note.time + note.duration;
        if (note.time > loopTime + leadTime) break;
        if (noteEnd < loopTime - 0.15) continue;
        const displayMidi = note.midi;
        const geom = keyMap.get(displayMidi);
        if (!geom) continue;
        const isCurrentlyActive = loopTime >= note.time && loopTime <= noteEnd;
        const color = this.resolveNoteColor(note, displayMidi, config);
        if (isCurrentlyActive) {
          this.keyStates.set(displayMidi, {
            intensity: Math.max(this.keyStates.get(displayMidi)?.intensity ?? 0, 0.85),
            color,
            beamAlpha: Math.max(this.keyStates.get(displayMidi)?.beamAlpha ?? 0, 0.65),
            originalMidi: note.midi,
          });
        }
        if (showNoteBars) {
          if (config.layoutMode === 'scroll') {
            const xLeft = strikeX + (note.time - loopTime) * fallSpeedPx;
            const barW = Math.max(6 * scale, note.duration * fallSpeedPx);
            const clampedLeft = Math.max(strikeX, xLeft);
            const clampedW = xLeft + barW - clampedLeft;
            if (clampedW > 0) {
              const pad = geom.w * height * 0.08;
              const ny = (1 - geom.x - geom.w) * height + pad;
              const nh = Math.max(3 * scale, geom.w * height - pad * 2);
              this.drawGlowingNoteBar(ctx, clampedLeft, ny, clampedW, nh, color, isCurrentlyActive, scale, config);
            }
          } else {
            const yBottom = strikeY - (note.time - loopTime) * fallSpeedPx;
            const barH = Math.max(6 * scale, note.duration * fallSpeedPx);
            const yTop = yBottom - barH;
            const clampedBottom = Math.min(strikeY, yBottom);
            const clampedH = clampedBottom - yTop;
            if (clampedH > 0) {
              const pad = geom.w * width * 0.08;
              const nx = geom.x * width + pad;
              const nw = Math.max(3 * scale, geom.w * width - pad * 2);
              if (config.layoutMode === 'ribbon') {
                this.drawSilkRibbonNote(
                  ctx,
                  geom.centerX * width,
                  nw,
                  yTop,
                  clampedBottom,
                  color,
                  isCurrentlyActive,
                  loopTime,
                  displayMidi,
                  scale,
                  config
                );
              } else if (config.layoutMode === 'laser') {
                this.drawLaserNeedleNote(
                  ctx,
                  geom.centerX * width,
                  nw,
                  yTop,
                  clampedBottom,
                  color,
                  isCurrentlyActive,
                  scale,
                  config
                );
              } else if (config.layoutMode === 'stainedglass') {
                this.drawStainedGlassNote(
                  ctx,
                  nx,
                  yTop,
                  nw,
                  clampedH,
                  color,
                  isCurrentlyActive,
                  scale,
                  config
                );
              } else if (config.layoutMode === 'inkwash') {
                this.drawInkBrushNote(
                  ctx,
                  geom.centerX * width,
                  nw,
                  yTop,
                  clampedBottom,
                  color,
                  isCurrentlyActive,
                  loopTime,
                  displayMidi,
                  scale,
                  config
                );
              } else {
                this.drawGlowingNoteBar(ctx, nx, yTop, nw, clampedH, color, isCurrentlyActive, scale, config);
              }
            }
          }
        }
      }
    }

    const liveKaleidoNotes: {
      midi: number;
      normDist: number;
      tailNorm: number;
      color: string;
      isActive: boolean;
    }[] = [];

    // Live ascending / outgoing bars from strike origin
    if (showNoteBars) for (const bar of ascendingBars) {
      const displayMidi = bar.midi;
      const geom = keyMap.get(displayMidi);
      if (!geom) continue;

      if (config.layoutMode === 'scroll') {
        const xLeft =
          bar.endTime === null
            ? strikeX
            : strikeX + (liveTime - bar.endTime) * fallSpeedPx;
        const xRight = strikeX + (liveTime - bar.startTime) * fallSpeedPx;
        if (xLeft > width + 20) continue;
        const clampedLeft = Math.max(strikeX, xLeft);
        const clampedW = Math.max(5 * scale, xRight - clampedLeft);
        const pad = geom.w * height * 0.08;
        const ny = (1 - geom.x - geom.w) * height + pad;
        const nh = Math.max(3 * scale, geom.w * height - pad * 2);
        this.drawGlowingNoteBar(ctx, clampedLeft, ny, clampedW, nh, bar.color, bar.endTime === null, scale, renderConfig);
      } else if (config.layoutMode === 'kaleidoscope') {
        const travelSec = Math.max(0.65, (Math.min(width, height) * 0.36) / Math.max(120, fallSpeedPx));
        const headElapsed = bar.endTime === null ? 0 : liveTime - bar.endTime;
        const tailElapsed = Math.max(0.06, liveTime - bar.startTime);
        const normDist = Math.max(0, Math.min(1, headElapsed / travelSec));
        const tailNorm = Math.max(normDist + 0.04, Math.min(1.05, tailElapsed / travelSec));
        if (normDist <= 1) {
          liveKaleidoNotes.push({
            midi: displayMidi,
            normDist,
            tailNorm,
            color: bar.color,
            isActive: bar.endTime === null,
          });
        }
      } else if (config.layoutMode === 'orbit') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const minR = Math.min(width, height) * 0.11;
        const maxR = Math.min(width, height) * 0.45;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const r = minR + normPos * (maxR - minR);
        const angSpeed = (config.noteFallSpeed / 360) * 1.15;
        const aHead =
          bar.endTime === null
            ? -Math.PI * 0.5
            : -Math.PI * 0.5 + (liveTime - bar.endTime) * angSpeed;
        const aTail = -Math.PI * 0.5 + Math.max(0.06, (liveTime - bar.startTime) * angSpeed);
        if (aHead > -Math.PI * 0.5 + Math.PI * 1.75) continue;
        this.drawOrbitArc(
          ctx,
          cx,
          cy,
          r,
          aHead,
          Math.min(-Math.PI * 0.5 + Math.PI * 1.75, aTail),
          bar.color,
          bar.endTime === null,
          scale,
          renderConfig
        );
      } else if (config.layoutMode === 'radial') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const baseRadius = Math.min(width, height) * 0.19;
        const outerLimit = Math.min(width, height) * 0.48;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const angle = -Math.PI * 0.85 + normPos * Math.PI * 1.7;
        const rHead =
          bar.endTime === null
            ? baseRadius
            : baseRadius + (liveTime - bar.endTime) * fallSpeedPx * 0.72;
        const rTail = baseRadius + Math.max(0.05, liveTime - bar.startTime) * fallSpeedPx * 0.72;
        if (rHead > outerLimit) continue;
        const x1 = cx + Math.cos(angle) * rHead;
        const y1 = cy + Math.sin(angle) * rHead;
        const x2 = cx + Math.cos(angle) * Math.min(outerLimit, rTail);
        const y2 = cy + Math.sin(angle) * Math.min(outerLimit, rTail);
        ctx.save();
        ctx.strokeStyle = bar.endTime === null ? '#FFFFFF' : bar.color;
        ctx.lineWidth = Math.max(4 * scale, 8 * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
      } else if (config.layoutMode === 'mirror') {
        const isTop = displayMidi >= 60;
        const pad = geom.w * width * 0.08;
        const nx = geom.x * width + pad;
        const nw = Math.max(3 * scale, geom.w * width - pad * 2);
        if (isTop) {
          const yBottom =
            bar.endTime === null ? strikeY : strikeY - (liveTime - bar.endTime) * fallSpeedPx;
          const yTop = strikeY - (liveTime - bar.startTime) * fallSpeedPx;
          if (yBottom < -20) continue;
          const clampedH = Math.max(5 * scale, Math.min(strikeY, yBottom) - yTop);
          this.drawGlowingNoteBar(ctx, nx, yTop, nw, clampedH, bar.color, bar.endTime === null, scale, renderConfig);
        } else {
          const yTop =
            bar.endTime === null ? strikeY : strikeY + (liveTime - bar.endTime) * fallSpeedPx;
          const yBottom = strikeY + (liveTime - bar.startTime) * fallSpeedPx;
          if (yTop > height + 20) continue;
          const clampedTop = Math.max(strikeY, yTop);
          const clampedH = Math.max(5 * scale, yBottom - clampedTop);
          this.drawGlowingNoteBar(ctx, nx, clampedTop, nw, clampedH, bar.color, bar.endTime === null, scale, renderConfig);
        }
      } else if (config.layoutMode === 'tunnel') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const innerR = Math.min(width, height) * 0.1;
        const outerR = Math.min(width, height) * 0.45;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const angle = -Math.PI * 0.5 + (normPos - 0.5) * Math.PI * 1.92;
        const rOuter =
          bar.endTime === null
            ? outerR
            : outerR - (liveTime - bar.endTime) * fallSpeedPx * 0.65;
        const rInner = Math.max(innerR, outerR - (liveTime - bar.startTime) * fallSpeedPx * 0.65);
        if (rOuter < innerR) continue;
        this.drawTunnelBeam(
          ctx,
          cx,
          cy,
          angle,
          rInner,
          Math.min(outerR, rOuter),
          innerR,
          outerR,
          bar.color,
          bar.endTime === null,
          scale,
          renderConfig
        );
      } else if (config.layoutMode === 'vortex') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const innerR = Math.min(width, height) * 0.11;
        const outerR = Math.min(width, height) * 0.46;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const travelSec = Math.max(0.75, (outerR - innerR) / Math.max(120, fallSpeedPx * 0.68));
        const pHead = bar.endTime === null ? 0 : (liveTime - bar.endTime) / travelSec;
        const pTail = Math.max(pHead + 0.05, (liveTime - bar.startTime) / travelSec);
        if (pHead > 1.05) continue;
        this.drawVortexSpiralNote(
          ctx,
          cx,
          cy,
          innerR,
          outerR,
          normPos,
          Math.max(0, pHead),
          Math.min(1.05, pTail),
          bar.color,
          bar.endTime === null,
          liveTime,
          scale,
          renderConfig
        );
      } else if (config.layoutMode === 'helix') {
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const travelSec = Math.max(0.7, (height * 0.44) / Math.max(120, fallSpeedPx));
        const pHead = bar.endTime === null ? 0 : (liveTime - bar.endTime) / travelSec;
        const pTail = Math.max(pHead + 0.08, (liveTime - bar.startTime) / travelSec);
        if (pHead > 1.05) continue;
        this.drawHelixNote(
          ctx,
          width,
          height,
          normPos,
          displayMidi >= 60 ? 0 : 1,
          Math.max(0, pHead),
          Math.min(1.05, pTail),
          bar.color,
          bar.endTime === null,
          liveTime,
          scale,
          renderConfig
        );
      } else {
        const yBottom =
          bar.endTime === null
            ? strikeY
            : strikeY - (liveTime - bar.endTime) * fallSpeedPx;
        const yTop = strikeY - (liveTime - bar.startTime) * fallSpeedPx;
        if (yBottom < -20) continue;
        const clampedBottom = Math.min(strikeY, yBottom);
        const clampedH = Math.max(5 * scale, clampedBottom - yTop);
        const pad = geom.w * width * 0.08;
        const nx = geom.x * width + pad;
        const nw = Math.max(3 * scale, geom.w * width - pad * 2);

        if (config.layoutMode === 'constellation') {
          const cx = geom.centerX * width;
          const cy = Math.max(0, bar.endTime === null ? strikeY - 8 * scale : yTop);
          liveConstellationNodes.push({
            x: cx,
            y: cy,
            time: bar.startTime,
            color: bar.color,
            isActive: bar.endTime === null,
          });
        } else if (config.layoutMode === 'cascade') {
          this.drawCascadeRibbon(
            ctx,
            nx,
            nw,
            yTop,
            clampedBottom,
            strikeY,
            0.55,
            bar.color,
            bar.endTime === null,
            scale,
            renderConfig
          );
        } else if (config.layoutMode === 'prism') {
          this.drawPrismMatrixBar(ctx, nx, yTop, nw, clampedH, bar.color, bar.endTime === null, scale, renderConfig);
        } else if (config.layoutMode === 'ripple') {
          this.drawRippleDrop(ctx, geom.centerX * width, yTop, clampedBottom, bar.color, bar.endTime === null, scale);
        } else if (config.layoutMode === 'strings') {
          this.drawStringPluckNote(ctx, geom.centerX * width, nw, yTop, clampedBottom, bar.color, bar.endTime === null, scale, renderConfig);
        } else if (config.layoutMode === 'lightning') {
          this.drawLightningNoteSpear(ctx, geom.centerX * width, yTop, clampedBottom, bar.color, bar.endTime === null, liveTime, displayMidi, scale, renderConfig);
        } else if (config.layoutMode === 'spectrum') {
          this.drawSpectrumNoteBar(ctx, nx, yTop, nw, clampedH, bar.color, bar.endTime === null, scale, renderConfig);
        } else if (config.layoutMode === 'fireworks') {
          const age = liveTime - bar.startTime;
          const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
          this.drawFireworkComet(ctx, geom.centerX * width, nw, yTop, clampedBottom, bar.color, bar.endTime === null, scale, renderConfig);
          if (age >= 0 && age <= 1.15) {
            this.drawFireworkBurst(ctx, geom.centerX * width, strikeY, normPos, bar.color, age, displayMidi, scale, renderConfig);
          }
        } else if (config.layoutMode === 'ribbon') {
          this.drawSilkRibbonNote(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            bar.color,
            bar.endTime === null,
            liveTime,
            displayMidi,
            scale,
            renderConfig
          );
        } else if (config.layoutMode === 'laser') {
          this.drawLaserNeedleNote(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            bar.color,
            bar.endTime === null,
            scale,
            renderConfig
          );
        } else if (config.layoutMode === 'stainedglass') {
          this.drawStainedGlassNote(
            ctx,
            nx,
            yTop,
            nw,
            clampedH,
            bar.color,
            bar.endTime === null,
            scale,
            renderConfig
          );
        } else if (config.layoutMode === 'inkwash') {
          this.drawInkBrushNote(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            bar.color,
            bar.endTime === null,
            liveTime,
            displayMidi,
            scale,
            renderConfig
          );
        } else {
          this.drawGlowingNoteBar(ctx, nx, yTop, nw, clampedH, bar.color, bar.endTime === null, scale, renderConfig);
        }
      }
    }

    if (showNoteBars && config.layoutMode === 'constellation' && liveConstellationNodes.length > 0) {
      this.drawConstellationLayer(ctx, liveConstellationNodes, scale, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'lightning') {
      this.drawLightningArcLayer(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'ribbon') {
      this.drawSilkRibbonPlumes(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'laser') {
      this.drawConcertLaserStage(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'stainedglass') {
      this.drawStainedGlassShafts(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'inkwash') {
      this.drawInkBloomLayer(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
    }

    if (
      particlesEnabled &&
      config.lightBeamEnabled &&
      config.layoutMode !== 'radial' &&
      config.layoutMode !== 'orbit' &&
      config.layoutMode !== 'tunnel' &&
      config.layoutMode !== 'kaleidoscope' &&
      config.layoutMode !== 'vortex' &&
      config.layoutMode !== 'helix'
    ) {
      if (config.layoutMode === 'scroll') {
        this.drawHorizontalLightBeams(ctx, keyMap, width, height, strikeX, scale, config);
      } else {
        this.drawLightBeams(ctx, keyMap, width, strikeY, scale, config);
      }
    }

    if (!isTeaching) {
      if (config.layoutMode === 'radial') {
        this.drawRadialRing(ctx, keys, minMidi, maxMidi, width, height, scale, renderConfig);
      } else if (config.layoutMode === 'orbit') {
        this.drawOrbitGuidesAndMeridian(ctx, keys, minMidi, maxMidi, width, height, scale, renderConfig);
      } else if (config.layoutMode === 'tunnel') {
        this.drawTunnelGuidesAndRing(ctx, keys, minMidi, maxMidi, width, height, scale, renderConfig);
      } else if (config.layoutMode === 'kaleidoscope') {
        this.drawKaleidoscopeStage(ctx, liveKaleidoNotes, width, height, scale, liveTime, renderConfig);
      } else if (config.layoutMode === 'vortex') {
        this.drawVortexGuidesAndCore(ctx, width, height, scale, liveTime, renderConfig);
      } else if (config.layoutMode === 'helix') {
        this.drawHelixStage(ctx, minMidi, maxMidi, width, height, scale, liveTime, renderConfig);
      } else if (config.layoutMode === 'scroll') {
        this.drawVerticalStrikeHorizon(ctx, height, strikeX, scale, renderConfig);
      } else if (config.layoutMode === 'ripple') {
        this.drawRippleSurface(ctx, keyMap, width, strikeY, scale, liveTime, renderConfig);
      } else {
        this.drawStrikeHorizon(ctx, width, strikeY, scale, renderConfig);
      }
    }

    if (particlesEnabled) {
      this.updateAndDrawShockwaves(ctx, scale, clampedDt);
      this.updateAndDrawParticles(ctx, scale, clampedDt, config);
    }

    // Canvas-native Teaching Score & Chord Widgets (included in exports)
    drawTeachingWidgetsOnCanvas(
      ctx,
      width,
      height,
      config,
      loopParsedMidi ?? null,
      loopTime,
      liveTeachingState
    );

    // Keyboard & active key labels are completely independent of particlesEnabled
    if (usesBottomKeyboard && keyboardHeight > 0) {
      this.drawPianoKeyboard(ctx, keys, width, height, keyboardHeight, strikeY, scale, config);
      if (config.showKeyLabels ?? true) {
        this.drawActiveKeyLabels(ctx, keys, keyMap, width, strikeY, scale, config);
      }
    } else if (usesLeftKeyboard && leftKeyboardWidth > 0) {
      this.drawVerticalPianoKeyboard(ctx, keys, leftKeyboardWidth, height, scale, config);
      if (config.showKeyLabels ?? true) {
        this.drawVerticalActiveKeyLabels(ctx, keys, keyMap, width, height, strikeX, scale, config);
      }
    }

    this.drawHandPipOverlay(
      ctx,
      width,
      height,
      pipVideo,
      config.handPip,
      usesBottomKeyboard ? keyboardHeight : 0
    );

    this.drawCreatorPackagingOverlays(
      ctx,
      width,
      height,
      config,
      loopTime,
      usesBottomKeyboard ? keyboardHeight : 0
    );
  }

  public renderFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    parsedMidi: ParsedMidi,
    config: VisualizerConfig,
    songTime: number,
    dt: number,
    isSeeking = false,
    practiceOverlay?: PracticeRenderOverlay,
    pipVideo?: HTMLVideoElement | null
  ): void {
    const scale = width / 1920; // Normalized so 720p, 1080p, 2K, 4K have identical composition
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const isTeaching = config.layoutMode === 'teaching';
    const showNoteBars = isTeaching ? false : (config.showNoteBars ?? true);
    const particlesEnabled = !isTeaching;
    if (!particlesEnabled) {
      this.particles = [];
      this.shockwaves = [];
    }
    const renderConfig: VisualizerConfig = particlesEnabled
      ? config
      : {
          ...config,
          ambientDustEnabled: false,
          shockwaveEnabled: false,
          lightBeamEnabled: false,
          noteGlowIntensity: 0,
        };

    // Detect jump/seek to clear stale triggered note cache
    if (isSeeking || Math.abs(songTime - this.lastTime) > 0.35 || songTime < this.lastTime - 0.05) {
      this.triggeredNotes.clear();
      if (Math.abs(songTime - this.lastTime) > 0.5) {
        this.particles = [];
        this.shockwaves = [];
        this.keyStates.clear();
      }
    }
    this.lastTime = songTime;

    // Visual-only fingering transposition offset (audio & MIDI data stay untouched)
    const visualShift = getVisualSemitoneShift(config);
    if (this.lastVisualShift !== null && this.lastVisualShift !== visualShift) {
      this.keyStates.clear();
    }
    this.lastVisualShift = visualShift;

    const { minMidi, maxMidi } = this.resolvePitchWindow(config, visualShift, parsedMidi);
    const { keys, keyMap } = this.getCachedKeyGeometries(minMidi, maxMidi);

    // 1. Background stage (pure solid by default, or cached TPDF-dithered + micro-grain backdrop)
    this.drawStageBackground(ctx, width, height, config, particlesEnabled, songTime);

    // 2. Ambient dust
    if (particlesEnabled && config.ambientDustEnabled) {
      this.updateAndDrawDust(ctx, width, height, scale, clampedDt, config, songTime);
    }

    // Geometry landmarks
    const {
      usesBottomKeyboard,
      usesLeftKeyboard,
      keyboardHeight,
      leftKeyboardWidth,
      strikeX,
      strikeY,
    } = this.getLayoutGeometry(width, height, config);

    // Decay existing key states
    const decayRate = 4.2 * config.decaySpeed;
    this.keyStates.forEach((state, midi) => {
      state.intensity = Math.max(0, state.intensity - clampedDt * decayRate);
      state.beamAlpha = Math.max(0, state.beamAlpha - clampedDt * decayRate * 0.75);
      if (state.intensity <= 0.005 && state.beamAlpha <= 0.005) {
        this.keyStates.delete(midi);
      }
    });

    this.lastHelixTimeSec = songTime;

    // 3. Draw background lane guides or aurora/vibrating strings
    if (showNoteBars) {
      if (config.layoutMode === 'aurora') {
        this.drawAuroraStrings(ctx, keys, width, strikeY, scale, config);
      } else if (config.layoutMode === 'strings') {
        this.drawVibratingStrings(ctx, keys, width, strikeY, scale, songTime, renderConfig);
      } else if (config.layoutMode === 'spectrum') {
        this.drawSpectrumRidges(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
      } else if (config.layoutMode === 'stainedglass') {
        this.drawStainedGlassBackdrop(ctx, keyMap, width, strikeY, scale, renderConfig);
      } else if (config.layoutMode === 'inkwash') {
        this.drawInkWashBackdrop(ctx, width, strikeY, scale, songTime, renderConfig);
      } else if (config.layoutMode === 'scroll') {
        this.drawHorizontalLaneGuides(ctx, keys, width, height, strikeX, scale);
      } else if (config.layoutMode === 'cascade') {
        this.drawCascadeGuides(ctx, keys, width, strikeY, scale);
      } else if (
        config.layoutMode === 'waterfall' ||
        config.layoutMode === 'fountain' ||
        config.layoutMode === 'constellation' ||
        config.layoutMode === 'prism' ||
        config.layoutMode === 'ripple' ||
        config.layoutMode === 'lightning' ||
        config.layoutMode === 'fireworks' ||
        config.layoutMode === 'ribbon' ||
        config.layoutMode === 'laser'
      ) {
        // Subtle octave vertical hairlines
        ctx.strokeStyle = 'rgba(255,255,255,0.03)';
        ctx.lineWidth = Math.max(1, 1 * scale);
        for (const k of keys) {
          if (!k.isBlack && k.midi % 12 === 0) {
            const lx = k.x * width;
            ctx.beginPath();
            ctx.moveTo(lx, 0);
            ctx.lineTo(lx, strikeY);
            ctx.stroke();
          }
        }
      }
    }

    // 4. Process notes & render note bodies
    const fallSpeedPx = config.noteFallSpeed * scale;
    const angSpeed = (config.noteFallSpeed / 360) * 1.15;
    const visibleLeadTime =
      config.layoutMode === 'mirror'
        ? (height * 0.5) / fallSpeedPx + 0.4
        : config.layoutMode === 'radial'
        ? (Math.min(width, height) * 0.36) / fallSpeedPx + 0.4
        : config.layoutMode === 'tunnel' ||
          config.layoutMode === 'kaleidoscope' ||
          config.layoutMode === 'vortex'
        ? (Math.min(width, height) * 0.35) / fallSpeedPx + 0.45
        : config.layoutMode === 'helix'
        ? (height * 0.46) / fallSpeedPx + 0.4
        : config.layoutMode === 'orbit'
        ? (Math.PI * 1.65) / angSpeed + 0.3
        : config.layoutMode === 'scroll'
        ? (width - strikeX) / fallSpeedPx + 0.4
        : config.layoutMode === 'fountain'
        ? 0.45
        : strikeY / fallSpeedPx + 0.4;

    const afterTrailTime =
      config.layoutMode === 'fountain'
        ? strikeY / fallSpeedPx + 0.5
        : config.layoutMode === 'fireworks'
        ? 1.2
        : 0.15;

    const activeNotes: MidiNote[] = [];
    const constellationNodes: {
      x: number;
      y: number;
      time: number;
      color: string;
      isActive: boolean;
      tailLen: number;
      dimmed: boolean;
    }[] = [];
    const kaleidoNotes: {
      midi: number;
      normDist: number;
      tailNorm: number;
      color: string;
      isActive: boolean;
      dimmed?: boolean;
    }[] = [];

    const notesArr = parsedMidi.notes;
    const maxNoteDur = this.getMaxNoteDuration(parsedMidi);

    // Binary search first note that could still be visible in [songTime - afterTrailTime, songTime + visibleLeadTime]
    const minStartTime = songTime - afterTrailTime - maxNoteDur - 0.05;
    const startIdx = this.findFirstCandidateNoteIndex(notesArr, minStartTime);

    for (let i = startIdx; i < notesArr.length; i++) {
      const note = notesArr[i];
      const noteEnd = note.time + note.duration;

      if (note.time > songTime + visibleLeadTime) break;
      if (noteEnd < songTime - afterTrailTime) continue;

      const isCurrentlyActive = songTime >= note.time && songTime <= noteEnd;
      const displayMidi = note.midi + visualShift;
      const color = this.resolveNoteColor(note, displayMidi, config);
      const geom = keyMap.get(displayMidi);
      if (!geom) continue;

      const isAccompaniment =
        Boolean(practiceOverlay?.dimAccompanimentHand) &&
        practiceOverlay?.activeHand !== 'both' &&
        note.hand !== practiceOverlay?.activeHand;

      // Update active key state & trigger particle burst on strike
      if (isCurrentlyActive && !isAccompaniment) {
        activeNotes.push(note);
        const effVel = Math.min(1.4, note.velocity * config.velocitySensitivity);
        const existing = this.keyStates.get(displayMidi);
        this.keyStates.set(displayMidi, {
          intensity: Math.max(existing?.intensity ?? 0, Math.min(1, 0.55 + effVel * 0.45)),
          color,
          beamAlpha: Math.max(existing?.beamAlpha ?? 0, Math.min(1, 0.35 + effVel * 0.55)),
          originalMidi: note.midi,
        });

        if (!this.triggeredNotes.has(note.id) && note.velocity >= config.triggerThreshold) {
          this.triggeredNotes.add(note.id);
          if (particlesEnabled) {
            this.spawnNoteBurst(
              note,
              displayMidi,
              geom,
              minMidi,
              maxMidi,
              color,
              width,
              height,
              strikeX,
              strikeY,
              scale,
              config
            );
          }
        }

        // Gentle continuous emission while holding long notes (ember sustain)
        if (particlesEnabled) {
          const emitProb = Math.min(0.65, 0.18 * config.particleDensity * clampedDt * 60);
          if (Math.random() < emitProb && this.particles.length < 2400) {
            this.spawnSustainSpark(
              displayMidi,
              geom,
              minMidi,
              maxMidi,
              color,
              width,
              height,
              strikeX,
              strikeY,
              scale,
              config
            );
          }
        }
      }

      // Draw note bar depending on layout (skipped when showNoteBars is false / teaching mode)
      if (!showNoteBars) continue;
      if (isAccompaniment) {
        ctx.save();
        ctx.globalAlpha = 0.25;
      }

      if (config.layoutMode === 'waterfall' || config.layoutMode === 'aurora') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(6 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        const clampedH = clampedBottom - yTop;
        if (clampedH > 0) {
          const pad = geom.w * width * 0.08;
          const nx = geom.x * width + pad;
          const nw = Math.max(3 * scale, geom.w * width - pad * 2);
          this.drawGlowingNoteBar(ctx, nx, yTop, nw, clampedH, color, isCurrentlyActive, scale, renderConfig);
        }
      } else if (config.layoutMode === 'fountain') {
        const pad = geom.w * width * 0.08;
        const nx = geom.x * width + pad;
        const nw = Math.max(3 * scale, geom.w * width - pad * 2);

        if (note.time > songTime) {
          // Subtle anticipation pulse at the strike line right before eruption
          const prep = 1 - Math.min(1, (note.time - songTime) / 0.45);
          if (prep > 0.05) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = rgbaFromHex(color, prep * 0.5);
            const r = (4 + prep * 5) * scale;
            ctx.beginPath();
            ctx.arc(geom.centerX * width, strikeY - 2 * scale, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        } else {
          const yTop = strikeY - (songTime - note.time) * fallSpeedPx;
          const yBottom =
            songTime <= noteEnd ? strikeY : strikeY - (songTime - noteEnd) * fallSpeedPx;
          const clampedTop = Math.max(-20, yTop);
          const clampedBottom = Math.min(strikeY, yBottom);
          const clampedH = clampedBottom - clampedTop;
          if (clampedH > 0 && clampedBottom > 0) {
            const fadeAlpha = Math.max(0.15, Math.min(1, clampedBottom / Math.max(1, strikeY * 0.55)));
            ctx.save();
            ctx.globalAlpha = (isAccompaniment ? 0.25 : 1) * fadeAlpha;
            this.drawGlowingNoteBar(
              ctx,
              nx,
              clampedTop,
              nw,
              Math.max(5 * scale, clampedH),
              color,
              isCurrentlyActive,
              scale,
              renderConfig
            );
            ctx.restore();
          }
        }
      } else if (config.layoutMode === 'constellation') {
        const yPos = strikeY - Math.max(0, note.time - songTime) * fallSpeedPx;
        if (yPos <= strikeY + 4 && yPos >= -40) {
          constellationNodes.push({
            x: geom.centerX * width,
            y: yPos,
            time: note.time,
            color,
            isActive: isCurrentlyActive,
            tailLen: Math.min(strikeY * 0.35, Math.max(8 * scale, note.duration * fallSpeedPx * 0.65)),
            dimmed: isAccompaniment,
          });
        }
      } else if (config.layoutMode === 'mirror') {
        const isTop = note.hand === 'right';
        const distFromStart = (note.time - songTime) * fallSpeedPx;
        const barLen = Math.max(6 * scale, note.duration * fallSpeedPx);
        const pad = geom.w * width * 0.08;
        const nx = geom.x * width + pad;
        const nw = Math.max(3 * scale, geom.w * width - pad * 2);

        if (isTop) {
          const yBottom = strikeY - distFromStart;
          const yTop = yBottom - barLen;
          const clampedBottom = Math.min(strikeY, yBottom);
          const clampedH = clampedBottom - yTop;
          if (clampedH > 0) {
            this.drawGlowingNoteBar(ctx, nx, yTop, nw, clampedH, color, isCurrentlyActive, scale, renderConfig);
          }
        } else {
          const yTop = strikeY + distFromStart;
          const yBottom = yTop + barLen;
          const clampedTop = Math.max(strikeY, yTop);
          const clampedH = yBottom - clampedTop;
          if (clampedH > 0) {
            this.drawGlowingNoteBar(ctx, nx, clampedTop, nw, clampedH, color, isCurrentlyActive, scale, renderConfig);
          }
        }
      } else if (config.layoutMode === 'radial') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const baseRadius = Math.min(width, height) * 0.19;
        const outerLimit = Math.min(width, height) * 0.48;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const angle = -Math.PI * 0.85 + normPos * Math.PI * 1.7;
        const rHead = baseRadius + (note.time - songTime) * fallSpeedPx * 0.72;
        const rTail = rHead + note.duration * fallSpeedPx * 0.72;
        const rClampedHead = Math.max(baseRadius, rHead);
        if (rClampedHead < outerLimit && rTail > baseRadius) {
          const x1 = cx + Math.cos(angle) * rClampedHead;
          const y1 = cy + Math.sin(angle) * rClampedHead;
          const x2 = cx + Math.cos(angle) * Math.min(outerLimit, rTail);
          const y2 = cy + Math.sin(angle) * Math.min(outerLimit, rTail);
          ctx.save();
          const coreW = Math.max(4 * scale, 8 * scale);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          this.drawStrokeOuterGlow(ctx, coreW, color, isCurrentlyActive, scale, renderConfig.noteGlowIntensity);
          ctx.strokeStyle = isCurrentlyActive ? '#FFFFFF' : color;
          ctx.lineWidth = coreW;
          ctx.stroke();
          ctx.restore();
        }
      } else if (config.layoutMode === 'orbit') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const minR = Math.min(width, height) * 0.11;
        const maxR = Math.min(width, height) * 0.45;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const r = minR + normPos * (maxR - minR);
        const headAngle = -Math.PI * 0.5 + (note.time - songTime) * angSpeed;
        const tailAngle = headAngle + Math.max(0.06, note.duration * angSpeed);
        const drawStart = Math.max(-Math.PI * 0.5, headAngle);
        const drawEnd = Math.min(-Math.PI * 0.5 + Math.PI * 1.65, tailAngle);
        if (drawEnd > drawStart) {
          this.drawOrbitArc(ctx, cx, cy, r, drawStart, drawEnd, color, isCurrentlyActive, scale, renderConfig);
        }
      } else if (config.layoutMode === 'scroll') {
        const xLeft = strikeX + (note.time - songTime) * fallSpeedPx;
        const barW = Math.max(6 * scale, note.duration * fallSpeedPx);
        const clampedLeft = Math.max(strikeX, xLeft);
        const clampedW = xLeft + barW - clampedLeft;
        if (clampedW > 0 && clampedLeft < width + 20) {
          const pad = geom.w * height * 0.08;
          const ny = (1 - geom.x - geom.w) * height + pad;
          const nh = Math.max(3 * scale, geom.w * height - pad * 2);
          this.drawGlowingNoteBar(ctx, clampedLeft, ny, clampedW, nh, color, isCurrentlyActive, scale, renderConfig);
        }
      } else if (config.layoutMode === 'tunnel') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const innerR = Math.min(width, height) * 0.1;
        const outerR = Math.min(width, height) * 0.45;
        const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
        const angle = -Math.PI * 0.5 + (normPos - 0.5) * Math.PI * 1.92;
        const pHead = 1 - Math.max(0, note.time - songTime) / Math.max(0.2, visibleLeadTime);
        const pTail = 1 - Math.max(0, noteEnd - songTime) / Math.max(0.2, visibleLeadTime);
        const perspHead = Math.pow(Math.max(0, Math.min(1, pHead)), 1.55);
        const perspTail = Math.pow(Math.max(0, Math.min(1, pTail)), 1.55);
        const rOuter = innerR + perspHead * (outerR - innerR);
        const rInner = innerR + perspTail * (outerR - innerR);
        if (rOuter > innerR + 2 * scale && rInner < outerR) {
          this.drawTunnelBeam(
            ctx,
            cx,
            cy,
            angle,
            rInner,
            rOuter,
            innerR,
            outerR,
            color,
            isCurrentlyActive,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'cascade') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(6 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          const pad = geom.w * width * 0.08;
          const nx = geom.x * width + pad;
          const nw = Math.max(3 * scale, geom.w * width - pad * 2);
          this.drawCascadeRibbon(
            ctx,
            nx,
            nw,
            yTop,
            clampedBottom,
            strikeY,
            0.55,
            color,
            isCurrentlyActive,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'ripple') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(12 * scale, note.duration * fallSpeedPx * 0.85);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          this.drawRippleDrop(ctx, geom.centerX * width, yTop, clampedBottom, color, isCurrentlyActive, scale);
        }
      } else if (config.layoutMode === 'prism') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(8 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        const clampedH = clampedBottom - yTop;
        if (clampedH > 0) {
          const pad = geom.w * width * 0.08;
          const nx = geom.x * width + pad;
          const nw = Math.max(4 * scale, geom.w * width - pad * 2);
          this.drawPrismMatrixBar(ctx, nx, yTop, nw, clampedH, color, isCurrentlyActive, scale, renderConfig);
        }
      } else if (config.layoutMode === 'strings') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(10 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          const nw = Math.max(4 * scale, geom.w * width * 0.78);
          this.drawStringPluckNote(ctx, geom.centerX * width, nw, yTop, clampedBottom, color, isCurrentlyActive, scale, renderConfig);
        }
      } else if (config.layoutMode === 'lightning') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(10 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          this.drawLightningNoteSpear(ctx, geom.centerX * width, yTop, clampedBottom, color, isCurrentlyActive, songTime, displayMidi, scale, renderConfig);
        }
      } else if (config.layoutMode === 'spectrum') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(8 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        const clampedH = clampedBottom - yTop;
        if (clampedH > 0) {
          const pad = geom.w * width * 0.1;
          const nx = geom.x * width + pad;
          const nw = Math.max(3 * scale, geom.w * width - pad * 2);
          this.drawSpectrumNoteBar(ctx, nx, yTop, nw, clampedH, color, isCurrentlyActive, scale, renderConfig);
        }
      } else if (config.layoutMode === 'kaleidoscope') {
        const leadWindow = Math.max(0.4, visibleLeadTime);
        const normDist = Math.max(0, Math.min(1, (note.time - songTime) / leadWindow));
        const tailNorm = Math.max(normDist + 0.03, Math.min(1.05, (noteEnd - songTime) / leadWindow));
        if (tailNorm > 0 && normDist <= 1) {
          kaleidoNotes.push({
            midi: displayMidi,
            normDist,
            tailNorm,
            color,
            isActive: isCurrentlyActive,
            dimmed: isAccompaniment,
          });
        }
      } else if (config.layoutMode === 'fireworks') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(8 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop && note.time >= songTime - 0.04) {
          const nw = Math.max(4 * scale, geom.w * width * 0.72);
          this.drawFireworkComet(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            color,
            isCurrentlyActive,
            scale,
            renderConfig
          );
        }
        const burstAge = songTime - note.time;
        if (burstAge >= 0 && burstAge <= 1.15) {
          const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
          this.drawFireworkBurst(
            ctx,
            geom.centerX * width,
            strikeY,
            normPos,
            color,
            burstAge,
            note.midi,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'vortex') {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const innerR = Math.min(width, height) * 0.11;
        const outerR = Math.min(width, height) * 0.46;
        const leadWindow = Math.max(0.45, visibleLeadTime);
        const pHead = Math.max(0, (note.time - songTime) / leadWindow);
        const pTail = Math.min(1.05, Math.max(pHead + 0.035, (noteEnd - songTime) / leadWindow));
        if (pTail > 0 && pHead <= 1) {
          const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
          this.drawVortexSpiralNote(
            ctx,
            cx,
            cy,
            innerR,
            outerR,
            normPos,
            pHead,
            pTail,
            color,
            isCurrentlyActive,
            songTime,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'ribbon') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(12 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          const nw = Math.max(4 * scale, geom.w * width * 0.9);
          this.drawSilkRibbonNote(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            color,
            isCurrentlyActive,
            songTime,
            displayMidi,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'laser') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(10 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          const nw = Math.max(3 * scale, geom.w * width * 0.85);
          this.drawLaserNeedleNote(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            color,
            isCurrentlyActive,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'stainedglass') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(10 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        const clampedH = clampedBottom - yTop;
        if (clampedH > 0) {
          const pad = geom.w * width * 0.06;
          const nx = geom.x * width + pad;
          const nw = Math.max(4 * scale, geom.w * width - pad * 2);
          this.drawStainedGlassNote(
            ctx,
            nx,
            yTop,
            nw,
            clampedH,
            color,
            isCurrentlyActive,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'inkwash') {
        const yBottom = strikeY - (note.time - songTime) * fallSpeedPx;
        const barH = Math.max(12 * scale, note.duration * fallSpeedPx);
        const yTop = yBottom - barH;
        const clampedBottom = Math.min(strikeY, yBottom);
        if (clampedBottom > yTop) {
          const nw = Math.max(4 * scale, geom.w * width * 0.92);
          this.drawInkBrushNote(
            ctx,
            geom.centerX * width,
            nw,
            yTop,
            clampedBottom,
            color,
            isCurrentlyActive,
            songTime,
            displayMidi,
            scale,
            renderConfig
          );
        }
      } else if (config.layoutMode === 'helix') {
        const leadWindow = Math.max(0.45, visibleLeadTime);
        const pHead = Math.max(0, (note.time - songTime) / leadWindow);
        const pTail = Math.min(1.05, Math.max(pHead + 0.055, (noteEnd - songTime) / leadWindow));
        if (pTail > 0 && pHead <= 1) {
          const normPos = (displayMidi - minMidi) / Math.max(1, maxMidi - minMidi);
          const strand = note.hand === 'right' ? 0 : 1;
          this.drawHelixNote(
            ctx,
            width,
            height,
            normPos,
            strand,
            pHead,
            pTail,
            color,
            isCurrentlyActive,
            songTime,
            scale,
            renderConfig
          );
        }
      }

      if (isAccompaniment) {
        ctx.restore();
      }
    }

    if (showNoteBars && config.layoutMode === 'constellation' && constellationNodes.length > 0) {
      this.drawConstellationLayer(ctx, constellationNodes, scale, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'lightning') {
      this.drawLightningArcLayer(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'ribbon') {
      this.drawSilkRibbonPlumes(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'laser') {
      this.drawConcertLaserStage(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'stainedglass') {
      this.drawStainedGlassShafts(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
    }
    if (showNoteBars && config.layoutMode === 'inkwash') {
      this.drawInkBloomLayer(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
    }

    // Practice overlay: force-highlight waited targets & user held keys
    if (practiceOverlay) {
      for (const rawTarget of practiceOverlay.waitTargetMidis) {
        const displayMidi = rawTarget + visualShift;
        const isMatched = practiceOverlay.matchedTargetMidis.includes(rawTarget);
        const existing = this.keyStates.get(displayMidi);
        this.keyStates.set(displayMidi, {
          intensity: Math.max(existing?.intensity ?? 0, isMatched ? 0.95 : 0.72),
          color: isMatched ? '#34D399' : '#F2B705',
          beamAlpha: isMatched ? 0.75 : 0.45,
          originalMidi: rawTarget,
        });
      }
      practiceOverlay.userHeldMidis.forEach((isCorrect, rawMidi) => {
        const displayMidi = rawMidi + visualShift;
        this.keyStates.set(displayMidi, {
          intensity: 0.95,
          color: isCorrect ? '#34D399' : '#F43F5E',
          beamAlpha: 0.7,
          originalMidi: rawMidi,
        });
      });
    }

    // 5. Light beams & strike horizon glow
    if (
      particlesEnabled &&
      config.lightBeamEnabled &&
      config.layoutMode !== 'radial' &&
      config.layoutMode !== 'orbit' &&
      config.layoutMode !== 'tunnel' &&
      config.layoutMode !== 'kaleidoscope' &&
      config.layoutMode !== 'vortex' &&
      config.layoutMode !== 'helix'
    ) {
      if (config.layoutMode === 'scroll') {
        this.drawHorizontalLightBeams(ctx, keyMap, width, height, strikeX, scale, config);
      } else {
        this.drawLightBeams(ctx, keyMap, width, strikeY, scale, config);
      }
    }

    if (!isTeaching) {
      if (config.layoutMode === 'radial') {
        this.drawRadialRing(ctx, keys, minMidi, maxMidi, width, height, scale, renderConfig);
      } else if (config.layoutMode === 'orbit') {
        this.drawOrbitGuidesAndMeridian(ctx, keys, minMidi, maxMidi, width, height, scale, renderConfig);
      } else if (config.layoutMode === 'tunnel') {
        this.drawTunnelGuidesAndRing(ctx, keys, minMidi, maxMidi, width, height, scale, renderConfig);
      } else if (config.layoutMode === 'kaleidoscope') {
        this.drawKaleidoscopeStage(ctx, kaleidoNotes, width, height, scale, songTime, renderConfig);
      } else if (config.layoutMode === 'vortex') {
        this.drawVortexGuidesAndCore(ctx, width, height, scale, songTime, renderConfig);
      } else if (config.layoutMode === 'helix') {
        this.drawHelixStage(ctx, minMidi, maxMidi, width, height, scale, songTime, renderConfig);
      } else if (config.layoutMode === 'scroll') {
        this.drawVerticalStrikeHorizon(ctx, height, strikeX, scale, renderConfig);
      } else if (config.layoutMode === 'ripple') {
        this.drawRippleSurface(ctx, keyMap, width, strikeY, scale, songTime, renderConfig);
      } else {
        this.drawStrikeHorizon(ctx, width, strikeY, scale, renderConfig);
      }
    }

    // 6. Shockwaves & Particles (Additive Glow Layer)
    if (particlesEnabled) {
      this.updateAndDrawShockwaves(ctx, scale, clampedDt);
      this.updateAndDrawParticles(ctx, scale, clampedDt, config);
    }

    // 6.5 Canvas-native Teaching Score & Chord Widgets (captured in Studio & MP4 exports)
    drawTeachingWidgetsOnCanvas(ctx, width, height, config, parsedMidi, songTime);

    // 7. Piano Keyboard & Key Labels (completely independent of particlesEnabled)
    if (usesBottomKeyboard && keyboardHeight > 0) {
      this.drawPianoKeyboard(ctx, keys, width, height, keyboardHeight, strikeY, scale, config);
      if (config.showKeyLabels ?? true) {
        this.drawActiveKeyLabels(ctx, keys, keyMap, width, strikeY, scale, config);
      }
    } else if (usesLeftKeyboard && leftKeyboardWidth > 0) {
      this.drawVerticalPianoKeyboard(ctx, keys, leftKeyboardWidth, height, scale, config);
      if (config.showKeyLabels ?? true) {
        this.drawVerticalActiveKeyLabels(ctx, keys, keyMap, width, height, strikeX, scale, config);
      }
    }

    // 8. Real-Hand Video / Webcam PiP Overlay
    this.drawHandPipOverlay(
      ctx,
      width,
      height,
      pipVideo,
      config.handPip,
      usesBottomKeyboard ? keyboardHeight : 0
    );

    // 9. Creator Packaging Overlays (Title/Credits Card & optional Brand Badge)
    this.drawCreatorPackagingOverlays(
      ctx,
      width,
      height,
      config,
      songTime,
      usesBottomKeyboard ? keyboardHeight : 0
    );
  }

  private drawHandPipOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    pipVideo: HTMLVideoElement | null | undefined,
    pipConfig: VisualizerConfig['handPip'],
    bottomKeyboardHeight: number
  ): void {
    if (!pipConfig?.enabled || !pipVideo) return;
    if (pipVideo.readyState < 2 || pipVideo.videoWidth <= 0 || pipVideo.videoHeight <= 0) return;

    const vw = pipVideo.videoWidth;
    const vh = pipVideo.videoHeight;
    const availH = Math.max(80, height - bottomKeyboardHeight);
    const scaleVal = Math.max(0.18, Math.min(0.55, pipConfig.scale ?? 0.3));
    const opacity = Math.max(0.25, Math.min(1, pipConfig.opacity ?? 0.96));
    const position = pipConfig.position ?? 'top-right';
    const unit = Math.min(width, height);
    const s = Math.max(0.45, unit / 1080);

    let boxX = 0;
    let boxY = 0;
    let boxW = 0;
    let boxH = 0;
    let radius = 0;

    if (position === 'top-band') {
      boxX = 0;
      boxY = 0;
      boxW = width;
      boxH = Math.round(Math.max(72, Math.min(availH * 0.62, height * scaleVal)));
      radius = 0;
    } else {
      const videoAspect = Math.max(0.55, Math.min(2.35, vw / vh));
      boxW = Math.round(width * Math.min(0.48, scaleVal));
      boxH = Math.round(boxW / videoAspect);
      const maxCornerH = Math.round(availH * 0.56);
      if (boxH > maxCornerH) {
        boxH = maxCornerH;
        boxW = Math.round(boxH * videoAspect);
      }
      const margin = Math.round(Math.max(12, 24 * s));
      radius = Math.round(Math.max(8, 16 * s));
      if (position === 'top-left') {
        boxX = margin;
        boxY = margin;
      } else if (position === 'top-right') {
        boxX = width - boxW - margin;
        boxY = margin;
      } else {
        boxX = width - boxW - margin;
        boxY = Math.max(margin, height - bottomKeyboardHeight - boxH - margin);
      }
    }

    if (boxW <= 4 || boxH <= 4) return;

    // Cover-fit source crop so video fills target box cleanly without distortion
    const srcAspect = vw / vh;
    const dstAspect = boxW / boxH;
    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;
    if (srcAspect > dstAspect) {
      sw = vh * dstAspect;
      sx = (vw - sw) * 0.5;
    } else {
      sh = vw / dstAspect;
      sy = (vh - sh) * 0.5;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    // Subtle elevation halo for floating corner PiP (zero shadowBlur)
    if (position !== 'top-band') {
      const p1 = Math.round(10 * s);
      const p2 = Math.round(5 * s);
      const oy = Math.round(5 * s);
      roundRectPath(ctx, boxX - p1, boxY - p1 + oy, boxW + p1 * 2, boxH + p1 * 2, radius + p1 * 0.6);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fill();
      roundRectPath(ctx, boxX - p2, boxY - p2 + oy * 0.6, boxW + p2 * 2, boxH + p2 * 2, radius + p2 * 0.5);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.fill();
      roundRectPath(ctx, boxX, boxY, boxW, boxH, radius);
      ctx.fillStyle = 'rgba(6, 7, 12, 0.9)';
      ctx.fill();
    }

    // Clip frame
    ctx.beginPath();
    if (radius > 0) {
      roundRectPath(ctx, boxX, boxY, boxW, boxH, radius);
    } else {
      ctx.rect(boxX, boxY, boxW, boxH);
    }
    ctx.clip();

    ctx.globalAlpha = opacity;
    if (pipConfig.mirror) {
      ctx.translate(boxX + boxW, boxY);
      ctx.scale(-1, 1);
      ctx.drawImage(pipVideo, sx, sy, sw, sh, 0, 0, boxW, boxH);
    } else {
      ctx.drawImage(pipVideo, sx, sy, sw, sh, boxX, boxY, boxW, boxH);
    }

    // Top-band subtle bottom vignette into stage
    if (position === 'top-band') {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      const gradH = Math.round(Math.min(36 * s, boxH * 0.25));
      const fadeGrad = ctx.createLinearGradient(0, boxY + boxH - gradH, 0, boxY + boxH);
      fadeGrad.addColorStop(0, 'rgba(8, 9, 13, 0)');
      fadeGrad.addColorStop(1, 'rgba(8, 9, 13, 0.72)');
      ctx.fillStyle = fadeGrad;
      ctx.fillRect(0, boxY + boxH - gradH, boxW, gradH);
    }

    ctx.restore();

    // Crisp border / bottom separator
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    if (position === 'top-band') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = Math.max(1, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(0, boxY + boxH);
      ctx.lineTo(width, boxY + boxH);
      ctx.stroke();
    } else {
      roundRectPath(ctx, boxX, boxY, boxW, boxH, radius);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = Math.max(1.2, 1.8 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCreatorPackagingOverlays(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    config: VisualizerConfig,
    songTime: number,
    bottomKeyboardHeight: number
  ): void {
    const pkg = config.creatorPackaging;
    if (!pkg) return;

    const unit = Math.min(width, height);
    const s = Math.max(0.42, unit / 1080);

    // 1. Title / Credits Card
    const card = pkg.titleCard;
    if (card?.enabled && (card.title.trim() || card.subtitle.trim())) {
      let fadeAlpha = Math.max(0.25, Math.min(1, card.opacity ?? 0.92));
      const fadeAfter = card.fadeAfterSec ?? 0;
      if (fadeAfter > 0 && songTime > fadeAfter) {
        const fadeDur = 1.6;
        const p = Math.min(1, (songTime - fadeAfter) / fadeDur);
        fadeAlpha *= Math.pow(1 - p, 2);
      }
      if (fadeAlpha > 0.015) {
        const titleText = card.title.trim();
        const subText = card.subtitle.trim();
        const titleSize = Math.round(34 * s);
        const subSize = Math.round(18 * s);
        const padX = Math.round(24 * s);
        const padY = Math.round(16 * s);
        const accentW = Math.max(3, Math.round(4 * s));
        const gapY = titleText && subText ? Math.round(8 * s) : 0;

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = fadeAlpha;

        ctx.font = `700 ${titleSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
        const titleW = titleText ? ctx.measureText(titleText).width : 0;
        ctx.font = `500 ${subSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
        const subW = subText ? ctx.measureText(subText).width : 0;

        const maxBoxW = Math.min(width * 0.78, Math.max(titleW, subW) + padX * 2 + accentW + 14 * s);
        const boxH =
          padY * 2 + (titleText ? titleSize * 1.15 : 0) + gapY + (subText ? subSize * 1.2 : 0);
        const margin = Math.round(28 * s);

        let boxX = margin;
        let boxY = margin;
        if (card.position === 'top-center') {
          boxX = (width - maxBoxW) * 0.5;
          boxY = margin;
        } else if (card.position === 'bottom-left') {
          boxX = margin;
          boxY = Math.max(margin, height - bottomKeyboardHeight - boxH - Math.round(24 * s));
        }

        // Translucent dark-glass plaque
        roundRectPath(ctx, boxX, boxY, maxBoxW, boxH, Math.round(14 * s));
        ctx.fillStyle = 'rgba(8, 10, 16, 0.72)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = Math.max(1, 1.4 * s);
        ctx.stroke();

        // Warm accent bar on left edge
        roundRectPath(
          ctx,
          boxX + Math.round(12 * s),
          boxY + padY * 0.75,
          accentW,
          boxH - padY * 1.5,
          accentW * 0.5
        );
        ctx.fillStyle = config.primaryColor || '#F2B705';
        ctx.fill();

        const textX = boxX + Math.round(12 * s) + accentW + Math.round(14 * s);
        let curY = boxY + padY;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';

        if (titleText) {
          ctx.font = `700 ${titleSize}px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif`;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(titleText, textX, curY, maxBoxW - (textX - boxX) - padX * 0.6);
          curY += titleSize * 1.15 + gapY;
        }
        if (subText) {
          ctx.font = `500 ${subSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
          ctx.fillStyle = 'rgba(228, 228, 231, 0.78)';
          ctx.fillText(subText, textX, curY, maxBoxW - (textX - boxX) - padX * 0.6);
        }

        ctx.restore();
      }
    }

    // 2. Optional subtle Brand Badge (disabled by default)
    if (pkg.showBrandBadge) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      const fontSize = Math.max(11, Math.round(15 * s));
      const padX = Math.round(12 * s);
      const padY = Math.round(7 * s);
      const label = 'CHORDVIS';
      ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
      const textW = ctx.measureText(label).width;
      const dotR = Math.max(2.5, 3.5 * s);
      const badgeW = padX * 2 + textW + dotR * 2 + Math.round(8 * s);
      const badgeH = padY * 2 + fontSize;
      const margin = Math.round(20 * s);
      const bx = width - badgeW - margin;
      const by = Math.max(margin, height - bottomKeyboardHeight - badgeH - margin);

      roundRectPath(ctx, bx, by, badgeW, badgeH, Math.round(8 * s));
      ctx.fillStyle = 'rgba(8, 10, 16, 0.58)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = Math.max(1, s);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx + padX + dotR, by + badgeH * 0.5, dotR, 0, Math.PI * 2);
      ctx.fillStyle = '#F2B705';
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + padX + dotR * 2 + Math.round(7 * s), by + badgeH * 0.5 + 0.5);
      ctx.restore();
    }
  }

  private drawAuroraStrings(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    width: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    for (const k of keys) {
      if (k.isBlack) continue;
      const x = k.centerX * width;
      const state = this.keyStates.get(k.midi);
      const activeAlpha = state ? state.intensity * 0.55 : 0;
      ctx.strokeStyle = state
        ? rgbaFromHex(config.primaryColor, 0.14 + activeAlpha)
        : 'rgba(255,255,255,0.045)';
      ctx.lineWidth = state ? (1.5 + state.intensity * 2) * scale : 1 * scale;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, strikeY);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCascadeGuides(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    width: number,
    strikeY: number,
    scale: number
  ): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.032)';
    ctx.lineWidth = Math.max(1, 1 * scale);
    for (const k of keys) {
      if (!k.isBlack && k.midi % 12 === 0) {
        const lx = k.x * width;
        ctx.beginPath();
        ctx.moveTo(lx + strikeY * 0.55, 0);
        ctx.lineTo(lx, strikeY);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawCascadeRibbon(
    ctx: CanvasRenderingContext2D,
    nx: number,
    nw: number,
    yTop: number,
    yBottom: number,
    strikeY: number,
    slope: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const dxTop = (strikeY - yTop) * slope;
    const dxBot = (strikeY - yBottom) * slope;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(nx + dxTop, yTop);
    ctx.lineTo(nx + nw + dxTop, yTop);
    ctx.lineTo(nx + nw + dxBot, yBottom);
    ctx.lineTo(nx + dxBot, yBottom);
    ctx.closePath();

    if (config.noteGlowIntensity > 0.15) {
      const g = Math.min(1.6, config.noteGlowIntensity);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.24 : 0.12) * Math.min(1.3, g));
      ctx.lineWidth = (isActive ? 9 : 4.5) * scale * g;
      ctx.stroke();
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(nx + dxTop, yTop, nx + dxBot, yBottom);
    if (isActive) {
      grad.addColorStop(0, color);
      grad.addColorStop(0.55, '#FFFFFF');
      grad.addColorStop(1, color);
    } else {
      grad.addColorStop(0, rgbaFromHex(color, 0.68));
      grad.addColorStop(1, color);
    }
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = isActive ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(0.8, 1.1 * scale);
    ctx.stroke();
    ctx.restore();
  }

  private drawTunnelGuidesAndRing(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    minMidi: number,
    maxMidi: number,
    width: number,
    height: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const innerR = Math.min(width, height) * 0.1;
    const outerR = Math.min(width, height) * 0.45;

    ctx.save();
    // Perspective rings
    for (const frac of [0.22, 0.55, 1.0]) {
      const r = innerR + frac * (outerR - innerR);
      ctx.strokeStyle =
        frac === 1.0 ? rgbaFromHex(config.glowColor, 0.34) : 'rgba(255,255,255,0.05)';
      ctx.lineWidth = (frac === 1.0 ? 2 : 1) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Radial perspective rays on C octaves + bright outer strike ticks
    for (const k of keys) {
      const normPos = (k.midi - minMidi) / Math.max(1, maxMidi - minMidi);
      const angle = -Math.PI * 0.5 + (normPos - 0.5) * Math.PI * 1.92;
      const state = this.keyStates.get(k.midi);
      if (!k.isBlack && k.midi % 12 === 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1 * scale;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
        ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
        ctx.stroke();
      }
      if (state && state.intensity > 0.08) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.5 * scale;
        ctx.beginPath();
        ctx.moveTo(
          cx + Math.cos(angle) * (outerR - 14 * scale * state.intensity),
          cy + Math.sin(angle) * (outerR - 14 * scale * state.intensity)
        );
        ctx.lineTo(
          cx + Math.cos(angle) * (outerR + 8 * scale * state.intensity),
          cy + Math.sin(angle) * (outerR + 8 * scale * state.intensity)
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawTunnelBeam(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    angle: number,
    rInner: number,
    rOuter: number,
    portalInnerR: number,
    portalOuterR: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const tIn = Math.max(0, Math.min(1, (rInner - portalInnerR) / Math.max(1, portalOuterR - portalInnerR)));
    const tOut = Math.max(0, Math.min(1, (rOuter - portalInnerR) / Math.max(1, portalOuterR - portalInnerR)));
    const wIn = (2.2 + tIn * 8.5) * scale;
    const wOut = (2.2 + tOut * 11.5) * scale;
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const x1 = cx + Math.cos(angle) * rInner;
    const y1 = cy + Math.sin(angle) * rInner;
    const x2 = cx + Math.cos(angle) * rOuter;
    const y2 = cy + Math.sin(angle) * rOuter;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1 + nx * wIn * 0.5, y1 + ny * wIn * 0.5);
    ctx.lineTo(x2 + nx * wOut * 0.5, y2 + ny * wOut * 0.5);
    ctx.lineTo(x2 - nx * wOut * 0.5, y2 - ny * wOut * 0.5);
    ctx.lineTo(x1 - nx * wIn * 0.5, y1 - ny * wIn * 0.5);
    ctx.closePath();
    if (config.noteGlowIntensity > 0.15) {
      const g = Math.min(1.6, config.noteGlowIntensity);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.28 : 0.14) * Math.min(1.3, g));
      ctx.lineWidth = (isActive ? 8.5 : 4.2) * scale * g;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = isActive ? '#FFFFFF' : color;
    ctx.fill();
    ctx.restore();
  }

  private drawRippleDrop(
    ctx: CanvasRenderingContext2D,
    x: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    scale: number
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(x, yTop, x, yBottom);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, isActive ? '#FFFFFF' : color);
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.5, (isActive ? 3.5 : 2.2) * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, yTop);
    ctx.lineTo(x, yBottom);
    ctx.stroke();

    ctx.fillStyle = isActive ? '#FFFFFF' : color;
    ctx.beginPath();
    ctx.arc(x, yBottom, (isActive ? 4.5 : 2.8) * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawRippleSurface(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Expanding elliptical surface ripples for struck keys
    const activeSources: { x: number; intensity: number; color: string }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.04) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const x = geom.centerX * width;
      activeSources.push({ x, intensity: state.intensity, color: state.color });

      for (const ringIdx of [0, 1]) {
        const phase = Math.min(1, Math.max(0.05, 1 - state.intensity + ringIdx * 0.28));
        const rx = (18 + phase * 95) * scale;
        const ry = rx * 0.24;
        const alpha = Math.max(0, state.intensity * (0.58 - ringIdx * 0.22));
        ctx.strokeStyle = rgbaFromHex(state.color.startsWith('#') ? state.color : config.primaryColor, alpha);
        ctx.lineWidth = Math.max(1, 1.8 * scale);
        ctx.beginPath();
        ctx.ellipse(x, strikeY, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    // Real-time standing-wave acoustic horizon curve
    ctx.strokeStyle = rgbaFromHex(config.glowColor, 0.72);
    ctx.lineWidth = Math.max(1.2, 2.0 * scale);
    ctx.beginPath();
    const step = Math.max(6, Math.round(width / 160));
    for (let x = 0; x <= width; x += step) {
      let dy = 0;
      for (const src of activeSources) {
        const dx = Math.abs(x - src.x) / Math.max(0.5, scale);
        if (dx < 260) {
          dy +=
            src.intensity *
            16 *
            scale *
            Math.sin(dx * 0.095 - timeSec * 15) *
            Math.exp(-dx * 0.014);
        }
      }
      const py = strikeY + dy;
      if (x === 0) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawPrismMatrixBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    yTop: number,
    w: number,
    h: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const segH = Math.max(5 * scale, 10 * scale);
    const gap = Math.max(1.5 * scale, 2.6 * scale);
    const step = segH + gap;
    const yBottom = yTop + h;

    ctx.save();
    this.drawRectOuterGlow(
      ctx,
      x,
      yTop,
      w,
      h,
      Math.min(config.noteCornerRadius * scale, 4 * scale),
      color,
      isActive,
      scale,
      config.noteGlowIntensity * 0.85
    );

    const startIdx = Math.floor(yTop / step);
    const endIdx = Math.ceil(yBottom / step);
    for (let idx = startIdx; idx <= endIdx; idx++) {
      const sy = Math.max(yTop, idx * step);
      const ey = Math.min(yBottom, idx * step + segH);
      const ch = ey - sy;
      if (ch < 2 * scale) continue;
      const isBottomCap = ey >= yBottom - step * 0.5 && isActive;
      ctx.fillStyle = isBottomCap ? '#FFFFFF' : color;
      roundRectPath(ctx, x, sy, w, ch, Math.min(config.noteCornerRadius * scale, 3 * scale));
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x, sy, w, Math.max(1, ch * 0.24));
    }
    ctx.restore();
  }

  private drawRectOuterGlow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    color: string,
    isActive: boolean,
    scale: number,
    glowIntensity: number,
    hollow = false
  ): void {
    if (glowIntensity <= 0.15) return;
    const g = Math.min(2.0, glowIntensity);
    const prevComp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    if (hollow) {
      ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.2 : 0.1) * Math.min(1.35, g));
      ctx.lineWidth = Math.max(2, (isActive ? 9.5 : 5.2) * scale * Math.min(1.4, g));
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();

      ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.34 : 0.18) * Math.min(1.35, g));
      ctx.lineWidth = Math.max(1.5, (isActive ? 5.2 : 3.0) * scale * Math.min(1.4, g));
      roundRectPath(ctx, x, y, w, h, radius);
      ctx.stroke();
      ctx.globalCompositeOperation = prevComp;
      return;
    }

    const pad1 = (isActive ? 5.5 : 2.8) * scale * Math.min(1.45, g);
    const pad2 = (isActive ? 2.5 : 1.3) * scale * Math.min(1.45, g);
    ctx.fillStyle = rgbaFromHex(color, (isActive ? 0.16 : 0.085) * Math.min(1.35, g));
    roundRectPath(ctx, x - pad1, y - pad1, w + pad1 * 2, h + pad1 * 2, radius + pad1 * 0.65);
    ctx.fill();

    ctx.fillStyle = rgbaFromHex(color, (isActive ? 0.28 : 0.15) * Math.min(1.35, g));
    roundRectPath(ctx, x - pad2, y - pad2, w + pad2 * 2, h + pad2 * 2, radius + pad2 * 0.55);
    ctx.fill();
    ctx.globalCompositeOperation = prevComp;
  }

  /**
   * Zero-blur additive outer glow for an already-built Canvas stroke path.
   */
  private drawStrokeOuterGlow(
    ctx: CanvasRenderingContext2D,
    baseWidth: number,
    color: string,
    isActive: boolean,
    scale: number,
    glowIntensity: number
  ): void {
    if (glowIntensity <= 0.15) return;
    const g = Math.min(1.8, glowIntensity);
    const prevComp = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.22 : 0.11) * Math.min(1.3, g));
    ctx.lineWidth = baseWidth + (isActive ? 10 : 5) * scale * Math.min(1.4, g);
    ctx.stroke();

    ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.36 : 0.19) * Math.min(1.3, g));
    ctx.lineWidth = baseWidth + (isActive ? 4.5 : 2.2) * scale * Math.min(1.4, g);
    ctx.stroke();
    ctx.globalCompositeOperation = prevComp;
  }

  private drawGlowingNoteBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const noteStyle: NoteStyle = config.noteStyle ?? 'solid-glow';
    const isHorizontal = w > h * 1.35;
    const baseRadius = Math.min(config.noteCornerRadius * scale, w * 0.45, h * 0.45);

    ctx.save();

    if (noteStyle === 'hollow-neon') {
      this.drawRectOuterGlow(ctx, x, y, w, h, baseRadius, color, isActive, scale, config.noteGlowIntensity, true);

      ctx.fillStyle = rgbaFromHex(color, isActive ? 0.24 : 0.08);
      roundRectPath(ctx, x, y, w, h, baseRadius);
      ctx.fill();

      ctx.strokeStyle = isActive ? '#FFFFFF' : color;
      ctx.lineWidth = Math.max(1.2, (isActive ? 2.5 : 1.7) * scale);
      roundRectPath(ctx, x, y, w, h, baseRadius);
      ctx.stroke();

      if (isActive && Math.min(w, h) > 6 * scale) {
        ctx.strokeStyle = rgbaFromHex(color, 0.85);
        ctx.lineWidth = Math.max(0.8, 1.1 * scale);
        roundRectPath(
          ctx,
          x + 2 * scale,
          y + 2 * scale,
          Math.max(1, w - 4 * scale),
          Math.max(1, h - 4 * scale),
          Math.max(0, baseRadius - 1.5 * scale)
        );
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (noteStyle === 'capsule') {
      const capR = Math.min(w * 0.5, h * 0.5);
      this.drawRectOuterGlow(ctx, x, y, w, h, capR, color, isActive, scale, config.noteGlowIntensity);

      const grad = isHorizontal
        ? ctx.createLinearGradient(x, y, x + w, y)
        : ctx.createLinearGradient(x, y, x, y + h);
      if (isActive) {
        grad.addColorStop(0, color);
        grad.addColorStop(0.5, '#FFFFFF');
        grad.addColorStop(1, color);
      } else {
        grad.addColorStop(0, rgbaFromHex(color, 0.72));
        grad.addColorStop(0.55, color);
        grad.addColorStop(1, rgbaFromHex(color, 0.88));
      }
      ctx.fillStyle = grad;
      roundRectPath(ctx, x, y, w, h, capR);
      ctx.fill();

      // Glossy inner liquid highlight ridge
      ctx.fillStyle = isActive ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.28)';
      if (isHorizontal) {
        const inset = Math.min(w * 0.12, capR * 0.5);
        const hlH = Math.max(1.2 * scale, h * 0.22);
        roundRectPath(ctx, x + inset, y + h * 0.2, Math.max(1, w - inset * 2), hlH, hlH * 0.5);
      } else {
        const inset = Math.min(h * 0.12, capR * 0.5);
        const hlW = Math.max(1.2 * scale, w * 0.22);
        roundRectPath(ctx, x + w * 0.22, y + inset, hlW, Math.max(1, h - inset * 2), hlW * 0.5);
      }
      ctx.fill();
      ctx.restore();
      return;
    }

    if (noteStyle === 'led-bar') {
      this.drawRectOuterGlow(ctx, x, y, w, h, Math.min(baseRadius, 3 * scale), color, isActive, scale, config.noteGlowIntensity * 0.85);
      const step = Math.max(5 * scale, 8.5 * scale);
      const cellLen = step * 0.72;
      const cellRadius = Math.min(baseRadius, 2.5 * scale);
      if (isHorizontal) {
        const count = Math.max(1, Math.floor(w / step));
        const actualStep = w / count;
        const actualCellW = Math.max(2 * scale, actualStep * 0.72);
        for (let i = 0; i < count; i++) {
          const cx = x + i * actualStep;
          const isHead = isActive && i === 0;
          ctx.fillStyle = isHead ? '#FFFFFF' : rgbaFromHex(color, 0.86);
          roundRectPath(ctx, cx, y, actualCellW, h, cellRadius);
          ctx.fill();
        }
      } else {
        const count = Math.max(1, Math.floor(h / step));
        const actualStep = h / count;
        const actualCellH = Math.max(2 * scale, Math.min(cellLen, actualStep * 0.74));
        for (let i = 0; i < count; i++) {
          const cy = y + i * actualStep;
          const isHead = isActive && i === count - 1;
          ctx.fillStyle = isHead ? '#FFFFFF' : rgbaFromHex(color, 0.86);
          roundRectPath(ctx, x, cy, w, actualCellH, cellRadius);
          ctx.fill();
        }
      }
      ctx.restore();
      return;
    }

    // Default 'solid-glow'
    this.drawRectOuterGlow(ctx, x, y, w, h, baseRadius, color, isActive, scale, config.noteGlowIntensity);

    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    if (isActive) {
      grad.addColorStop(0, color);
      grad.addColorStop(0.55, '#FFFFFF');
      grad.addColorStop(1, color);
    } else {
      grad.addColorStop(0, rgbaFromHex(color, 0.72));
      grad.addColorStop(1, color);
    }

    ctx.fillStyle = grad;
    roundRectPath(ctx, x, y, w, h, baseRadius);
    ctx.fill();

    ctx.strokeStyle = isActive ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(0.8, 1.1 * scale);
    ctx.stroke();

    ctx.restore();
  }

  private drawVibratingStrings(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    for (const k of keys) {
      const x = k.centerX * width;
      const state = this.keyStates.get(k.midi);
      const intensity = state?.intensity ?? 0;

      if (intensity <= 0.03) {
        ctx.strokeStyle = k.isBlack ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.085)';
        ctx.lineWidth = (k.isBlack ? 0.75 : 1.1) * scale;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, strikeY);
        ctx.stroke();
        continue;
      }

      const strColor = state!.color.startsWith('#') ? state!.color : config.primaryColor;
      const bassFactor = 1.25 - ((k.midi - 21) / 87) * 0.45;
      const amp = intensity * 11 * scale * bassFactor;
      const freq = 34 + (k.midi - 21) * 0.65;
      const segments = 22;

      const coreWidth = Math.max(1.2, (1.6 + intensity * 2.2) * scale);
      ctx.beginPath();
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const y = t * strikeY;
        const standing = Math.sin(t * Math.PI);
        const harmonic =
          Math.sin(timeSec * freq + k.midi) * Math.sin(t * Math.PI) +
          0.32 * Math.sin(timeSec * freq * 2.02 + k.midi) * Math.sin(t * Math.PI * 2);
        const dx = standing * harmonic * amp;
        if (s === 0) ctx.moveTo(x + dx, y);
        else ctx.lineTo(x + dx, y);
      }
      if (config.noteGlowIntensity > 0.15) {
        const prevComp = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgbaFromHex(strColor, 0.24 * intensity * Math.min(1.4, config.noteGlowIntensity));
        ctx.lineWidth = coreWidth + 5.5 * scale * intensity;
        ctx.stroke();
        ctx.globalCompositeOperation = prevComp;
      }
      ctx.strokeStyle = intensity > 0.65 ? '#FFFFFF' : rgbaFromHex(strColor, 0.45 + intensity * 0.55);
      ctx.lineWidth = coreWidth;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawStringPluckNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    nw: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    const barW = Math.max(3 * scale, nw * 0.42);
    this.drawGlowingNoteBar(ctx, cx - barW * 0.5, yTop, barW, Math.max(6 * scale, yBottom - yTop), color, isActive, scale, config);

    // Pluck ring node at leading tip
    const r = Math.max(4 * scale, Math.min(nw * 0.52, 8.5 * scale));
    if (config.noteGlowIntensity > 0.15) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgbaFromHex(color, (isActive ? 0.34 : 0.18) * Math.min(1.4, config.noteGlowIntensity));
      ctx.beginPath();
      ctx.arc(cx, yBottom, r * 1.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = isActive ? '#FFFFFF' : color;
    ctx.beginPath();
    ctx.arc(cx, yBottom, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawLightningNoteSpear(
    ctx: CanvasRenderingContext2D,
    cx: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    timeSec: number,
    midi: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const h = Math.max(8 * scale, yBottom - yTop);
    const segs = Math.max(3, Math.min(10, Math.round(h / (22 * scale))));
    const frameSeed = Math.floor(timeSec * 22);
    const coreW = Math.max(1.8, (isActive ? 3.4 : 2.3) * scale);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const py = yTop + t * h;
      const hash = Math.sin((frameSeed * 19 + midi * 37 + i * 71) * 12.9898) * 43758.5453;
      const frac = hash - Math.floor(hash);
      const jitter = i === 0 || i === segs ? 0 : (frac - 0.5) * 9 * scale;
      if (i === 0) ctx.moveTo(cx + jitter, py);
      else ctx.lineTo(cx + jitter, py);
    }
    this.drawStrokeOuterGlow(ctx, coreW, color, isActive, scale, config.noteGlowIntensity);
    ctx.strokeStyle = isActive ? '#FFFFFF' : color;
    ctx.lineWidth = coreW;
    ctx.stroke();

    const tipR = (isActive ? 4.2 : 2.8) * scale;
    if (config.noteGlowIntensity > 0.15) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgbaFromHex(color, 0.32);
      ctx.beginPath();
      ctx.arc(cx, yBottom, tipR * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, yBottom, tipR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawLightningArcLayer(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const activePoints: { midi: number; x: number; intensity: number; color: string }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.18) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      activePoints.push({
        midi,
        x: geom.centerX * width,
        intensity: state.intensity,
        color: state.color.startsWith('#') ? state.color : config.primaryColor,
      });
    });
    if (activePoints.length === 0) return;
    activePoints.sort((a, b) => a.midi - b.midi);

    const frameSeed = Math.floor(timeSec * 24);
    const drawBolt = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      color: string,
      jitterAmp: number,
      widthPx: number,
      seedOffset: number
    ) => {
      const steps = 8;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const bx = x1 + (x2 - x1) * t;
        const by = y1 + (y2 - y1) * t;
        const h1 = Math.sin((frameSeed * 31 + seedOffset + i * 53) * 12.9898) * 43758.5453;
        const h2 = Math.sin((frameSeed * 17 + seedOffset + i * 97) * 78.233) * 43758.5453;
        const jx = i === 0 || i === steps ? 0 : (h1 - Math.floor(h1) - 0.5) * jitterAmp;
        const jy = i === 0 || i === steps ? 0 : (h2 - Math.floor(h2) - 0.5) * jitterAmp;
        if (i === 0) ctx.moveTo(bx + jx, by + jy);
        else ctx.lineTo(bx + jx, by + jy);
      }
      ctx.strokeStyle = rgbaFromHex(color, 0.72);
      ctx.lineWidth = widthPx * 2.1;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = widthPx * 0.75;
      ctx.stroke();
    };

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Connect simultaneous chord/melody keys with horizontal arching plasma arcs
    for (let i = 0; i < activePoints.length - 1; i++) {
      const a = activePoints[i];
      const b = activePoints[i + 1];
      const span = Math.abs(b.x - a.x);
      if (span > width * 0.55) continue;
      const arcApex = strikeY - Math.min(strikeY * 0.45, Math.max(26 * scale, span * 0.28));
      const midX = (a.x + b.x) * 0.5;
      drawBolt(a.x, strikeY - 4 * scale, midX, arcApex, a.color, 18 * scale, 1.5 * scale, a.midi * 13);
      drawBolt(midX, arcApex, b.x, strikeY - 4 * scale, b.color, 18 * scale, 1.5 * scale, b.midi * 17);
    }

    // Upward plasma tendrils from struck keys
    for (const pt of activePoints) {
      const h = (55 + pt.intensity * 135) * scale;
      const hash = Math.sin((frameSeed * 11 + pt.midi * 43) * 12.9898) * 43758.5453;
      const driftX = (hash - Math.floor(hash) - 0.5) * 46 * scale;
      drawBolt(pt.x, strikeY, pt.x + driftX, Math.max(12 * scale, strikeY - h), pt.color, 16 * scale, 1.4 * scale, pt.midi * 29);
    }
    ctx.restore();
  }

  private drawSpectrumRidges(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const activeSources: { x: number; intensity: number; color: string }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.04) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      activeSources.push({
        x: geom.centerX * width,
        intensity: state.intensity,
        color: state.color.startsWith('#') ? state.color : config.primaryColor,
      });
    });

    const layers = 5;
    const samples = 96;
    ctx.save();

    for (let layer = layers - 1; layer >= 0; layer--) {
      const depthNorm = layer / (layers - 1);
      const baseY = strikeY - layer * 34 * scale;
      const ampScale = (1 - depthNorm * 0.42) * Math.max(0.75, config.velocitySensitivity * 0.85);
      const ridgeColor = layer % 2 === 0 ? config.primaryColor : config.secondaryColor;

      ctx.beginPath();
      ctx.moveTo(0, strikeY);
      for (let i = 0; i <= samples; i++) {
        const px = (i / samples) * width;
        let peak = Math.sin(px * 0.012 + timeSec * 1.4 + layer * 0.8) * 4 * scale;
        for (const src of activeSources) {
          const dx = (px - src.x) / Math.max(0.5, scale);
          const sigma = 42 + layer * 14;
          const gauss = Math.exp(-(dx * dx) / (2 * sigma * sigma));
          peak += src.intensity * 105 * scale * ampScale * gauss;
        }
        ctx.lineTo(px, Math.max(12 * scale, baseY - Math.max(0, peak)));
      }
      ctx.lineTo(width, strikeY);
      ctx.closePath();

      const fillGrad = ctx.createLinearGradient(0, baseY - 120 * scale, 0, strikeY);
      fillGrad.addColorStop(0, rgbaFromHex(ridgeColor, 0.28 - depthNorm * 0.18));
      fillGrad.addColorStop(1, rgbaFromHex(config.backgroundColor, 0.05));
      ctx.fillStyle = fillGrad;
      ctx.fill();

      ctx.strokeStyle = rgbaFromHex(
        layer === 0 ? config.glowColor : ridgeColor,
        0.85 - depthNorm * 0.55
      );
      ctx.lineWidth = Math.max(1, (2.2 - depthNorm * 0.9) * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSpectrumNoteBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    yTop: number,
    w: number,
    h: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    this.drawGlowingNoteBar(ctx, x, yTop, w, h, color, isActive, scale, {
      ...config,
      noteStyle: config.noteStyle ?? 'capsule',
    });
  }

  private drawKaleidoscopeStage(
    ctx: CanvasRenderingContext2D,
    notes: {
      midi: number;
      normDist: number;
      tailNorm: number;
      color: string;
      isActive: boolean;
      dimmed?: boolean;
    }[],
    width: number,
    height: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minR = Math.min(width, height) * 0.08;
    const maxR = Math.min(width, height) * 0.45;
    const arms = 8;
    const spin = timeSec * 0.14;

    ctx.save();
    // Subtle sacred mandala rings
    for (const frac of [0.22, 0.52, 0.82, 1.0]) {
      const r = minR + frac * (maxR - minR);
      ctx.strokeStyle =
        frac === 0.22 ? rgbaFromHex(config.glowColor, 0.36) : 'rgba(255,255,255,0.06)';
      ctx.lineWidth = (frac === 0.22 ? 1.8 : 1) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 8-fold symmetric ribs and mirror-duplicated note petals
    ctx.globalCompositeOperation = 'lighter';
    for (let arm = 0; arm < arms; arm++) {
      const baseTheta = spin + (arm / arms) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(baseTheta);
      if (arm % 2 === 1) ctx.scale(1, -1);

      // Symmetry rib
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1 * scale;
      ctx.beginPath();
      ctx.moveTo(minR, 0);
      ctx.lineTo(maxR, 0);
      ctx.stroke();

      for (const n of notes) {
        ctx.globalAlpha = n.dimmed ? 0.24 : 0.92;
        const pitchFrac = ((n.midi % 12) / 12) * 0.36;
        const rHead = minR + n.normDist * (maxR - minR);
        const rTail = minR + Math.min(1, n.tailNorm) * (maxR - minR);
        const x1 = Math.cos(pitchFrac) * rHead;
        const y1 = Math.sin(pitchFrac) * rHead;
        const x2 = Math.cos(pitchFrac) * rTail;
        const y2 = Math.sin(pitchFrac) * rTail;

        const coreW = Math.max(2.5, (n.isActive ? 6.5 : 4.2) * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        if (config.noteGlowIntensity > 0.15) {
          ctx.strokeStyle = rgbaFromHex(n.color, (n.isActive ? 0.28 : 0.15) * Math.min(1.4, config.noteGlowIntensity));
          ctx.lineWidth = coreW + (n.isActive ? 6.5 : 3.5) * scale;
          ctx.stroke();
        }
        ctx.strokeStyle = n.isActive ? '#FFFFFF' : n.color;
        ctx.lineWidth = coreW;
        ctx.stroke();

        // Mandala diamond node at head
        ctx.fillStyle = n.isActive ? '#FFFFFF' : n.color;
        const dotR = (n.isActive ? 4.8 : 3.0) * scale;
        ctx.beginPath();
        ctx.arc(x1, y1, dotR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    // Center harmonic bloom core when keys are active
    let activePeak = 0;
    this.keyStates.forEach((s) => {
      if (s.intensity > activePeak) activePeak = s.intensity;
    });
    if (activePeak > 0.08) {
      const sprite = this.getStarSprite(config.glowColor);
      const s = (54 + activePeak * 78) * scale;
      ctx.globalAlpha = Math.min(1, activePeak * 0.95);
      ctx.drawImage(sprite, cx - s * 0.5, cy - s * 0.5, s, s);
    }
    ctx.restore();
  }

  private drawFireworkComet(
    ctx: CanvasRenderingContext2D,
    cx: number,
    nw: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    const h = Math.max(6 * scale, yBottom - yTop);
    const cometW = Math.max(2.5 * scale, nw * 0.44);
    this.drawRectOuterGlow(ctx, cx - cometW * 0.5, yTop, cometW, h, cometW * 0.5, color, isActive, scale, config.noteGlowIntensity * 0.9);

    const grad = ctx.createLinearGradient(cx, yTop, cx, yBottom);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.55, rgbaFromHex(color, 0.72));
    grad.addColorStop(1, isActive ? '#FFFFFF' : color);
    ctx.fillStyle = grad;
    roundRectPath(ctx, cx - cometW * 0.5, yTop, cometW, h, cometW * 0.5);
    ctx.fill();

    // Bright pyrotechnic nose spark
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, yBottom, Math.max(2.8 * scale, cometW * 0.62), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawFireworkBurst(
    ctx: CanvasRenderingContext2D,
    cx: number,
    strikeY: number,
    normPos: number,
    color: string,
    age: number,
    seedId: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const duration = 1.15;
    const t = Math.max(0, Math.min(1, age / duration));
    const easeOut = 1 - Math.pow(1 - t, 3);
    const fade = Math.max(0, 1 - Math.pow(t, 1.65));
    if (fade <= 0.02) return;

    // Higher pitch bursts higher in the night sky
    const hashSeed = Math.sin(seedId * 19.37) * 43758.5453;
    const jitterFrac = hashSeed - Math.floor(hashSeed);
    const apexY = strikeY * (0.14 + (1 - normPos) * 0.42 + (jitterFrac - 0.5) * 0.08);
    const maxR = (58 + jitterFrac * 34) * scale;
    const dropGravity = t * t * 28 * scale;
    const burstY = apexY + dropGravity;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Quick vertical launch streak during ignition phase
    if (age < 0.24) {
      const launchAlpha = (1 - age / 0.24) * 0.75;
      const launchGrad = ctx.createLinearGradient(cx, strikeY, cx, apexY);
      launchGrad.addColorStop(0, rgbaFromHex(color, launchAlpha * 0.25));
      launchGrad.addColorStop(1, rgbaFromHex(color, launchAlpha));
      ctx.strokeStyle = launchGrad;
      ctx.lineWidth = Math.max(1.2, 2.2 * scale);
      ctx.beginPath();
      ctx.moveTo(cx, strikeY);
      ctx.lineTo(cx, apexY);
      ctx.stroke();
    }

    if (config.noteGlowIntensity > 0.15) {
      const sprite = this.getGlowSprite(color);
      const glowS = (42 + easeOut * maxR * 1.4) * Math.min(1.3, config.noteGlowIntensity);
      ctx.globalAlpha = fade * 0.42;
      ctx.drawImage(sprite, cx - glowS * 0.5, burstY - glowS * 0.5, glowS, glowS);
      ctx.globalAlpha = 1;
    }

    const spokes = 14;
    const innerFrac = Math.max(0.05, easeOut - 0.34);
    const outerR = easeOut * maxR;
    const innerR = innerFrac * maxR;
    const rotOffset = jitterFrac * Math.PI * 2;

    for (let i = 0; i < spokes; i++) {
      const theta = rotOffset + (i / spokes) * Math.PI * 2;
      const sx1 = cx + Math.cos(theta) * innerR;
      const sy1 = burstY + Math.sin(theta) * innerR + t * t * 8 * scale;
      const sx2 = cx + Math.cos(theta) * outerR;
      const sy2 = burstY + Math.sin(theta) * outerR + t * t * 14 * scale;

      ctx.strokeStyle = rgbaFromHex(i % 2 === 0 ? color : config.glowColor, fade * 0.92);
      ctx.lineWidth = Math.max(1.1, (2.4 - t * 1.1) * scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
      ctx.stroke();

      // Sparkle star tip on outer spoke
      ctx.fillStyle = t < 0.35 ? '#FFFFFF' : rgbaFromHex(config.glowColor, fade);
      ctx.beginPath();
      ctx.arc(sx2, sy2, Math.max(1.2, (2.6 - t * 1.2) * scale), 0, Math.PI * 2);
      ctx.fill();
    }

    // Inner secondary peony ring
    if (t < 0.72) {
      ctx.strokeStyle = rgbaFromHex('#FFFFFF', fade * 0.45);
      ctx.lineWidth = Math.max(0.8, 1.2 * scale);
      ctx.beginPath();
      ctx.arc(cx, burstY, outerR * 0.46, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawVortexGuidesAndCore(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const innerR = Math.min(width, height) * 0.11;
    const outerR = Math.min(width, height) * 0.46;
    const spin = timeSec * 0.22;

    ctx.save();
    // Concentric accretion boundary rings
    for (const frac of [0, 0.35, 0.7, 1]) {
      const r = innerR + frac * (outerR - innerR);
      ctx.strokeStyle =
        frac === 0 ? rgbaFromHex(config.glowColor, 0.55) : 'rgba(255,255,255,0.05)';
      ctx.lineWidth = (frac === 0 ? 2 : 1) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4 faint spiral guide arms
    const arms = 4;
    const steps = 28;
    ctx.strokeStyle = rgbaFromHex(config.secondaryColor, 0.16);
    ctx.lineWidth = 1.2 * scale;
    for (let arm = 0; arm < arms; arm++) {
      const baseAngle = (arm / arms) * Math.PI * 2 + spin;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const p = s / steps;
        const r = innerR + p * (outerR - innerR);
        const theta = baseAngle + p * Math.PI * 1.45;
        const px = cx + Math.cos(theta) * r;
        const py = cy + Math.sin(theta) * r;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Event horizon singularity core bloom
    let activePeak = 0;
    this.keyStates.forEach((s) => {
      if (s.intensity > activePeak) activePeak = s.intensity;
    });
    ctx.globalCompositeOperation = 'lighter';
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, innerR * (1.2 + activePeak * 0.45));
    coreGrad.addColorStop(0, rgbaFromHex(config.glowColor, 0.24 + activePeak * 0.35));
    coreGrad.addColorStop(0.55, rgbaFromHex(config.primaryColor, 0.12 + activePeak * 0.2));
    coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, innerR * 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawVortexSpiralNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    innerR: number,
    outerR: number,
    normPos: number,
    pHead: number,
    pTail: number,
    color: string,
    isActive: boolean,
    timeSec: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const baseAngle = -Math.PI * 0.5 + normPos * Math.PI * 2 + timeSec * 0.08;
    const twist = Math.PI * 1.45;
    const segments = 10;

    const coreW = Math.max(3 * scale, (isActive ? 7.5 : 5) * scale);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= segments; i++) {
      const p = pHead + (pTail - pHead) * (i / segments);
      const r = innerR + p * (outerR - innerR);
      const theta = baseAngle + p * twist;
      const px = cx + Math.cos(theta) * r;
      const py = cy + Math.sin(theta) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    this.drawStrokeOuterGlow(ctx, coreW, color, isActive, scale, config.noteGlowIntensity);
    ctx.strokeStyle = isActive ? '#FFFFFF' : color;
    ctx.lineWidth = coreW;
    ctx.stroke();

    // Glowing head orb spiraling toward the event horizon
    const headR = innerR + pHead * (outerR - innerR);
    const headTheta = baseAngle + pHead * twist;
    const hx = cx + Math.cos(headTheta) * headR;
    const hy = cy + Math.sin(headTheta) * headR;
    const orbR = (isActive ? 5.2 : 3.2) * scale;
    if (config.noteGlowIntensity > 0.15) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgbaFromHex(color, 0.34);
      ctx.beginPath();
      ctx.arc(hx, hy, orbR * 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = isActive ? '#FFFFFF' : color;
    ctx.beginPath();
    ctx.arc(hx, hy, orbR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSilkRibbonNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    nw: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    timeSec: number,
    midi: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const h = Math.max(8 * scale, yBottom - yTop);
    const segments = Math.max(6, Math.min(20, Math.round(h / (18 * scale))));
    const swayAmp = Math.min(13 * scale, nw * 0.95);
    const halfBaseW = Math.max(2.6 * scale, nw * 0.56);

    const pts: { x: number; y: number; hw: number }[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments; // 0 = top tail, 1 = bottom head
      const py = yTop + t * h;
      const envelope = Math.sin(t * Math.PI * 0.92);
      const wave =
        Math.sin(py * 0.022 / Math.max(0.5, scale) + timeSec * 4.2 + midi * 0.45) * 0.7 +
        Math.sin(py * 0.041 / Math.max(0.5, scale) - timeSec * 2.6 + midi * 0.9) * 0.3;
      const offsetX = wave * swayAmp * (0.35 + 0.65 * envelope) * (1 - t * 0.68);
      const hw = halfBaseW * (0.28 + 0.85 * Math.pow(t, 0.65));
      pts.push({ x: cx + offsetX, y: py, hw });
    }

    ctx.save();

    // Outer translucent silk body
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i === 0) ctx.moveTo(p.x - p.hw, p.y);
      else ctx.lineTo(p.x - p.hw, p.y);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      ctx.lineTo(p.x + p.hw, p.y);
    }
    ctx.closePath();

    if (config.noteGlowIntensity > 0.15) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = rgbaFromHex(color, (isActive ? 0.24 : 0.12) * Math.min(1.4, config.noteGlowIntensity));
      ctx.lineWidth = (isActive ? 8.5 : 4.2) * scale * Math.min(1.4, config.noteGlowIntensity);
      ctx.stroke();
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(cx, yTop, cx, yBottom);
    grad.addColorStop(0, rgbaFromHex(color, 0.12));
    grad.addColorStop(0.55, rgbaFromHex(color, isActive ? 0.68 : 0.48));
    grad.addColorStop(1, isActive ? '#FFFFFF' : rgbaFromHex(color, 0.92));
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner bright silk spine
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = isActive ? '#FFFFFF' : rgbaFromHex(color, 0.95);
    ctx.lineWidth = Math.max(1.6 * scale, halfBaseW * 0.46);
    ctx.lineCap = 'round';
    ctx.stroke();

    // Satin pearl cap on strike head
    const head = pts[pts.length - 1];
    ctx.fillStyle = isActive ? '#FFFFFF' : rgbaFromHex(color, 0.98);
    ctx.beginPath();
    ctx.arc(head.x, head.y, Math.max(2.6 * scale, halfBaseW * 0.72), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSilkRibbonPlumes(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const activeEntries: { midi: number; cx: number; color: string; intensity: number }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.08) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const col = state.color.startsWith('#') ? state.color : config.primaryColor;
      activeEntries.push({ midi, cx: geom.centerX * width, color: col, intensity: state.intensity });
    });
    if (activeEntries.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const entry of activeEntries) {
      const plumeH = Math.min(strikeY * 0.72, (110 + entry.intensity * 190) * scale);
      const sway1 = Math.sin(timeSec * 3.1 + entry.midi * 0.7) * 34 * scale;
      const sway2 = Math.cos(timeSec * 2.2 - entry.midi * 0.4) * 48 * scale;
      const grad = ctx.createLinearGradient(entry.cx, strikeY, entry.cx + sway2, strikeY - plumeH);
      grad.addColorStop(0, rgbaFromHex(entry.color, 0.42 * entry.intensity));
      grad.addColorStop(0.55, rgbaFromHex(entry.color, 0.18 * entry.intensity));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(3.5 * scale, (6 + entry.intensity * 8) * scale);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(entry.cx, strikeY);
      ctx.bezierCurveTo(
        entry.cx + sway1,
        strikeY - plumeH * 0.35,
        entry.cx - sway1 * 0.65,
        strikeY - plumeH * 0.72,
        entry.cx + sway2,
        strikeY - plumeH
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLaserNeedleNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    nw: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const h = Math.max(8 * scale, yBottom - yTop);
    const beamW = Math.max(2 * scale, nw * 0.34);

    ctx.save();
    if (config.noteGlowIntensity > 0.15) {
      ctx.globalCompositeOperation = 'lighter';
      const bloomW = beamW * (isActive ? 2.6 : 1.9);
      ctx.fillStyle = rgbaFromHex(color, (isActive ? 0.22 : 0.11) * Math.min(1.4, config.noteGlowIntensity));
      ctx.fillRect(cx - bloomW, yTop, bloomW * 2, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    // Outer optical laser halo
    const grad = ctx.createLinearGradient(cx, yTop, cx, yBottom);
    grad.addColorStop(0, rgbaFromHex(color, 0.08));
    grad.addColorStop(0.65, rgbaFromHex(color, 0.72));
    grad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - beamW, yTop, beamW * 2, h);

    // Razor sharp inner laser needle
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cx - Math.max(0.8 * scale, beamW * 0.28), yTop, Math.max(1.6 * scale, beamW * 0.56), h);

    // Optical diamond tip flare at yBottom
    const flareR = Math.max(3.2 * scale, nw * 0.42);
    ctx.fillStyle = isActive ? '#FFFFFF' : color;
    ctx.beginPath();
    ctx.moveTo(cx, yBottom + flareR * 0.45);
    ctx.lineTo(cx + flareR, yBottom - flareR * 0.4);
    ctx.lineTo(cx, yBottom - flareR * 1.15);
    ctx.lineTo(cx - flareR, yBottom - flareR * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawConcertLaserStage(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const trussY = Math.max(10 * scale, strikeY * 0.035);
    const emitterFracs = [0.12, 0.31, 0.5, 0.69, 0.88];
    const emitters = emitterFracs.map((f) => ({ x: f * width, y: trussY }));

    ctx.save();
    // Subtle overhead lighting rig truss bar
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    ctx.moveTo(width * 0.06, trussY);
    ctx.lineTo(width * 0.94, trussY);
    ctx.stroke();

    for (const em of emitters) {
      ctx.fillStyle = rgbaFromHex(config.glowColor, 0.42);
      ctx.beginPath();
      ctx.arc(em.x, em.y, 2.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    const activeTargets: { midi: number; cx: number; color: string; intensity: number }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.12) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const col = state.color.startsWith('#') ? state.color : config.primaryColor;
      activeTargets.push({ midi, cx: geom.centerX * width, color: col, intensity: state.intensity });
    });

    ctx.globalCompositeOperation = 'lighter';

    // Idle gentle stage sweeper cone when few or no notes active
    if (activeTargets.length === 0) {
      const sweepX = width * (0.5 + 0.32 * Math.sin(timeSec * 0.7));
      const coneW = width * 0.075;
      const grad = ctx.createLinearGradient(width * 0.5, trussY, sweepX, strikeY);
      grad.addColorStop(0, rgbaFromHex(config.primaryColor, 0.08));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(width * 0.5, trussY);
      ctx.lineTo(sweepX - coneW, strikeY);
      ctx.lineTo(sweepX + coneW, strikeY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    // Lock volumetric spotlight cones & laser rays from nearest & cross-stage emitters
    const maxLasers = Math.min(activeTargets.length, 10);
    for (let i = 0; i < maxLasers; i++) {
      const target = activeTargets[i];
      const emitterIdx = Math.min(
        emitters.length - 1,
        Math.max(0, Math.floor((target.cx / width) * emitters.length))
      );
      const em = emitters[emitterIdx];
      const crossEm = emitters[emitters.length - 1 - emitterIdx];
      const coneHalfW = Math.max(14 * scale, 22 * scale * target.intensity);

      // Volumetric spotlight cone
      const coneGrad = ctx.createLinearGradient(em.x, em.y, target.cx, strikeY);
      coneGrad.addColorStop(0, rgbaFromHex(target.color, 0.22 * target.intensity));
      coneGrad.addColorStop(0.7, rgbaFromHex(target.color, 0.08 * target.intensity));
      coneGrad.addColorStop(1, rgbaFromHex(target.color, 0.26 * target.intensity));
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(em.x, em.y);
      ctx.lineTo(target.cx - coneHalfW, strikeY);
      ctx.lineTo(target.cx + coneHalfW, strikeY);
      ctx.closePath();
      ctx.fill();

      // Primary sharp laser ray
      ctx.strokeStyle = rgbaFromHex(target.color, 0.55 * target.intensity);
      ctx.lineWidth = Math.max(1, 1.6 * scale);
      ctx.beginPath();
      ctx.moveTo(em.x, em.y);
      ctx.lineTo(target.cx, strikeY);
      ctx.stroke();

      // Secondary crossing laser ray for stage depth
      if (crossEm && target.intensity > 0.35) {
        ctx.strokeStyle = rgbaFromHex(target.color, 0.26 * target.intensity);
        ctx.lineWidth = Math.max(0.8, 1.1 * scale);
        ctx.beginPath();
        ctx.moveTo(crossEm.x, crossEm.y);
        ctx.lineTo(target.cx, strikeY);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawStainedGlassBackdrop(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const bays = 7;
    const bayW = width / bays;
    const archSpringY = strikeY * 0.34;
    const archApexY = Math.max(14 * scale, strikeY * 0.05);

    // Measure bay energy so cathedral lancets softly tint when keys in that bay ring
    const bayEnergy = new Float32Array(bays);
    const bayColors: (string | null)[] = new Array(bays).fill(null);
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.06) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const b = Math.min(bays - 1, Math.max(0, Math.floor(geom.centerX * bays)));
      if (state.intensity > bayEnergy[b]) {
        bayEnergy[b] = state.intensity;
        bayColors[b] = state.color.startsWith('#') ? state.color : config.primaryColor;
      }
    });

    ctx.save();
    for (let i = 0; i < bays; i++) {
      const bx0 = i * bayW;
      const bx1 = bx0 + bayW;
      const bMid = bx0 + bayW * 0.5;
      const energy = bayEnergy[i];
      const tint = bayColors[i] ?? config.primaryColor;

      // Subtle cathedral lancet backlit tint
      if (energy > 0.05) {
        const bayGrad = ctx.createLinearGradient(bMid, archApexY, bMid, strikeY);
        bayGrad.addColorStop(0, rgbaFromHex(tint, 0.025 + energy * 0.08));
        bayGrad.addColorStop(0.65, rgbaFromHex(tint, 0.04 + energy * 0.11));
        bayGrad.addColorStop(1, rgbaFromHex(tint, 0.015 + energy * 0.06));
        ctx.fillStyle = bayGrad;
        ctx.beginPath();
        ctx.moveTo(bx0, strikeY);
        ctx.lineTo(bx0, archSpringY);
        ctx.quadraticCurveTo(bx0 + bayW * 0.08, archApexY + (archSpringY - archApexY) * 0.35, bMid, archApexY);
        ctx.quadraticCurveTo(bx1 - bayW * 0.08, archApexY + (archSpringY - archApexY) * 0.35, bx1, archSpringY);
        ctx.lineTo(bx1, strikeY);
        ctx.closePath();
        ctx.fill();
      }

      // Gothic pointed arch mullion tracery
      ctx.strokeStyle =
        energy > 0.15
          ? rgbaFromHex(tint, 0.16 + energy * 0.22)
          : 'rgba(255, 255, 255, 0.065)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.beginPath();
      ctx.moveTo(bx0, strikeY);
      ctx.lineTo(bx0, archSpringY);
      ctx.quadraticCurveTo(bx0 + bayW * 0.08, archApexY + (archSpringY - archApexY) * 0.35, bMid, archApexY);
      ctx.quadraticCurveTo(bx1 - bayW * 0.08, archApexY + (archSpringY - archApexY) * 0.35, bx1, archSpringY);
      ctx.lineTo(bx1, strikeY);
      ctx.stroke();

      // Delicate rose-oculus ring tucked inside each lancet crown
      const oculusR = Math.min(bayW * 0.19, (archSpringY - archApexY) * 0.34);
      if (oculusR > 4 * scale) {
        ctx.strokeStyle =
          energy > 0.15
            ? rgbaFromHex(config.glowColor, 0.18 + energy * 0.25)
            : 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = Math.max(0.8, 1.1 * scale);
        ctx.beginPath();
        ctx.arc(bMid, archApexY + (archSpringY - archApexY) * 0.56, oculusR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Grand cathedral rose window silhouette watermark centered above stage
    const roseCx = width * 0.5;
    const roseCy = strikeY * 0.3;
    const roseR = Math.min(width * 0.15, strikeY * 0.24);
    ctx.strokeStyle = rgbaFromHex(config.glowColor, 0.085);
    ctx.lineWidth = Math.max(1, 1.4 * scale);
    ctx.beginPath();
    ctx.arc(roseCx, roseCy, roseR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(roseCx, roseCy, roseR * 0.58, 0, Math.PI * 2);
    ctx.stroke();
    const petals = 12;
    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(roseCx + Math.cos(a) * roseR * 0.22, roseCy + Math.sin(a) * roseR * 0.22);
      ctx.lineTo(roseCx + Math.cos(a) * roseR, roseCy + Math.sin(a) * roseR);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawStainedGlassNote(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const r = Math.min(config.noteCornerRadius * scale, w * 0.35, h * 0.35);
    ctx.save();
    this.drawRectOuterGlow(ctx, x, y, w, h, r, color, isActive, scale, config.noteGlowIntensity);

    // Jewel-toned translucent stained glass fill
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, rgbaFromHex(color, isActive ? 0.96 : 0.78));
    grad.addColorStop(0.45, isActive ? '#FFFFFF' : rgbaFromHex(config.glowColor, 0.85));
    grad.addColorStop(0.65, rgbaFromHex(color, isActive ? 0.96 : 0.86));
    grad.addColorStop(1, rgbaFromHex(color, 0.65));

    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = grad;
    ctx.fill();

    // Clip inside glass tile to render leaded diamond cames & diagonal specular glass glint
    ctx.save();
    ctx.clip();

    const cellH = Math.max(14 * scale, w * 1.45);
    ctx.strokeStyle = 'rgba(7, 8, 14, 0.62)';
    ctx.lineWidth = Math.max(1, 1.35 * scale);
    for (let cy = y; cy < y + h + cellH; cy += cellH) {
      // Diamond lead lattice cross
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w, cy + cellH * 0.5);
      ctx.lineTo(x, cy + cellH);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x + w, cy);
      ctx.lineTo(x, cy + cellH * 0.5);
      ctx.lineTo(x + w, cy + cellH);
      ctx.stroke();
    }

    // Specular cathedral glass highlight strip
    ctx.fillStyle = isActive ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)';
    ctx.fillRect(x + w * 0.14, y, Math.max(1.2 * scale, w * 0.2), h);
    ctx.restore();

    // Dark outer lead came frame + inner sunlit bezel
    roundRectPath(ctx, x, y, w, h, r);
    ctx.strokeStyle = isActive ? rgbaFromHex(config.glowColor, 0.95) : 'rgba(10, 11, 18, 0.85)';
    ctx.lineWidth = Math.max(1.2, 1.9 * scale);
    ctx.stroke();

    ctx.restore();
  }

  private drawStainedGlassShafts(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const activeEntries: { cx: number; w: number; color: string; intensity: number }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.1) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const col = state.color.startsWith('#') ? state.color : config.primaryColor;
      activeEntries.push({
        cx: geom.centerX * width,
        w: Math.max(12 * scale, geom.w * width * 1.4),
        color: col,
        intensity: state.intensity,
      });
    });
    if (activeEntries.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const slantOffset = (width * 0.09) + Math.sin(timeSec * 0.4) * 14 * scale;
    const maxShafts = Math.min(activeEntries.length, 12);

    for (let i = 0; i < maxShafts; i++) {
      const entry = activeEntries[i];
      const topX = entry.cx + (entry.cx < width * 0.5 ? slantOffset * 0.45 : -slantOffset * 0.45);
      const halfTopW = entry.w * 0.45;
      const halfBotW = entry.w * (1.25 + entry.intensity * 0.75);

      const grad = ctx.createLinearGradient(topX, 0, entry.cx, strikeY);
      grad.addColorStop(0, rgbaFromHex(entry.color, 0.04 * entry.intensity));
      grad.addColorStop(0.55, rgbaFromHex(entry.color, 0.14 * entry.intensity));
      grad.addColorStop(1, rgbaFromHex(entry.color, 0.34 * entry.intensity));
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(topX - halfTopW, 0);
      ctx.lineTo(topX + halfTopW, 0);
      ctx.lineTo(entry.cx + halfBotW, strikeY);
      ctx.lineTo(entry.cx - halfBotW, strikeY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawInkWashBackdrop(
    ctx: CanvasRenderingContext2D,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    let totalEnergy = 0;
    this.keyStates.forEach((s) => {
      totalEnergy += s.intensity;
    });
    const breath = Math.min(1, totalEnergy * 0.14);

    ctx.save();
    // 3 misty Shan-shui ink mountain silhouettes receding into distance
    const layers = [
      { baseY: strikeY * 0.56, amp: strikeY * 0.12, freq: 2.3, phase: 0.4, alpha: 0.12, col: config.secondaryColor },
      { baseY: strikeY * 0.72, amp: strikeY * 0.1, freq: 3.1, phase: 2.1, alpha: 0.14, col: config.primaryColor },
      { baseY: strikeY * 0.86, amp: strikeY * 0.07, freq: 4.2, phase: 4.3, alpha: 0.18, col: config.secondaryColor },
    ];

    const steps = 48;
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li];
      const drift = timeSec * (0.08 + li * 0.03);
      ctx.beginPath();
      ctx.moveTo(0, strikeY);
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const x = u * width;
        const ridge =
          Math.sin(u * Math.PI * layer.freq + layer.phase + drift) * layer.amp * 0.65 +
          Math.sin(u * Math.PI * (layer.freq * 2.1) - layer.phase * 1.4) * layer.amp * 0.35;
        const y = layer.baseY - ridge - breath * 10 * scale * (1 - li * 0.25);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, strikeY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, layer.baseY - layer.amp, 0, strikeY);
      grad.addColorStop(0, rgbaFromHex(layer.col, layer.alpha * (0.85 + breath * 0.45)));
      grad.addColorStop(0.55, rgbaFromHex(layer.col, layer.alpha * 0.35));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Delicate gilded calligraphy contour line along ridge crest
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const x = u * width;
        const ridge =
          Math.sin(u * Math.PI * layer.freq + layer.phase + drift) * layer.amp * 0.65 +
          Math.sin(u * Math.PI * (layer.freq * 2.1) - layer.phase * 1.4) * layer.amp * 0.35;
        const y = layer.baseY - ridge - breath * 10 * scale * (1 - li * 0.25);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgbaFromHex(config.glowColor, 0.08 + breath * 0.1);
      ctx.lineWidth = Math.max(0.8, 1.1 * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawInkBrushNote(
    ctx: CanvasRenderingContext2D,
    cx: number,
    nw: number,
    yTop: number,
    yBottom: number,
    color: string,
    isActive: boolean,
    timeSec: number,
    midi: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const h = Math.max(10 * scale, yBottom - yTop);
    const segments = Math.max(6, Math.min(18, Math.round(h / (16 * scale))));
    const halfMaxW = Math.max(3 * scale, nw * 0.62);

    const pts: { x: number; y: number; hw: number }[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments; // 0 = top dry-brush tail, 1 = bottom wet calligraphy tip
      const py = yTop + t * h;
      // Calligraphic width profile: feathered tapered tail -> full brush belly -> crisp ink drop head
      const taper = Math.pow(t, 0.58) * (1 - 0.15 * Math.pow(Math.max(0, t - 0.85) / 0.15, 2));
      const bristleRipple =
        1 + 0.16 * Math.sin(t * Math.PI * 3.5 + midi * 0.7) * (1 - t * 0.5);
      const sway =
        Math.sin(py * 0.016 / Math.max(0.5, scale) + timeSec * 1.8 + midi * 0.5) *
        Math.min(6 * scale, nw * 0.35) *
        (1 - t * 0.75);
      pts.push({
        x: cx + sway,
        y: py,
        hw: Math.max(1 * scale, halfMaxW * taper * bristleRipple),
      });
    }

    ctx.save();

    // 1. Soft wet ink-wash bleed halo around brush body (replaces shadowBlur)
    const bleedSpread = config.noteGlowIntensity > 0.15 ? (isActive ? 1.72 : 1.54) : 1.4;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i === 0) ctx.moveTo(p.x - p.hw * bleedSpread, p.y);
      else ctx.lineTo(p.x - p.hw * bleedSpread, p.y);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      ctx.lineTo(p.x + p.hw * bleedSpread, p.y);
    }
    ctx.closePath();
    const bleedBoost = Math.min(1.35, 0.85 + config.noteGlowIntensity * 0.3);
    const bleedGrad = ctx.createLinearGradient(cx, yTop, cx, yBottom);
    bleedGrad.addColorStop(0, rgbaFromHex(color, 0.02));
    bleedGrad.addColorStop(0.65, rgbaFromHex(color, (isActive ? 0.34 : 0.21) * bleedBoost));
    bleedGrad.addColorStop(1, rgbaFromHex(color, (isActive ? 0.52 : 0.32) * bleedBoost));
    ctx.fillStyle = bleedGrad;
    ctx.fill();

    // 2. Crisp calligraphic lacquer/ink stroke body
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i === 0) ctx.moveTo(p.x - p.hw, p.y);
      else ctx.lineTo(p.x - p.hw, p.y);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      ctx.lineTo(p.x + p.hw, p.y);
    }
    ctx.closePath();
    const bodyGrad = ctx.createLinearGradient(cx, yTop, cx, yBottom);
    bodyGrad.addColorStop(0, rgbaFromHex(color, 0.1));
    bodyGrad.addColorStop(0.45, rgbaFromHex(color, isActive ? 0.92 : 0.72));
    bodyGrad.addColorStop(1, isActive ? '#FFFFFF' : rgbaFromHex(config.glowColor, 0.95));
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // 3. Delicate gold-leaf center ink vein
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = isActive ? '#FFFFFF' : rgbaFromHex(config.glowColor, 0.78);
    ctx.lineWidth = Math.max(1.1 * scale, halfMaxW * 0.28);
    ctx.lineCap = 'round';
    ctx.stroke();

    // 4. Rounded wet ink drop at calligraphy head
    const head = pts[pts.length - 1];
    ctx.fillStyle = isActive ? '#FFFFFF' : rgbaFromHex(color, 0.95);
    ctx.beginPath();
    ctx.arc(head.x, head.y, Math.max(2.5 * scale, halfMaxW * 0.78), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawInkBloomLayer(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const activeEntries: { midi: number; cx: number; color: string; intensity: number }[] = [];
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.08) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const col = state.color.startsWith('#') ? state.color : config.primaryColor;
      activeEntries.push({ midi, cx: geom.centerX * width, color: col, intensity: state.intensity });
    });
    if (activeEntries.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const entry of activeEntries) {
      const bloomR = (30 + entry.intensity * 64) * scale;
      const bloomY = strikeY - (14 + entry.intensity * 26) * scale;
      const grad = ctx.createRadialGradient(entry.cx, bloomY, 2 * scale, entry.cx, bloomY, bloomR);
      grad.addColorStop(0, rgbaFromHex(config.glowColor, 0.34 * entry.intensity));
      grad.addColorStop(0.45, rgbaFromHex(entry.color, 0.22 * entry.intensity));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(entry.cx, bloomY, bloomR * 1.15, bloomR * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      // Delicate rising calligraphy ink-smoke curl
      const curlH = (65 + entry.intensity * 105) * scale;
      const curlSway = Math.sin(timeSec * 2.4 + entry.midi * 0.9) * 26 * scale;
      ctx.strokeStyle = rgbaFromHex(entry.color, 0.26 * entry.intensity);
      ctx.lineWidth = Math.max(1.2, 2.2 * scale * entry.intensity);
      ctx.beginPath();
      ctx.moveTo(entry.cx, strikeY);
      ctx.quadraticCurveTo(entry.cx + curlSway, strikeY - curlH * 0.55, entry.cx - curlSway * 0.5, strikeY - curlH);
      ctx.stroke();
    }
    ctx.restore();
  }

  private computeHelixPoint(
    normPos: number,
    strand: 0 | 1,
    timeSec: number,
    width: number,
    height: number
  ): { x: number; y: number; z: number; depthScale: number } {
    const xStart = width * 0.08;
    const xSpan = width * 0.84;
    const cy = height * 0.5;
    const ampY = height * 0.25;
    const theta = normPos * Math.PI * 3.2 - timeSec * 1.15 + (strand === 1 ? Math.PI : 0);
    const z = Math.cos(theta); // -1 back .. +1 front
    return {
      x: xStart + normPos * xSpan,
      y: cy + Math.sin(theta) * ampY,
      z,
      depthScale: 0.68 + 0.42 * ((z + 1) * 0.5),
    };
  }

  private drawHelixStage(
    ctx: CanvasRenderingContext2D,
    minMidi: number,
    maxMidi: number,
    width: number,
    height: number,
    scale: number,
    timeSec: number,
    config: VisualizerConfig
  ): void {
    const rungCount = 30;
    const spanMidi = Math.max(1, maxMidi - minMidi);

    ctx.save();
    // 1. Subtle horizontal molecular axis
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = Math.max(1, 1.1 * scale);
    ctx.beginPath();
    ctx.moveTo(width * 0.06, height * 0.5);
    ctx.lineTo(width * 0.94, height * 0.5);
    ctx.stroke();

    // 2. Harmonic base-pair rungs bridging Strand A and Strand B
    for (let i = 0; i <= rungCount; i++) {
      const u = i / rungCount;
      const pA = this.computeHelixPoint(u, 0, timeSec, width, height);
      const pB = this.computeHelixPoint(u, 1, timeSec, width, height);
      const approxMidi = Math.round(minMidi + u * spanMidi);

      let peak = 0;
      let peakCol = config.glowColor;
      for (let m = approxMidi - 1; m <= approxMidi + 1; m++) {
        const st = this.keyStates.get(m);
        if (st && st.intensity > peak) {
          peak = st.intensity;
          peakCol = st.color.startsWith('#') ? st.color : config.glowColor;
        }
      }

      const rungGrad = ctx.createLinearGradient(pA.x, pA.y, pB.x, pB.y);
      const baseAlpha = 0.09 + peak * 0.72;
      rungGrad.addColorStop(0, rgbaFromHex(peak > 0.15 ? peakCol : config.primaryColor, baseAlpha));
      rungGrad.addColorStop(0.5, rgbaFromHex(peak > 0.15 ? '#FFFFFF' : config.glowColor, baseAlpha * 0.9));
      rungGrad.addColorStop(1, rgbaFromHex(peak > 0.15 ? peakCol : config.secondaryColor, baseAlpha));

      ctx.strokeStyle = rungGrad;
      ctx.lineWidth = Math.max(1, (1.3 + peak * 3.8) * scale);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();

      // Nucleotide nodes at rung anchors
      const nodeR = Math.max(1.8 * scale, (2.2 + peak * 4.2) * scale);
      ctx.fillStyle = peak > 0.2 ? '#FFFFFF' : rgbaFromHex(config.primaryColor, 0.35 + pA.depthScale * 0.35);
      ctx.beginPath();
      ctx.arc(pA.x, pA.y, nodeR * pA.depthScale, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = peak > 0.2 ? '#FFFFFF' : rgbaFromHex(config.secondaryColor, 0.35 + pB.depthScale * 0.35);
      ctx.beginPath();
      ctx.arc(pB.x, pB.y, nodeR * pB.depthScale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Twin 3D depth-shaded sinusoidal backbone strands
    const strandSamples = 96;
    const strands: { id: 0 | 1; color: string }[] = [
      { id: 0, color: config.primaryColor },
      { id: 1, color: config.secondaryColor },
    ];

    for (const sInfo of strands) {
      for (let i = 0; i < strandSamples; i++) {
        const u0 = i / strandSamples;
        const u1 = (i + 1) / strandSamples;
        const p0 = this.computeHelixPoint(u0, sInfo.id, timeSec, width, height);
        const p1 = this.computeHelixPoint(u1, sInfo.id, timeSec, width, height);
        const depth = (p0.depthScale + p1.depthScale) * 0.5;

        ctx.strokeStyle = rgbaFromHex(sInfo.color, 0.28 + depth * 0.55);
        ctx.lineWidth = Math.max(1.5, 4.2 * depth * scale);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }

    // 4. Active glowing resonance orbs on struck pitch coordinates
    ctx.globalCompositeOperation = 'lighter';
    this.keyStates.forEach((state, midi) => {
      if (state.intensity <= 0.08) return;
      const u = Math.max(0, Math.min(1, (midi - minMidi) / spanMidi));
      const pA = this.computeHelixPoint(u, 0, timeSec, width, height);
      const pB = this.computeHelixPoint(u, 1, timeSec, width, height);
      const col = state.color.startsWith('#') ? state.color : config.primaryColor;

      // Glowing harmonic bridge pulse (zero shadowBlur)
      const bridgeW = Math.max(2, 4.5 * state.intensity * scale);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      if (config.noteGlowIntensity > 0.15) {
        ctx.strokeStyle = rgbaFromHex(col, 0.25 * state.intensity * Math.min(1.4, config.noteGlowIntensity));
        ctx.lineWidth = bridgeW + 6.5 * scale;
        ctx.stroke();
      }
      ctx.strokeStyle = rgbaFromHex(col, 0.75 * state.intensity);
      ctx.lineWidth = bridgeW;
      ctx.stroke();

      for (const pt of [pA, pB]) {
        const orbR = (8 + state.intensity * 16) * pt.depthScale * scale;
        const g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, orbR);
        g.addColorStop(0, rgbaFromHex('#FFFFFF', 0.92 * state.intensity));
        g.addColorStop(0.35, rgbaFromHex(col, 0.65 * state.intensity));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, orbR, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    ctx.restore();
  }

  private drawHelixNote(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    normPos: number,
    strand: 0 | 1,
    pHead: number,
    pTail: number,
    color: string,
    isActive: boolean,
    timeSec: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const anchor = this.computeHelixPoint(normPos, strand, timeSec, width, height);
    const edgeY = strand === 0 ? 12 * scale : height - 12 * scale;
    const headY = anchor.y + (edgeY - anchor.y) * pHead;
    const tailY = anchor.y + (edgeY - anchor.y) * pTail;
    const headX = anchor.x + Math.sin(pHead * Math.PI * 1.5 + normPos * 6) * 14 * scale * pHead;
    const tailX = anchor.x + Math.sin(pTail * Math.PI * 1.5 + normPos * 6) * 14 * scale * pTail;

    const coreW = Math.max(2.6 * scale, (isActive ? 6.5 : 4.4) * anchor.depthScale * scale);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.quadraticCurveTo((tailX + headX) * 0.5, (tailY + headY) * 0.5, headX, headY);
    this.drawStrokeOuterGlow(ctx, coreW, color, isActive, scale, config.noteGlowIntensity);

    const grad = ctx.createLinearGradient(tailX, tailY, headX, headY);
    grad.addColorStop(0, rgbaFromHex(color, 0.08));
    grad.addColorStop(0.7, rgbaFromHex(color, 0.85));
    grad.addColorStop(1, isActive ? '#FFFFFF' : rgbaFromHex(config.glowColor, 0.98));

    ctx.strokeStyle = grad;
    ctx.lineWidth = coreW;
    ctx.stroke();

    // Luminous comet orb leading onto the helix strand
    const orbR = (isActive ? 5.4 : 3.4) * anchor.depthScale * scale;
    if (config.noteGlowIntensity > 0.15) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgbaFromHex(color, 0.34);
      ctx.beginPath();
      ctx.arc(headX, headY, orbR * 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = isActive ? '#FFFFFF' : color;
    ctx.beginPath();
    ctx.arc(headX, headY, orbR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawLightBeams(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.keyStates.forEach((state, midi) => {
      if (state.beamAlpha <= 0.02) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const cx = geom.centerX * width;
      const bw = Math.max(10 * scale, geom.w * width * 1.9);
      const beamH = 260 * scale * (0.5 + state.beamAlpha * 0.6);

      if (config.layoutMode === 'mirror') {
        const grad = ctx.createLinearGradient(cx, strikeY - beamH * 0.5, cx, strikeY + beamH * 0.5);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.5, rgbaFromHex(state.color.startsWith('#') ? state.color : config.primaryColor, state.beamAlpha * 0.35));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(cx - bw * 0.5, strikeY - beamH * 0.5, bw, beamH);
      } else {
        const grad = ctx.createLinearGradient(cx, strikeY, cx, strikeY - beamH);
        const beamHex = state.color.startsWith('#') ? state.color : config.primaryColor;
        grad.addColorStop(0, rgbaFromHex(beamHex, state.beamAlpha * 0.42));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(cx - bw * 0.5, strikeY - beamH, bw, beamH);
      }
    });
    ctx.restore();
  }

  private drawStrikeHorizon(
    ctx: CanvasRenderingContext2D,
    width: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    if (config.noteGlowIntensity > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      const glowH = 18 * scale;
      const grad = ctx.createLinearGradient(0, strikeY - glowH, 0, strikeY + glowH * 0.4);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.75, rgbaFromHex(config.glowColor, 0.32));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, strikeY - glowH, width, glowH * 1.4);

      ctx.strokeStyle = rgbaFromHex(config.glowColor, 0.55);
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    }
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    ctx.moveTo(0, strikeY);
    ctx.lineTo(width, strikeY);
    ctx.stroke();
    ctx.restore();
  }

  private drawRadialRing(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    minMidi: number,
    maxMidi: number,
    width: number,
    height: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const baseRadius = Math.min(width, height) * 0.19;

    ctx.save();
    ctx.strokeStyle = rgbaFromHex(config.glowColor, 0.25);
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Radial key ticks
    for (const k of keys) {
      const normPos = (k.midi - minMidi) / Math.max(1, maxMidi - minMidi);
      const angle = -Math.PI * 0.85 + normPos * Math.PI * 1.7;
      const state = this.keyStates.get(k.midi);
      const len = (k.isBlack ? 10 : 18) * scale + (state ? state.intensity * 18 * scale : 0);
      const rIn = baseRadius - len;
      const rOut = baseRadius + (state ? state.intensity * 6 * scale : 0);

      ctx.strokeStyle = state
        ? '#FFFFFF'
        : k.isBlack
        ? 'rgba(255,255,255,0.18)'
        : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = (k.isBlack ? 2 : 3.5) * scale;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * rIn, cy + Math.sin(angle) * rIn);
      ctx.lineTo(cx + Math.cos(angle) * rOut, cy + Math.sin(angle) * rOut);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawConstellationLayer(
    ctx: CanvasRenderingContext2D,
    nodes: {
      x: number;
      y: number;
      time: number;
      color: string;
      isActive: boolean;
      tailLen?: number;
      dimmed?: boolean;
    }[],
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Connect harmonic chords & nearby melodic neighbors with starlight filaments
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      if (a.dimmed) continue;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        if (b.dimmed) continue;
        const dt = Math.abs(b.time - a.time);
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        const dist = Math.hypot(dx, dy);
        if (dt <= 0.16 && dist < 900 * scale) {
          const lineAlpha = Math.max(0.12, 0.45 * (1 - dist / (1100 * scale)));
          ctx.strokeStyle = rgbaFromHex(a.color, a.isActive || b.isActive ? lineAlpha * 1.4 : lineAlpha);
          ctx.lineWidth = (a.isActive && b.isActive ? 2.0 : 1.2) * scale;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        } else if (dt > 0.16 && dt <= 0.48 && dist < 380 * scale) {
          ctx.strokeStyle = rgbaFromHex(a.color, 0.22);
          ctx.lineWidth = 1.0 * scale;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }

    // Draw star nodes, duration tails, and 4-point flares
    for (const n of nodes) {
      ctx.globalAlpha = n.dimmed ? 0.3 : 1;
      if (n.tailLen && n.tailLen > 4 * scale) {
        const tailGrad = ctx.createLinearGradient(n.x, n.y - n.tailLen, n.x, n.y);
        tailGrad.addColorStop(0, 'rgba(0,0,0,0)');
        tailGrad.addColorStop(1, rgbaFromHex(n.color, n.isActive ? 0.75 : 0.45));
        ctx.strokeStyle = tailGrad;
        ctx.lineWidth = (n.isActive ? 2.6 : 1.6) * scale;
        ctx.beginPath();
        ctx.moveTo(n.x, n.y - n.tailLen);
        ctx.lineTo(n.x, n.y);
        ctx.stroke();
      }

      const haloSize = (n.isActive ? 38 : 24) * scale * Math.max(0.7, config.noteGlowIntensity * 0.85);
      const sprite = this.getGlowSprite(n.color);
      ctx.drawImage(sprite, n.x - haloSize * 0.5, n.y - haloSize * 0.5, haloSize, haloSize);

      const coreR = (n.isActive ? 5.2 : 3.4) * scale;
      ctx.fillStyle = n.isActive ? '#FFFFFF' : n.color;
      ctx.beginPath();
      ctx.arc(n.x, n.y, coreR, 0, Math.PI * 2);
      ctx.fill();

      if (n.isActive) {
        const ray = 16 * scale;
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.4 * scale;
        ctx.beginPath();
        ctx.moveTo(n.x - ray, n.y);
        ctx.lineTo(n.x + ray, n.y);
        ctx.moveTo(n.x, n.y - ray);
        ctx.lineTo(n.x, n.y + ray);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawOrbitArc(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    startAngle: number,
    endAngle: number,
    color: string,
    isActive: boolean,
    scale: number,
    config: VisualizerConfig
  ): void {
    const coreW = Math.max(3.5 * scale, (isActive ? 7.5 : 5.5) * scale);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, startAngle, endAngle);
    this.drawStrokeOuterGlow(ctx, coreW, color, isActive, scale, config.noteGlowIntensity);
    ctx.strokeStyle = isActive ? '#FFFFFF' : color;
    ctx.lineWidth = coreW;
    ctx.stroke();

    // Comet head dot
    const hx = cx + Math.cos(startAngle) * r;
    const hy = cy + Math.sin(startAngle) * r;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(hx, hy, (isActive ? 4.8 : 3.2) * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawOrbitGuidesAndMeridian(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    minMidi: number,
    maxMidi: number,
    width: number,
    height: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minR = Math.min(width, height) * 0.11;
    const maxR = Math.min(width, height) * 0.45;

    ctx.save();
    // Subtle concentric C-octave orbit rings & bright rings for active notes
    for (const k of keys) {
      const state = this.keyStates.get(k.midi);
      const isOctave = !k.isBlack && k.midi % 12 === 0;
      if (!isOctave && (!state || state.intensity <= 0.08)) continue;
      const normPos = (k.midi - minMidi) / Math.max(1, maxMidi - minMidi);
      const r = minR + normPos * (maxR - minR);
      ctx.strokeStyle = state && state.intensity > 0.08
        ? rgbaFromHex(state.color, Math.min(0.65, state.intensity * 0.55))
        : 'rgba(255,255,255,0.05)';
      ctx.lineWidth = state && state.intensity > 0.08 ? 2 * scale : 1 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 12-o'clock Meridian Strike Laser
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(cx, cy - minR * 0.85, cx, cy - maxR * 1.05);
    grad.addColorStop(0, rgbaFromHex(config.glowColor, 0.25));
    grad.addColorStop(0.5, rgbaFromHex(config.glowColor, 0.72));
    grad.addColorStop(1, rgbaFromHex(config.glowColor, 0.25));
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    ctx.beginPath();
    ctx.moveTo(cx, cy - minR * 0.85);
    ctx.lineTo(cx, cy - maxR * 1.05);
    ctx.stroke();
    ctx.restore();
  }

  private drawHorizontalLaneGuides(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    width: number,
    height: number,
    strikeX: number,
    scale: number
  ): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.038)';
    ctx.lineWidth = Math.max(1, 1 * scale);
    for (const k of keys) {
      if (!k.isBlack && k.midi % 12 === 0) {
        const ly = (1 - k.x) * height;
        ctx.beginPath();
        ctx.moveTo(strikeX, ly);
        ctx.lineTo(width, ly);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawHorizontalLightBeams(
    ctx: CanvasRenderingContext2D,
    keyMap: Map<number, KeyGeometry>,
    width: number,
    height: number,
    strikeX: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.keyStates.forEach((state, midi) => {
      if (state.beamAlpha <= 0.02) return;
      const geom = keyMap.get(midi);
      if (!geom) return;
      const cy = (1 - geom.centerX) * height;
      const bh = Math.max(10 * scale, geom.w * height * 1.9);
      const beamW = Math.min(width - strikeX, 280 * scale * (0.5 + state.beamAlpha * 0.6));
      const grad = ctx.createLinearGradient(strikeX, cy, strikeX + beamW, cy);
      const beamHex = state.color.startsWith('#') ? state.color : config.primaryColor;
      grad.addColorStop(0, rgbaFromHex(beamHex, state.beamAlpha * 0.42));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(strikeX, cy - bh * 0.5, beamW, bh);
    });
    ctx.restore();
  }

  private drawVerticalStrikeHorizon(
    ctx: CanvasRenderingContext2D,
    height: number,
    strikeX: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    if (config.noteGlowIntensity > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      const glowW = 18 * scale;
      const grad = ctx.createLinearGradient(strikeX - glowW * 0.4, 0, strikeX + glowW, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.25, rgbaFromHex(config.glowColor, 0.34));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(strikeX - glowW * 0.4, 0, glowW * 1.4, height);

      ctx.strokeStyle = rgbaFromHex(config.glowColor, 0.58);
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    }
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.beginPath();
    ctx.moveTo(strikeX, 0);
    ctx.lineTo(strikeX, height);
    ctx.stroke();
    ctx.restore();
  }

  private ensureStaticVerticalKeyboard(
    keys: KeyGeometry[],
    leftKeyboardWidth: number,
    height: number,
    scale: number
  ): HTMLCanvasElement | null {
    const cw = Math.max(1, Math.ceil(leftKeyboardWidth));
    const ch = Math.max(1, Math.ceil(height));
    const firstMidi = keys.length > 0 ? keys[0].midi : 21;
    const lastMidi = keys.length > 0 ? keys[keys.length - 1].midi : 108;
    const cacheKey = `${cw}|${ch}|${firstMidi}|${lastMidi}|${scale.toFixed(3)}`;
    if (this.vkbBaseCanvas && this.vkbBaseKey === cacheKey) {
      return this.vkbBaseCanvas;
    }
    if (!this.vkbBaseCanvas) {
      this.vkbBaseCanvas = document.createElement('canvas');
    }
    this.vkbBaseCanvas.width = cw;
    this.vkbBaseCanvas.height = ch;
    const bctx = this.vkbBaseCanvas.getContext('2d', { alpha: false });
    if (!bctx) return null;

    bctx.fillStyle = '#0B0C11';
    bctx.fillRect(0, 0, cw, ch);

    const whiteBaseGrad = bctx.createLinearGradient(1 * scale, 0, leftKeyboardWidth - 2 * scale, 0);
    whiteBaseGrad.addColorStop(0, '#B8BFC9');
    whiteBaseGrad.addColorStop(0.12, '#E2E6EC');
    whiteBaseGrad.addColorStop(0.88, '#F4F5F7');
    whiteBaseGrad.addColorStop(1, '#D4D8DF');

    for (const k of keys) {
      if (k.isBlack) continue;
      const ky = (1 - k.x - k.w) * height + 0.8 * scale;
      const kh = k.w * height - 1.6 * scale;
      const kx = 1 * scale;
      const kw = leftKeyboardWidth - 3 * scale;
      bctx.fillStyle = whiteBaseGrad;
      roundRectPath(bctx, kx, ky, kw, kh, 3 * scale);
      bctx.fill();

      if (k.midi % 12 === 0) {
        const octave = Math.floor(k.midi / 12) - 1;
        if (octave >= 1 && octave <= 8) {
          const fontSize = Math.max(7 * scale, Math.min(kh * 0.78, kw * 0.22, 16 * scale));
          if (fontSize >= 5.5 * scale && kw >= 36 * scale) {
            bctx.font = `600 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            bctx.textAlign = 'left';
            bctx.textBaseline = 'middle';
            bctx.fillStyle = 'rgba(71, 85, 105, 0.85)';
            bctx.fillText(`C${octave}`, kx + Math.max(4 * scale, kw * 0.06), ky + kh * 0.5);
          }
        }
      }
    }

    const blackW = leftKeyboardWidth * 0.62;
    const blackBaseGrad = bctx.createLinearGradient(1 * scale, 0, 1 * scale + blackW, 0);
    blackBaseGrad.addColorStop(0, '#11131A');
    blackBaseGrad.addColorStop(0.85, '#1D202A');
    blackBaseGrad.addColorStop(1, '#2D3240');
    bctx.strokeStyle = 'rgba(255,255,255,0.08)';
    bctx.lineWidth = Math.max(0.8, 1 * scale);

    for (const k of keys) {
      if (!k.isBlack) continue;
      const ky = (1 - k.x - k.w) * height;
      const kh = k.w * height;
      const kx = 1 * scale;
      bctx.fillStyle = blackBaseGrad;
      roundRectPath(bctx, kx, ky, blackW, kh, 2.5 * scale);
      bctx.fill();
      bctx.stroke();
    }

    bctx.fillStyle = 'rgba(130, 30, 42, 0.72)';
    bctx.fillRect(leftKeyboardWidth - Math.max(2, 3 * scale), 0, Math.max(2, 3 * scale), height);

    this.vkbBaseKey = cacheKey;
    return this.vkbBaseCanvas;
  }

  private drawVerticalPianoKeyboard(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    leftKeyboardWidth: number,
    height: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    const baseCanvas = this.ensureStaticVerticalKeyboard(keys, leftKeyboardWidth, height, scale);
    if (baseCanvas) {
      ctx.drawImage(baseCanvas, 0, 0, leftKeyboardWidth, height);
    } else {
      ctx.fillStyle = '#0B0C11';
      ctx.fillRect(0, 0, leftKeyboardWidth, height);
    }

    if (this.keyStates.size === 0) {
      ctx.restore();
      return;
    }

    // Only redraw pressed white keys & affected/pressed black keys on top of the cached base
    let anyWhitePressed = false;
    for (const k of keys) {
      if (k.isBlack) continue;
      const state = this.keyStates.get(k.midi);
      if (!state || state.intensity <= 0.05) continue;
      anyWhitePressed = true;
      const ky = (1 - k.x - k.w) * height + 0.8 * scale;
      const kh = k.w * height - 1.6 * scale;
      const depressOffset = state.intensity > 0.08 ? 3 * scale * state.intensity : 0;
      const kx = 1 * scale + depressOffset;
      const kw = leftKeyboardWidth - 3 * scale - depressOffset;

      ctx.fillStyle = '#0B0C11';
      ctx.fillRect(0, ky - 0.5 * scale, leftKeyboardWidth - Math.max(2, 3 * scale), kh + scale);

      const activeHex = state.color.startsWith('#') ? state.color : config.primaryColor;
      const grad = ctx.createLinearGradient(kx, ky, kx + kw, ky);
      grad.addColorStop(0, '#CBD2DC');
      grad.addColorStop(0.45, lerpColor('#E8EAEE', activeHex, state.intensity * 0.72));
      grad.addColorStop(1, activeHex);
      ctx.fillStyle = grad;

      roundRectPath(ctx, kx, ky, kw, kh, 3 * scale);
      ctx.fill();

      if (k.midi % 12 === 0) {
        const octave = Math.floor(k.midi / 12) - 1;
        if (octave >= 1 && octave <= 8) {
          const fontSize = Math.max(7 * scale, Math.min(kh * 0.78, kw * 0.22, 16 * scale));
          if (fontSize >= 5.5 * scale && kw >= 36 * scale) {
            ctx.font = `600 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillStyle =
              state.intensity > 0.18 ? 'rgba(15, 23, 42, 0.92)' : 'rgba(71, 85, 105, 0.85)';
            ctx.fillText(`C${octave}`, kx + Math.max(4 * scale, kw * 0.06), ky + kh * 0.5);
          }
        }
      }
    }

    const blackW = leftKeyboardWidth * 0.62;
    let blackBaseGrad: CanvasGradient | null = null;
    for (const k of keys) {
      if (!k.isBlack) continue;
      const state = this.keyStates.get(k.midi);
      const isPressed = Boolean(state && state.intensity > 0.05);
      const neighborPressed =
        anyWhitePressed &&
        ((this.keyStates.get(k.midi - 1)?.intensity ?? 0) > 0.05 ||
          (this.keyStates.get(k.midi + 1)?.intensity ?? 0) > 0.05);
      if (!isPressed && !neighborPressed) continue;

      const ky = (1 - k.x - k.w) * height;
      const kh = k.w * height;
      const depressOffset = isPressed && state!.intensity > 0.08 ? 2 * scale * state!.intensity : 0;
      const kx = 1 * scale + depressOffset;

      if (isPressed && state) {
        const activeHex = state.color.startsWith('#') ? state.color : config.primaryColor;
        const grad = ctx.createLinearGradient(kx, ky, kx + blackW, ky);
        grad.addColorStop(0, '#1A1C24');
        grad.addColorStop(0.65, lerpColor('#242733', activeHex, state.intensity * 0.9));
        grad.addColorStop(1, activeHex);
        ctx.fillStyle = grad;
      } else {
        if (!blackBaseGrad) {
          blackBaseGrad = ctx.createLinearGradient(1 * scale, 0, 1 * scale + blackW, 0);
          blackBaseGrad.addColorStop(0, '#11131A');
          blackBaseGrad.addColorStop(0.85, '#1D202A');
          blackBaseGrad.addColorStop(1, '#2D3240');
        }
        ctx.fillStyle = blackBaseGrad;
      }

      roundRectPath(ctx, kx, ky, blackW, kh, 2.5 * scale);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = Math.max(0.8, 1 * scale);
      ctx.stroke();
    }

    if (anyWhitePressed) {
      ctx.fillStyle = 'rgba(130, 30, 42, 0.72)';
      ctx.fillRect(leftKeyboardWidth - Math.max(2, 3 * scale), 0, Math.max(2, 3 * scale), height);
    }
    ctx.restore();
  }

  private drawVerticalActiveKeyLabels(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    keyMap: Map<number, KeyGeometry>,
    width: number,
    height: number,
    strikeX: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const labelScale = Math.max(0.6, Math.min(2.2, config.keyLabelScale ?? 1));
    const firstWhite = keys.find((k) => !k.isBlack);
    const whiteKeyPx = firstWhite ? firstWhite.w * height : 22 * scale;
    const labelW = Math.max(20 * scale, Math.min(whiteKeyPx * 1.15, 32 * scale)) * labelScale;
    const labelH = labelW * (4 / 3);
    const leftGap = Math.max(5 * scale, 8 * scale * Math.min(1.4, labelScale));

    const activeEntries: { geom: KeyGeometry; originalMidi: number; alpha: number }[] = [];
    this.keyStates.forEach((state, displayMidi) => {
      if (state.intensity <= 0.14) return;
      const geom = keyMap.get(displayMidi);
      if (!geom) return;
      activeEntries.push({
        geom,
        originalMidi: state.originalMidi,
        alpha: Math.min(1, state.intensity * 1.4),
      });
    });
    if (activeEntries.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const singleCharFontSize = Math.max(8 * scale, Math.min(labelW * 0.48, 15 * scale * labelScale));
    const twoCharFontSize = Math.max(7.5 * scale, Math.min(labelW * 0.4, 12.5 * scale * labelScale));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const entry of activeEntries) {
      const { geom, originalMidi, alpha } = entry;
      const text = getKeyLabelText(originalMidi, geom.midi, config);
      const fontSize = text.length > 1 ? twoCharFontSize : singleCharFontSize;
      ctx.font = `700 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;

      const colOffset = geom.isBlack ? labelW * 1.12 : 0;
      const lx = Math.min(width - labelW - 2 * scale, strikeX + leftGap + colOffset);
      const rawY = (1 - geom.centerX) * height - labelH * 0.5;
      const ly = Math.max(2 * scale, Math.min(height - labelH - 2 * scale, rawY));

      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(8, 10, 15, 0.82)';
      roundRectPath(ctx, lx, ly, labelW, labelH, 3 * scale * Math.min(1.5, labelScale));
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = Math.max(0.8, 1.1 * scale);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(text, lx + labelW * 0.5, ly + labelH * 0.52);
    }
    ctx.restore();
  }

  private spawnNoteBurst(
    note: MidiNote,
    displayMidi: number,
    geom: KeyGeometry,
    minMidi: number,
    maxMidi: number,
    color: string,
    width: number,
    height: number,
    strikeX: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const velFactor = Math.min(1.6, Math.max(0.35, note.velocity * config.velocitySensitivity));
    const count = Math.round(12 * config.particleDensity * velFactor);

    const { originX, originY, baseAngle, spread } = this.resolveStrikeOrigin(
      displayMidi,
      geom,
      minMidi,
      maxMidi,
      width,
      height,
      strikeX,
      strikeY,
      config
    );

    if (config.shockwaveEnabled) {
      this.shockwaves.push({
        x: originX,
        y: originY,
        radius: 4 * scale,
        maxRadius: (36 + velFactor * 42) * scale,
        alpha: 0.72,
        color,
      });
    }

    const shape: ParticleShape = config.particleShape ?? 'glow';
    const bounceFloor =
      config.layoutMode !== 'radial' &&
      config.layoutMode !== 'orbit' &&
      config.layoutMode !== 'tunnel' &&
      config.layoutMode !== 'kaleidoscope' &&
      config.layoutMode !== 'vortex' &&
      config.layoutMode !== 'helix'
        ? strikeY
        : undefined;

    for (let i = 0; i < count; i++) {
      if (this.particles.length >= 2600) break;
      const angle = baseAngle + (Math.random() - 0.5) * spread;
      const speed = (65 + Math.random() * 210) * config.particleSpeed * velFactor * scale;
      const maxLife = (0.45 + Math.random() * 0.75) / Math.max(0.4, config.decaySpeed);

      this.particles.push({
        x: originX + (config.layoutMode === 'scroll' ? 0 : (Math.random() - 0.5) * geom.w * width * 0.55),
        y: originY + (config.layoutMode === 'scroll' ? (Math.random() - 0.5) * geom.w * height * 0.55 : 0),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: (10 + Math.random() * 18) * config.particleSize * scale,
        alpha: 0.85 + Math.random() * 0.15,
        life: 0,
        maxLife,
        color,
        trailX: originX,
        trailY: originY,
        shape,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 7.5,
        flutterPhase: Math.random() * Math.PI * 2,
        bounceY: bounceFloor,
      });
    }
  }

  private spawnSustainSpark(
    displayMidi: number,
    geom: KeyGeometry,
    minMidi: number,
    maxMidi: number,
    color: string,
    width: number,
    height: number,
    strikeX: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    const { originX: baseX, originY: baseY, baseAngle } = this.resolveStrikeOrigin(
      displayMidi,
      geom,
      minMidi,
      maxMidi,
      width,
      height,
      strikeX,
      strikeY,
      config
    );

    let originX = baseX;
    let originY = baseY;
    let vx = (Math.random() - 0.5) * 45 * config.particleSpeed * scale;
    let vy = (-40 - Math.random() * 90) * config.particleSpeed * scale;

    if (
      config.layoutMode === 'radial' ||
      config.layoutMode === 'orbit' ||
      config.layoutMode === 'kaleidoscope' ||
      config.layoutMode === 'vortex' ||
      config.layoutMode === 'helix'
    ) {
      vx = Math.cos(baseAngle) * 80 * config.particleSpeed * scale;
      vy = Math.sin(baseAngle) * 80 * config.particleSpeed * scale;
    } else if (config.layoutMode === 'scroll') {
      originY = baseY + (Math.random() - 0.5) * geom.w * height * 0.5;
      vx = (45 + Math.random() * 90) * config.particleSpeed * scale;
      vy = (Math.random() - 0.5) * 45 * config.particleSpeed * scale;
    } else {
      originX = baseX + (Math.random() - 0.5) * geom.w * width * 0.5;
    }

    this.particles.push({
      x: originX,
      y: originY,
      vx,
      vy,
      size: (8 + Math.random() * 11) * config.particleSize * scale,
      alpha: 0.7,
      life: 0,
      maxLife: (0.4 + Math.random() * 0.5) / Math.max(0.4, config.decaySpeed),
      color,
      trailX: originX,
      trailY: originY,
      shape: config.particleShape ?? 'glow',
      rotation: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 5.0,
      flutterPhase: Math.random() * Math.PI * 2,
    });
  }

  private updateAndDrawShockwaves(
    ctx: CanvasRenderingContext2D,
    scale: number,
    dt: number
  ): void {
    if (this.shockwaves.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += (sw.maxRadius - sw.radius) * Math.min(1, dt * 8.5);
      sw.alpha -= dt * 2.1;
      if (sw.alpha <= 0.01) {
        const last = this.shockwaves.length - 1;
        if (i !== last) this.shockwaves[i] = this.shockwaves[last];
        this.shockwaves.pop();
        continue;
      }
      ctx.strokeStyle = sw.color.startsWith('#')
        ? rgbaFromHex(sw.color, sw.alpha)
        : sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.lineWidth = Math.max(1, 2.2 * scale);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private updateAndDrawParticles(
    ctx: CanvasRenderingContext2D,
    scale: number,
    dt: number,
    config: VisualizerConfig
  ): void {
    if (this.particles.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const gravityAccel = config.particleGravity * 260 * scale;
    const drag = Math.pow(0.28, dt);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }

      p.trailX = p.x;
      p.trailY = p.y;
      p.vx *= drag;
      p.vy = p.vy * drag + gravityAccel * dt;
      if (p.shape === 'petal') {
        p.x += (p.vx + Math.sin(p.life * 6.5 + p.flutterPhase) * 28 * scale) * dt;
      } else {
        p.x += p.vx * dt;
      }
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;

      // Secondary bounce on strike line for falling shards/sparks
      if (
        p.shape === 'shard' &&
        !p.bounced &&
        p.bounceY !== undefined &&
        config.particleGravity > 0.3 &&
        p.vy > 0 &&
        p.y >= p.bounceY
      ) {
        p.y = p.bounceY - 1 * scale;
        p.vy = -Math.abs(p.vy) * 0.48;
        p.vx *= 1.15;
        p.bounced = true;
      }

      const progress = p.life / p.maxLife;
      const alpha = p.alpha * (1 - progress * progress);

      // Trail streak
      if (config.particleTrail > 0.08) {
        const tailX = p.x - (p.x - p.trailX) * (1 + config.particleTrail * 3.5);
        const tailY = p.y - (p.y - p.trailY) * (1 + config.particleTrail * 3.5);
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, p.size * 0.14);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }

      const drawSize = p.size * (1 - progress * 0.35);
      ctx.globalAlpha = alpha;

      if (p.shape === 'star') {
        const star = this.getStarSprite(p.color);
        const s = drawSize * 1.25;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.drawImage(star, -s * 0.5, -s * 0.5, s, s);
        ctx.restore();
      } else if (p.shape === 'shard') {
        const len = drawSize * 0.58;
        const wid = drawSize * 0.22;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(len, 0);
        ctx.lineTo(-len * 0.5, wid);
        ctx.lineTo(-len * 0.25, 0);
        ctx.lineTo(-len * 0.5, -wid);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(0, 0, wid * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.shape === 'petal') {
        const rx = drawSize * 0.36;
        const ry = drawSize * 0.18;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.ellipse(rx * 0.15, 0, rx * 0.45, ry * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (p.shape === 'ring') {
        const rad = drawSize * 0.36;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.1, drawSize * 0.08);
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = Math.max(0.7, drawSize * 0.04);
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad * 0.72, -Math.PI * 0.85, -Math.PI * 0.25);
        ctx.stroke();
      } else {
        const sprite = this.getGlowSprite(p.color);
        ctx.drawImage(sprite, p.x - drawSize * 0.5, p.y - drawSize * 0.5, drawSize, drawSize);
      }
    }

    ctx.restore();
  }

  private updateAndDrawDust(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    scale: number,
    dt: number,
    config: VisualizerConfig,
    songTime: number
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sprite = this.getGlowSprite(config.glowColor);
    for (const d of this.dust) {
      d.x = (d.x + d.vx * dt + 1) % 1;
      d.y = (d.y + d.vy * dt + 1) % 1;
      const twinkle = 0.6 + 0.4 * Math.sin(songTime * 2.2 + d.phase);
      ctx.globalAlpha = d.alpha * twinkle;
      const s = d.size * 7 * scale;
      ctx.drawImage(sprite, d.x * width - s * 0.5, d.y * height - s * 0.5, s, s);
    }
    ctx.restore();
  }

  private ensureStaticPianoKeyboard(
    keys: KeyGeometry[],
    width: number,
    keyboardHeight: number,
    scale: number
  ): HTMLCanvasElement | null {
    const cw = Math.max(1, Math.ceil(width));
    const ch = Math.max(1, Math.ceil(keyboardHeight));
    const firstMidi = keys.length > 0 ? keys[0].midi : 21;
    const lastMidi = keys.length > 0 ? keys[keys.length - 1].midi : 108;
    const cacheKey = `${cw}|${ch}|${firstMidi}|${lastMidi}|${scale.toFixed(3)}`;
    if (this.kbBaseCanvas && this.kbBaseKey === cacheKey) {
      return this.kbBaseCanvas;
    }
    if (!this.kbBaseCanvas) {
      this.kbBaseCanvas = document.createElement('canvas');
    }
    this.kbBaseCanvas.width = cw;
    this.kbBaseCanvas.height = ch;
    const bctx = this.kbBaseCanvas.getContext('2d', { alpha: false });
    if (!bctx) return null;

    bctx.fillStyle = '#0B0C11';
    bctx.fillRect(0, 0, cw, ch);

    const kyBase = 2 * scale;
    const khBase = keyboardHeight - 3 * scale;
    const whiteBaseGrad = bctx.createLinearGradient(0, kyBase, 0, kyBase + khBase);
    whiteBaseGrad.addColorStop(0, '#D4D8DF');
    whiteBaseGrad.addColorStop(0.12, '#F4F5F7');
    whiteBaseGrad.addColorStop(0.92, '#E2E6EC');
    whiteBaseGrad.addColorStop(1, '#B8BFC9');

    for (const k of keys) {
      if (k.isBlack) continue;
      const kx = k.x * width + 0.8 * scale;
      const kw = k.w * width - 1.6 * scale;
      bctx.fillStyle = whiteBaseGrad;
      roundRectPath(bctx, kx, kyBase, kw, khBase, 3 * scale);
      bctx.fill();

      if (k.midi % 12 === 0) {
        const octave = Math.floor(k.midi / 12) - 1;
        if (octave >= 1 && octave <= 8) {
          const fontSize = Math.max(7 * scale, Math.min(kw * 0.56, khBase * 0.17, 18 * scale));
          if (fontSize >= 5.5 * scale && khBase >= 28 * scale) {
            bctx.font = `600 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            bctx.textAlign = 'center';
            bctx.textBaseline = 'bottom';
            bctx.fillStyle = 'rgba(71, 85, 105, 0.85)';
            const labelY = kyBase + khBase - Math.max(4 * scale, khBase * 0.055);
            bctx.fillText(`C${octave}`, kx + kw * 0.5, labelY);
          }
        }
      }
    }

    const blackH = keyboardHeight * 0.62;
    const blackKy = 1 * scale;
    const blackBaseGrad = bctx.createLinearGradient(0, blackKy, 0, blackKy + blackH);
    blackBaseGrad.addColorStop(0, '#11131A');
    blackBaseGrad.addColorStop(0.85, '#1D202A');
    blackBaseGrad.addColorStop(1, '#2D3240');
    bctx.strokeStyle = 'rgba(255,255,255,0.08)';
    bctx.lineWidth = Math.max(0.8, 1 * scale);

    for (const k of keys) {
      if (!k.isBlack) continue;
      const kx = k.x * width;
      const kw = k.w * width;
      bctx.fillStyle = blackBaseGrad;
      roundRectPath(bctx, kx, blackKy, kw, blackH, 2.5 * scale);
      bctx.fill();
      bctx.stroke();
    }

    bctx.fillStyle = 'rgba(130, 30, 42, 0.72)';
    bctx.fillRect(0, 0, width, Math.max(2, 3 * scale));

    this.kbBaseKey = cacheKey;
    return this.kbBaseCanvas;
  }

  private drawPianoKeyboard(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    width: number,
    _height: number,
    keyboardHeight: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    const baseCanvas = this.ensureStaticPianoKeyboard(keys, width, keyboardHeight, scale);
    if (baseCanvas) {
      ctx.drawImage(baseCanvas, 0, strikeY, width, keyboardHeight);
    } else {
      ctx.fillStyle = '#0B0C11';
      ctx.fillRect(0, strikeY, width, keyboardHeight);
    }

    if (this.keyStates.size === 0) {
      ctx.restore();
      return;
    }

    // Only draw pressed white keys on top of the static cached keyboard
    let anyWhitePressed = false;
    for (const k of keys) {
      if (k.isBlack) continue;
      const state = this.keyStates.get(k.midi);
      if (!state || state.intensity <= 0.05) continue;
      anyWhitePressed = true;
      const kx = k.x * width + 0.8 * scale;
      const kw = k.w * width - 1.6 * scale;
      const depressOffset = state.intensity > 0.08 ? 3 * scale * state.intensity : 0;
      const ky = strikeY + 2 * scale + depressOffset;
      const kh = keyboardHeight - 3 * scale - depressOffset;

      ctx.fillStyle = '#0B0C11';
      ctx.fillRect(kx - 0.4 * scale, strikeY + Math.max(2, 3 * scale), kw + 0.8 * scale, keyboardHeight - Math.max(2, 3 * scale));

      const activeHex = state.color.startsWith('#') ? state.color : config.primaryColor;
      const grad = ctx.createLinearGradient(kx, ky, kx, ky + kh);
      grad.addColorStop(0, activeHex);
      grad.addColorStop(0.55, lerpColor('#E8EAEE', activeHex, state.intensity * 0.72));
      grad.addColorStop(1, '#CBD2DC');
      ctx.fillStyle = grad;

      roundRectPath(ctx, kx, ky, kw, kh, 3 * scale);
      ctx.fill();

      if (state.intensity > 0.15) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = rgbaFromHex(config.glowColor, state.intensity * 0.35);
        ctx.fillRect(kx, ky, kw, kh * 0.35);
        ctx.restore();
      }

      if (k.midi % 12 === 0) {
        const octave = Math.floor(k.midi / 12) - 1;
        if (octave >= 1 && octave <= 8) {
          const fontSize = Math.max(7 * scale, Math.min(kw * 0.56, kh * 0.17, 18 * scale));
          if (fontSize >= 5.5 * scale && kh >= 28 * scale) {
            ctx.font = `600 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle =
              state.intensity > 0.18 ? 'rgba(15, 23, 42, 0.92)' : 'rgba(71, 85, 105, 0.85)';
            const labelY = ky + kh - Math.max(4 * scale, kh * 0.055);
            ctx.fillText(`C${octave}`, kx + kw * 0.5, labelY);
          }
        }
      }
    }

    // Only redraw pressed black keys or black keys overlapping a pressed white key
    const blackH = keyboardHeight * 0.62;
    let blackBaseGrad: CanvasGradient | null = null;
    for (const k of keys) {
      if (!k.isBlack) continue;
      const state = this.keyStates.get(k.midi);
      const isPressed = Boolean(state && state.intensity > 0.05);
      const neighborPressed =
        anyWhitePressed &&
        ((this.keyStates.get(k.midi - 1)?.intensity ?? 0) > 0.05 ||
          (this.keyStates.get(k.midi + 1)?.intensity ?? 0) > 0.05);
      if (!isPressed && !neighborPressed) continue;

      const kx = k.x * width;
      const kw = k.w * width;
      const depressOffset = isPressed && state!.intensity > 0.08 ? 2.5 * scale * state!.intensity : 0;
      const ky = strikeY + 1 * scale + depressOffset;

      if (isPressed && state) {
        const activeHex = state.color.startsWith('#') ? state.color : config.primaryColor;
        const grad = ctx.createLinearGradient(kx, ky, kx, ky + blackH);
        grad.addColorStop(0, '#1A1C24');
        grad.addColorStop(0.65, lerpColor('#242733', activeHex, state.intensity * 0.9));
        grad.addColorStop(1, activeHex);
        ctx.fillStyle = grad;
      } else {
        if (!blackBaseGrad) {
          const baseKy = strikeY + 1 * scale;
          blackBaseGrad = ctx.createLinearGradient(0, baseKy, 0, baseKy + blackH);
          blackBaseGrad.addColorStop(0, '#11131A');
          blackBaseGrad.addColorStop(0.85, '#1D202A');
          blackBaseGrad.addColorStop(1, '#2D3240');
        }
        ctx.fillStyle = blackBaseGrad;
      }

      roundRectPath(ctx, kx, ky, kw, blackH, 2.5 * scale);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = Math.max(0.8, 1 * scale);
      ctx.stroke();
    }

    if (anyWhitePressed) {
      ctx.fillStyle = 'rgba(130, 30, 42, 0.72)';
      ctx.fillRect(0, strikeY, width, Math.max(2, 3 * scale));
    }

    ctx.restore();
  }

  private drawActiveKeyLabels(
    ctx: CanvasRenderingContext2D,
    keys: KeyGeometry[],
    keyMap: Map<number, KeyGeometry>,
    width: number,
    strikeY: number,
    scale: number,
    config: VisualizerConfig
  ): void {
    // Find white key reference width so 3:4 labels fit cleanly above keys
    const labelScale = Math.max(0.6, Math.min(2.2, config.keyLabelScale ?? 1));
    const firstWhite = keys.find((k) => !k.isBlack);
    const whiteKeyPx = firstWhite ? firstWhite.w * width : 36 * scale;
    const labelW = Math.max(20 * scale, Math.min(whiteKeyPx * 0.94, 34 * scale)) * labelScale;
    const labelH = labelW * (4 / 3); // 3:4 width-to-height ratio
    const bottomGap = Math.max(4 * scale, 7 * scale * Math.min(1.4, labelScale));

    const activeEntries: { geom: KeyGeometry; originalMidi: number; alpha: number }[] = [];
    this.keyStates.forEach((state, displayMidi) => {
      if (state.intensity <= 0.14) return;
      const geom = keyMap.get(displayMidi);
      if (!geom) return;
      activeEntries.push({
        geom,
        originalMidi: state.originalMidi,
        alpha: Math.min(1, state.intensity * 1.4),
      });
    });

    if (activeEntries.length === 0) return;

    // Draw white-key labels first, then black-key labels slightly staggered above so chords never overlap
    activeEntries.sort((a, b) => Number(a.geom.isBlack) - Number(b.geom.isBlack) || a.geom.midi - b.geom.midi);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const singleCharFontSize = Math.max(8 * scale, Math.min(labelW * 0.48, 16 * scale * labelScale));
    const twoCharFontSize = Math.max(7.5 * scale, Math.min(labelW * 0.4, 13.5 * scale * labelScale));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const entry of activeEntries) {
      const { geom, originalMidi, alpha } = entry;
      const text = getKeyLabelText(originalMidi, geom.midi, config);
      const fontSize = text.length > 1 ? twoCharFontSize : singleCharFontSize;
      ctx.font = `700 ${fontSize.toFixed(1)}px "Plus Jakarta Sans", system-ui, sans-serif`;

      const rawX = geom.centerX * width - labelW * 0.5;
      const lx = Math.max(2 * scale, Math.min(width - labelW - 2 * scale, rawX));
      const rowOffset = geom.isBlack ? labelH * 0.55 : 0;
      const ly = Math.max(4 * scale, strikeY - labelH - bottomGap - rowOffset);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(8, 10, 15, 0.82)';
      roundRectPath(ctx, lx, ly, labelW, labelH, 3 * scale * Math.min(1.5, labelScale));
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = Math.max(0.8, 1.1 * scale);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(text, lx + labelW * 0.5, ly + labelH * 0.52);
    }

    ctx.restore();
  }
}
