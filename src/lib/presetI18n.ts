import {
  ColorMode,
  DemoMidiTrack,
  KeyRangeMode,
  NoteStyle,
  ParticleShape,
  PresetCategory,
  PresetFamily,
  VisualizerConfig,
  VisualizerLayoutMode,
  VisualizerPreset,
} from '../types/visualizer';
import { Locale, getCurrentLocale } from './i18n';
import {
  KEY_SIGNATURE_OPTIONS,
  LAYOUT_NAMES,
  NOTE_STYLE_NAMES,
  PARTICLE_SHAPE_NAMES,
  PRESET_CATEGORY_NAMES,
  getVisualSemitoneShift,
} from './presets';

export const LAYOUT_NAMES_EN: Record<VisualizerLayoutMode, string> = {
  waterfall: 'Waterfall',
  teaching: 'Pure Teaching',
  ribbon: 'Silk Ribbons',
  laser: 'Stage Laser',
  strings: 'Vibrating Strings',
  lightning: 'Lightning Arcs',
  spectrum: 'Acoustic Ridges',
  kaleidoscope: 'Kaleidoscope',
  radial: 'Radial Halo',
  aurora: 'Aurora Beams',
  mirror: 'Symmetric Mirror',
  fountain: 'Upward Fountain',
  constellation: 'Constellation',
  orbit: 'Planetary Orbit',
  scroll: 'Horizontal Roll',
  tunnel: 'Warp Tunnel',
  cascade: 'Diagonal Cascade',
  ripple: 'Water Ripples',
  prism: 'Prism Matrix',
  fireworks: 'Fireworks',
  vortex: 'Spiral Vortex',
  stainedglass: 'Stained Glass',
  inkwash: 'Ink Wash',
  helix: 'Harmonic Helix',
};

export const PRESET_CATEGORY_NAMES_EN: Record<PresetCategory, string> = {
  teaching: 'Teaching',
  stage: 'Stage & Keys',
  ambient: 'Ambient Fluid',
  cosmic: 'Cosmic Fullscreen',
};

export const PARTICLE_SHAPE_NAMES_EN: Record<ParticleShape, string> = {
  glow: 'Soft Stardust',
  star: 'Cross Star',
  shard: 'Sharp Shards',
  petal: 'Drifting Petals',
  ring: 'Hollow Bubbles',
};

export const NOTE_STYLE_NAMES_EN: Record<NoteStyle, string> = {
  'solid-glow': 'Classic Glow',
  'hollow-neon': 'Hollow Neon',
  capsule: 'Glossy Capsule',
  'led-bar': 'LED Meter',
};

export const COLOR_MODE_NAMES_CN: Record<ColorMode, string> = {
  'dual-hand': '双手分色',
  'pitch-spectrum': '音高光谱',
  'monochrome-glow': '单色流金',
  'velocity-heat': '力度热力',
};

export const COLOR_MODE_NAMES_EN: Record<ColorMode, string> = {
  'dual-hand': 'Dual-Hand',
  'pitch-spectrum': 'Pitch Spectrum',
  'monochrome-glow': 'Monochrome Glow',
  'velocity-heat': 'Velocity Heat',
};

export const KEY_RANGE_NAMES_CN: Record<KeyRangeMode, string> = {
  full88: '88键',
  keys76: '76键',
  keys61: '61键',
  keys49: '49键',
  keys37: '37键',
  keys25: '25键',
  auto: '智能音域',
  custom: '自定义键数',
};

export const KEY_RANGE_NAMES_EN: Record<KeyRangeMode, string> = {
  full88: '88-Key',
  keys76: '76-Key',
  keys61: '61-Key',
  keys49: '49-Key',
  keys37: '37-Key',
  keys25: '25-Key',
  auto: 'Auto Range',
  custom: 'Custom Keys',
};

