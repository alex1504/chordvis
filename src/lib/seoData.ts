import type { AppView } from '../types/visualizer';

export type SeoLocale = 'cn' | 'en';
export type PublicSeoView = Exclude<AppView, 'editor'>;

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface SeoRouteCopy {
  title: string;
  description: string;
  keywords: string;
  breadcrumbName: string;
  ogImageAlt: string;
  h1: string;
  summary: string;
  highlights: string[];
  faqs: SeoFaqItem[];
}

export interface StaticSeoPageEntry {
  view: PublicSeoView;
  locale: SeoLocale;
  /** URL pathname with leading & trailing slash, e.g. '/en/presets/' */
  path: string;
  /** Relative output path inside dist/, e.g. 'en/presets/index.html' */
  outFile: string;
  priority: string;
}

export const UNMIXER_URL = 'https://unmixer.chordvis.com';

export const PUBLIC_SEO_VIEWS: PublicSeoView[] = [
  'gallery',
  'preset-gallery',
  'live-play',
  'practice',
];

const VIEW_SLUGS: Record<PublicSeoView, string> = {
  gallery: '',
  'preset-gallery': 'presets',
  'live-play': 'live',
  practice: 'practice',
};

export function localeToPathPrefix(locale: SeoLocale): 'zh' | 'en' {
  return locale === 'cn' ? 'zh' : 'en';
}

export function getPublicRoutePath(view: PublicSeoView, locale: SeoLocale): string {
  const langSegment = localeToPathPrefix(locale);
  const slug = VIEW_SLUGS[view];
  return slug ? `/${langSegment}/${slug}/` : `/${langSegment}/`;
}

export const STATIC_SEO_PAGES: StaticSeoPageEntry[] = PUBLIC_SEO_VIEWS.flatMap((view) => {
  const priorityMap: Record<PublicSeoView, string> = {
    gallery: '1.0',
    'preset-gallery': '0.9',
    'live-play': '0.9',
    practice: '0.9',
  };
  return (['en', 'cn'] as SeoLocale[]).map((locale) => {
    const path = getPublicRoutePath(view, locale);
    const outFile = `${path.replace(/^\/+/, '')}index.html`;
    return {
      view,
      locale,
      path,
      outFile,
      priority: priorityMap[view],
    };
  });
});

export interface ParsedAppRoute {
  view: AppView;
  pathLocale?: SeoLocale;
  projectId?: string;
  scrollToProjects?: boolean;
}

export function parseAppLocation(pathname: string, rawHash: string): ParsedAppRoute {
  const cleanHash = rawHash.replace(/^#/, '');

  // Support studio project hash on any path (e.g. /zh/#studio/abc or #/studio/abc)
  const studioHashMatch = cleanHash.match(/^\/?studio\/(.+)$/);
  let projectIdFromHash: string | undefined;
  if (studioHashMatch?.[1]) {
    try {
      projectIdFromHash = decodeURIComponent(studioHashMatch[1]);
    } catch {
      projectIdFromHash = studioHashMatch[1];
    }
  }

  const normalizedPath = pathname.replace(/\/index\.html$/i, '').replace(/\/+$/, '') || '/';
  const segments = normalizedPath.split('/').filter(Boolean);

  let pathLocale: SeoLocale | undefined;
  let restSegments = segments;
  if (segments[0] === 'zh' || segments[0] === 'cn') {
    pathLocale = 'cn';
    restSegments = segments.slice(1);
  } else if (segments[0] === 'en') {
    pathLocale = 'en';
    restSegments = segments.slice(1);
  }

  if (projectIdFromHash) {
    return { view: 'editor', pathLocale, projectId: projectIdFromHash };
  }

  if (cleanHash === 'my-projects' || cleanHash === '/my-projects' || cleanHash === '/projects') {
    return { view: 'gallery', pathLocale, scrollToProjects: true };
  }

  // Legacy hash routes backward compatibility (#/presets, #/live, #/practice)
  if (cleanHash.startsWith('/presets') || cleanHash === 'presets') {
    return { view: 'preset-gallery', pathLocale };
  }
  if (cleanHash.startsWith('/live') || cleanHash === 'live') {
    return { view: 'live-play', pathLocale };
  }
  if (cleanHash.startsWith('/practice') || cleanHash === 'practice') {
    return { view: 'practice', pathLocale };
  }

  const sub = restSegments[0]?.toLowerCase();
  if (sub === 'presets') {
    return { view: 'preset-gallery', pathLocale };
  }
  if (sub === 'live') {
    return { view: 'live-play', pathLocale };
  }
  if (sub === 'practice') {
    return { view: 'practice', pathLocale };
  }
  if (sub === 'studio' && restSegments[1]) {
    let decoded = restSegments[1];
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw segment
    }
    return { view: 'editor', pathLocale, projectId: decoded };
  }

  return { view: 'gallery', pathLocale };
}

