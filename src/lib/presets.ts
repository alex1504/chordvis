import {
  NoteStyle,
  ParticleShape,
  PresetCategory,
  PresetFamily,
  TeachingWidgetsConfig,
  VisualizerConfig,
  VisualizerLayoutMode,
  VisualizerPreset,
} from '../types/visualizer';
import { tl } from './i18n';

export const NO_BOTTOM_KEYBOARD_MODES = new Set<VisualizerLayoutMode>([
  'scroll',
  'radial',
  'mirror',
  'orbit',
  'tunnel',
  'kaleidoscope',
  'vortex',
  'helix',
]);

export function hasBottomPianoKeyboard(layoutMode: VisualizerLayoutMode): boolean {
  return !NO_BOTTOM_KEYBOARD_MODES.has(layoutMode);
}

export const DEFAULT_TEACHING_WIDGETS: TeachingWidgetsConfig = {
  chord: {
    visible: true,
    x: 0.04,
    y: 0.06,
    width: 0.26,
    height: 0.19,
    showDegree: true,
    showNotes: true,
  },
  staff: {
    visible: true,
    x: 0.34,
    y: 0.06,
    width: 0.50,
    height: 0.36,
    clefs: 'grand',
    showLeftNoteNames: true,
  },
  jianpu: {
    visible: true,
    x: 0.06,
    y: 0.45,
    width: 0.78,
    height: 0.28,
    barsPerPage: 4,
    showChords: true,
    showRhythm: true,
    voice: 'grand',
  },
};

export function cloneDefaultTeachingWidgets(visibleByDefault = true): TeachingWidgetsConfig {
  const cloned = structuredClone(DEFAULT_TEACHING_WIDGETS);
  if (!visibleByDefault) {
    cloned.chord.visible = false;
    cloned.staff.visible = false;
    cloned.jianpu.visible = false;
  }
  return cloned;
}

export function ensureTeachingWidgets(
  incoming?: Partial<TeachingWidgetsConfig> | null
): TeachingWidgetsConfig {
  const base = cloneDefaultTeachingWidgets(false);
  if (!incoming) return base;
  return {
    chord: { ...base.chord, ...(incoming.chord ?? {}) },
    staff: { ...base.staff, ...(incoming.staff ?? {}) },
    jianpu: { ...base.jianpu, ...(incoming.jianpu ?? {}) },
  };
}

const BASE_DEFAULTS: Omit<
  VisualizerConfig,
  | 'layoutMode'
  | 'colorMode'
  | 'primaryColor'
  | 'secondaryColor'
  | 'backgroundColor'
  | 'glowColor'
> = {
  showKeyboard: true,
  keyboardHeightRatio: 0.19,
  keyRangeMode: 'full88',
  noteFallSpeed: 340,
  noteCornerRadius: 5,
  noteGlowIntensity: 1.35,
  noteStyle: 'solid-glow',
  showNoteBars: true,
  particlesEnabled: true,
  particleShape: 'glow',
  particleDensity: 1.35,
  particleSize: 1.1,
  particleSpeed: 1.1,
  particleGravity: -0.35,
  particleTrail: 0.72,
  shockwaveEnabled: true,
  ambientDustEnabled: true,
  lightBeamEnabled: true,
  velocitySensitivity: 1.2,
  triggerThreshold: 0.08,
  decaySpeed: 1.0,
  midiOriginalKey: 0,
  fingeringDisplayKey: 0,
  fingeringOctaveShift: 0,
  showKeyLabels: true,
  keyLabelMode: 'fixed',
  keyLabelScale: 1,
};

function makeConfig(
  overrides: Partial<VisualizerConfig> &
    Pick<
      VisualizerConfig,
      | 'layoutMode'
      | 'colorMode'
      | 'primaryColor'
      | 'secondaryColor'
      | 'backgroundColor'
      | 'glowColor'
    >
): VisualizerConfig {
  return {
    ...BASE_DEFAULTS,
    ...overrides,
  };
}

export const LAYOUT_NAMES: Record<VisualizerLayoutMode, string> = {
  waterfall: '瀑布流',
  teaching: '纯净教学',
  ribbon: '流光丝带',
  laser: '舞台激光',
  stainedglass: '圣殿花窗',
  inkwash: '水墨丹青',
  helix: '音律双螺旋',
  strings: '琴弦震颤',
  lightning: '闪电电弧',
  spectrum: '声浪山脊',
  kaleidoscope: '万花筒图腾',
  radial: '星环脉冲',
  aurora: '极光琴弦',
  mirror: '对称镜像',
  fountain: '逆流喷泉',
  constellation: '星宿连线',
  orbit: '行星轨道',
  scroll: '横向音卷',
  tunnel: '深空隧道',
  cascade: '斜飞阶梯',
  ripple: '水波涟漪',
  prism: '棱镜矩阵',
  fireworks: '烟花绽放',
  vortex: '时空漩涡',
};

export const PRESET_CATEGORY_NAMES: Record<PresetCategory, string> = {
  teaching: '教学演示',
  stage: '舞台琴键',
  ambient: '氛围流体',
  cosmic: '全景宇宙',
};

export const PRESET_CATEGORY_ORDER: PresetCategory[] = [
  'teaching',
  'stage',
  'ambient',
  'cosmic',
];

export const PARTICLE_SHAPE_NAMES: Record<ParticleShape, string> = {
  glow: '柔光星尘',
  star: '十字星芒',
  shard: '锐利碎晶',
  petal: '飘落花瓣',
  ring: '空心气泡',
};

export const NOTE_STYLE_NAMES: Record<NoteStyle, string> = {
  'solid-glow': '经典流光',
  'hollow-neon': '霓虹空心',
  capsule: '胶囊高光',
  'led-bar': 'LED 栅格',
};

