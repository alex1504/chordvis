# Chordvis MIDI Studio

[English](./README.md) | 简体中文

**浏览器原生的 MIDI 钢琴粒子可视化、互动教学工作室与 4K MP4 导出工具。** 拖入任意 `.mid` 乐谱——或直接接入 USB MIDI 电钢琴——即可实时驱动 21 种粒子与乐谱视觉引擎，同步呈现和弦、大谱表五线谱与双行简谱，使用等待模式跟弹与自适应视奏特训练琴，并在本地直接渲染最高 4K 60fps 帧精确 MP4 视频。

一切均在单个浏览器标签页中 100% 纯本地运行。无需安装、无需上传、无需服务器、无任何水印。

![Chordvis MIDI Studio](./public/assets/aistudio/image_76e5b75f.png)

---

## 核心功能

**视觉引擎与工作室**
- **21 大视觉引擎、65 套精选预设**，覆盖四大风格分类（*教学*、*舞台*、*氛围*、*星际*）：纯净教学、经典瀑布流、对称镜像、环绕放射、极光光束、音泉喷涌、星轨连线、行星轨道、横轴乐谱、霓虹隧道、斜瀑飞流、涟漪水波、棱镜矩阵、颤动琴弦、雷霆电弧、声学山脊、万花筒、绚烂焰火、星云漩涡、流光丝带、激光舞台。
- **88 / 76 / 61 键及自适应琴键范围**，支持自由调节键盘高度比例、4 种音符条样式（`solid-glow`、`hollow-neon`、`capsule`、`led-bar`）、4 种着色模式（`dual-hand`、`pitch-spectrum`、`monochrome-glow`、`velocity-heat`），以及 5 种粒子形态与完整物理参数控制。
- **零断层纯净舞台背景**：默认采用 `pure-solid` 纯净底色，避免暗场在 H.264 压缩下出现色带断层，同时保留防断层抖动处理后的 `smooth-glow` 与 `horizon-wash` 氛围渐变可选。
- **所见即所得的多画幅与工作流**：支持 `16:9`、`9:16`、`1:1` 与自适应画幅预览，支持右侧操作面板平滑折叠/展开、A–B 片段截取、撤销/重做历史记录以及 JSON 自定义预设导入导出。

**纯净教学模式与乐谱组件**
- **支持舞台自由拖拽与缩放的 Canvas 教学组件**：
  - **和弦识别卡**：实时显示和弦名称、转位低音、罗马数字级数与构成音。
  - **大谱表 / 高音 / 低音五线谱**：支持随调号自动匹配的等音拼写及可选左手音名提示。
  - **简谱（数字记谱法）**：支持**双行主旋律 + 低音伴奏分离**（`grand` 模式将上方旋律声部与下方低音声部清晰分行排布，同时提供 `melody`、`right`、`all` 模式）、按小节对齐的时值减时线与和弦标记。
- **调号与指法移调**：独立设置 MIDI 原始调、键盘指法基准调与八度微调（`-1 / 0 / +1`），支持可缩放的固定音名或首调简谱琴键标签。
- **预览与导出像素级一致**：实时舞台渲染与离线 MP4 导出共用同一套 Canvas 与教学组件绘制管线。

**USB MIDI 实时演奏与 Loop Station**
- **原生 Web MIDI API** 自动发现设备，完整支持力度响应、延音踏板（CC64）与实时半音移调。
- **双排 QWERTY 电脑键盘弹奏**（FL Studio 布局，`Space` 模拟延音踏板）与触屏/鼠标点击琴键，无外接电钢琴也能随时演奏。
- **节拍器与 Loop Station**：支持预备拍倒计时、小节对齐分层叠录（带撤销）与全曲演奏 MIDI 录制。
- **可选外录硬件音频**：支持同步录制外接声卡/电钢线路原声音频，录制完成后一键转为工作室工程继续调参并导出 4K 视频。

**跟弹练习与自适应视奏特训**
- **曲目跟弹练琴**：支持*等待跟弹*（等待弹对当前所有目标音符后自动推进）、*节奏实战*、*示范演示*与*乐谱精学*模式，提供左手/右手/双手独立练习、伴奏手淡化、自由变速与 A–B 难点循环。
- **音程听辨与构音训练**：支持*听音弹键*、*看题构音*、*听音选择*三种子模式，覆盖上行、下行与和声音程（基础 / 自然音阶 / 全音程梯度）。
- **五线谱视奏特训**：支持*单音/双音/三和弦闪卡*、*乐句等待跟弹*与*节拍器视奏*（2 / 4 小节乐句），可选高音/低音/大谱表、全部 12 调号、自然音/变化音、3 秒卡壳温和提示，并内置**本地薄弱项加权出题算法**。

**13 种内置乐器音色**
- 在工作室、实时弹奏、练习与学习及 MP4 导出中一键切换 **13 种音色**：
  - **5 种高清真实采样（MIT 开源本地样本，按需懒加载）**：钢琴（温暖的三角钢琴）、立式钢琴（细腻的立式钢琴）、吉他（尼龙弦吉他）、小提琴（弓弦音色）、长笛（带气息感的长笛）。
  - **8 种实时多音色合成**：电子钢琴（舞台电钢）、Rhodes、马林巴、钟琴、弦乐群奏、氛围铺底（Pad）、拨弦合成（Pluck）、贝斯。
