import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  context?: 'studio' | 'live' | 'practice';
  onClose: () => void;
}

export const ShortcutsHelpModal: React.FC<ShortcutsHelpModalProps> = ({
  isOpen,
  context = 'studio',
  onClose,
}) => {
  const { L } = useI18n();

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const title =
    context === 'live'
      ? L('实时弹奏快捷键指南', 'Live Play Keyboard Shortcuts')
      : context === 'practice'
      ? L('练习与学习快捷键指南', 'Practice Keyboard Shortcuts')
      : L('工作室快捷键指南', 'Studio Keyboard Shortcuts');

  const items =
    context === 'live'
      ? [
          { keys: ['Z–M / Q–U'], desc: L('电脑键盘弹奏钢琴（开启 QWERTY 时）', 'Play piano keys via QWERTY (when enabled)') },
          { keys: ['Space'], desc: L('按住踩下延音踏板（CC64）', 'Hold for sustain pedal (CC64)') },
          { keys: ['Shift', 'F'], desc: L('展开 / 向右折叠右侧面板', 'Toggle right control panel') },
          { keys: ['Alt + Drag'], desc: L('拖动乐谱组件时临时关闭磁吸', 'Hold Alt while dragging widgets to disable snap') },
          { keys: ['Multi-Touch'], desc: L('触屏 / iPad 支持多指同时按和弦', 'Multi-finger chord playing on touchscreens') },
          { keys: ['?'], desc: L('打开 / 关闭快捷键列表', 'Toggle keyboard shortcuts help') },
        ]
      : context === 'practice'
      ? [
          { keys: ['Space'], desc: L('开始 / 暂停跟弹（特训模式重听题目）', 'Play / Pause song (Replay audio in Drills)') },
          { keys: ['Z–M / Q–U'], desc: L('电脑键盘跟弹琴键（开启 QWERTY 时）', 'Play piano keys via QWERTY (when enabled)') },
          { keys: ['Shift', 'F'], desc: L('展开 / 向右折叠右侧面板', 'Toggle right control panel') },
          { keys: ['Multi-Touch'], desc: L('触屏 / iPad 支持多指同时跟弹和弦', 'Multi-finger chord playing on touchscreens') },
          { keys: ['?'], desc: L('打开 / 关闭快捷键列表', 'Toggle keyboard shortcuts help') },
        ]
      : [
          { keys: ['Space'], desc: L('播放 / 暂停', 'Play / Pause') },
          { keys: ['←', '→'], desc: L('快退 / 快进 5 秒', 'Seek backward / forward 5s') },
          { keys: ['Shift', '← / →'], desc: L('精细微调 ±1 秒', 'Fine seek ±1s') },
          { keys: ['0', 'Home'], desc: L('回到曲目开头', 'Jump to beginning') },
          { keys: ['M'], desc: L('静音 / 取消静音', 'Toggle mute') },
          { keys: ['B'], desc: L('在当前播放位置添加段落书签', 'Add section bookmark at playhead') },
          { keys: ['[', ']'], desc: L('设定 A / B 片段起点与终点', 'Set A / B clip start & end') },
          { keys: ['F'], desc: L('展开 / 向右折叠操作面板', 'Toggle right inspector panel') },
          { keys: ['H'], desc: L('隐藏 / 显示教学组件拖拽边框', 'Toggle teaching widget handles') },
          { keys: ['Alt + Drag'], desc: L('拖动教学组件时临时关闭磁吸对齐', 'Hold Alt while dragging to disable snap') },
          { keys: ['Ctrl / ⌘', 'Z'], desc: L('撤销上一步参数修改', 'Undo parameter change') },
          { keys: ['Ctrl / ⌘', 'Shift', 'Z'], desc: L('重做参数修改', 'Redo parameter change') },
          { keys: ['?'], desc: L('打开 / 关闭快捷键列表', 'Toggle keyboard shortcuts help') },
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#11131B] border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#F2B705]" />
            <h2 id="shortcuts-modal-title" className="text-sm font-semibold text-white">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06]"
            aria-label={L('关闭', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-2 max-h-[70vh] overflow-y-auto studio-scroll">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-3 py-1.5 border-b border-white/[0.05] last:border-b-0"
            >
              <span className="text-xs text-zinc-300">{item.desc}</span>
              <div className="flex items-center gap-1 shrink-0">
                {item.keys.map((k, kIdx) => (
                  <kbd
                    key={kIdx}
                    className="px-2 py-0.5 rounded bg-[#08090D] border border-white/15 text-[11px] font-mono text-[#F2B705]"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