const RAW_PRESET_FAMILIES: PresetFamily[] = [
  {
    id: 'family-waterfall',
    name: '经典瀑布流',
    subtitle: 'Waterfall Cascade',
    layoutMode: 'waterfall',
    category: 'stage',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '音符自天际垂直落向钢琴琴键，通过不同的音符材质、粒子形态与重力物理区分出八种截然不同的舞台质感。',
    defaultPresetId: 'amber-ember',
    variants: [
      {
        id: 'amber-ember',
        familyId: 'family-waterfall',
        variantName: '金琥珀余烬',
        name: '金琥珀余烬',
        subtitle: 'Amber Ember',
        description:
          '经典 Dorapiano 式暗黑舞台瀑布流，熔金右手与赤铜左手交织，击键瞬间腾起细腻浮尘余烬与光束。',
        styleLabel: '经典流光 · 柔光余烬 · 双手分色',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'dual-hand',
          primaryColor: '#F5B82E',
          secondaryColor: '#D95D39',
          backgroundColor: '#07080D',
          glowColor: '#FFE082',
          noteFallSpeed: 360,
          noteGlowIntensity: 1.25,
          noteStyle: 'solid-glow',
          particleShape: 'glow',
          particleSize: 1.15,
          particleGravity: -0.45,
          particleTrail: 0.65,
          velocitySensitivity: 1.15,
        }),
      },
      {
        id: 'glacier-aurora',
        familyId: 'family-waterfall',
        variantName: '冰川胶囊',
        name: '冰川极光',
        subtitle: 'Glacier Aurora',
        description:
          '胶囊高光音符条配合缓缓飘零的冰晶花瓣粒子，柔和拖尾营造出静谧深邃的北欧音乐厅氛围。',
        styleLabel: '胶囊高光 · 飘零微瓣 · 双手分色',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'dual-hand',
          primaryColor: '#5EEAD4',
          secondaryColor: '#3B82F6',
          backgroundColor: '#050911',
          glowColor: '#A5F3FC',
          noteFallSpeed: 310,
          noteCornerRadius: 8,
          noteGlowIntensity: 1.4,
          noteStyle: 'capsule',
          particleShape: 'petal',
          particleDensity: 1.15,
          particleSize: 1.05,
          particleSpeed: 0.9,
          particleGravity: 0.25,
          particleTrail: 0.78,
          velocitySensitivity: 1.0,
          triggerThreshold: 0.05,
          decaySpeed: 0.85,
        }),
      },
      {
        id: 'crimson-spark',
        familyId: 'family-waterfall',
        variantName: '绯红碎晶',
        name: '绯红星火',
        subtitle: 'Crimson Spark',
        description:
          '分段式 LED 音符块高速滑落，重击瞬间迸发可撞击琴键反弹的锐利火星碎晶，反馈凌厉。',
        styleLabel: 'LED 栅格 · 反弹碎晶 · 力度热力',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'velocity-heat',
          primaryColor: '#F43F5E',
          secondaryColor: '#FB923C',
          backgroundColor: '#0A0609',
          glowColor: '#FDA4AF',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 440,
          noteCornerRadius: 3,
          noteGlowIntensity: 1.45,
          noteStyle: 'led-bar',
          particleShape: 'shard',
          particleDensity: 1.75,
          particleSize: 1.25,
          particleSpeed: 1.45,
          particleGravity: 0.9,
          particleTrail: 0.55,
          velocitySensitivity: 1.45,
          triggerThreshold: 0.12,
          decaySpeed: 1.25,
        }),
      },
      {
        id: 'violet-nebula',
        familyId: 'family-waterfall',
        variantName: '紫晶星芒',
        name: '紫晶星云',
        subtitle: 'Violet Nebula',
        description:
          '光滑胶囊音符随全彩音高光谱垂落，零重力旋转十字星芒配合长余晖拖尾，梦幻极具宇宙层次。',
        styleLabel: '胶囊高光 · 十字星芒 · 音高光谱',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'pitch-spectrum',
          primaryColor: '#C084FC',
          secondaryColor: '#818CF8',
          backgroundColor: '#07050E',
          glowColor: '#E9D5FF',
          noteFallSpeed: 330,
          noteCornerRadius: 8,
          noteGlowIntensity: 1.4,
          noteStyle: 'capsule',
          particleShape: 'star',
          particleDensity: 1.5,
          particleSize: 1.15,
          particleSpeed: 0.95,
          particleGravity: -0.25,
          particleTrail: 0.88,
          triggerThreshold: 0.06,
          decaySpeed: 0.9,
        }),
      },
      {
        id: 'cyber-prism',
        familyId: 'family-waterfall',
        variantName: '赛博空心霓虹',
        name: '赛博棱镜',
        subtitle: 'Cyber Prism',
        description:
          '透视霓虹空心边框音符搭配锐利青紫三角碎晶，极速节奏疾奏下如赛博全息霓虹矩阵般璀璨。',
        styleLabel: '霓虹空心 · 锐利碎晶 · 音高光谱',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'pitch-spectrum',
          primaryColor: '#22D3EE',
          secondaryColor: '#E879F9',
          backgroundColor: '#04060A',
          glowColor: '#67E8F9',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 460,
          noteCornerRadius: 2,
          noteGlowIntensity: 1.5,
          noteStyle: 'hollow-neon',
          particleShape: 'shard',
          particleDensity: 1.65,
          particleSpeed: 1.5,
          particleGravity: 0.45,
          particleTrail: 0.62,
          ambientDustEnabled: false,
          velocitySensitivity: 1.35,
          triggerThreshold: 0.1,
          decaySpeed: 1.3,
        }),
      },
      {
        id: 'midnight-cobalt',
        familyId: 'family-waterfall',
        variantName: '深海气泡',
        name: '午夜钴蓝',
        subtitle: 'Midnight Cobalt',
        description:
          '澄澈冰蓝胶囊音符如深海声波沉落，击键瞬间浮起轻盈透亮的空心光气泡，适合夜曲独奏。',
        styleLabel: '胶囊高光 · 空心气泡 · 单色流金',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'monochrome-glow',
          primaryColor: '#38BDF8',
          secondaryColor: '#1D4ED8',
          backgroundColor: '#04070F',
          glowColor: '#BAE6FD',
          noteFallSpeed: 300,
          noteCornerRadius: 7,
          noteGlowIntensity: 1.3,
          noteStyle: 'capsule',
          particleShape: 'ring',
          particleDensity: 1.15,
          particleSize: 1.0,
          particleSpeed: 0.85,
          particleGravity: -0.4,
          particleTrail: 0.78,
          velocitySensitivity: 1.05,
          triggerThreshold: 0.06,
          decaySpeed: 0.9,
        }),
      },
      {
        id: 'sunset-synthwave',
        familyId: 'family-waterfall',
        variantName: '合成波栅格',
        name: '落日合成波',
        subtitle: 'Sunset Synthwave',
        description:
          '80s 复古合成波 LED 电平栅格下落音符，落日橙粉双色配合高速星芒闪烁，节奏律动拉满。',
        styleLabel: 'LED 栅格 · 十字星芒 · 双手分色',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'dual-hand',
          primaryColor: '#FF5E7E',
          secondaryColor: '#F59E0B',
          backgroundColor: '#0C050D',
          glowColor: '#FDE047',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 400,
          noteCornerRadius: 2,
          noteGlowIntensity: 1.45,
          noteStyle: 'led-bar',
          particleShape: 'star',
          particleDensity: 1.55,
          particleSize: 1.2,
          particleSpeed: 1.35,
          particleGravity: 0.25,
          particleTrail: 0.65,
          velocitySensitivity: 1.3,
          decaySpeed: 1.15,
        }),
      },
      {
        id: 'obsidian-gold',
        familyId: 'family-waterfall',
        variantName: '黑曜描边金',
        name: '黑曜流金',
        subtitle: 'Obsidian Gold',
        description:
          '极简纯黑曜石舞台上的空心流金霓虹框，轻奏微光、重击炽金迸溅，展现极致的强弱动态对比。',
        styleLabel: '霓虹空心 · 柔光余烬 · 力度热力',
        config: makeConfig({
          layoutMode: 'waterfall',
          colorMode: 'velocity-heat',
          primaryColor: '#EAB308',
          secondaryColor: '#FDE047',
          backgroundColor: '#050505',
          glowColor: '#FEF9C3',
          noteFallSpeed: 340,
          noteCornerRadius: 4,
          noteGlowIntensity: 1.35,
          noteStyle: 'hollow-neon',
          particleShape: 'glow',
          particleDensity: 1.4,
          particleSize: 1.05,
          particleSpeed: 1.15,
          particleGravity: -0.5,
          ambientDustEnabled: false,
          velocitySensitivity: 1.5,
          triggerThreshold: 0.1,
          decaySpeed: 1.1,
        }),
      },
    ],
  },

  {
    id: 'family-strings',
    name: '琴弦震颤',
    subtitle: 'Acoustic Vibrating Strings',
    layoutMode: 'strings',
    category: 'stage',
    releaseOrder: 2,
    hasBottomKeyboard: true,
    description:
      '88 根纵向高张力琴弦贯穿舞台，击键瞬间触发物理驻波谐振抖动与拨弦光环，真实模拟钢琴与竖琴弦振共鸣。',
    defaultPresetId: 'harmonic-harp',
    variants: [
      {
        id: 'harmonic-harp',
        familyId: 'family-strings',
        variantName: '鎏金竖琴',
        name: '鎏金竖琴弦',
        subtitle: 'Harmonic Harp',
        description:
          '暖香槟金弦丝随和声拨动泛起细腻驻波共振，胶囊音珠沿弦滑落并升腾起温润星尘。',
        styleLabel: '琴弦震颤 · 胶囊光珠 · 柔光星尘',
        config: makeConfig({
          layoutMode: 'strings',
          colorMode: 'dual-hand',
          primaryColor: '#F5C451',
          secondaryColor: '#38BDF8',
          backgroundColor: '#07080E',
          glowColor: '#FEF08A',
          noteFallSpeed: 320,
          noteStyle: 'capsule',
          particleShape: 'glow',
          particleDensity: 1.25,
          particleGravity: -0.4,
          particleTrail: 0.78,
        }),
      },
      {
        id: 'cobalt-guitar',
        familyId: 'family-strings',
        variantName: '电音震弦',
        name: '钴蓝电音弦',
        subtitle: 'Electric Cobalt Strings',
        description:
          '全彩音高光谱弦阵搭配空心霓虹拨片块，高频拨弦迸发凌厉电光碎晶，科技舞台张力十足。',
        styleLabel: '琴弦震颤 · 霓虹空心 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'strings',
          colorMode: 'pitch-spectrum',
          primaryColor: '#22D3EE',
          secondaryColor: '#A855F7',
          backgroundColor: '#04070D',
          glowColor: '#67E8F9',
          noteFallSpeed: 380,
          noteGlowIntensity: 1.5,
          noteStyle: 'hollow-neon',
          particleShape: 'shard',
          particleDensity: 1.45,
          particleSpeed: 1.3,
          particleGravity: 0.25,
        }),
      },
      {
        id: 'velvet-cello',
        familyId: 'family-strings',
        variantName: '落樱弦诗',
        name: '落樱弦诗',
        subtitle: 'Velvet Blossom Strings',
        description:
          '柔粉与玫瑰金大提琴般厚重优雅的弦振余波，每次拨弦缓缓飘落樱粉微瓣与暖白辉光。',
        styleLabel: '琴弦震颤 · 经典流光 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'strings',
          colorMode: 'velocity-heat',
          primaryColor: '#FB7185',
          secondaryColor: '#F9A8D4',
          backgroundColor: '#0B0609',
          glowColor: '#FCE7F3',
          noteFallSpeed: 290,
          noteStyle: 'solid-glow',
          particleShape: 'petal',
          particleDensity: 1.2,
          particleSpeed: 0.85,
          particleGravity: 0.35,
          particleTrail: 0.82,
        }),
      },
    ],
  },

  {
    id: 'family-lightning',
    name: '闪电电弧',
    subtitle: 'High-Voltage Plasma Arcs',
    layoutMode: 'lightning',
    category: 'stage',
    releaseOrder: 2,
    hasBottomKeyboard: true,
    description:
      '音符化作炽亮电矛自天际劈落，同时在琴键之间实时产生分形闪电弧与升腾等离子放电束，极具视觉爆发力。',
    defaultPresetId: 'tesla-arc',
    variants: [
      {
        id: 'tesla-arc',
        familyId: 'family-lightning',
        variantName: '高压电弧',
        name: '特斯拉电弧',
        subtitle: 'Tesla Arc',
        description:
          '高对比电光青与纯白分形高压电弧在和弦琴键间瞬间跃迁击穿，伴随锐利飞溅电火花碎晶。',
        styleLabel: '闪电电弧 · 双手青紫 · 反弹碎晶',
        config: makeConfig({
          layoutMode: 'lightning',
          colorMode: 'dual-hand',
          primaryColor: '#38BDF8',
          secondaryColor: '#C084FC',
          backgroundColor: '#04060D',
          glowColor: '#E0F2FE',
          noteFallSpeed: 410,
          noteGlowIntensity: 1.6,
          noteStyle: 'hollow-neon',
          particleShape: 'shard',
          particleDensity: 1.65,
          particleSpeed: 1.45,
          particleGravity: 0.65,
          particleTrail: 0.58,
          velocitySensitivity: 1.35,
        }),
      },
      {
        id: 'storm-amber',
        familyId: 'family-lightning',
        variantName: '雷霆熔金',
        name: '雷霆熔金',
        subtitle: 'Amber Thunderstorm',
        description:
          '黑金暴风云般的狂野电弧，强音瞬间点亮炽橙金色闪电链并迸射十字雷火星芒。',
        styleLabel: '闪电电弧 · 力度热力 · 十字星芒',
        config: makeConfig({
          layoutMode: 'lightning',
          colorMode: 'velocity-heat',
          primaryColor: '#FBBF24',
          secondaryColor: '#EF4444',
          backgroundColor: '#080506',
          glowColor: '#FEF08A',
          noteFallSpeed: 390,
          noteGlowIntensity: 1.55,
          noteStyle: 'led-bar',
          particleShape: 'star',
          particleDensity: 1.55,
          particleSpeed: 1.35,
          particleGravity: -0.25,
        }),
      },
      {
        id: 'plasma-violet',
        familyId: 'family-lightning',
        variantName: '极光等离子',
        name: '等离子脉冲',
        subtitle: 'Plasma Spectrum',
        description:
          '全音域霓虹光谱电弧在音高之间来回跳跃，撞击琴键后绽放环状等离子气泡光环。',
        styleLabel: '闪电电弧 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'lightning',
          colorMode: 'pitch-spectrum',
          primaryColor: '#E879F9',
          secondaryColor: '#2DD4BF',
          backgroundColor: '#06050B',
          glowColor: '#F5D0FE',
          noteFallSpeed: 360,
          noteGlowIntensity: 1.45,
          noteStyle: 'capsule',
          particleShape: 'ring',
          particleDensity: 1.4,
          particleSpeed: 1.2,
          particleGravity: -0.15,
        }),
      },
    ],
  },

  {
    id: 'family-spectrum',
    name: '声浪山脊',
    subtitle: 'Acoustic Ridge Spectrum',
    layoutMode: 'spectrum',
    category: 'stage',
    releaseOrder: 2,
    hasBottomKeyboard: true,
    description:
      '5 层透视声学山脊线随弹奏实时隆起高低音峰峦，配合上方音高光柱直观展现旋律和声的空间能量分布。',
    defaultPresetId: 'ridge-synth',
    variants: [
      {
        id: 'ridge-synth',
        familyId: 'family-spectrum',
        variantName: '合成波峰',
        name: '合成声浪山脊',
        subtitle: 'Synthwave Ridges',
        description:
          'Synthwave 霓虹粉紫与电光青分层等高线，音符落点激起山脊峰值波动与发光 LED 信号柱。',
        styleLabel: '声浪山脊 · LED 栅格 · 双手分色',
        config: makeConfig({
          layoutMode: 'spectrum',
          colorMode: 'dual-hand',
          primaryColor: '#F472B6',
          secondaryColor: '#22D3EE',
          backgroundColor: '#07050C',
          glowColor: '#FBCFE8',
          noteFallSpeed: 340,
          noteStyle: 'led-bar',
          particleShape: 'glow',
          particleDensity: 1.25,
          particleGravity: -0.45,
        }),
      },
      {
        id: 'alpine-echo',
        familyId: 'family-spectrum',
        variantName: '雪峰回响',
        name: '冰川声谷',
        subtitle: 'Alpine Acoustic Valley',
        description:
          '冰霜银白与冰湖青蓝层峦叠嶂，圆润胶囊音符触及峰顶时飘散轻柔雪瓣微光。',
        styleLabel: '声浪山脊 · 胶囊高光 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'spectrum',
          colorMode: 'monochrome-glow',
          primaryColor: '#7DD3FC',
          secondaryColor: '#0284C7',
          backgroundColor: '#04080F',
          glowColor: '#E0F2FE',
          noteFallSpeed: 300,
          noteCornerRadius: 8,
          noteStyle: 'capsule',
          particleShape: 'petal',
          particleDensity: 1.15,
          particleSpeed: 0.85,
          particleGravity: 0.25,
          particleTrail: 0.8,
        }),
      },
      {
        id: 'crimson-wave',
        familyId: 'family-spectrum',
        variantName: '熔岩地震波',
        name: '炽焰声浪',
        subtitle: 'Volcanic Seismic Wave',
        description:
          '高力度响应的赤金等高线波形山峦，重击和弦瞬间峰脊剧烈抬升并喷发锐利余烬碎晶。',
        styleLabel: '声浪山脊 · 霓虹空心 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'spectrum',
          colorMode: 'velocity-heat',
          primaryColor: '#FB923C',
          secondaryColor: '#DC2626',
          backgroundColor: '#090505',
          glowColor: '#FDE68A',
          noteFallSpeed: 370,
          noteStyle: 'hollow-neon',
          particleShape: 'shard',
          particleDensity: 1.5,
          particleSpeed: 1.3,
          particleGravity: -0.5,
          velocitySensitivity: 1.45,
        }),
      },
    ],
  },

  {
    id: 'family-kaleidoscope',
    name: '万花筒图腾',
    subtitle: 'Symmetrical Mandala Kaleidoscope',
    layoutMode: 'kaleidoscope',
    category: 'cosmic',
    releaseOrder: 2,
    hasBottomKeyboard: false,
    description:
      '全画幅 8 折镜像旋转万花筒舞台，每个音符都沿中心莲花瓣对称阵列向内收敛共鸣，织就流动的几何神圣图腾。',
    defaultPresetId: 'mandala-gold',
    variants: [
      {
        id: 'mandala-gold',
        familyId: 'family-kaleidoscope',
        variantName: '圣殿曼陀罗',
        name: '圣殿曼陀罗',
        subtitle: 'Golden Mandala',
        description:
          '暖金与深青八重镜像对称阵，音符汇聚圆心时绽放璀璨十字星芒与圣殿几何花阵。',
        styleLabel: '万花筒 · 双手金青 · 十字星芒',
        config: makeConfig({
          layoutMode: 'kaleidoscope',
          colorMode: 'dual-hand',
          primaryColor: '#F2B705',
          secondaryColor: '#2DD4BF',
          backgroundColor: '#06070B',
          glowColor: '#FEF08A',
          showKeyboard: false,
          noteFallSpeed: 330,
          noteGlowIntensity: 1.45,
          noteStyle: 'capsule',
          particleShape: 'star',
          particleDensity: 1.4,
          particleSpeed: 1.15,
          particleGravity: 0.0,
        }),
      },
      {
        id: 'cyber-lotus',
        familyId: 'family-kaleidoscope',
        variantName: '全息虹彩',
        name: '全息万花筒',
        subtitle: 'Cyber Kaleidoscope',
        description:
          '全彩音高光谱在万花筒八重象限内旋转飞舞，每次触键从莲心向外荡开梦幻彩色光气泡环。',
        styleLabel: '万花筒 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'kaleidoscope',
          colorMode: 'pitch-spectrum',
          primaryColor: '#E879F9',
          secondaryColor: '#38BDF8',
          backgroundColor: '#05040B',
          glowColor: '#F5D0FE',
          showKeyboard: false,
          noteFallSpeed: 370,
          noteGlowIntensity: 1.5,
          noteStyle: 'hollow-neon',
          particleShape: 'ring',
          particleDensity: 1.5,
          particleSpeed: 1.25,
          particleGravity: 0.0,
        }),
      },
      {
        id: 'sakura-mandala',
        familyId: 'family-kaleidoscope',
        variantName: '浮世花阵',
        name: '浮世绘花阵',
        subtitle: 'Sakura Mandala',
        description:
          '柔和樱粉与绯红随演奏力度层层盛放，宛若万花筒中飘舞的夜樱花瓣几何风车。',
        styleLabel: '万花筒 · 力度樱绯 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'kaleidoscope',
          colorMode: 'velocity-heat',
          primaryColor: '#F9A8D4',
          secondaryColor: '#F43F5E',
          backgroundColor: '#090508',
          glowColor: '#FCE7F3',
          showKeyboard: false,
          noteFallSpeed: 300,
          noteGlowIntensity: 1.35,
          noteStyle: 'solid-glow',
          particleShape: 'petal',
          particleDensity: 1.35,
          particleSpeed: 0.95,
          particleGravity: 0.0,
        }),
      },
    ],
  },

  {
    id: 'family-fireworks',
    name: '烟花绽放',
    subtitle: 'Pyrotechnic Sky Bloom',
    layoutMode: 'fireworks',
    category: 'ambient',
    releaseOrder: 2,
    hasBottomKeyboard: true,
    description:
      '夜空烟火秀式的立体可视化舞台，流星引线划破暗夜击中琴键瞬间，按音高在空中绽放出璀璨的多瓣菊焰与垂柳烟花。',
    defaultPresetId: 'chrysanthemum-gold',
    variants: [
      {
        id: 'chrysanthemum-gold',
        familyId: 'family-fireworks',
        variantName: '流金菊焰',
        name: '流金菊焰',
        subtitle: 'Golden Chrysanthemum',
        description:
          '暖金右手与绯橙左手引线流星坠落触键，瞬间于高空绽放十六瓣流金菊花烟火并飘散柔和余烬。',
        styleLabel: '烟花绽放 · 双手金橙 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'fireworks',
          colorMode: 'dual-hand',
          primaryColor: '#F59E0B',
          secondaryColor: '#FB7185',
          backgroundColor: '#05060B',
          glowColor: '#FEF08A',
          noteFallSpeed: 340,
          noteGlowIntensity: 1.48,
          particleShape: 'petal',
          particleDensity: 1.45,
          particleSpeed: 1.25,
          particleGravity: 0.25,
          particleTrail: 0.82,
        }),
      },
      {
        id: 'silver-willow',
        familyId: 'family-fireworks',
        variantName: '星芒银瀑',
        name: '星芒银瀑',
        subtitle: 'Silver Willow Burst',
        description:
          '银白与冰川蓝的高冷夜空垂柳烟花，十字星芒火花从绽放核心优雅垂落并闪烁微光。',
        styleLabel: '烟花绽放 · 银蓝单色 · 十字星芒',
        config: makeConfig({
          layoutMode: 'fireworks',
          colorMode: 'monochrome-glow',
          primaryColor: '#BAE6FD',
          secondaryColor: '#38BDF8',
          backgroundColor: '#04060C',
          glowColor: '#F0F9FF',
          noteFallSpeed: 310,
          noteGlowIntensity: 1.42,
          particleShape: 'star',
          particleDensity: 1.35,
          particleSpeed: 1.05,
          particleGravity: 0.45,
          particleTrail: 0.86,
        }),
      },
      {
        id: 'neon-peony',
        familyId: 'family-fireworks',
        variantName: '霓虹礼花',
        name: '霓虹牡丹礼花',
        subtitle: 'Neon Peony Sky',
        description:
          '全音高彩虹光谱庆典烟花，重拍和弦在夜空中连环引爆五彩牡丹礼花与空心霓虹气泡光环。',
        styleLabel: '烟花绽放 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'fireworks',
          colorMode: 'pitch-spectrum',
          primaryColor: '#E879F9',
          secondaryColor: '#22D3EE',
          backgroundColor: '#06040C',
          glowColor: '#F5D0FE',
          noteFallSpeed: 370,
          noteGlowIntensity: 1.55,
          noteStyle: 'capsule',
          particleShape: 'ring',
          particleDensity: 1.55,
          particleSpeed: 1.3,
          particleGravity: 0.15,
          particleTrail: 0.76,
        }),
      },
    ],
  },

  {
    id: 'family-vortex',
    name: '时空漩涡',
    subtitle: 'Galactic Spiral Vortex',
    layoutMode: 'vortex',
    category: 'cosmic',
    releaseOrder: 2,
    hasBottomKeyboard: false,
    description:
      '全画幅宇宙引力旋涡舞台，音符沿对数星系旋臂曲线盘旋坠入中心事件视界，在奇点环处沿切线甩出流光星尘。',
    defaultPresetId: 'amethyst-vortex',
    variants: [
      {
        id: 'amethyst-vortex',
        familyId: 'family-vortex',
        variantName: '紫晶星云涡',
        name: '紫晶星云涡',
        subtitle: 'Amethyst Nebula Spiral',
        description:
          '极光紫与星尘青双旋臂星系漩涡，音符曲线汇聚奇点时沿旋臂切线甩出璀璨十字星芒。',
        styleLabel: '时空漩涡 · 紫青双色 · 十字星芒',
        config: makeConfig({
          layoutMode: 'vortex',
          colorMode: 'dual-hand',
          primaryColor: '#C084FC',
          secondaryColor: '#2DD4BF',
          backgroundColor: '#05040B',
          glowColor: '#E9D5FF',
          showKeyboard: false,
          noteFallSpeed: 330,
          noteGlowIntensity: 1.45,
          particleShape: 'star',
          particleDensity: 1.45,
          particleSpeed: 1.2,
          particleGravity: 0.0,
          particleTrail: 0.78,
          lightBeamEnabled: false,
        }),
      },
      {
        id: 'solar-accretion',
        familyId: 'family-vortex',
        variantName: '赤日吸积盘',
        name: '赤日吸积盘',
        subtitle: 'Solar Accretion Disk',
        description:
          '黑洞吸积盘般的炽热琥珀与熔岩橙引力漩涡，高力度音符飞速卷入核心并迸裂锐利火晶碎片。',
        styleLabel: '时空漩涡 · 力度熔金 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'vortex',
          colorMode: 'velocity-heat',
          primaryColor: '#FBBF24',
          secondaryColor: '#EA580C',
          backgroundColor: '#080404',
          glowColor: '#FEF08A',
          showKeyboard: false,
          noteFallSpeed: 380,
          noteGlowIntensity: 1.55,
          particleShape: 'shard',
          particleDensity: 1.6,
          particleSpeed: 1.35,
          particleGravity: 0.0,
          particleTrail: 0.72,
          lightBeamEnabled: false,
          velocitySensitivity: 1.4,
        }),
      },
      {
        id: 'glacial-cyclone',
        familyId: 'family-vortex',
        variantName: '极昼冰旋',
        name: '极昼冰蓝气旋',
        subtitle: 'Glacial Cyclone',
        description:
          '音高光谱顺冰川蓝旋臂旋转收敛，伴随空心水波气泡粒子沿涡旋边缘轻盈扩散。',
        styleLabel: '时空漩涡 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'vortex',
          colorMode: 'pitch-spectrum',
          primaryColor: '#38BDF8',
          secondaryColor: '#818CF8',
          backgroundColor: '#04070E',
          glowColor: '#BAE6FD',
          showKeyboard: false,
          noteFallSpeed: 315,
          noteGlowIntensity: 1.38,
          particleShape: 'ring',
          particleDensity: 1.35,
          particleSpeed: 1.1,
          particleGravity: 0.0,
          particleTrail: 0.82,
          lightBeamEnabled: false,
        }),
      },
    ],
  },

  {
    id: 'family-radial',
    name: '星环脉冲',
    subtitle: 'Radial Harmonic Halo',
    layoutMode: 'radial',
    category: 'cosmic',
    releaseOrder: 1,
    hasBottomKeyboard: false,
    description:
      '360° 环形琴键共鸣阵，音符沿放射星轨向圆心倾泻并在圆环刻度处绽放径向光粒与冲击波。',
    defaultPresetId: 'celestial-halo',
    variants: [
      {
        id: 'celestial-halo',
        familyId: 'family-radial',
        variantName: '星环光谱',
        name: '星环共鸣',
        subtitle: 'Celestial Halo',
        description:
          '音高光谱沿 360° 星轨均匀铺开，击中谐振环时迸发放射状柔光星尘与脉冲冲击波。',
        styleLabel: '星环脉冲 · 音高光谱 · 柔光星尘',
        config: makeConfig({
          layoutMode: 'radial',
          colorMode: 'pitch-spectrum',
          primaryColor: '#F2B705',
          secondaryColor: '#38BDF8',
          backgroundColor: '#06070C',
          glowColor: '#FDE68A',
          showKeyboard: false,
          noteFallSpeed: 330,
          noteCornerRadius: 6,
          noteGlowIntensity: 1.35,
          particleShape: 'glow',
          particleDensity: 1.4,
          particleSpeed: 1.25,
          particleGravity: 0.0,
          particleTrail: 0.7,
          lightBeamEnabled: false,
        }),
      },
      {
        id: 'solar-eclipse',
        familyId: 'family-radial',
        variantName: '黑金日冕',
        name: '日冕脉冲',
        subtitle: 'Solar Eclipse',
        description:
          '日全食般的黑金环形舞台，炽热碎晶火粒随重拍节拍从日冕环向外爆发扩散。',
        styleLabel: '星环脉冲 · 单色流金 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'radial',
          colorMode: 'monochrome-glow',
          primaryColor: '#FBBF24',
          secondaryColor: '#EA580C',
          backgroundColor: '#050507',
          glowColor: '#FEF08A',
          showKeyboard: false,
          noteFallSpeed: 350,
          noteGlowIntensity: 1.45,
          particleShape: 'shard',
          particleDensity: 1.65,
          particleSize: 1.2,
          particleSpeed: 1.35,
          particleGravity: 0.0,
          particleTrail: 0.68,
          lightBeamEnabled: false,
          velocitySensitivity: 1.3,
          decaySpeed: 1.1,
        }),
      },
      {
        id: 'arctic-pulse',
        familyId: 'family-radial',
        variantName: '极地气泡环',
        name: '北境脉冲',
        subtitle: 'Arctic Pulse',
        description:
          '冰川青绿与极夜靛蓝在星环中分左右手交错涌动，粒子化作空心水波光环轻盈扩散。',
        styleLabel: '星环脉冲 · 青靛双色 · 空心气泡',
        config: makeConfig({
          layoutMode: 'radial',
          colorMode: 'dual-hand',
          primaryColor: '#2DD4BF',
          secondaryColor: '#6366F1',
          backgroundColor: '#050810',
          glowColor: '#99F6E4',
          showKeyboard: false,
          noteFallSpeed: 310,
          noteCornerRadius: 6,
          noteGlowIntensity: 1.3,
          particleShape: 'ring',
          particleDensity: 1.35,
          particleSize: 1.05,
          particleSpeed: 1.15,
          particleGravity: 0.0,
          particleTrail: 0.78,
          lightBeamEnabled: false,
          velocitySensitivity: 1.15,
          triggerThreshold: 0.06,
          decaySpeed: 0.95,
        }),
      },
      {
        id: 'neon-vortex',
        familyId: 'family-radial',
        variantName: '霓虹星芒漩涡',
        name: '霓虹漩涡',
        subtitle: 'Neon Vortex',
        description:
          '高饱和全彩光谱高速旋转坍缩，重拍触键激起高密度放射状霓虹十字星芒烟花。',
        styleLabel: '星环脉冲 · 音高光谱 · 十字星芒',
        config: makeConfig({
          layoutMode: 'radial',
          colorMode: 'pitch-spectrum',
          primaryColor: '#F472B6',
          secondaryColor: '#22D3EE',
          backgroundColor: '#06040C',
          glowColor: '#F5D0FE',
          showKeyboard: false,
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 410,
          noteCornerRadius: 4,
          noteGlowIntensity: 1.5,
          particleShape: 'star',
          particleDensity: 1.75,
          particleSize: 1.2,
          particleSpeed: 1.5,
          particleGravity: 0.0,
          particleTrail: 0.68,
          lightBeamEnabled: false,
          velocitySensitivity: 1.4,
          triggerThreshold: 0.09,
          decaySpeed: 1.25,
        }),
      },
      {
        id: 'crimson-lotus',
        familyId: 'family-radial',
        variantName: '莲华飞瓣',
        name: '赤莲回响',
        subtitle: 'Crimson Lotus',
        description:
          '暗绯夜幕中的莲华光环，随弹奏力度从玫瑰粉过渡到炽金红并飘散莲瓣粒子。',
        styleLabel: '星环脉冲 · 力度绯金 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'radial',
          colorMode: 'velocity-heat',
          primaryColor: '#FB7185',
          secondaryColor: '#FBBF24',
          backgroundColor: '#0B0507',
          glowColor: '#FECDD3',
          showKeyboard: false,
          noteFallSpeed: 325,
          noteCornerRadius: 6,
          noteGlowIntensity: 1.38,
          particleShape: 'petal',
          particleDensity: 1.45,
          particleSize: 1.12,
          particleSpeed: 1.2,
          particleGravity: 0.0,
          particleTrail: 0.74,
          lightBeamEnabled: false,
          velocitySensitivity: 1.3,
          triggerThreshold: 0.07,
        }),
      },
    ],
  },

  {
    id: 'family-aurora',
    name: '极光琴弦',
    subtitle: 'Aurora Laser Beams',
    layoutMode: 'aurora',
    category: 'ambient',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '纵向极光琴弦细线贯通舞台，音符触发琴弦柱光高亮并投射垂直极光射束，凸显音乐厅级的纵向空间感。',
    defaultPresetId: 'ivory-strings',
    variants: [
      {
        id: 'ivory-strings',
        familyId: 'family-aurora',
        variantName: '象牙流金',
        name: '象牙共振弦',
        subtitle: 'Ivory Strings',
        description:
          '音乐厅级典雅质感，纵向琴弦随音符落点泛起香槟金共振光柱，配合细腻纯白光点消散。',
        styleLabel: '极光琴弦 · 经典流光 · 单色流金',
        config: makeConfig({
          layoutMode: 'aurora',
          colorMode: 'monochrome-glow',
          primaryColor: '#F5E6C8',
          secondaryColor: '#C59B4E',
          backgroundColor: '#09090B',
          glowColor: '#FFF7E6',
          keyboardHeightRatio: 0.2,
          noteFallSpeed: 290,
          noteCornerRadius: 4,
          noteGlowIntensity: 1.15,
          noteStyle: 'solid-glow',
          particleShape: 'glow',
          particleDensity: 1.0,
          particleSize: 0.95,
          particleSpeed: 0.85,
          particleGravity: -0.55,
          particleTrail: 0.8,
          shockwaveEnabled: false,
          velocitySensitivity: 1.0,
          triggerThreshold: 0.06,
          decaySpeed: 0.9,
        }),
      },
      {
        id: 'sakura-rain',
        familyId: 'family-aurora',
        variantName: '夜樱落瓣',
        name: '夜樱落雨',
        subtitle: 'Sakura Nightfall',
        description:
          '柔美樱粉胶囊音符沿极光丝弦滑落，触键瞬间化作轻盈漫天飘舞的樱花花瓣粒子。',
        styleLabel: '极光琴弦 · 胶囊高光 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'aurora',
          colorMode: 'dual-hand',
          primaryColor: '#F9A8D4',
          secondaryColor: '#FB7185',
          backgroundColor: '#0B0609',
          glowColor: '#FCE7F3',
          noteFallSpeed: 280,
          noteCornerRadius: 7,
          noteGlowIntensity: 1.25,
          noteStyle: 'capsule',
          particleShape: 'petal',
          particleDensity: 1.25,
          particleSize: 1.05,
          particleSpeed: 0.75,
          particleGravity: 0.45,
          shockwaveEnabled: false,
          velocitySensitivity: 1.05,
          triggerThreshold: 0.06,
          decaySpeed: 0.85,
        }),
      },
      {
        id: 'emerald-forest',
        familyId: 'family-aurora',
        variantName: '幽林星萤',
        name: '翡翠幽林',
        subtitle: 'Emerald Mist',
        description:
          '墨绿夜幕中的空心霓虹极光柱，击键后向上升腾起幽翠流萤十字星芒，灵动空灵。',
        styleLabel: '极光琴弦 · 霓虹空心 · 十字星芒',
        config: makeConfig({
          layoutMode: 'aurora',
          colorMode: 'velocity-heat',
          primaryColor: '#10B981',
          secondaryColor: '#6EE7B7',
          backgroundColor: '#040908',
          glowColor: '#A7F3D0',
          noteFallSpeed: 315,
          noteGlowIntensity: 1.3,
          noteStyle: 'hollow-neon',
          particleShape: 'star',
          particleDensity: 1.2,
          particleSize: 0.9,
          particleSpeed: 0.95,
          particleGravity: -0.7,
          particleTrail: 0.76,
          velocitySensitivity: 1.15,
          triggerThreshold: 0.06,
          decaySpeed: 0.95,
        }),
      },
      {
        id: 'jade-bamboo',
        familyId: 'family-aurora',
        variantName: '青竹雨滴',
        name: '青竹听雨',
        subtitle: 'Jade Rain',
        description:
          '分段竹节般的 LED 音符块沿纵向丝弦轻敲落定，化作细密垂落的翠绿雨滴粒消散。',
        styleLabel: '极光琴弦 · LED 栅格 · 空心气泡',
        config: makeConfig({
          layoutMode: 'aurora',
          colorMode: 'monochrome-glow',
          primaryColor: '#4ADE80',
          secondaryColor: '#0D9488',
          backgroundColor: '#040A07',
          glowColor: '#BBF7D0',
          noteFallSpeed: 270,
          noteGlowIntensity: 1.2,
          noteStyle: 'led-bar',
          particleShape: 'ring',
          particleDensity: 1.2,
          particleSize: 0.95,
          particleSpeed: 0.8,
          particleGravity: 0.65,
          particleTrail: 0.75,
          shockwaveEnabled: false,
          velocitySensitivity: 1.05,
          triggerThreshold: 0.06,
          decaySpeed: 0.85,
        }),
      },
      {
        id: 'lavender-dream',
        familyId: 'family-aurora',
        variantName: '薰衣气泡',
        name: '薰衣幻境',
        subtitle: 'Lavender Dream',
        description:
          '柔雾紫罗兰胶囊极光搭配全音域柔彩光谱与超长拖尾，气泡粒子缓缓浮升如梦似幻。',
        styleLabel: '极光琴弦 · 胶囊高光 · 音高光谱',
        config: makeConfig({
          layoutMode: 'aurora',
          colorMode: 'pitch-spectrum',
          primaryColor: '#A78BFA',
          secondaryColor: '#F472B6',
          backgroundColor: '#08060E',
          glowColor: '#DDD6FE',
          noteFallSpeed: 295,
          noteCornerRadius: 7,
          noteGlowIntensity: 1.35,
          noteStyle: 'capsule',
          particleShape: 'ring',
          particleSpeed: 0.85,
          particleGravity: -0.2,
          particleTrail: 0.88,
          velocitySensitivity: 1.1,
          triggerThreshold: 0.05,
          decaySpeed: 0.82,
        }),
      },
      {
        id: 'amber-cathedral',
        familyId: 'family-aurora',
        variantName: '圣殿金柱',
        name: '圣殿金晖',
        subtitle: 'Amber Cathedral',
        description:
          '仿若大教堂管风琴的纵向金色圣光柱，强奏时炽烈金辉余烬垂直升腾，气势恢弘。',
        styleLabel: '极光琴弦 · 经典流光 · 力度热力',
        config: makeConfig({
          layoutMode: 'aurora',
          colorMode: 'velocity-heat',
          primaryColor: '#F59E0B',
          secondaryColor: '#B45309',
          backgroundColor: '#090704',
          glowColor: '#FDE68A',
          keyboardHeightRatio: 0.2,
          noteFallSpeed: 330,
          noteCornerRadius: 4,
          noteGlowIntensity: 1.4,
          noteStyle: 'solid-glow',
          particleShape: 'glow',
          particleDensity: 1.5,
          particleSize: 1.15,
          particleSpeed: 1.15,
          particleGravity: -0.65,
          particleTrail: 0.74,
          velocitySensitivity: 1.35,
        }),
      },
    ],
  },

  {
    id: 'family-mirror',
    name: '对称镜像',
    subtitle: 'Symmetric Horizon',
    layoutMode: 'mirror',
    category: 'cosmic',
    releaseOrder: 1,
    hasBottomKeyboard: false,
    description:
      '左右手或高低音分列上下天际，向中央发光地平线相向对撞交汇，形成水天倒影般的强对称视觉构图。',
    defaultPresetId: 'mirror-horizon',
    variants: [
      {
        id: 'mirror-horizon',
        familyId: 'family-mirror',
        variantName: '翠金地平线',
        name: '镜像地平线',
        subtitle: 'Mirror Horizon',
        description:
          '高音与低音自上下天际向中央发光琴弦汇聚，撞击地平线时同步绽放对称流光粒瀑。',
        styleLabel: '对称镜像 · 经典流光 · 双手翠金',
        config: makeConfig({
          layoutMode: 'mirror',
          colorMode: 'dual-hand',
          primaryColor: '#34D399',
          secondaryColor: '#FBBF24',
          backgroundColor: '#060A09',
          glowColor: '#A7F3D0',
          showKeyboard: false,
          keyboardHeightRatio: 0.17,
          noteFallSpeed: 350,
          noteGlowIntensity: 1.3,
          noteStyle: 'solid-glow',
          particleShape: 'glow',
          particleDensity: 1.3,
          particleSize: 1.05,
          particleSpeed: 1.15,
          particleGravity: 0.0,
          velocitySensitivity: 1.15,
          decaySpeed: 1.05,
        }),
      },
      {
        id: 'moonlight-mirror',
        familyId: 'family-mirror',
        variantName: '月影星芒',
        name: '月影交响',
        subtitle: 'Moonlight Mirror',
        description:
          '银霜冷白与钢蓝胶囊音符上下对映，中央水波线如月下湖面映出晶莹十字星芒倒影。',
        styleLabel: '对称镜像 · 胶囊高光 · 十字星芒',
        config: makeConfig({
          layoutMode: 'mirror',
          colorMode: 'monochrome-glow',
          primaryColor: '#E2E8F0',
          secondaryColor: '#60A5FA',
          backgroundColor: '#06080E',
          glowColor: '#DBEAFE',
          showKeyboard: false,
          keyboardHeightRatio: 0.17,
          noteFallSpeed: 300,
          noteCornerRadius: 7,
          noteGlowIntensity: 1.25,
          noteStyle: 'capsule',
          particleShape: 'star',
          particleDensity: 1.15,
          particleSize: 0.95,
          particleSpeed: 0.95,
          particleGravity: 0.0,
          particleTrail: 0.85,
          velocitySensitivity: 1.1,
          triggerThreshold: 0.06,
          decaySpeed: 0.95,
        }),
      },
      {
        id: 'ruby-prism',
        familyId: 'family-mirror',
        variantName: '红宝石空心棱',
        name: '红宝石镜界',
        subtitle: 'Ruby Prism',
        description:
          '空心霓虹边框对称对撞舞台，中央红宝石光轴在重音碰撞瞬间迸溅锐利红色碎晶。',
        styleLabel: '对称镜像 · 霓虹空心 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'mirror',
          colorMode: 'velocity-heat',
          primaryColor: '#EF4444',
          secondaryColor: '#F472B6',
          backgroundColor: '#0B0508',
          glowColor: '#FCA5A5',
          showKeyboard: false,
          keyboardHeightRatio: 0.17,
          noteFallSpeed: 380,
          noteCornerRadius: 4,
          noteGlowIntensity: 1.45,
          noteStyle: 'hollow-neon',
          particleShape: 'shard',
          particleDensity: 1.55,
          particleSize: 1.15,
          particleSpeed: 1.3,
          particleGravity: 0.0,
          particleTrail: 0.7,
          velocitySensitivity: 1.35,
          decaySpeed: 1.15,
        }),
      },
      {
        id: 'ocean-horizon',
        familyId: 'family-mirror',
        variantName: '深海光泡',
        name: '深海地平线',
        subtitle: 'Ocean Horizon',
        description:
          '水天一色的光谱倒影舞台，碧蓝与翡翠音符海面交融处缓缓飘散深海空心荧光泡。',
        styleLabel: '对称镜像 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'mirror',
          colorMode: 'pitch-spectrum',
          primaryColor: '#0EA5E9',
          secondaryColor: '#34D399',
          backgroundColor: '#04090E',
          glowColor: '#7DD3FC',
          showKeyboard: false,
          keyboardHeightRatio: 0.17,
          noteFallSpeed: 320,
          noteCornerRadius: 7,
          noteGlowIntensity: 1.32,
          noteStyle: 'capsule',
          particleShape: 'ring',
          particleDensity: 1.3,
          particleSize: 1.05,
          particleSpeed: 1.0,
          particleGravity: 0.0,
          particleTrail: 0.82,
          velocitySensitivity: 1.15,
          triggerThreshold: 0.06,
          decaySpeed: 0.95,
        }),
      },
      {
        id: 'champagne-symmetry',
        familyId: 'family-mirror',
        variantName: '香槟栅格',
        name: '香槟对称',
        subtitle: 'Champagne Symmetry',
        description:
          '香槟暖金与冷灰银 LED 栅格音符在水平对称轴上优雅交汇，并辅以轻柔飞瓣光点。',
        styleLabel: '对称镜像 · LED 栅格 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'mirror',
          colorMode: 'dual-hand',
          primaryColor: '#FDE68A',
          secondaryColor: '#94A3B8',
          backgroundColor: '#08080A',
          glowColor: '#FEF3C7',
          showKeyboard: false,
          keyboardHeightRatio: 0.17,
          noteFallSpeed: 310,
          noteGlowIntensity: 1.25,
          noteStyle: 'led-bar',
          particleShape: 'petal',
          particleDensity: 1.15,
          particleSize: 1.0,
          particleSpeed: 0.95,
          particleGravity: 0.0,
          particleTrail: 0.78,
          shockwaveEnabled: false,
          velocitySensitivity: 1.1,
          triggerThreshold: 0.06,
          decaySpeed: 0.92,
        }),
      },
    ],
  },

  {
    id: 'family-fountain',
    name: '逆流喷泉',
    subtitle: 'Upward Eruption Fountain',
    layoutMode: 'fountain',
    category: 'ambient',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '击键瞬间音符条从琴键逆流向上喷涌而出，随时间升高渐隐消散，模拟喷泉火焰般腾空的逆向视觉冲击。',
    defaultPresetId: 'amber-fountain',
    variants: [
      {
        id: 'amber-fountain',
        familyId: 'family-fountain',
        variantName: '熔金喷泉',
        name: '熔金喷泉',
        subtitle: 'Molten Fountain',
        description:
          '击键瞬间从琴键向上喷涌炙热金橙光柱，音符随时间逆流腾空消散并伴随上升星火。',
        styleLabel: '逆流喷泉 · 经典流光 · 力度热力',
        config: makeConfig({
          layoutMode: 'fountain',
          colorMode: 'velocity-heat',
          primaryColor: '#FBBF24',
          secondaryColor: '#EA580C',
          backgroundColor: '#090605',
          glowColor: '#FEF08A',
          noteFallSpeed: 340,
          noteGlowIntensity: 1.4,
          noteStyle: 'solid-glow',
          particleShape: 'glow',
          particleDensity: 1.45,
          particleSize: 1.15,
          particleSpeed: 1.25,
          particleGravity: -0.55,
          particleTrail: 0.75,
          velocitySensitivity: 1.3,
        }),
      },
      {
        id: 'neon-geyser',
        familyId: 'family-fountain',
        variantName: '霓虹间歇泉',
        name: '霓虹气泡泉',
        subtitle: 'Neon Geyser',
        description:
          '电青与品红空心霓虹光柱逆流喷涌，配合升腾翻涌的荧光空心气泡，极富现代电子舞台张力。',
        styleLabel: '逆流喷泉 · 霓虹空心 · 空心气泡',
        config: makeConfig({
          layoutMode: 'fountain',
          colorMode: 'dual-hand',
          primaryColor: '#22D3EE',
          secondaryColor: '#F472B6',
          backgroundColor: '#05070D',
          glowColor: '#A5F3FC',
          noteFallSpeed: 375,
          noteGlowIntensity: 1.48,
          noteStyle: 'hollow-neon',
          particleShape: 'ring',
          particleDensity: 1.5,
          particleSize: 1.15,
          particleSpeed: 1.3,
          particleGravity: -0.7,
        }),
      },
    ],
  },

  {
    id: 'family-constellation',
    name: '星宿连线',
    subtitle: 'Star Constellation Network',
    layoutMode: 'constellation',
    category: 'cosmic',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '音符化作星辰光点自夜空滑落，自动连结同时发声的和弦与邻近旋律节点成几何星座丝网。',
    defaultPresetId: 'starlight-constellation',
    variants: [
      {
        id: 'starlight-constellation',
        familyId: 'family-constellation',
        variantName: '幻彩星宿',
        name: '星宿流光',
        subtitle: 'Star Constellation',
        description:
          '音符化作璀璨星辰随旋律牵引出几何星座丝线，和弦共振时连结夜空星网并迸发十字星芒。',
        styleLabel: '星宿连线 · 音高光谱 · 十字星芒',
        config: makeConfig({
          layoutMode: 'constellation',
          colorMode: 'pitch-spectrum',
          primaryColor: '#93C5FD',
          secondaryColor: '#C084FC',
          backgroundColor: '#05060C',
          glowColor: '#E0F2FE',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 310,
          noteCornerRadius: 6,
          noteGlowIntensity: 1.45,
          particleShape: 'star',
          particleDensity: 1.3,
          particleSpeed: 1.05,
          particleGravity: -0.15,
          particleTrail: 0.82,
          velocitySensitivity: 1.15,
          triggerThreshold: 0.06,
          decaySpeed: 0.95,
        }),
      },
      {
        id: 'celestial-blueprint',
        familyId: 'family-constellation',
        variantName: '天体星图',
        name: '星图航线',
        subtitle: 'Celestial Blueprint',
        description:
          '深空蓝白单色星图视角，和弦连线清晰勾勒出乐曲织体结构，触键浮现精密星环气泡。',
        styleLabel: '星宿连线 · 单色星图 · 空心气泡',
        config: makeConfig({
          layoutMode: 'constellation',
          colorMode: 'monochrome-glow',
          primaryColor: '#60A5FA',
          secondaryColor: '#E2E8F0',
          backgroundColor: '#03060E',
          glowColor: '#BAE6FD',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 285,
          noteGlowIntensity: 1.35,
          particleShape: 'ring',
          particleDensity: 1.15,
          particleSpeed: 0.9,
          particleGravity: -0.25,
          particleTrail: 0.85,
        }),
      },
    ],
  },

  {
    id: 'family-orbit',
    name: '行星轨道',
    subtitle: 'Celestial Planetary Orbit',
    layoutMode: 'orbit',
    category: 'cosmic',
    releaseOrder: 1,
    hasBottomKeyboard: false,
    description:
      '88 个音高化作同心行星轨道，音符彗星沿星环顺时针旋转滑行并穿过 12 点子午激光发射脉冲。',
    defaultPresetId: 'chrono-orbit',
    variants: [
      {
        id: 'chrono-orbit',
        familyId: 'family-orbit',
        variantName: '苍蓝星轨',
        name: '时轮星轨',
        subtitle: 'Chrono Orbit',
        description:
          '音高化作同心行星轨道，音符以弧形彗星轨迹沿星环旋转，穿过子午光束时激发十字星芒。',
        styleLabel: '行星轨道 · 双手分色 · 十字星芒',
        config: makeConfig({
          layoutMode: 'orbit',
          colorMode: 'dual-hand',
          primaryColor: '#38BDF8',
          secondaryColor: '#F59E0B',
          backgroundColor: '#05070E',
          glowColor: '#BAE6FD',
          showKeyboard: false,
          noteFallSpeed: 340,
          noteGlowIntensity: 1.4,
          particleShape: 'star',
          particleDensity: 1.4,
          particleSpeed: 1.2,
          particleGravity: 0.0,
          particleTrail: 0.78,
        }),
      },
      {
        id: 'eclipse-rings',
        familyId: 'family-orbit',
        variantName: '黑曜星环',
        name: '蚀月星环',
        subtitle: 'Eclipse Rings',
        description:
          '全彩光谱星环在暗金星云间高速旋转，音符扫过激光线时释放空心冲击光环。',
        styleLabel: '行星轨道 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'orbit',
          colorMode: 'pitch-spectrum',
          primaryColor: '#FBBF24',
          secondaryColor: '#A855F7',
          backgroundColor: '#050409',
          glowColor: '#FEF08A',
          showKeyboard: false,
          noteFallSpeed: 380,
          noteGlowIntensity: 1.48,
          particleShape: 'ring',
          particleDensity: 1.45,
          particleSpeed: 1.3,
          particleGravity: 0.0,
        }),
      },
    ],
  },

  {
    id: 'family-scroll',
    name: '横向音卷',
    subtitle: 'Horizontal Piano Roll',
    layoutMode: 'scroll',
    category: 'ambient',
    releaseOrder: 1,
    hasBottomKeyboard: false,
    description:
      '经典 DAW 横向卷轴视角，左侧竖向排列 88 键琴键，音符从右向左水平飞入，旋律线走向清晰直观。',
    defaultPresetId: 'azure-scroll',
    variants: [
      {
        id: 'azure-scroll',
        familyId: 'family-scroll',
        variantName: '苍穹流光卷',
        name: '苍穹琴卷',
        subtitle: 'Azure Piano Roll',
        description:
          '经典 DAW 横向卷轴视角，青绿与天蓝右手旋律自右侧飞向左侧纵向琴键光轨。',
        styleLabel: '横向音卷 · 经典流光 · 双手分色',
        config: makeConfig({
          layoutMode: 'scroll',
          colorMode: 'dual-hand',
          primaryColor: '#60A5FA',
          secondaryColor: '#34D399',
          backgroundColor: '#05080F',
          glowColor: '#BFDBFE',
          noteFallSpeed: 360,
          noteCornerRadius: 4,
          noteGlowIntensity: 1.3,
          noteStyle: 'solid-glow',
          particleShape: 'glow',
          particleDensity: 1.25,
          particleSize: 1.0,
          particleSpeed: 1.15,
          particleGravity: 0.0,
          particleTrail: 0.7,
          velocitySensitivity: 1.15,
          triggerThreshold: 0.07,
        }),
      },
      {
        id: 'retro-tracker-scroll',
        familyId: 'family-scroll',
        variantName: '复古步进音序',
        name: '合成步进卷轴',
        subtitle: 'Retro Sequencer Roll',
        description:
          '横置 LED 分段步进音符块配合高能碎晶火花，极具硬件音乐工作站与音游节拍感。',
        styleLabel: '横向音卷 · LED 栅格 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'scroll',
          colorMode: 'velocity-heat',
          primaryColor: '#F59E0B',
          secondaryColor: '#EC4899',
          backgroundColor: '#07060B',
          glowColor: '#FDE68A',
          noteFallSpeed: 420,
          noteCornerRadius: 2,
          noteGlowIntensity: 1.42,
          noteStyle: 'led-bar',
          particleShape: 'shard',
          particleDensity: 1.45,
          particleSize: 1.1,
          particleSpeed: 1.3,
          particleGravity: 0.0,
        }),
      },
    ],
  },

  {
    id: 'family-tunnel',
    name: '深空隧道',
    subtitle: 'Hyperspace Warp Tunnel',
    layoutMode: 'tunnel',
    category: 'cosmic',
    releaseOrder: 1,
    hasBottomKeyboard: false,
    description:
      '中心消失点向外放射透视光轨，音符化作加速冲向镜头的深空跃迁光束，撞击外环星门时激发冲击波。',
    defaultPresetId: 'hyperspace-tunnel',
    variants: [
      {
        id: 'hyperspace-tunnel',
        familyId: 'family-tunnel',
        variantName: '曲速霓虹',
        name: '曲速隧道',
        subtitle: 'Hyperspace Tunnel',
        description:
          '全彩音高光谱透视跃迁光束迎面冲刺而来，撞击星门瞬间爆裂出高速三角碎晶。',
        styleLabel: '深空隧道 · 音高光谱 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'tunnel',
          colorMode: 'pitch-spectrum',
          primaryColor: '#38BDF8',
          secondaryColor: '#A855F7',
          backgroundColor: '#04050B',
          glowColor: '#E0F2FE',
          showKeyboard: false,
          noteFallSpeed: 360,
          noteGlowIntensity: 1.45,
          particleShape: 'shard',
          particleDensity: 1.5,
          particleSize: 1.15,
          particleSpeed: 1.35,
          particleGravity: 0.0,
          particleTrail: 0.78,
          velocitySensitivity: 1.25,
          decaySpeed: 1.05,
        }),
      },
      {
        id: 'quantum-warp',
        familyId: 'family-tunnel',
        variantName: '量子星芒门',
        name: '量子跃迁',
        subtitle: 'Quantum Warp',
        description:
          '熔金与电蓝双色深空射线加速穿梭星门，外环触发炽亮十字星芒与超光速拖尾。',
        styleLabel: '深空隧道 · 双手金蓝 · 十字星芒',
        config: makeConfig({
          layoutMode: 'tunnel',
          colorMode: 'dual-hand',
          primaryColor: '#F59E0B',
          secondaryColor: '#22D3EE',
          backgroundColor: '#05060C',
          glowColor: '#FEF08A',
          showKeyboard: false,
          noteFallSpeed: 400,
          noteGlowIntensity: 1.5,
          particleShape: 'star',
          particleDensity: 1.55,
          particleSize: 1.2,
          particleSpeed: 1.45,
          particleGravity: 0.0,
        }),
      },
    ],
  },

  {
    id: 'family-cascade',
    name: '斜飞阶梯',
    subtitle: 'Diagonal Speed Cascade',
    layoutMode: 'cascade',
    category: 'stage',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '斜向 3D 平行四边形光带自右上天际斜掠切入琴键，斜角构图自带速度感与动态张力。',
    defaultPresetId: 'diagonal-gold',
    variants: [
      {
        id: 'diagonal-gold',
        familyId: 'family-cascade',
        variantName: '斜影流金',
        name: '斜影流金',
        subtitle: 'Diagonal Cascade',
        description:
          '琥珀金与绯红斜向光带自天际斜掠而下，精准切入琴键并激发斜飞碎晶余烬。',
        styleLabel: '斜飞阶梯 · 双手金绯 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'cascade',
          colorMode: 'dual-hand',
          primaryColor: '#F59E0B',
          secondaryColor: '#F43F5E',
          backgroundColor: '#08060A',
          glowColor: '#FDE68A',
          noteFallSpeed: 350,
          noteCornerRadius: 3,
          particleShape: 'shard',
          particleSpeed: 1.2,
          particleGravity: -0.35,
          triggerThreshold: 0.07,
        }),
      },
      {
        id: 'neon-slant',
        familyId: 'family-cascade',
        variantName: '疾风虹斜线',
        name: '霓虹斜影',
        subtitle: 'Neon Slant',
        description:
          '高彩光谱斜切流光高速俯冲，撞击琴键瞬间泛起透亮青紫光环气泡。',
        styleLabel: '斜飞阶梯 · 音高光谱 · 空心气泡',
        config: makeConfig({
          layoutMode: 'cascade',
          colorMode: 'pitch-spectrum',
          primaryColor: '#22D3EE',
          secondaryColor: '#C084FC',
          backgroundColor: '#05060C',
          glowColor: '#A5F3FC',
          noteFallSpeed: 400,
          noteGlowIntensity: 1.45,
          particleShape: 'ring',
          particleDensity: 1.45,
          particleSpeed: 1.3,
          particleGravity: -0.25,
        }),
      },
    ],
  },

  {
    id: 'family-ripple',
    name: '水波涟漪',
    subtitle: 'Acoustic Water Ripple',
    layoutMode: 'ripple',
    category: 'ambient',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '细雨光针轻点水平静面激起椭圆同心波纹与实时叠加的声学驻波曲线，意境空灵澄澈。',
    defaultPresetId: 'lotus-ripple',
    variants: [
      {
        id: 'lotus-ripple',
        familyId: 'family-ripple',
        variantName: '静湖青涟',
        name: '静湖涟漪',
        subtitle: 'Acoustic Ripple',
        description:
          '冰青色雨针轻点静谧湖面，激起椭圆同心水波涟漪、声学驻波与空心水气泡。',
        styleLabel: '水波涟漪 · 冰青单色 · 空心气泡',
        config: makeConfig({
          layoutMode: 'ripple',
          colorMode: 'monochrome-glow',
          primaryColor: '#2DD4BF',
          secondaryColor: '#0284C7',
          backgroundColor: '#04090D',
          glowColor: '#A5F3FC',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 300,
          noteGlowIntensity: 1.3,
          particleShape: 'ring',
          particleDensity: 1.15,
          particleSize: 1.0,
          particleSpeed: 0.9,
          particleGravity: 0.3,
          particleTrail: 0.76,
          velocitySensitivity: 1.15,
          triggerThreshold: 0.05,
          decaySpeed: 0.85,
        }),
      },
      {
        id: 'rain-echo',
        familyId: 'family-ripple',
        variantName: '落花浮萍',
        name: '落英听泉',
        subtitle: 'Blossom Water Echo',
        description:
          '暖樱粉与薄荷蓝雨针轻落水面，在同心声学驻波之上浮散起柔和飘舞的微瓣。',
        styleLabel: '水波涟漪 · 双手粉蓝 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'ripple',
          colorMode: 'dual-hand',
          primaryColor: '#F9A8D4',
          secondaryColor: '#5EEAD4',
          backgroundColor: '#07060B',
          glowColor: '#FCE7F3',
          keyboardHeightRatio: 0.18,
          noteFallSpeed: 280,
          noteGlowIntensity: 1.28,
          particleShape: 'petal',
          particleDensity: 1.2,
          particleSpeed: 0.8,
          particleGravity: 0.2,
        }),
      },
    ],
  },

  {
    id: 'family-prism',
    name: '棱镜矩阵',
    subtitle: 'Hologram Crystal Matrix',
    layoutMode: 'prism',
    category: 'stage',
    releaseOrder: 1,
    hasBottomKeyboard: true,
    description:
      '全息栅格像素晶块阵列，音符被切片为闪烁的高光全息方格块，充满科幻像素矩阵律动。',
    defaultPresetId: 'crystal-prism',
    variants: [
      {
        id: 'crystal-prism',
        familyId: 'family-prism',
        variantName: '赛博全息块',
        name: '全息棱镜',
        subtitle: 'Crystal Matrix',
        description:
          '音符分解为闪烁切片晶体晶块随力度变换色温，触键迸发高能反弹三角碎晶。',
        styleLabel: '棱镜矩阵 · 力度热力 · 反弹碎晶',
        config: makeConfig({
          layoutMode: 'prism',
          colorMode: 'velocity-heat',
          primaryColor: '#E879F9',
          secondaryColor: '#22D3EE',
          backgroundColor: '#05060C',
          glowColor: '#F5D0FE',
          noteFallSpeed: 380,
          noteCornerRadius: 2,
          noteGlowIntensity: 1.4,
          particleShape: 'shard',
          particleDensity: 1.45,
          particleSize: 1.05,
          particleSpeed: 1.25,
          particleGravity: 0.55,
          particleTrail: 0.65,
          ambientDustEnabled: false,
          velocitySensitivity: 1.35,
          decaySpeed: 1.1,
        }),
      },
      {
        id: 'emerald-matrix',
        familyId: 'family-prism',
        variantName: '翡翠数字雨',
        name: '翡翠矩阵',
        subtitle: 'Emerald Matrix',
        description:
          '黑客帝国般的翠绿全息数字矩阵块，触键瞬间点亮整列矩阵并升腾起清透光尘。',
        styleLabel: '棱镜矩阵 · 翡翠单色 · 柔光星尘',
        config: makeConfig({
          layoutMode: 'prism',
          colorMode: 'monochrome-glow',
          primaryColor: '#34D399',
          secondaryColor: '#059669',
          backgroundColor: '#030806',
          glowColor: '#A7F3D0',
          noteFallSpeed: 360,
          noteCornerRadius: 2,
          noteGlowIntensity: 1.38,
          particleShape: 'glow',
          particleDensity: 1.3,
          particleSpeed: 1.1,
          particleGravity: -0.45,
        }),
      },
    ],
  },
  {
    id: 'family-teaching',
    name: '纯净教学舞台',
    subtitle: 'Pure Teaching Stage',
    layoutMode: 'teaching',
    category: 'teaching',
    releaseOrder: 2,
    hasBottomKeyboard: true,
    description:
      '零粒子、零下落干扰条的极简教学演示舞台。底部保留高精度琴键高亮与音名标签，中央内置可拖动与缩放的和弦、五线谱与简谱（带和弦）组件，并完整录制进导出视频。',
    defaultPresetId: 'teaching-midnight',
    variants: [
      {
        id: 'teaching-midnight',
        familyId: 'family-teaching',
        variantName: '暗夜课堂',
        name: '纯净教学 · 暗夜课堂',
        subtitle: 'Midnight Classroom',
        description:
          '深邃零反光曜石画布搭配琥珀金与天青高亮，底部钢琴音名清晰，居中三合一乐谱与和弦组件适配视频教学与线上课程录制。',
        styleLabel: '纯净教学 · 零粒子零音条 · 三合一乐谱组件',
        config: makeConfig({
          layoutMode: 'teaching',
          colorMode: 'dual-hand',
          primaryColor: '#F2B705',
          secondaryColor: '#38BDF8',
          backgroundColor: '#090B10',
          glowColor: '#FDE68A',
          showKeyboard: true,
          keyboardHeightRatio: 0.19,
          showNoteBars: false,
          particlesEnabled: false,
          shockwaveEnabled: false,
          ambientDustEnabled: false,
          lightBeamEnabled: false,
          noteGlowIntensity: 0,
          showKeyLabels: true,
          keyLabelMode: 'fixed',
          teachingWidgets: cloneDefaultTeachingWidgets(true),
        }),
      },
      {
        id: 'teaching-ivory',
        familyId: 'family-teaching',
        variantName: '柔纸讲义',
        name: '纯净教学 · 柔纸讲义',
        subtitle: 'Warm Paper Lecture',
        description:
          '温润象牙白纸质感背景搭配深墨五线谱、简谱与极简和弦排版，适合白天课堂投屏与实体乐谱风格教学视频导出。',
        styleLabel: '纯净教学 · 柔白讲义画布 · 深墨谱面',
        config: makeConfig({
          layoutMode: 'teaching',
          colorMode: 'dual-hand',
          primaryColor: '#D97706',
          secondaryColor: '#2563EB',
          backgroundColor: '#F5F3EC',
          glowColor: '#F59E0B',
          showKeyboard: true,
          keyboardHeightRatio: 0.19,
          showNoteBars: false,
          particlesEnabled: false,
          shockwaveEnabled: false,
          ambientDustEnabled: false,
          lightBeamEnabled: false,
          noteGlowIntensity: 0,
          showKeyLabels: true,
          keyLabelMode: 'fixed',
          teachingWidgets: cloneDefaultTeachingWidgets(true),
        }),
      },
    ],
  },
  {
    id: 'family-ribbon',
    name: '流光丝带',
    subtitle: 'Silk Aurora Ribbons',
    layoutMode: 'ribbon',
    category: 'ambient',
    releaseOrder: 3,
    hasBottomKeyboard: true,
    description:
      '流体正弦波浪丝绸音符自夜空优雅垂落，触键瞬间从琴键升起袅袅摇曳的贝塞尔丝带流光拖尾，兼顾浪漫曲线美感与音高读谱。',
    defaultPresetId: 'silk-aurora',
    variants: [
      {
        id: 'silk-aurora',
        familyId: 'family-ribbon',
        variantName: '霓光丝绒',
        name: '流光丝带 · 霓光丝绒',
        subtitle: 'Neon Velvet Ribbon',
        description:
          '青瓷蓝与琥珀玫瑰金双色丝带随旋律正弦摇曳滑落，击键瞬间升起层叠丝绸和声流光带与微光星尘。',
        styleLabel: '流光丝带 · 双手青玫瑰 · 柔光星尘',
        config: makeConfig({
          layoutMode: 'ribbon',
          colorMode: 'dual-hand',
          primaryColor: '#38BDF8',
          secondaryColor: '#F472B6',
          backgroundColor: '#060810',
          glowColor: '#BAE6FD',
          noteFallSpeed: 310,
          noteGlowIntensity: 1.35,
          particleShape: 'glow',
          particleDensity: 1.25,
          particleSize: 1.0,
          particleSpeed: 0.95,
          particleGravity: -0.45,
          particleTrail: 0.84,
        }),
      },
      {
        id: 'golden-satin',
        familyId: 'family-ribbon',
        variantName: '鎏金绸韵',
        name: '流光丝带 · 鎏金绸韵',
        subtitle: 'Golden Satin Ribbon',
        description:
          '暖香槟鎏金与晚霞暖橙丝带织就轻奢演奏厅氛围，伴随轻盈飘散的花瓣粒子营造古典钢琴沙龙质感。',
        styleLabel: '流光丝带 · 力度流金 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'ribbon',
          colorMode: 'velocity-heat',
          primaryColor: '#F5B82E',
          secondaryColor: '#FB923C',
          backgroundColor: '#090705',
          glowColor: '#FEF08A',
          noteFallSpeed: 295,
          noteGlowIntensity: 1.4,
          particleShape: 'petal',
          particleDensity: 1.2,
          particleSize: 1.05,
          particleSpeed: 0.85,
          particleGravity: 0.2,
          particleTrail: 0.86,
        }),
      },
    ],
  },
  {
    id: 'family-laser',
    name: '舞台激光',
    subtitle: 'Concert Truss Laser Rig',
    layoutMode: 'laser',
    category: 'stage',
    releaseOrder: 3,
    hasBottomKeyboard: true,
    description:
      '顶部演唱会桁架灯组投射真实体积聚光灯锥与交叉扫射激光线，精准锁定每一枚击响琴键，搭配锋利激光束音符，还原Live现场震撼光影。',
    defaultPresetId: 'concert-laser',
    variants: [
      {
        id: 'concert-laser',
        familyId: 'family-laser',
        variantName: '电音激光夜',
        name: '舞台激光 · 电音激光夜',
        subtitle: 'Cyber Concert Laser',
        description:
          '电青与品红霓虹光谱射束自顶部桁架锁定琴键交叉扫射，击键溅起锋利三角碎晶，打造演唱会主舞台光效。',
        styleLabel: '舞台激光 · 音高光谱 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'laser',
          colorMode: 'pitch-spectrum',
          primaryColor: '#22D3EE',
          secondaryColor: '#E879F9',
          backgroundColor: '#04050B',
          glowColor: '#A5F3FC',
          noteFallSpeed: 390,
          noteGlowIntensity: 1.55,
          particleShape: 'shard',
          particleDensity: 1.5,
          particleSize: 1.15,
          particleSpeed: 1.35,
          particleGravity: 0.5,
          particleTrail: 0.65,
          velocitySensitivity: 1.3,
        }),
      },
      {
        id: 'royal-spotlight',
        familyId: 'family-laser',
        variantName: '皇室金聚光',
        name: '舞台激光 · 皇室金聚光',
        subtitle: 'Royal Gold Spotlight',
        description:
          '高对比鎏金右手与冷银蓝左手体积聚光灯锥聚焦独奏琴键，搭配十字星芒闪耀，兼顾Live戏剧张力与演奏清晰度。',
        styleLabel: '舞台激光 · 双手金蓝 · 十字星芒',
        config: makeConfig({
          layoutMode: 'laser',
          colorMode: 'dual-hand',
          primaryColor: '#F2B705',
          secondaryColor: '#60A5FA',
          backgroundColor: '#05060A',
          glowColor: '#FEF08A',
          noteFallSpeed: 350,
          noteGlowIntensity: 1.45,
          particleShape: 'star',
          particleDensity: 1.35,
          particleSize: 1.1,
          particleSpeed: 1.15,
          particleGravity: -0.25,
          particleTrail: 0.72,
        }),
      },
    ],
  },
  {
    id: 'family-stainedglass',
    name: '圣殿花窗',
    subtitle: 'Cathedral Stained Glass',
    layoutMode: 'stainedglass',
    category: 'stage',
    releaseOrder: 4,
    hasBottomKeyboard: true,
    description:
      '哥特教堂尖拱窗棂勾勒庄严舞台，音符化作镶铅彩色玻璃宝石片垂落，击键瞬间穿透穹顶投射出绚丽教堂体积光柱。',
    defaultPresetId: 'cathedral-rose',
    variants: [
      {
        id: 'cathedral-rose',
        familyId: 'family-stainedglass',
        variantName: '玫瑰穹顶',
        name: '圣殿花窗 · 玫瑰穹顶',
        subtitle: 'Cathedral Rose Window',
        description:
          '暖琥珀金右手与皇家蓝宝石左手彩窗交织，击键瞬间穿透哥特尖拱洒下温暖教堂光束与十字星芒浮尘。',
        styleLabel: '圣殿花窗 · 双手金蓝 · 十字星芒',
        config: makeConfig({
          layoutMode: 'stainedglass',
          colorMode: 'dual-hand',
          primaryColor: '#F59E0B',
          secondaryColor: '#3B82F6',
          backgroundColor: '#07060C',
          glowColor: '#FDE68A',
          noteFallSpeed: 330,
          noteCornerRadius: 3,
          noteGlowIntensity: 1.4,
          particleShape: 'star',
          particleDensity: 1.35,
          particleSize: 1.1,
          particleSpeed: 1.0,
          particleGravity: -0.35,
          particleTrail: 0.78,
          velocitySensitivity: 1.25,
        }),
      },
      {
        id: 'emerald-abbey',
        familyId: 'family-stainedglass',
        variantName: '翡翠修院',
        name: '圣殿花窗 · 翡翠修院',
        subtitle: 'Emerald Abbey Glass',
        description:
          '全音高宝石光谱彩色玻璃随和声流转，翡翠绿与圣殿金光泽在铅条网格间折射出通透细腻的玻璃质感。',
        styleLabel: '圣殿花窗 · 音高光谱 · 柔光微尘',
        config: makeConfig({
          layoutMode: 'stainedglass',
          colorMode: 'pitch-spectrum',
          primaryColor: '#10B981',
          secondaryColor: '#38BDF8',
          backgroundColor: '#050A0A',
          glowColor: '#A7F3D0',
          noteFallSpeed: 310,
          noteCornerRadius: 3,
          noteGlowIntensity: 1.45,
          particleShape: 'glow',
          particleDensity: 1.3,
          particleSize: 1.05,
          particleSpeed: 0.92,
          particleGravity: -0.4,
          particleTrail: 0.82,
        }),
      },
      {
        id: 'twilight-chapel',
        familyId: 'family-stainedglass',
        variantName: '暮光礼拜堂',
        name: '圣殿花窗 · 暮光礼拜堂',
        subtitle: 'Twilight Chapel',
        description:
          '紫水晶与玫瑰金彩窗映衬深邃暮夜礼拜堂，轻柔花瓣微粒在斜射教堂光柱中缓缓漂浮，浪漫典雅。',
        styleLabel: '圣殿花窗 · 紫金双色 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'stainedglass',
          colorMode: 'dual-hand',
          primaryColor: '#F472B6',
          secondaryColor: '#A855F7',
          backgroundColor: '#09050F',
          glowColor: '#FBCFE8',
          noteFallSpeed: 300,
          noteCornerRadius: 3,
          noteGlowIntensity: 1.35,
          particleShape: 'petal',
          particleDensity: 1.25,
          particleSize: 1.08,
          particleSpeed: 0.88,
          particleGravity: 0.18,
          particleTrail: 0.8,
        }),
      },
    ],
  },
  {
    id: 'family-inkwash',
    name: '水墨丹青',
    subtitle: 'Ink Wash & Gold Leaf',
    layoutMode: 'inkwash',
    category: 'ambient',
    releaseOrder: 4,
    hasBottomKeyboard: true,
    description:
      '融合东方黑漆描金与水墨山水意境，远山雾岚在幕布深处吐纳，音符化作笔锋凌厉的墨迹垂落，击键绽开晕染墨花与金箔飘瓣。',
    defaultPresetId: 'ink-goldleaf',
    variants: [
      {
        id: 'ink-goldleaf',
        familyId: 'family-inkwash',
        variantName: '黑漆描金',
        name: '水墨丹青 · 黑漆描金',
        subtitle: 'Black Lacquer & Gold Leaf',
        description:
          '大漆曜黑宣纸底色上以鎏金右手与青玉左手挥毫落笔，击键晕开轻烟墨花并扬起细腻金箔花瓣，国风演奏首选。',
        styleLabel: '水墨丹青 · 鎏金青玉 · 飘落金瓣',
        config: makeConfig({
          layoutMode: 'inkwash',
          colorMode: 'dual-hand',
          primaryColor: '#F2B705',
          secondaryColor: '#5EEAD4',
          backgroundColor: '#07080B',
          glowColor: '#FEF08A',
          noteFallSpeed: 305,
          noteCornerRadius: 6,
          noteGlowIntensity: 1.25,
          particleShape: 'petal',
          particleDensity: 1.25,
          particleSize: 1.1,
          particleSpeed: 0.86,
          particleGravity: 0.15,
          particleTrail: 0.85,
          velocitySensitivity: 1.15,
        }),
      },
      {
        id: 'ink-celadon',
        familyId: 'family-inkwash',
        variantName: '青绿千里',
        name: '水墨丹青 · 青绿千里',
        subtitle: 'Celadon Mountain Ink',
        description:
          '取色石青与石绿山水长卷，柔和笔触伴随温润晕染与层峦远影，适合抒情古风、宫崎骏与新世纪钢琴曲。',
        styleLabel: '水墨丹青 · 石青石绿 · 柔光雾尘',
        config: makeConfig({
          layoutMode: 'inkwash',
          colorMode: 'dual-hand',
          primaryColor: '#34D399',
          secondaryColor: '#60A5FA',
          backgroundColor: '#050A0E',
          glowColor: '#A7F3D0',
          noteFallSpeed: 290,
          noteCornerRadius: 6,
          noteGlowIntensity: 1.2,
          particleShape: 'glow',
          particleDensity: 1.15,
          particleSize: 1.05,
          particleSpeed: 0.82,
          particleGravity: -0.25,
          particleTrail: 0.88,
        }),
      },
      {
        id: 'ink-cinnabar',
        familyId: 'family-inkwash',
        variantName: '朱砂映雪',
        name: '水墨丹青 · 朱砂映雪',
        subtitle: 'Cinnabar Seal & Snow',
        description:
          '轻触如素雪月白、重击如朱砂印泥般炽烈奔放，随演奏力度动态切换墨韵浓度，张力十足。',
        styleLabel: '水墨丹青 · 力度朱砂 · 飘落花瓣',
        config: makeConfig({
          layoutMode: 'inkwash',
          colorMode: 'velocity-heat',
          primaryColor: '#F43F5E',
          secondaryColor: '#FDE68A',
          backgroundColor: '#0A0708',
          glowColor: '#FECDD3',
          noteFallSpeed: 345,
          noteCornerRadius: 5,
          noteGlowIntensity: 1.35,
          particleShape: 'petal',
          particleDensity: 1.4,
          particleSize: 1.12,
          particleSpeed: 1.05,
          particleGravity: 0.22,
          particleTrail: 0.82,
          velocitySensitivity: 1.4,
        }),
      },
    ],
  },
  {
    id: 'family-helix',
    name: '音律双螺旋',
    subtitle: 'Harmonic DNA Helix',
    layoutMode: 'helix',
    category: 'cosmic',
    releaseOrder: 4,
    hasBottomKeyboard: false,
    description:
      '全景 3D 透视双螺旋音链横贯星宇，音符沿音高坐标汇入双链并点亮跨链碱基和声桥与脉冲光核，展现精密生命律动。',
    defaultPresetId: 'helix-biolum',
    variants: [
      {
        id: 'helix-biolum',
        familyId: 'family-helix',
        variantName: '深海生物光',
        name: '音律双螺旋 · 深海生物光',
        subtitle: 'Bioluminescent Helix',
        description:
          '荧光青与深海紫罗兰双链在暗夜空间交错旋转，击键点亮跨链荧光碱基桥，呈现静谧科幻的生命美学。',
        styleLabel: '音律双螺旋 · 双手青紫 · 柔光星尘',
        config: makeConfig({
          layoutMode: 'helix',
          colorMode: 'dual-hand',
          primaryColor: '#22D3EE',
          secondaryColor: '#A855F7',
          backgroundColor: '#04060D',
          glowColor: '#A5F3FC',
          showKeyboard: false,
          noteFallSpeed: 330,
          noteGlowIntensity: 1.45,
          particleShape: 'glow',
          particleDensity: 1.4,
          particleSize: 1.05,
          particleSpeed: 1.1,
          particleGravity: 0,
          particleTrail: 0.82,
        }),
      },
      {
        id: 'helix-solar',
        familyId: 'family-helix',
        variantName: '恒星基因链',
        name: '音律双螺旋 · 恒星基因链',
        subtitle: 'Solar Gold Helix',
        description:
          '音高光谱流金双链随复调和声绽放绚丽恒星碱基脉冲，旋转十字星芒环绕主轴飞舞。',
        styleLabel: '音律双螺旋 · 音高光谱 · 十字星芒',
        config: makeConfig({
          layoutMode: 'helix',
          colorMode: 'pitch-spectrum',
          primaryColor: '#F5B82E',
          secondaryColor: '#FB7185',
          backgroundColor: '#08050A',
          glowColor: '#FEF08A',
          showKeyboard: false,
          noteFallSpeed: 350,
          noteGlowIntensity: 1.5,
          particleShape: 'star',
          particleDensity: 1.45,
          particleSize: 1.12,
          particleSpeed: 1.2,
          particleGravity: 0,
          particleTrail: 0.8,
        }),
      },
      {
        id: 'helix-quantum',
        familyId: 'family-helix',
        variantName: '量子脉冲链',
        name: '音律双螺旋 · 量子脉冲链',
        subtitle: 'Quantum Pulse Helix',
        description:
          '高对比电光蓝与薄荷青力度响应双链，疾奏时在螺旋节点激发锐利量子碎晶，科技感爆棚。',
        styleLabel: '音律双螺旋 · 力度热力 · 锐利碎晶',
        config: makeConfig({
          layoutMode: 'helix',
          colorMode: 'velocity-heat',
          primaryColor: '#38BDF8',
          secondaryColor: '#34D399',
          backgroundColor: '#03070C',
          glowColor: '#BAE6FD',
          showKeyboard: false,
          noteFallSpeed: 390,
          noteGlowIntensity: 1.55,
          particleShape: 'shard',
          particleDensity: 1.55,
          particleSize: 1.15,
          particleSpeed: 1.35,
          particleGravity: 0,
          particleTrail: 0.72,
          velocitySensitivity: 1.35,
        }),
      },
    ],
  },
];