const FAMILY_DESC_EN: Record<string, string> = {
  'family-waterfall':
    'Notes descend vertically onto the piano keyboard, distinguishing eight vivid stage moods through note materials, particle shapes, and gravity.',
  'family-teaching':
    'Zero particles and zero falling bars — a crisp, distraction-free teaching canvas combining the bottom piano with draggable chord, staff, and Jianpu overlays.',
  'family-ribbon':
    'Continuous luminous silk ribbons weave smoothly above the keyboard with velocity-responsive glow trails and fluid stage depth.',
  'family-laser':
    'Concert truss volumetric laser beams sweep dynamically from overhead rigs down to every struck key with crisp stage drama.',
  'family-strings':
    '88 vertical high-tension acoustic strings span the stage, resonating with standing-wave vibrations and pluck halos on every keystrike.',
  'family-lightning':
    'High-voltage fractal plasma arcs crackle between pressed keys as electric note spears strike the keyboard.',
  'family-spectrum':
    'Five layered perspective acoustic ridges rise and ripple in real time across pitch regions, visualizing harmonic energy.',
  'family-kaleidoscope':
    'Fullscreen 8-fold rotational mandala kaleidoscope where every note converges inward into symmetrical geometric patterns.',
  'family-fireworks':
    'Night-sky pyrotechnic stage where rising note trails burst into multi-petal chrysanthemum and willow fireworks upon key impact.',
  'family-vortex':
    'Fullscreen gravitational galaxy vortex pulling notes along logarithmic spiral arms toward a glowing event horizon.',
  'family-radial':
    '360-degree circular harmonic ring where notes stream toward the center and trigger radial shockwaves.',
  'family-aurora':
    'Vertical aurora light curtains rise cleanly behind the keys, creating concert-hall spaciousness and delicate glow columns.',
  'family-mirror':
    'Symmetrical horizon stage mirroring falling notes and reflections across a central luminous axis.',
  'family-fountain':
    'Notes erupt upward from the bottom keyboard like molten sparks and glowing fountains defying gravity.',
  'family-constellation':
    'Harmonic intervals link active notes into glowing star constellations and geometric sky maps.',
  'family-orbit':
    'Notes revolve along concentric planetary rings around a central pulsar in rhythmic orbital motion.',
  'family-scroll':
    'Classic horizontal piano roll scrolling left-to-right against a vertical side keyboard.',
  'family-tunnel':
    '3D hyperspace warp tunnel rushing forward with notes flying outward from the vanishing point.',
  'family-cascade':
    'Dynamic diagonal note cascades gliding across the stage at an energetic slant.',
  'family-ripple':
    'Acoustic water surface radiating concentric ripples and liquid light echoes from every struck key.',
  'family-prism':
    'Holographic crystal prism matrix refracting notes into faceted geometric bursts.',
  'family-stainedglass':
    'Gothic cathedral lancet arches and a central rose window frame faceted leaded-glass note tiles, sending stained volumetric sunbeams cascading across the keys.',
  'family-inkwash':
    'Layered misty Shan-shui ink ridges back calligraphic brush-stroke notes veined with gold leaf, blooming into wet Sumi-e ink halos and rising smoke curls on impact.',
  'family-helix':
    'Fullscreen 3D horizontal harmonic DNA double helix where left- and right-hand notes glide along intertwined strands and ignite luminous base-pair resonance bridges.',
};

const DEMO_TRACK_EN: Record<string, { title: string; composer: string; mood: string }> = {
  'moonlight-reverie': {
    title: 'Moonlight Reverie',
    composer: 'Built-in Demo',
    mood: 'Deep & Lyrical · Triplet Broken Chords',
  },
  'etude-in-ember': {
    title: 'Etude in Ember',
    composer: 'Built-in Demo',
    mood: 'Virtuosic Energy · Intense Particle Bursts',
  },
  'celestial-waltz': {
    title: 'Celestial Waltz',
    composer: 'Built-in Demo',
    mood: '3/4 Waltz Pulse · Sparkling Scale Runs',
  },
  'dawn-prelude': {
    title: 'Dawn Prelude',
    composer: 'Built-in Demo',
    mood: 'Clear Polyphony · Flowing Arpeggios',
  },
};

export function getLayoutName(mode: VisualizerLayoutMode, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? LAYOUT_NAMES[mode] : LAYOUT_NAMES_EN[mode];
}

export function getCategoryName(cat: PresetCategory, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? PRESET_CATEGORY_NAMES[cat] : PRESET_CATEGORY_NAMES_EN[cat];
}

export function getParticleShapeName(shape: ParticleShape, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? PARTICLE_SHAPE_NAMES[shape] : PARTICLE_SHAPE_NAMES_EN[shape];
}

export function getNoteStyleName(style: NoteStyle, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? NOTE_STYLE_NAMES[style] : NOTE_STYLE_NAMES_EN[style];
}

export function getColorModeName(mode: ColorMode, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? COLOR_MODE_NAMES_CN[mode] : COLOR_MODE_NAMES_EN[mode];
}

export function getKeyRangeName(range: KeyRangeMode, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? KEY_RANGE_NAMES_CN[range] : KEY_RANGE_NAMES_EN[range];
}