export function buildAppHref(options: {
  view: AppView;
  locale: SeoLocale;
  projectId?: string;
  scrollToProjects?: boolean;
}): string {
  const { view, locale, projectId, scrollToProjects } = options;
  const homePath = getPublicRoutePath('gallery', locale);
  if (view === 'editor' && projectId) {
    return `${homePath}#studio/${encodeURIComponent(projectId)}`;
  }
  if (view === 'gallery' && scrollToProjects) {
    return `${homePath}#my-projects`;
  }
  if (view === 'editor') {
    return homePath;
  }
  return getPublicRoutePath(view, locale);
}

export const SEO_ROUTE_COPY: Record<PublicSeoView, Record<SeoLocale, SeoRouteCopy>> = {
  gallery: {
    en: {
      title: 'Chordvis — Free MIDI Piano Visualizer & 4K MP4 Studio',
      description:
        'Turn any MIDI file into a 4K 60fps piano particle waterfall or teaching video in your browser. 24 visual styles, USB MIDI chords/staff/Jianpu & wait-mode practice.',
      keywords:
        'MIDI piano visualizer,online piano waterfall,MIDI to 4K MP4,Synthesia alternative online,piano tutorial video maker,USB MIDI chord detector,grand staff Jianpu visualizer,piano sight reading app,Chordvis',
      breadcrumbName: 'Home',
      ogImageAlt:
        'Chordvis MIDI Piano Visualizer with glowing dual-hand falling notes, golden and cyan light particles, grand staff lines, and an illuminated piano keyboard',
      h1: 'Chordvis — Browser-Based MIDI Piano Visualizer, Live Teaching Studio & 4K MP4 Exporter',
      summary:
        'Create cinematic piano particle waterfalls and crystal-clear teaching videos directly in your browser. Chordvis runs 100% client-side with 24 visual engines, 74 presets, USB MIDI real-time chord/staff/Jianpu overlays, wait-mode practice, and WebCodecs 4K 60fps MP4 export.',
      highlights: [
        '24 visual engines & 74 presets: Waterfall, Stained Glass, Ink Wash, Harmonic Helix, Pure Teaching Mode, Aurora & Fireworks',
        'Local 4K 60fps MP4 rendering via WebCodecs with synchronized Web Audio or custom audio track',
        'USB MIDI live performance with instant chord recognition, grand staff & Jianpu numbered notation',
        'Wait-mode song practice, left/right hand separation, A-B looping & adaptive sight-reading drills',
      ],
      faqs: [
        {
          question: 'How do I turn a MIDI file into a 4K 60fps piano waterfall MP4 video online?',
          answer:
            'Import any .mid file in Chordvis, pick from 24 particle or pure-teaching visual engines, customize dual-hand colors, key labels, and chord/staff/Jianpu overlays, then export up to 4K 60fps MP4 locally in your browser using WebCodecs—no installation or server upload required.',
        },
        {
          question: 'Are my MIDI files uploaded to a server?',
          answer:
            'No. Chordvis runs 100% locally in your browser. All MIDI parsing, Web Audio synthesis, IndexedDB project storage, and MP4 video encoding stay strictly on your device.',
        },
        {
          question: 'Can I connect a USB MIDI digital piano for real-time chords and notation?',
          answer:
            'Yes. Open Live Play in Chrome, Edge, or any Web MIDI-compatible browser to connect your USB MIDI keyboard for real-time chord recognition, grand staff and Jianpu numbered notation, particle visuals, and one-click MIDI recording.',
        },
        {
          question: 'Does Chordvis support piano teaching videos with Jianpu, grand staff, and key names?',
          answer:
            'Yes. Switch to Pure Teaching Mode or enable Teaching Widgets in any preset to display draggable chord cards, grand staff notation, Jianpu numbered score bars, and resizable fixed-pitch or Jianpu key labels—all included in exported MP4 videos.',
        },
      ],
    },
    cn: {
      title: 'Chordvis — 在线 MIDI 钢琴可视化与 4K MP4 视频工作室',
      description:
        '免费纯前端 MIDI 钢琴瀑布流可视化与互动教学平台，内置 24 种粒子与纯净教学风格，支持 USB MIDI 实时和弦五线谱简谱、跟弹练琴与 4K 60fps MP4 导出。',
      keywords:
        'MIDI 钢琴可视化,钢琴瀑布流,在线 MIDI 转 MP4,4K 钢琴视频制作,钢琴教学视频工具,USB MIDI 实时和弦识别,五线谱简谱同步,钢琴跟弹练琴,视奏训练,Chordvis',
      breadcrumbName: '首页',
      ogImageAlt:
        'Chordvis MIDI 钢琴粒子可视化工作室界面：暗黑舞台背景、金蓝双色瀑布流光效粒子、五线谱与底部发光钢琴键盘',
      h1: 'Chordvis — 纯前端 MIDI 钢琴粒子可视化、实时教学与 4K MP4 视频工作室',
      summary:
        '无需安装软件、无需上传服务器，在浏览器本地即可将任意 MIDI 乐谱渲染为炫酷粒子瀑布流或专业钢琴教学视频。内置 24 大视觉引擎与 74 套风格预设，支持 USB MIDI 实时和弦/五线谱/简谱、等待模式跟弹练琴与最高 4K 60fps MP4 本地导出。',
      highlights: [
        '24 种粒子与教学视觉引擎、74 套精选风格，涵盖圣殿花窗、水墨丹青、音律双螺旋与纯净教学模式',
        '基于 WebCodecs 纯前端本地渲染最高 4K 60fps 高清 MP4，支持内置钢琴音色或绑定外部原声音频',
        '直连 USB MIDI 电钢琴实时演奏，同步识别和弦名称、五线谱与简谱，并可一键录制成 MIDI 工程',
        '内置等待模式跟弹、左右手拆分、A-B 降速循环，以及音程、和弦、调号与五线谱薄弱项视奏训练',
      ],
      faqs: [
        {
          question: '如何在线把 MIDI 文件制作成 4K 60fps 钢琴瀑布流或教学 MP4 视频？',
          answer:
            '直接导入本地 .mid 乐谱文件，选择瀑布流、粒子特效或纯净教学预设，自由调节双手配色、琴键音名大小以及和弦/五线谱/简谱组件，点击导出即可在浏览器本地渲染最高 4K 60fps 的高清 MP4 视频，无需上传服务器。',
        },
        {
          question: '我的 MIDI 乐谱和录音会上传到云端吗？',
          answer:
            '不会。Chordvis 为 100% 纯前端本地应用，MIDI 解析、音频合成、本地作品库（IndexedDB）与 MP4 编码均在你的浏览器内完成，确保乐谱隐私与极速响应。',
        },
        {
          question: '支持连接 USB 电钢琴实时显示和弦、五线谱和简谱吗？',
          answer:
            '支持。在支持 Web MIDI 的浏览器（如 Chrome、Edge）中打开「实时弹奏」，接入 USB MIDI 电钢琴即可低延迟呈现粒子舞台、实时和弦识别、大谱表五线谱与简谱，并支持一键录制保存为 MIDI 作品。',
        },
        {
          question: '纯净教学模式导出的视频会包含简谱、五线谱和琴键标签吗？',
          answer:
            '会。实时预览与离线 MP4 导出共用同一套 Canvas 渲染引擎，你在舞台上拖拽排版好的和弦卡、五线谱、简谱、琴键音名标签及自定义键盘高度，都会所见即所得地渲染进最终 MP4 视频中。',
        },
      ],
    },
  },

  'preset-gallery': {
    en: {
      title: '24 MIDI Piano Visualizer Presets & Particle Styles | Chordvis',
      description:
        'Browse 24 visual engines and 74 piano visualizer styles—Stained Glass, Ink Wash, Harmonic Helix, Waterfall, Pure Teaching Mode & Aurora—with live preview and 4K MP4 export.',
      keywords:
        'MIDI visualizer presets,piano waterfall styles,piano particle effects,Synthesia visual templates,pure teaching piano overlay,Chordvis presets',
      breadcrumbName: 'Presets',
      ogImageAlt: 'Chordvis 24 MIDI piano visualizer preset families and particle styles gallery',
      h1: '24 MIDI Piano Visualizer Engines & 74 Curated Visual Styles',
      summary:
        'Preview every Chordvis visual family—from Stained Glass, Ink Wash, and Harmonic Helix to clean grand-staff & Jianpu teaching layouts and luminous waterfall particles—and launch any style in one click.',
      highlights: [
        'Teaching-first presets with crisp keyboard geometry, chord cards, grand staff & Jianpu overlays',
        'Stage & cosmic particle styles with customizable glow, shockwaves, gravity, and dual-hand palettes',
        'JSON preset import/export so you can save and share your custom studio visual configs',
      ],
      faqs: [
        {
          question: 'Can I customize and export my own MIDI visualizer preset?',
          answer:
            'Yes. Any parameter adjustment—including layout mode, particle physics, dual-hand colors, keyboard height, key label size, and teaching widgets—can be saved locally or exported as a portable JSON preset file.',
        },
      ],
    },
    cn: {
      title: '24 种 MIDI 钢琴粒子与纯净教学视觉预设库 | Chordvis',
      description:
        '浏览 Chordvis 24 大视觉引擎与 74 套钢琴可视化预设：圣殿花窗、水墨丹青、音律双螺旋、瀑布流、纯净教学与极光粒子，支持在线试听与一键导出 4K MP4。',
      keywords:
        'MIDI 视觉预设,钢琴瀑布流模板,钢琴粒子特效,纯净教学钢琴皮肤,钢琴视频风格库,Chordvis 预设',
      breadcrumbName: '预设画廊',
      ogImageAlt: 'Chordvis 24 种 MIDI 钢琴粒子与纯净教学视觉预设风格画廊',
      h1: '24 大 MIDI 钢琴视觉引擎与 74 套精选风格预设库',
      summary:
        '按教学、舞台、氛围、星际四大分类快速浏览并实时试听 Chordvis 全部视觉家族，支持一键套用创建作品或导入导出 JSON 自定义预设。',
      highlights: [
        '覆盖圣殿花窗、水墨丹青、音律双螺旋、纯净教学、经典瀑布流、极光、星轨等 24 种实时 Canvas 渲染引擎',
        '每个家族内置多套调色变体，支持实时预览与 JSON 预设导入导出分享',
        '全部预设均与 4K 60fps MP4 导出管线完全同步，所见即所得',
      ],
      faqs: [
        {
          question: '可以自定义预设并分享给别人吗？',
          answer:
            '可以。在工作室中调整好的粒子物理参数、双手配色、琴键音名大小及教学乐谱组件排版，均可保存为个人自定义预设，或导出为 JSON 文件随时导入复用。',
        },
      ],
    },
  },

  'live-play': {
    en: {
      title: 'USB MIDI Live Piano Visualizer & Chord Detector | Chordvis',
      description:
        'Connect any USB MIDI keyboard in your browser for real-time chord detection, grand staff & Jianpu notation, glowing particles, and instant MIDI recording.',
      keywords:
        'USB MIDI piano visualizer,real-time chord detector,online MIDI keyboard display,live grand staff notation,Web MIDI recorder,Chordvis Live Play',
      breadcrumbName: 'Live Play',
      ogImageAlt: 'Chordvis USB MIDI live performance view with real-time chord detector and piano visualizer',
      h1: 'USB MIDI Live Piano Visualizer, Real-Time Chord Detector & Recorder',
      summary:
        'Plug in your USB MIDI digital piano or controller and perform directly in your browser with ultra-low-latency visuals, instant chord recognition, live grand staff & Jianpu notation, and one-click MIDI recording.',
      highlights: [
        'Automatic Web MIDI device discovery with sustain pedal (CC64) and velocity sensitivity support',
        'Real-time chord symbol & Roman numeral degree detection plus grand staff and Jianpu notation',
        'Record live MIDI performances (with optional external audio line-in) straight into Studio projects',
      ],
      faqs: [
        {
          question: 'Which browsers support USB MIDI keyboards in Chordvis Live Play?',
          answer:
            'Desktop Chrome, Edge, Opera, and Brave support the Web MIDI API out of the box. Connect your keyboard via USB, allow MIDI access when prompted, and start playing immediately.',
        },
      ],
    },
    cn: {
      title: 'USB MIDI 实时演奏、和弦识别与五线谱简谱同步 | Chordvis',
      description:
        '直连 USB MIDI 电钢琴，在浏览器中实时呈现粒子瀑布流、和弦名称、五线谱与简谱，支持低延迟音色、外录伴奏与一键录制保存为 MIDI 工程。',
      keywords:
        'USB MIDI 实时演奏,在线钢琴和弦识别,实时五线谱简谱,Web MIDI 钢琴可视化,电钢琴录 MIDI,Chordvis 实时弹奏',
      breadcrumbName: '实时弹奏',
      ogImageAlt: 'Chordvis USB MIDI 电钢琴实时演奏与和弦五线谱识别界面',
      h1: 'USB MIDI 电钢琴实时演奏、和弦识别与五线谱简谱同步',
      summary:
        '接入 USB MIDI 键盘或电钢琴，即可在浏览器中实时驱动 24 种粒子与教学舞台，同步识别当前和弦、音级、五线谱与简谱，并可将演奏一键录制成 MIDI 工程继续调参导出视频。',
      highlights: [
        '原生 Web MIDI 自动识别设备，完整支持力度响应与延音踏板（CC64）',
        '实时和弦名、级数、大谱表五线谱与简谱同步显示，适合直播与钢琴教学演示',
        '支持同步录制 MIDI 音符与外部声卡音频，录完直接进入工作室导出 4K MP4',
      ],
      faqs: [
        {
          question: '哪些浏览器支持直连 USB MIDI 电钢琴？',
          answer:
            '推荐使用桌面端 Chrome 或 Edge 浏览器（原生支持 Web MIDI API）。用 USB 线连接电钢琴并在弹窗中允许 MIDI 权限即可即插即用。',
        },
      ],
    },
  },

  practice: {
    en: {
      title: 'Piano Wait-Mode Practice & Sight-Reading Drills | Chordvis',
      description:
        'Practice any MIDI song with wait-mode hand separation and A-B looping, plus adaptive grand staff sight-reading, interval, chord, and key-signature piano drills.',
      keywords:
        'piano wait mode practice,online sight reading trainer,piano interval drills,chord recognition practice,MIDI piano learning app,Chordvis Practice',
      breadcrumbName: 'Practice',
      ogImageAlt: 'Chordvis interactive piano wait-mode practice and sight-reading drill trainer',
      h1: 'Interactive Piano Wait-Mode Practice & Adaptive Sight-Reading Drills',
      summary:
        'Master any MIDI piece with Wait Mode, left/right hand isolation, tempo control, and A-B section loops—or sharpen fluency with adaptive grand staff sight-reading, interval, chord, and key-signature drills.',
      highlights: [
        'Wait Mode pauses playback until you press the exact notes on your USB MIDI or on-screen keyboard',
        'Isolate left hand, right hand, or both hands with custom tempo scaling and A-B loop brackets',
        'Dedicated drill trainer tracks weak spots locally so tricky notes, intervals, and chords repeat more often',
      ],
      faqs: [
        {
          question: 'Can I practice piano sight-reading without a physical USB MIDI keyboard?',
          answer:
            'Yes. While USB MIDI keyboards provide the best tactile experience, you can also click or tap the interactive on-screen piano keyboard during both song follow-along practice and sight-reading drills.',
        },
      ],
    },
    cn: {
      title: '钢琴跟弹练琴、等待模式与五线谱音程视奏训练 | Chordvis',
      description:
        '导入任意 MIDI 曲目开启等待模式跟弹、左右手拆分与 A-B 降速循环，搭配五线谱识谱、音程、和弦与调号薄弱项自适应专项训练。',
      keywords:
        '钢琴跟弹软件,等待模式练琴,五线谱视奏训练,音程和弦练习,MIDI 练琴网站,钢琴自学工具,Chordvis 练琴',
      breadcrumbName: '练习与学习',
      ogImageAlt: 'Chordvis 钢琴等待模式跟弹与五线谱音程视奏训练界面',
      h1: '钢琴等待模式跟弹练琴与五线谱音程视奏专项训练',
      summary:
        '既可导入任意 MIDI 曲目进行等待模式跟弹、左右手分练与 A-B 慢速循环，也可进入专项训练营强化五线谱识谱、音程、和弦与调号反应，自动记录薄弱项针对性巩固。',
      highlights: [
        '等待模式跟弹：弹对当前所有音符后乐曲自动推进，支持左手、右手或双手独立练习',
        '支持自由变速与 A-B 难点片段循环，攻克高难度段落更高效',
        '五线谱视奏、音程、和弦与调号训练营自动统计错题薄弱项并加权出题',
      ],
      faqs: [
        {
          question: '没有外接电钢琴也能使用练琴和视奏训练功能吗？',
          answer:
            '可以。连接 USB MIDI 电钢琴体验最佳，但如果没有外接键盘，也可以直接点击屏幕上的交互式钢琴琴键完成跟弹与视奏打卡训练。',
        },
      ],
    },
  },
};