const RECOMMENDED_FAMILY_ORDER = [
  'family-waterfall',
  'family-teaching',
  'family-stainedglass',
  'family-inkwash',
  'family-helix',
  'family-ribbon',
  'family-laser',
  'family-strings',
  'family-lightning',
  'family-spectrum',
  'family-aurora',
  'family-ripple',
  'family-fireworks',
  'family-cascade',
  'family-prism',
  'family-fountain',
  'family-constellation',
  'family-scroll',
  'family-kaleidoscope',
  'family-radial',
  'family-mirror',
  'family-vortex',
  'family-orbit',
  'family-tunnel',
];

const RECOMMENDED_ORDER_INDEX = new Map(
  RECOMMENDED_FAMILY_ORDER.map((id, idx) => [id, idx])
);

export const PRESET_FAMILIES: PresetFamily[] = [...RAW_PRESET_FAMILIES].sort((a, b) => {
  const ia = RECOMMENDED_ORDER_INDEX.get(a.id) ?? 999;
  const ib = RECOMMENDED_ORDER_INDEX.get(b.id) ?? 999;
  return ia - ib;
});

export const VISUALIZER_PRESETS: VisualizerPreset[] = PRESET_FAMILIES.flatMap(
  (family) => family.variants
);

export const HOMEPAGE_FEATURED_PRESET_IDS: string[] = [
  'amber-ember', // waterfall
  'teaching-midnight', // teaching
  'cathedral-rose', // stainedglass (NEW)
  'ink-goldleaf', // inkwash (NEW)
  'helix-biolum', // helix (NEW)
  'concert-laser', // laser
];