- **全链路一致**：所选音色在实时回放、USB MIDI 演奏与离线 4K MP4 渲染中保持完全一致。

**本地 4K 60fps MP4 导出**
- 支持 **720p、1080p、2K（1440p）与 4K UHD（2160p）**，**30 / 60 fps**，**16:9 / 9:16（短视频竖屏）/ 1:1** 画幅，支持全曲或 **A–B 片段区间**导出。
- **基于 WebCodecs（`VideoEncoder` / `AudioEncoder`）+ `mp4-muxer` 本地直接封装**，无需 `ffmpeg.wasm`、无需配置 `COOP/COEP` 响应头、无需上传服务器、无水印。
- **画质优先 H.264 VBR 编码**与 60fps 码率余量，支持内嵌 13 种乐器离线渲染音轨、关联自定义外部原声音频（`.mp3` / `.wav` / `.m4a` 并支持毫秒级偏移校准），或静音视频导出。

**双语体验与隐私安全**
- 全站界面、预设库、乐理标签与画布乐谱均完整支持 **简体中文 / English** 双语切换，构建时自动输出纯静态双语 SEO 页面（`dist/en/**` 与 `dist/zh/**`）。
- 内置多首精选演示曲目，开箱即可体验所有视觉引擎、教学组件与导出流程。
- **零遥测、零云端上传**：全部 MIDI 工程、音频文件、自定义预设与视奏统计均保存在浏览器本地 IndexedDB 中。

---

## 为什么做 Chordvis

现有的 MIDI 钢琴可视化与练琴工具往往需要做出妥协：

| 工具 | 局限 |
| --- | --- |
| SeeMusic | 粒子视觉精致，但属于付费桌面软件，且无简谱与视奏特训功能。 |
| Synthesia | 跟弹体验成熟，但属于付费客户端，缺乏粒子视频工作台与 4K 导出。 |
| MIDIano | 免费且浏览器运行，但视觉单一，缺少教学乐谱组件与本地 4K MP4 导出。 |
| 在线服务端转码 | 需要上传文件、排队慢、带水印，无法实时调参与所见即所得排版。 |

Chordvis 将电影级粒子视觉、大谱表 + 双行简谱教学组件、USB MIDI 实时演奏录循环、自适应视奏训练以及本地 4K 60fps WebCodecs 视频导出整合进同一个开源 Web 应用中。

---

## 快速开始

```bash
npm install
npm run dev        # 启动本地开发服务 http://localhost:3000
npm run build      # 构建生产包 + 生成静态双语 SEO 页面 → dist/
```

