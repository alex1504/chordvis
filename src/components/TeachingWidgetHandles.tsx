import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignStartHorizontal,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  Move,
  Music,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  cloneDefaultTeachingWidgets,
  ensureTeachingWidgets,
  hasBottomPianoKeyboard,
} from '../lib/presets';
import {
  TeachingWidgetsConfig,
  VisualizerConfig,
} from '../types/visualizer';

type WidgetKey = 'chord' | 'staff' | 'jianpu';
type InteractionKind =
  | 'move'
  | 'resize-n'
  | 'resize-s'
  | 'resize-e'
  | 'resize-w'
  | 'resize-ne'
  | 'resize-nw'
  | 'resize-se'
  | 'resize-sw';

const MIN_PIANO_RATIO = 0.08;
const MAX_PIANO_RATIO = 0.38;
const DEFAULT_PIANO_RATIO = 0.19;
const SNAP_THRESHOLD = 0.012;

export type TeachingLayoutTemplateId =
  | 'classic-teaching'
  | 'vertical-short'
  | 'jianpu-focus'
  | 'minimal-chord';

export interface TeachingLayoutTemplate {
  id: TeachingLayoutTemplateId;
  cnName: string;
  enName: string;
  cnDesc: string;
  enDesc: string;
}

export const TEACHING_LAYOUT_TEMPLATES: TeachingLayoutTemplate[] = [
  {
    id: 'classic-teaching',
    cnName: '经典横屏三件套',
    enName: 'Classic 16:9 Trio',
    cnDesc: '左和弦 · 右五线谱 · 下双行简谱',
    enDesc: 'Chord + Staff + Two-Line Jianpu',
  },
  {
    id: 'vertical-short',
    cnName: '竖屏短视频排版',
    enName: '9:16 Vertical Stack',
    cnDesc: '纵向居中堆叠，适配抖音/Reels',
    enDesc: 'Centered vertical stack for Shorts/Reels',
  },
  {
    id: 'jianpu-focus',
    cnName: '双行简谱主视图',
    enName: 'Jianpu Focus',
    cnDesc: '大尺寸简谱 + 精简顶部和弦卡',
    enDesc: 'Large Two-Line Jianpu + compact Chord',
  },
  {
    id: 'minimal-chord',
    cnName: '极简和弦标注',
    enName: 'Minimal Chord Only',
    cnDesc: '仅保留居中顶部和弦卡，画面通透',
    enDesc: 'Clean top-center Chord card only',
  },
];

export function applyTeachingLayoutTemplate(
  current: TeachingWidgetsConfig | undefined,
  templateId: TeachingLayoutTemplateId
): TeachingWidgetsConfig {
  const base = ensureTeachingWidgets(current);
  if (templateId === 'classic-teaching') {
    const def = cloneDefaultTeachingWidgets(true);
    return {
      chord: { ...base.chord, ...def.chord, visible: true },
      staff: { ...base.staff, ...def.staff, visible: true },
      jianpu: { ...base.jianpu, ...def.jianpu, visible: true },
    };
  }
  if (templateId === 'vertical-short') {
    return {
      chord: {
        ...base.chord,
        visible: true,
        x: 0.12,
        y: 0.04,
        width: 0.76,
        height: 0.14,
      },
      staff: {
        ...base.staff,
        visible: true,
        x: 0.06,
        y: 0.21,
        width: 0.88,
        height: 0.24,
      },
      jianpu: {
        ...base.jianpu,
        visible: true,
        x: 0.04,
        y: 0.48,
        width: 0.92,
        height: 0.27,
        barsPerPage: 2,
      },
    };
  }
  if (templateId === 'jianpu-focus') {
    return {
      chord: {
        ...base.chord,
        visible: true,
        x: 0.34,
        y: 0.04,
        width: 0.32,
        height: 0.15,
      },
      staff: {
        ...base.staff,
        visible: false,
      },
      jianpu: {
        ...base.jianpu,
        visible: true,
        x: 0.04,
        y: 0.24,
        width: 0.92,
        height: 0.46,
      },
    };
  }
  // minimal-chord
  return {
    chord: {
      ...base.chord,
      visible: true,
      x: 0.36,
      y: 0.05,
      width: 0.28,
      height: 0.17,
    },
    staff: {
      ...base.staff,
      visible: false,
    },
    jianpu: {
      ...base.jianpu,
      visible: false,
    },
  };
}