export function getPresetFamilyById(familyId: string): PresetFamily {
  return PRESET_FAMILIES.find((f) => f.id === familyId) ?? PRESET_FAMILIES[0];
}

export function getPresetById(
  id: string,
  customPresets: VisualizerPreset[] = []
): VisualizerPreset {
  return (
    customPresets.find((p) => p.id === id) ??
    VISUALIZER_PRESETS.find((p) => p.id === id) ??
    VISUALIZER_PRESETS[0]
  );
}

const COLOR_MODE_NAMES: Record<VisualizerPreset['config']['colorMode'], string> = {
  'dual-hand': '双手分色',
  'pitch-spectrum': '音高光谱',
  'monochrome-glow': '单色流金',
  'velocity-heat': '力度热力',
};

const KEY_RANGE_NAMES: Record<VisualizerPreset['config']['keyRangeMode'], string> = {
  full88: '88键',
  keys76: '76键',
  keys61: '61键',
  keys49: '49键',
  keys37: '37键',
  keys25: '25键',
  auto: '智能音域',
  custom: '自定义键数',
};

export function buildPresetStyleLabel(config: VisualizerPreset['config']): string {
  const shift = getVisualSemitoneShift(config);
  const shiftText = shift !== 0 ? ` · 指法${shift > 0 ? `+${shift}` : shift}` : '';
  const shapeText = config.particleShape ? ` · ${PARTICLE_SHAPE_NAMES[config.particleShape]}` : '';
  const rangeText =
    config.keyRangeMode === 'custom'
      ? `自定义${Math.max(12, Math.min(88, Math.round(config.customKeyCount ?? 61)))}键`
      : KEY_RANGE_NAMES[config.keyRangeMode];
  return `${LAYOUT_NAMES[config.layoutMode]} · ${COLOR_MODE_NAMES[config.colorMode]}${shapeText} · ${rangeText}${shiftText}`;
}