export function getKeySignatureLabel(tonicPc: number, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  const opt = KEY_SIGNATURE_OPTIONS.find((k) => k.value === tonicPc) ?? KEY_SIGNATURE_OPTIONS[0];
  return loc === 'cn' ? opt.label : `${opt.shortLabel} Major`;
}

export function getFamilyDisplayName(family: PresetFamily, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  return loc === 'cn' ? family.name : family.subtitle;
}

export function getFamilyDisplayDesc(family: PresetFamily, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  if (loc === 'cn') return family.description;
  return FAMILY_DESC_EN[family.id] ?? family.subtitle;
}

export function getPresetDisplayName(preset: VisualizerPreset, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  if (loc === 'cn') return preset.name;
  return preset.isCustom ? preset.name : preset.subtitle;
}

export function getPresetVariantDisplayName(preset: VisualizerPreset, locale?: Locale): string {
  const loc = locale ?? getCurrentLocale();
  if (loc === 'cn') return preset.variantName ?? preset.name;
  return preset.isCustom ? preset.name : preset.subtitle;
}

export function buildLocalizedPresetStyleLabel(
  config: VisualizerConfig,
  locale?: Locale
): string {
  const loc = locale ?? getCurrentLocale();
  const shift = getVisualSemitoneShift(config);
  const shiftText =
    shift !== 0
      ? loc === 'cn'
        ? ` · 指法${shift > 0 ? `+${shift}` : shift}`
        : ` · Shift ${shift > 0 ? `+${shift}` : shift}`
      : '';
  const layoutText = getLayoutName(config.layoutMode, loc);
  if (config.layoutMode === 'teaching') {
    const cleanText = loc === 'cn' ? '零粒子 · 可录教学组件' : 'Zero Particles · Recordable Score';
    return `${layoutText} · ${cleanText}${shiftText}`;
  }
  const colorText = getColorModeName(config.colorMode, loc);
  const shapeText = config.particleShape
    ? ` · ${getParticleShapeName(config.particleShape, loc)}`
    : '';
  const rangeText =
    config.keyRangeMode === 'custom'
      ? loc === 'cn'
        ? `自定义${Math.max(12, Math.min(88, Math.round(config.customKeyCount ?? 61)))}键`
        : `Custom ${Math.max(12, Math.min(88, Math.round(config.customKeyCount ?? 61)))}-Key`
      : getKeyRangeName(config.keyRangeMode, loc);
  return `${layoutText} · ${colorText}${shapeText} · ${rangeText}${shiftText}`;
}

export function getPresetStyleLabelLocalized(
  preset: VisualizerPreset,
  locale?: Locale
): string {
  const loc = locale ?? getCurrentLocale();
  if (loc === 'cn') return preset.styleLabel;
  return buildLocalizedPresetStyleLabel(preset.config, 'en');
}

export function getPresetDisplayDesc(
  preset: VisualizerPreset,
  family?: PresetFamily,
  locale?: Locale
): string {
  const loc = locale ?? getCurrentLocale();
  if (loc === 'cn') return preset.description;
  if (preset.isCustom) {
    return /[\u4e00-\u9fff]/.test(preset.description)
      ? 'Custom visual preset saved or imported from JSON.'
      : preset.description;
  }
  const famDesc = family ? FAMILY_DESC_EN[family.id] : FAMILY_DESC_EN[preset.familyId ?? ''];
  const styleSummary = buildLocalizedPresetStyleLabel(preset.config, 'en');
  if (famDesc) {
    return `${preset.subtitle} — ${famDesc}`;
  }
  return `${preset.subtitle} (${styleSummary}).`;
}

export function getDemoTrackDisplay(
  track: DemoMidiTrack,
  locale?: Locale
): { title: string; shortTitle: string; composer: string; mood: string } {
  const loc = locale ?? getCurrentLocale();
  if (loc === 'cn') {
    return {
      title: track.title,
      shortTitle: track.title.split(' · ')[0],
      composer: track.composer,
      mood: track.mood,
    };
  }
  const mapped = DEMO_TRACK_EN[track.id];
  if (mapped) {
    return {
      title: mapped.title,
      shortTitle: mapped.title,
      composer: mapped.composer,
      mood: mapped.mood,
    };
  }
  const fallbackShort = track.title.split(' · ')[1] ?? track.title;
  return {
    title: fallbackShort,
    shortTitle: fallbackShort,
    composer: 'Built-in Demo',
    mood: track.mood,
  };
}