interface SnapGuides {
  vertical: number[];
  horizontal: number[];
}

type ActiveDragState =
  | {
      mode: 'widget';
      widget: WidgetKey;
      kind: InteractionKind;
      startClientX: number;
      startClientY: number;
      containerW: number;
      containerH: number;
      origBox: { x: number; y: number; width: number; height: number };
    }
  | {
      mode: 'piano-height';
      startClientY: number;
      containerH: number;
      origRatio: number;
    };

const WIDGET_META: Record<
  WidgetKey,
  { cnLabel: string; enLabel: string; minW: number; minH: number }
> = {
  chord: { cnLabel: '和弦组件', enLabel: 'Chord Widget', minW: 0.14, minH: 0.10 },
  staff: { cnLabel: '五线谱组件', enLabel: 'Staff Widget', minW: 0.24, minH: 0.18 },
  jianpu: { cnLabel: '简谱(带和弦)', enLabel: 'Jianpu + Chords', minW: 0.30, minH: 0.14 },
};

interface TeachingWidgetHandlesProps {
  config: VisualizerConfig;
  editingEnabled?: boolean;
  onChangeWidgets: (next: TeachingWidgetsConfig) => void;
  onChangeKeyboardHeight?: (ratio: number) => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
}

export const TeachingWidgetHandles: React.FC<TeachingWidgetHandlesProps> = ({
  config,
  editingEnabled = true,
  onChangeWidgets,
  onChangeKeyboardHeight,
  onInteractionStart,
  onInteractionEnd,
}) => {
  const { L } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuides>({ vertical: [], horizontal: [] });
  const [topWidget, setTopWidget] = useState<WidgetKey>('jianpu');

  const widgets = ensureTeachingWidgets(config.teachingWidgets);
  const hasAnyVisible =
    widgets.chord.visible || widgets.staff.visible || widgets.jianpu.visible;
  const hasBottomKeyboard = config.showKeyboard && hasBottomPianoKeyboard(config.layoutMode);
  const canResizePiano =
    Boolean(onChangeKeyboardHeight) &&
    hasBottomKeyboard &&
    (config.layoutMode === 'teaching' || hasAnyVisible);

  const maxBottomY = hasBottomKeyboard
    ? Math.max(0.45, 1 - config.keyboardHeightRatio - 0.01)
    : 0.99;

  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;
  const onChangeRef = useRef(onChangeWidgets);
  onChangeRef.current = onChangeWidgets;
  const onChangePianoRef = useRef(onChangeKeyboardHeight);
  onChangePianoRef.current = onChangeKeyboardHeight;
  const onInteractionEndRef = useRef(onInteractionEnd);
  onInteractionEndRef.current = onInteractionEnd;
  const maxBottomYRef = useRef(maxBottomY);
  maxBottomYRef.current = maxBottomY;

  useEffect(() => {
    if (!dragState) {
      setSnapGuides({ vertical: [], horizontal: [] });
      return;
    }

    const handleMove = (e: PointerEvent) => {
      if (dragState.mode === 'piano-height') {
        const dyNorm =
          (e.clientY - dragState.startClientY) / Math.max(100, dragState.containerH);
        const nextRatio = Math.max(
          MIN_PIANO_RATIO,
          Math.min(MAX_PIANO_RATIO, dragState.origRatio - dyNorm)
        );
        onChangePianoRef.current?.(Number(nextRatio.toFixed(3)));
        return;
      }

      const dxNorm =
        (e.clientX - dragState.startClientX) / Math.max(100, dragState.containerW);
      const dyNorm =
        (e.clientY - dragState.startClientY) / Math.max(100, dragState.containerH);
      const meta = WIDGET_META[dragState.widget];
      const maxYLimit = maxBottomYRef.current;
      const orig = dragState.origBox;
      const cur = widgetsRef.current;

      // Build magnetic snap candidates from canvas guides & visible sibling widgets
      const xTargets: number[] = [0.03, 0.5, 0.97];
      const yTargets: number[] = [0.03, maxYLimit * 0.5, maxYLimit - 0.02];
      (['chord', 'staff', 'jianpu'] as WidgetKey[]).forEach((otherKey) => {
        if (otherKey === dragState.widget) return;
        const other = cur[otherKey];
        if (!other.visible) return;
        xTargets.push(other.x, other.x + other.width * 0.5, other.x + other.width);
        yTargets.push(other.y, other.y + other.height * 0.5, other.y + other.height);
      });

      const vGuides: number[] = [];
      const hGuides: number[] = [];
      const bypassSnap = e.altKey;

      let x = orig.x;
      let y = orig.y;
      let width = orig.width;
      let height = orig.height;

      if (dragState.kind === 'move') {
        x = Math.max(0.01, Math.min(0.99 - width, orig.x + dxNorm));
        y = Math.max(0.01, Math.min(Math.max(0.01, maxYLimit - height), orig.y + dyNorm));

        if (!bypassSnap) {
          // Snap X by left edge, center, or right edge
          let bestDx = SNAP_THRESHOLD + 1;
          let snapXVal = x;
          let matchedX: number | null = null;
          for (const target of xTargets) {
            const checks = [
              { delta: target - x, next: target },
              { delta: target - (x + width * 0.5), next: target - width * 0.5 },
              { delta: target - (x + width), next: target - width },
            ];
            for (const c of checks) {
              if (Math.abs(c.delta) < Math.abs(bestDx) && Math.abs(c.delta) <= SNAP_THRESHOLD) {
                bestDx = c.delta;
                snapXVal = Math.max(0.01, Math.min(0.99 - width, c.next));
                matchedX = target;
              }
            }
          }
          if (matchedX !== null) {
            x = snapXVal;
            vGuides.push(matchedX);
          }

          // Snap Y by top edge, center, or bottom edge
          let bestDy = SNAP_THRESHOLD + 1;
          let snapYVal = y;
          let matchedY: number | null = null;
          for (const target of yTargets) {
            const checks = [
              { delta: target - y, next: target },
              { delta: target - (y + height * 0.5), next: target - height * 0.5 },
              { delta: target - (y + height), next: target - height },
            ];
            for (const c of checks) {
              if (Math.abs(c.delta) < Math.abs(bestDy) && Math.abs(c.delta) <= SNAP_THRESHOLD) {
                bestDy = c.delta;
                snapYVal = Math.max(0.01, Math.min(Math.max(0.01, maxYLimit - height), c.next));
                matchedY = target;
              }
            }
          }
          if (matchedY !== null) {
            y = snapYVal;
            hGuides.push(matchedY);
          }
        }
      } else {
        const kind = dragState.kind;
        const affectsE = kind === 'resize-e' || kind === 'resize-ne' || kind === 'resize-se';
        const affectsW = kind === 'resize-w' || kind === 'resize-nw' || kind === 'resize-sw';
        const affectsS = kind === 'resize-s' || kind === 'resize-se' || kind === 'resize-sw';
        const affectsN = kind === 'resize-n' || kind === 'resize-ne' || kind === 'resize-nw';

        if (affectsE) {
          width = Math.max(meta.minW, Math.min(0.99 - orig.x, orig.width + dxNorm));
          if (!bypassSnap) {
            const rightEdge = orig.x + width;
            for (const target of xTargets) {
              if (Math.abs(target - rightEdge) <= SNAP_THRESHOLD && target - orig.x >= meta.minW) {
                width = Math.min(0.99 - orig.x, target - orig.x);
                vGuides.push(target);
                break;
              }
            }
          }
        }
        if (affectsW) {
          const origRight = orig.x + orig.width;
          let nextX = Math.max(0.01, Math.min(origRight - meta.minW, orig.x + dxNorm));
          if (!bypassSnap) {
            for (const target of xTargets) {
              if (Math.abs(target - nextX) <= SNAP_THRESHOLD && origRight - target >= meta.minW) {
                nextX = Math.max(0.01, target);
                vGuides.push(target);
                break;
              }
            }
          }
          x = nextX;
          width = origRight - nextX;
        }
        if (affectsS) {
          height = Math.max(
            meta.minH,
            Math.min(Math.max(meta.minH, maxYLimit - orig.y), orig.height + dyNorm)
          );
          if (!bypassSnap) {
            const bottomEdge = orig.y + height;
            for (const target of yTargets) {
              if (Math.abs(target - bottomEdge) <= SNAP_THRESHOLD && target - orig.y >= meta.minH) {
                height = Math.min(Math.max(meta.minH, maxYLimit - orig.y), target - orig.y);
                hGuides.push(target);
                break;
              }
            }
          }
        }
        if (affectsN) {
          const origBottom = orig.y + orig.height;
          let nextY = Math.max(0.01, Math.min(origBottom - meta.minH, orig.y + dyNorm));
          if (!bypassSnap) {
            for (const target of yTargets) {
              if (Math.abs(target - nextY) <= SNAP_THRESHOLD && origBottom - target >= meta.minH) {
                nextY = Math.max(0.01, target);
                hGuides.push(target);
                break;
              }
            }
          }
          y = nextY;
          height = origBottom - nextY;
        }
      }

      setSnapGuides({ vertical: vGuides, horizontal: hGuides });
      onChangeRef.current({
        ...cur,
        [dragState.widget]: {
          ...cur[dragState.widget],
          x: Number(x.toFixed(4)),
          y: Number(y.toFixed(4)),
          width: Number(width.toFixed(4)),
          height: Number(height.toFixed(4)),
        },
      });
    };

    const handleUp = () => {
      setDragState(null);
      setSnapGuides({ vertical: [], horizontal: [] });
      onInteractionEndRef.current?.();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragState]);

  if ((!hasAnyVisible && !canResizePiano) || !editingEnabled) {
    return null;
  }

  const startInteraction = (
    widget: WidgetKey,
    kind: InteractionKind,
    e: React.PointerEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const box = widgets[widget];
    setTopWidget(widget);
    onInteractionStart?.();
    setDragState({
      mode: 'widget',
      widget,
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      containerW: rect.width,
      containerH: rect.height,
      origBox: {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      },
    });
  };

  const startPianoResize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    onInteractionStart?.();
    setDragState({
      mode: 'piano-height',
      startClientY: e.clientY,
      containerH: rect.height,
      origRatio: config.keyboardHeightRatio,
    });
  };

  const hideWidget = (widget: WidgetKey) => {
    onChangeWidgets({
      ...widgets,
      [widget]: {
        ...widgets[widget],
        visible: false,
      },
    });
  };

  const resetOneWidget = (widget: WidgetKey) => {
    const def = cloneDefaultTeachingWidgets(true)[widget];
    onChangeWidgets({
      ...widgets,
      [widget]: {
        ...widgets[widget],
        x: def.x,
        y: def.y,
        width: def.width,
        height: def.height,
      },
    });
  };

  const alignOneWidget = (widget: WidgetKey, align: 'left' | 'center' | 'right') => {
    const box = widgets[widget];
    const nextX =
      align === 'left'
        ? 0.03
        : align === 'center'
        ? Math.max(0.01, Math.min(0.99 - box.width, (1 - box.width) * 0.5))
        : Math.max(0.01, 0.97 - box.width);
    onChangeWidgets({
      ...widgets,
      [widget]: {
        ...box,
        x: Number(nextX.toFixed(4)),
      },
    });
  };

  const isDraggingPiano = dragState?.mode === 'piano-height';
  const clampedPianoRatio = Math.max(
    MIN_PIANO_RATIO,
    Math.min(MAX_PIANO_RATIO, config.keyboardHeightRatio)
  );

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 pointer-events-none overflow-hidden ${
        dragState ? 'z-[35]' : 'z-20'
      }`}
    >
      {/* Magnetic Snap Alignment Guide Lines */}
      {snapGuides.vertical.map((xPos, idx) => (
        <div
          key={`vg-${idx}`}
          style={{ left: `${xPos * 100}%` }}
          className="absolute top-0 bottom-0 w-px border-l border-dashed border-[#F2B705]/90 shadow-[0_0_8px_rgba(242,183,5,0.7)] pointer-events-none z-30"
        />
      ))}
      {snapGuides.horizontal.map((yPos, idx) => (
        <div
          key={`hg-${idx}`}
          style={{ top: `${yPos * 100}%` }}
          className="absolute left-0 right-0 h-px border-t border-dashed border-[#F2B705]/90 shadow-[0_0_8px_rgba(242,183,5,0.7)] pointer-events-none z-30"
        />
      ))}

      {(['chord', 'staff', 'jianpu'] as WidgetKey[]).map((key) => {
        const box = widgets[key];
        if (!box.visible) return null;
        const isDragging = dragState?.mode === 'widget' && dragState.widget === key;
        const meta = WIDGET_META[key];
        const label = L(meta.cnLabel, meta.enLabel);
        const stripInsideTop = box.y < 0.08;

        return (
          <div
            key={key}
            role="region"
            aria-label={L(`${label}拖动与缩放控制框`, `${label} move and resize handle`)}
            onPointerDown={(e) => startInteraction(key, 'move', e)}
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.width * 100}%`,
              height: `${box.height * 100}%`,
              zIndex: isDragging ? 38 : topWidget === key ? 25 : 22,
            }}
            className={`absolute pointer-events-auto group rounded-xl cursor-grab active:cursor-grabbing select-none touch-none transition-colors ${
              isDragging
                ? 'border-2 border-[#F2B705] bg-[#F2B705]/[0.05]'
                : 'border border-dashed border-white/15 hover:border-[#F2B705]/75'
            }`}
          >
            {/* Hover Control Strip (auto-flips inside when widget is near top edge so it never clips) */}
            <div
              className={`absolute ${
                stripInsideTop ? 'top-1.5 left-1.5' : '-top-7 left-0'
              } flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B0D14]/94 border border-white/15 text-[10px] text-zinc-200 shadow-lg transition-opacity z-20 ${
                isDragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <GripVertical className="w-3 h-3 text-[#F2B705]" />
              <span className="font-medium whitespace-nowrap">{label}</span>
              <span className="h-3 w-px bg-white/15 mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={() => alignOneWidget(key, 'left')}
                className="p-0.5 rounded text-zinc-400 hover:text-white"
                title={L('贴靠左侧', 'Align left')}
              >
                <AlignStartHorizontal className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={() => alignOneWidget(key, 'center')}
                className="p-0.5 rounded text-zinc-400 hover:text-white"
                title={L('水平居中', 'Align center')}
              >
                <AlignCenterHorizontal className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={() => alignOneWidget(key, 'right')}
                className="p-0.5 rounded text-zinc-400 hover:text-white"
                title={L('贴靠右侧', 'Align right')}
              >
                <AlignEndHorizontal className="w-2.5 h-2.5" />
              </button>
              <span className="h-3 w-px bg-white/15 mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={() => resetOneWidget(key)}
                className="p-0.5 rounded text-zinc-400 hover:text-white"
                title={L('重置该组件默认位置与大小', 'Reset widget position and size')}
              >
                <RotateCcw className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={() => hideWidget(key)}
                className="p-0.5 rounded text-zinc-400 hover:text-rose-300"
                title={L(`隐藏${label}`, `Hide ${label}`)}
              >
                <X className="w-3 h-3" />
              </button>
            </div>

            {/* 8-Way Edge & Corner Resize Handles */}
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-n', e)}
              className="absolute left-3 right-3 top-0 h-2.5 sm:h-2 cursor-ns-resize touch-none"
              title={L('拖动调整上边缘高度', 'Drag top edge to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-w', e)}
              className="absolute top-3 left-0 bottom-3 w-3 sm:w-2 cursor-ew-resize touch-none"
              title={L('拖动调整左侧宽度', 'Drag left edge to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-e', e)}
              className="absolute top-3 right-0 bottom-5 w-3 sm:w-2 cursor-ew-resize touch-none"
              title={L('拖动调整右侧宽度', 'Drag right edge to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-s', e)}
              className="absolute left-3 right-5 bottom-0 h-3 sm:h-2 cursor-ns-resize touch-none"
              title={L('拖动调整高度', 'Drag bottom edge to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-nw', e)}
              className="absolute left-0 top-0 w-4 h-4 cursor-nwse-resize touch-none"
              title={L('拖动左上角缩放', 'Drag top-left corner to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-ne', e)}
              className="absolute right-0 top-0 w-4 h-4 cursor-nesw-resize touch-none"
              title={L('拖动右上角缩放', 'Drag top-right corner to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-sw', e)}
              className="absolute left-0 bottom-0 w-4 h-4 cursor-nesw-resize touch-none"
              title={L('拖动左下角缩放', 'Drag bottom-left corner to resize')}
            />
            <div
              onPointerDown={(e) => startInteraction(key, 'resize-se', e)}
              className={`absolute right-0 bottom-0 w-7 h-7 sm:w-5 sm:h-5 cursor-nwse-resize touch-none flex items-end justify-end p-1.5 sm:p-1 transition-opacity ${
                isDragging
                  ? 'opacity-100 text-[#F2B705]'
                  : 'opacity-50 group-hover:opacity-100 text-zinc-400 hover:text-[#F2B705]'
              }`}
              title={L('拖动调整大小（按住 Alt 取消吸附）', 'Drag to resize (hold Alt to disable snap)')}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                <path
                  d="M9 1L1 9M9 5L5 9"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
        );
      })}

      {/* Bottom Piano Top-Edge Height Resize Handle */}
      {canResizePiano && (
        <div
          role="slider"
          aria-label={L('上下拖动调整底部钢琴高度', 'Drag vertically to resize piano height')}
          aria-valuemin={Math.round(MIN_PIANO_RATIO * 100)}
          aria-valuemax={Math.round(MAX_PIANO_RATIO * 100)}
          aria-valuenow={Math.round(clampedPianoRatio * 100)}
          onPointerDown={startPianoResize}
          style={{
            top: `${(1 - clampedPianoRatio) * 100}%`,
          }}
          className="absolute left-0 right-0 -translate-y-1/2 h-5 sm:h-3.5 pointer-events-auto cursor-ns-resize touch-none group z-[26] flex items-center justify-center select-none"
          title={L('上下拖动调整底部钢琴高度', 'Drag vertically to resize piano height')}
        >
          <div
            className={`w-full h-[2px] transition-colors ${
              isDraggingPiano
                ? 'bg-[#F2B705] shadow-[0_0_10px_rgba(242,183,5,0.6)]'
                : 'bg-white/10 group-hover:bg-[#F2B705]/75'
            }`}
          />
          <div
            className={`absolute -top-6 flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#0B0D14]/92 border text-[10px] shadow-lg transition-opacity ${
              isDraggingPiano
                ? 'opacity-100 border-[#F2B705]/70 text-[#F2B705]'
                : 'opacity-0 group-hover:opacity-100 border-white/15 text-zinc-200'
            }`}
          >
            <span className="font-mono">
              {L(`↕ 底部钢琴高度 ${Math.round(clampedPianoRatio * 100)}%`, `↕ Piano Height ${Math.round(clampedPianoRatio * 100)}%`)}
            </span>
            {Math.abs(clampedPianoRatio - DEFAULT_PIANO_RATIO) > 0.005 && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeKeyboardHeight?.(DEFAULT_PIANO_RATIO);
                }}
                className="p-0.5 rounded text-zinc-400 hover:text-white"
                title={L('恢复默认高度 (19%)', 'Reset to default height (19%)')}
              >
                <RotateCcw className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface StageTeachingToolbarProps {
  config: VisualizerConfig;
  editingHandles: boolean;
  onToggleEditingHandles: () => void;
  onToggleTeachingMode: () => void;
  onToggleWidget: (widget: WidgetKey) => void;
  onResetWidgets: () => void;
}

export const StageTeachingToolbar: React.FC<StageTeachingToolbarProps> = ({
  config,
  editingHandles,
  onToggleEditingHandles,
  onToggleTeachingMode,
  onToggleWidget,
  onResetWidgets,
}) => {
  const { L } = useI18n();
  const isTeaching = config.layoutMode === 'teaching';
  const widgets = ensureTeachingWidgets(config.teachingWidgets);
  const hasAnyVisible =
    widgets.chord.visible || widgets.staff.visible || widgets.jianpu.visible;

  return (
    <div
      className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#08090D]/88 backdrop-blur-md border border-white/[0.12] shadow-xl text-xs"
      role="toolbar"
      aria-label={L('教学舞台与画布组件控制', 'Teaching stage and canvas overlay controls')}
    >
      <button
        type="button"
        onClick={onToggleTeachingMode}
        aria-pressed={isTeaching}
        className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
          isTeaching
            ? 'bg-[#F2B705] text-[#08090D]'
            : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
        }`}
        title={
          isTeaching
            ? L('当前为纯净教学模式（零粒子、零音条）', 'Clean Teaching Mode active (zero particles & bars)')
            : L('一键切换纯净教学舞台（关闭全部粒子与音条）', 'Switch to Clean Teaching Stage (disable all particles & bars)')
        }
      >
        <Music className="w-3.5 h-3.5" />
        <span>{L('纯净教学', 'Teaching')}</span>
      </button>

      <span className="h-4 w-px bg-white/10 mx-0.5" aria-hidden="true" />

      <button
        type="button"
        onClick={() => onToggleWidget('chord')}
        aria-pressed={widgets.chord.visible}
        className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
          widgets.chord.visible
            ? 'bg-white/[0.14] text-[#F2B705]'
            : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
        }`}
        title={L('开关画布和弦展示组件（同步导出至视频）', 'Toggle Chord overlay (included in video export)')}
      >
        {widgets.chord.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
        <span>{L('和弦', 'Chord')}</span>
      </button>

      <button
        type="button"
        onClick={() => onToggleWidget('staff')}
        aria-pressed={widgets.staff.visible}
        className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
          widgets.staff.visible
            ? 'bg-white/[0.14] text-[#F2B705]'
            : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
        }`}
        title={L('开关画布五线谱组件（同步导出至视频）', 'Toggle Grand Staff overlay (included in video export)')}
      >
        {widgets.staff.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
        <span>{L('五线谱', 'Staff')}</span>
      </button>

      <button
        type="button"
        onClick={() => onToggleWidget('jianpu')}
        aria-pressed={widgets.jianpu.visible}
        className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
          widgets.jianpu.visible
            ? 'bg-white/[0.14] text-[#F2B705]'
            : 'text-zinc-400 hover:text-white hover:bg-white/[0.05]'
        }`}
        title={L('开关画布简谱（带和弦）组件（同步导出至视频）', 'Toggle Jianpu + Chords overlay (included in video export)')}
      >
        {widgets.jianpu.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
        <span>{L('简谱', 'Jianpu')}</span>
      </button>

      {hasAnyVisible && (
        <>
          <span className="h-4 w-px bg-white/10 mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={onToggleEditingHandles}
            aria-pressed={editingHandles}
            className={`px-2 py-1 rounded-md font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              editingHandles
                ? 'text-zinc-200 hover:bg-white/[0.06]'
                : 'text-zinc-500 hover:text-zinc-200'
            }`}
            title={
              editingHandles
                ? L('点击锁定组件边框以便纯净预览 (快捷键 H)', 'Lock widget frames for clean preview (H)')
                : L('解锁拖动与缩放组件边框 (快捷键 H)', 'Unlock widget move & resize handles (H)')
            }
          >
            {editingHandles ? (
              <>
                <Move className="w-3 h-3 text-[#F2B705]" />
                <Unlock className="w-3 h-3 text-emerald-400" />
              </>
            ) : (
              <Lock className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={onResetWidgets}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
            title={L('恢复教学组件默认位置与尺寸', 'Reset teaching widgets to default layout')}
            aria-label={L('重置教学组件排版', 'Reset teaching widget layout')}
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </>
      )}
    </div>
  );
};