export const KEY_SIGNATURE_OPTIONS: { value: number; label: string; shortLabel: string }[] = [
  { value: 0, label: 'C 调', shortLabel: 'C' },
  { value: 1, label: 'C# / Db 调', shortLabel: 'C#/Db' },
  { value: 2, label: 'D 调', shortLabel: 'D' },
  { value: 3, label: 'D# / Eb 调', shortLabel: 'Eb' },
  { value: 4, label: 'E 调', shortLabel: 'E' },
  { value: 5, label: 'F 调', shortLabel: 'F' },
  { value: 6, label: 'F# / Gb 调', shortLabel: 'F#/Gb' },
  { value: 7, label: 'G 调', shortLabel: 'G' },
  { value: 8, label: 'G# / Ab 调', shortLabel: 'Ab' },
  { value: 9, label: 'A 调', shortLabel: 'A' },
  { value: 10, label: 'A# / Bb 调', shortLabel: 'Bb' },
  { value: 11, label: 'B 调', shortLabel: 'B' },
];

export function getVisualSemitoneShift(
  config: Pick<
    VisualizerPreset['config'],
    'midiOriginalKey' | 'fingeringDisplayKey' | 'fingeringOctaveShift'
  >
): number {
  const orig = config.midiOriginalKey ?? 0;
  const disp = config.fingeringDisplayKey ?? 0;
  const oct = config.fingeringOctaveShift ?? 0;
  let delta = (((disp - orig) % 12) + 12) % 12;
  if (delta > 6) delta -= 12;
  return delta + oct * 12;
}