**运行环境要求**：Node 18+ 及支持 [WebCodecs](https://caniuse.com/webcodecs) 与 [Web MIDI](https://caniuse.com/midi) 的现代浏览器（推荐使用桌面端 Chrome / Edge 以获得最佳 USB MIDI 兼容性与硬件加速 4K 导出体验；Safari 16.4+ 与 Firefox 130+ 支持可视化与播放）。

**可选构建环境变量**：
- `VITE_SITE_URL`：在 `npm run build` 时注入到 `dist/en/**`、`dist/zh/**`、`sitemap.xml` 与 `robots.txt` 的规范站点域名。
- `DISABLE_OBFUSCATION=true`：跳过生产包 JS 混淆步骤，加快本地或 CI 构建速度。

---

## 快捷键指南

**工作室编辑器**

| 快捷键 | 功能 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `←` / `→` | 快退 / 快进 5 秒（按住 `Shift` 微调 ±1 秒） |
| `0` / `Home` | 回到曲目开头 |
| `[` / `]` | 设定 A / B 片段起点与终点 |
| `M` | 静音 / 取消静音 |
| `F` | 向右折叠 / 展开右侧操作面板 |
| `H` | 显示 / 隐藏教学组件拖拽调节边框 |
| `Alt + 拖动` | 拖动教学组件时临时关闭磁吸对齐 |
| `Ctrl/⌘ + Z` · `Shift + Z` | 撤销 / 重做参数修改 |
| `?` | 打开快捷键列表 |

**实时弹奏与跟弹练习（QWERTY 电脑键盘）**

| 快捷键 | 功能 |
| --- | --- |
| `Z`–`/`（白键）· `S D G H J L ;`（黑键） | 低音区键盘（`C3`–`E4`） |
| `Q`–`]`（白键）· `2 3 5 6 7 9 0 =`（黑键） | 高音区键盘（`C4`–`G5`） |
| `Space` | 按住踩下延音踏板（实时弹奏）/ 播放或重听当前题目（特训模式） |

可直接将任意 `.mid` / `.midi` 文件拖放到新建弹窗或工作室画布中快速加载。

---

## 项目架构

基于 React 19 + TypeScript + Vite 8 + Tailwind CSS v4 构建的纯前端单页应用，无任何后端依赖。

```text
src/
├── App.tsx                   # 双语路径/哈希路由、工程与预设状态调度
├── types/
│   └── visualizer.ts         # MIDI、预设、教学组件、导出与特训核心类型定义
├── components/
│   ├── GalleryView.tsx       # 首页主视觉舞台、快捷入口与本地作品库
│   ├── PresetGalleryView.tsx # 21 家族 / 65 变体实时预览预设画廊
│   ├── StudioEditorView.tsx  # 主 MIDI 调参工作室、可折叠右侧面板、时间轴、撤销重做、A-B 剪辑
│   ├── VisualizerCanvas.tsx  # 实时 2D Canvas 渲染循环与 rAF 节流 ResizeObserver
│   ├── InstrumentSelector.tsx# 13 种内置采样/合成乐器音色选择器
│   ├── StageScoreOverlays.tsx / TeachingScoreStage.tsx / TeachingWidgetHandles.tsx
│   ├── LivePlayView.tsx      # USB MIDI 实时舞台、Loop Station、MIDI 与硬件音频录制
│   ├── PracticeLearnView.tsx # 等待/节奏/示范/精学曲目练习与特训中心
│   ├── DrillPracticeStage.tsx# 无粒子纯净五线谱视奏与音程训练舞台
│   ├── StudioLoadingScreen.tsx # 迷你钢琴瀑布流加载动画组件
│   └── ExportModal.tsx       # 720p–4K、30/60fps、画幅、音轨混合与进度导出弹窗
└── lib/
    ├── visualizerEngine.ts   # 21 种几何布局 2D Canvas 引擎、粒子系统、琴键与音名渲染
    ├── stageWidgetsCanvas.ts # 和弦卡、大谱表与双行简谱共用 Canvas 渲染器
    ├── scoreNotation.ts      # 和弦识别、调号推算、五线谱等音拼写与简谱排布引擎
    ├── instruments.ts        # 13 种乐器元数据、本地高清采样懒加载与解码缓存
    ├── presets.ts / presetI18n.ts
    ├── midiParser.ts / midiWriter.ts / midiInput.ts
    ├── audioEngine.ts        # 13 音色实时 Web Audio 采样/合成引擎与零节点离线 PCM 渲染器
    ├── hardwareAudioRecorder.ts
    ├── mp4Exporter.ts        # 帧精确 Canvas + WebCodecs + mp4-muxer 导出管线
    ├── drillEngine.ts        # 视奏与音程出题引擎及薄弱项自适应加权
    ├── storage.ts            # IndexedDB v4（工程库、懒加载音频块、自定义预设、特训统计）
    └── i18n.tsx / seo.ts / seoData.ts
```

**图形渲染**：自研 HTML5 2D Canvas 渲染引擎（`visualizerEngine.ts`）搭配乐谱组件绘制器（`stageWidgetsCanvas.ts`）。实时预览与离线 MP4 导出调用完全一致的帧渲染方法，确保字号、简谱间距、琴键几何与粒子光效像素级同步。

**乐理与记谱**：纯 TypeScript 乐理引擎（`scoreNotation.ts`），支持带转位低音与级数的实时和弦分析、随调号智能拼写的五线谱大谱表，以及主旋律与低音伴奏分行的防重叠双行简谱排版。

**MIDI 与音频**：零外部依赖的 `.mid` 二进制解析（`midiParser.ts`）与编码器（`midiWriter.ts`），支持延音踏板（CC64）与左右手智能拆分；内置 13 音色混合引擎（`instruments.ts` + `audioEngine.ts`），5 种 MIT 开源高清采样与 8 种多音色合成器同时支持实时低延迟演奏与零 AudioNode 离线 PCM 音频渲染。

**视频导出**：通过 WebCodecs（`VideoEncoder` + `AudioEncoder`）逐帧确定性步进编码，并使用 [`mp4-muxer`](https://github.com/Vanilagy/mp4-muxer) 在内存中直接封装为标准 MP4。内置队列背压控制、随时取消机制与多档 H.264 Profile/Level 自动协商，保障跨浏览器 4K 60fps 稳定导出。

**持久化与静态 SEO**：本地数据基于 IndexedDB v4（`lumiere-midi-studio-db`）分层存储，大型自定义音频独立存放于懒加载 `project_audio` 仓库并带 `localStorage` 降级兜底。构建阶段通过自定义 Vite 插件（`vite.config.ts`）零 SSR 自动产出 8 个中英文独立静态 HTML 入口及双向 `hreflang` `sitemap.xml`。

---

## 常用脚本

```bash
npm run dev          # 启动本地开发服务器（端口 3000）
npm run lint         # 运行 TypeScript 类型检查（tsc --noEmit）
npm run build        # 打包生产版本并生成静态双语 SEO 页面
npm run preview      # 本地预览生产构建结果
npm run clean        # 清理 dist/ 构建目录
```

---

## 开源协议

本项目基于 [GNU Affero General Public License v3.0](./LICENSE)（`AGPL-3.0-only`）开源发布。内置高清乐器采样文件遵循 MIT / CC-BY-3.0 开源许可，详见 [`public/instrument-samples/LICENSE-SAMPLES.txt`](./public/instrument-samples/LICENSE-SAMPLES.txt)。