export function getEditorSeoCopy(locale: SeoLocale, projectName?: string): {
  title: string;
  description: string;
  keywords: string;
  breadcrumbName: string;
} {
  const safeName = projectName?.trim();
  if (locale === 'cn') {
    return {
      title: safeName
        ? `${safeName} — MIDI 调参工作室与 4K 导出 | Chordvis`
        : 'MIDI 可视化调参工作室与 4K 60fps MP4 导出 | Chordvis',
      description:
        '在浏览器本地精细调节钢琴粒子、双色双手、简谱五线谱教学组件与琴键音名，直接渲染导出最高 4K 60fps 高清 MP4 钢琴视频。',
      keywords:
        'MIDI 转 MP4 视频,4K 钢琴瀑布流导出,钢琴教学视频制作,简谱钢琴可视化编辑器,Chordvis 工作室',
      breadcrumbName: safeName || '工作室',
    };
  }
  return {
    title: safeName
      ? `${safeName} — MIDI Visualizer Studio & 4K MP4 | Chordvis`
      : 'MIDI Piano Visualizer Studio & 4K 60fps MP4 Exporter | Chordvis',
    description:
      'Customize piano particle physics, dual-hand colors, chord, grand staff, and Jianpu overlays in-browser and export crisp 4K 60fps MP4 videos.',
    keywords:
      'MIDI to MP4 converter,4K piano waterfall video maker,piano tutorial video creator,MIDI visualizer studio,WebCodecs MP4 export,Chordvis',
    breadcrumbName: safeName || 'Studio',
  };
}