const FIXED_PITCH_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FIXED_PITCH_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const FIXED_PITCH_DEFAULT = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_KEY_TONICS = new Set([1, 3, 5, 6, 8, 10]); // Db, Eb, F, Gb, Ab, Bb
const SHARP_KEY_TONICS = new Set([2, 4, 7, 9, 11]); // D, E, G, A, B

const JIANPU_SCALE = ['1', '#1', '2', 'b3', '3', '4', '#4', '5', 'b6', '6', 'b7', '7'];

export function getKeyLabelText(
  originalMidi: number,
  displayMidi: number,
  config: Pick<
    VisualizerPreset['config'],
    'keyLabelMode' | 'midiOriginalKey' | 'fingeringDisplayKey'
  >
): string {
  const mode = config.keyLabelMode ?? 'fixed';
  if (mode === 'jianpu') {
    const tonic = config.fingeringDisplayKey ?? 0;
    const degree = (((displayMidi - tonic) % 12) + 12) % 12;
    return JIANPU_SCALE[degree];
  }
  const pc = ((originalMidi % 12) + 12) % 12;
  const origTonic = config.midiOriginalKey ?? 0;
  if (FLAT_KEY_TONICS.has(origTonic)) return FIXED_PITCH_FLAT[pc];
  if (SHARP_KEY_TONICS.has(origTonic)) return FIXED_PITCH_SHARP[pc];
  return FIXED_PITCH_DEFAULT[pc];
}

export function exportPresetToFile(
  name: string,
  config: VisualizerPreset['config'],
  meta?: { subtitle?: string; description?: string; styleLabel?: string }
): void {
  const payload = {
    format: 'chordvis-preset' as const,
    version: 1 as const,
    name: name.trim() || tl('自定义预设', 'Custom Preset'),
    subtitle: meta?.subtitle || 'Custom Preset',
    description:
      meta?.description ||
      tl('由 Chordvis 工作室导出的自定义视觉效果预设', 'Custom visual preset exported from Chordvis Studio'),
    styleLabel: meta?.styleLabel || buildPresetStyleLabel(config),
    config: structuredClone(config),
    exportedAt: Date.now(),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const safeName = payload.name.replace(/[\\/:*?"<>|]/g, '_');
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeName}.chordvis-preset.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseImportedPresetJson(
  rawText: string,
  fallbackName?: string
): VisualizerPreset {
  const resolvedFallbackName = fallbackName || tl('导入的预设', 'Imported Preset');
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(tl('预设文件不是有效的 JSON 格式', 'Preset file is not valid JSON'));
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error(tl('预设文件结构无效', 'Invalid preset file structure'));
  }

  const obj = parsed as Record<string, unknown>;
  const rawConfig = obj.config;
  if (!rawConfig || typeof rawConfig !== 'object') {
    throw new Error(tl('预设文件缺少有效的 config 参数配置', 'Preset file is missing a valid config object'));
  }

  const baseConfig = structuredClone(VISUALIZER_PRESETS[0].config);
  const incoming = rawConfig as Partial<VisualizerPreset['config']>;

  const validLayouts: VisualizerLayoutMode[] = [
    'waterfall',
    'mirror',
    'radial',
    'aurora',
    'fountain',
    'constellation',
    'orbit',
    'scroll',
    'tunnel',
    'cascade',
    'ripple',
    'prism',
    'strings',
    'lightning',
    'spectrum',
    'kaleidoscope',
    'fireworks',
    'vortex',
    'teaching',
    'ribbon',
    'laser',
    'stainedglass',
    'inkwash',
    'helix',
  ];
  const validColors = ['dual-hand', 'pitch-spectrum', 'monochrome-glow', 'velocity-heat'];
  const validRanges = ['full88', 'keys76', 'keys61', 'keys49', 'keys37', 'keys25', 'auto', 'custom'];
  const validShapes: ParticleShape[] = ['glow', 'star', 'shard', 'petal', 'ring'];
  const validNoteStyles: NoteStyle[] = ['solid-glow', 'hollow-neon', 'capsule', 'led-bar'];

  const sanitizedCustomKeyCount =
    typeof incoming.customKeyCount === 'number' && Number.isFinite(incoming.customKeyCount)
      ? Math.max(12, Math.min(88, Math.round(incoming.customKeyCount)))
      : undefined;
  const sanitizedCustomKeyStartMidi =
    typeof incoming.customKeyStartMidi === 'number' && Number.isFinite(incoming.customKeyStartMidi)
      ? Math.max(21, Math.min(96, Math.round(incoming.customKeyStartMidi)))
      : undefined;

  const mergedConfig: VisualizerPreset['config'] = {
    ...baseConfig,
    ...incoming,
    layoutMode: validLayouts.includes(incoming.layoutMode as VisualizerLayoutMode)
      ? (incoming.layoutMode as VisualizerLayoutMode)
      : baseConfig.layoutMode,
    colorMode: validColors.includes(String(incoming.colorMode))
      ? (incoming.colorMode as VisualizerPreset['config']['colorMode'])
      : baseConfig.colorMode,
    keyRangeMode: validRanges.includes(String(incoming.keyRangeMode))
      ? (incoming.keyRangeMode as VisualizerPreset['config']['keyRangeMode'])
      : 'full88',
    customKeyCount: sanitizedCustomKeyCount,
    customKeyStartMidi: sanitizedCustomKeyStartMidi,
    keyboardHeightRatio:
      typeof incoming.keyboardHeightRatio === 'number' && Number.isFinite(incoming.keyboardHeightRatio)
        ? Math.max(0.08, Math.min(0.38, incoming.keyboardHeightRatio))
        : baseConfig.keyboardHeightRatio,
    particleShape: validShapes.includes(incoming.particleShape as ParticleShape)
      ? (incoming.particleShape as ParticleShape)
      : 'glow',
    noteStyle: validNoteStyles.includes(incoming.noteStyle as NoteStyle)
      ? (incoming.noteStyle as NoteStyle)
      : 'solid-glow',
    midiOriginalKey:
      typeof incoming.midiOriginalKey === 'number' &&
      incoming.midiOriginalKey >= 0 &&
      incoming.midiOriginalKey <= 11
        ? Math.round(incoming.midiOriginalKey)
        : 0,
    fingeringDisplayKey:
      typeof incoming.fingeringDisplayKey === 'number' &&
      incoming.fingeringDisplayKey >= 0 &&
      incoming.fingeringDisplayKey <= 11
        ? Math.round(incoming.fingeringDisplayKey)
        : 0,
    fingeringOctaveShift:
      typeof incoming.fingeringOctaveShift === 'number' &&
      incoming.fingeringOctaveShift >= -2 &&
      incoming.fingeringOctaveShift <= 2
        ? Math.round(incoming.fingeringOctaveShift)
        : 0,
    showKeyLabels: typeof incoming.showKeyLabels === 'boolean' ? incoming.showKeyLabels : true,
    keyLabelMode: incoming.keyLabelMode === 'jianpu' ? 'jianpu' : 'fixed',
    keyLabelScale:
      typeof incoming.keyLabelScale === 'number' && Number.isFinite(incoming.keyLabelScale)
        ? Math.max(0.6, Math.min(2.2, incoming.keyLabelScale))
        : 1,
    showNoteBars:
      typeof incoming.showNoteBars === 'boolean'
        ? incoming.showNoteBars
        : incoming.layoutMode === 'teaching'
        ? false
        : true,
    particlesEnabled: incoming.layoutMode !== 'teaching',
    teachingWidgets: incoming.teachingWidgets
      ? ensureTeachingWidgets(incoming.teachingWidgets)
      : undefined,
  };

  const now = Date.now();
  const presetName =
    typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : resolvedFallbackName;

  return {
    id: `custom_${now}_${Math.random().toString(36).slice(2, 7)}`,
    name: presetName,
    subtitle:
      typeof obj.subtitle === 'string' && obj.subtitle.trim()
        ? obj.subtitle.trim()
        : 'Imported Preset',
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : tl('从外部 JSON 文件导入的自定义粒子可视化预设。', 'Custom visual preset imported from an external JSON file.'),
    styleLabel:
      typeof obj.styleLabel === 'string' && obj.styleLabel.trim()
        ? obj.styleLabel.trim()
        : buildPresetStyleLabel(mergedConfig),
    config: mergedConfig,
    isCustom: true,
    createdAt: now,
    updatedAt: now,
  };
}
