import { ParsedMidi, VisualizerConfig } from '../types/visualizer';
import { tl } from './i18n';
import { KEY_SIGNATURE_OPTIONS, getVisualSemitoneShift } from './presets';
import {
  AnalyzedMeasure,
  TaiwanBarToken,
  analyzeMidiMeasureScore,
  formatAccidentalGlyph,
  midiToKeySigStaffNote,
} from './scoreNotation';

export type SheetExportTheme = 'paper' | 'dark';

interface SheetPalette {
  bg: string;
  title: string;
  muted: string;
  border: string;
  staffLine: string;
  chord: string;
  rhNote: string;
  lhNote: string;
  rest: string;
  barNum: string;
  rowStripe: string;
}

const PAPER_PALETTE: SheetPalette = {
  bg: '#FFFFFF',
  title: '#111827',
  muted: '#4B5563',
  border: '#D1D5DB',
  staffLine: '#9CA3AF',
  chord: '#B45309',
  rhNote: '#111827',
  lhNote: '#1D4ED8',
  rest: '#9CA3AF',
  barNum: '#6B7280',
  rowStripe: '#F9FAFB',
};

const DARK_PALETTE: SheetPalette = {
  bg: '#0A0C12',
  title: '#FFFFFF',
  muted: '#9CA3AF',
  border: 'rgba(255,255,255,0.12)',
  staffLine: 'rgba(255,255,255,0.22)',
  chord: '#F2B705',
  rhNote: '#F4F4F5',
  lhNote: '#7DD3FC',
  rest: '#52525B',
  barNum: '#71717A',
  rowStripe: 'rgba(255,255,255,0.025)',
};

function drawJianpuTokenOnSheet(
  ctx: CanvasRenderingContext2D,
  tok: TaiwanBarToken,
  cx: number,
  y: number,
  color: string,
  restColor: string
): void {
  const digitColor = tok.isRest ? restColor : color;
  ctx.save();
  ctx.fillStyle = digitColor;
  ctx.strokeStyle = digitColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Digit
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(tok.digit, cx, y);

  // Accidental to the left
  if (!tok.isRest && tok.accidental) {
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(formatAccidentalGlyph(tok.accidental), cx - 9, y - 6);
    ctx.textAlign = 'center';
  }

  // Dotted note
  if (tok.dotted) {
    ctx.beginPath();
    ctx.arc(cx + 12, y + 3, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Octave dots (upper or lower)
  if (!tok.isRest && tok.octaveDots !== 0) {
    const absDots = Math.min(2, Math.abs(tok.octaveDots));
    const isUp = tok.octaveDots > 0;
    const baseOffset = isUp ? -16 : 15 + tok.underlineCount * 4.5;
    for (let d = 0; d < absDots; d++) {
      const dy = isUp ? baseOffset - d * 5.5 : baseOffset + d * 5.5;
      ctx.beginPath();
      ctx.arc(cx, y + dy, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Rhythm underlines (8th / 16th)
  if (tok.underlineCount > 0) {
    ctx.lineWidth = 1.6;
    for (let u = 0; u < tok.underlineCount; u++) {
      const uy = y + 13 + u * 4;
      ctx.beginPath();
      ctx.moveTo(cx - 8, uy);
      ctx.lineTo(cx + 8, uy);
      ctx.stroke();
    }
  }

  // Dash extensions (half / whole)
  if (tok.dashCount > 0) {
    ctx.font = '600 18px "JetBrains Mono", monospace';
    for (let d = 1; d <= Math.min(3, tok.dashCount); d++) {
      ctx.fillText('–', cx + d * 18, y);
    }
  }

  ctx.restore();
}

function drawMeasureCell(
  ctx: CanvasRenderingContext2D,
  measure: AnalyzedMeasure,
  x: number,
  y: number,
  w: number,
  h: number,
  beatsPerBar: number,
  tonicPc: number,
  pal: SheetPalette
): void {
  // Subtle box divider
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x, y, w, h);

  // Bar number + Chord symbol header
  ctx.fillStyle = pal.barNum;
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`${measure.barNumber}`, x + 10, y + 8);

  const primaryChord = measure.chords.find((c) => c.symbol && c.symbol !== 'N.C.');
  if (primaryChord) {
    ctx.fillStyle = pal.chord;
    ctx.font = '700 18px "Outfit", "Plus Jakarta Sans", sans-serif';
    ctx.fillText(primaryChord.symbol, x + 40, y + 5);
  }

  // Mini Grand Staff (Treble + Bass 5 lines)
  const staffLeft = x + 12;
  const staffRight = x + w - 12;
  const lineGap = 7;
  const trebleTop = y + 36;
  const bassTop = trebleTop + lineGap * 4 + 22;

  ctx.strokeStyle = pal.staffLine;
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const ty = trebleTop + i * lineGap;
    ctx.beginPath();
    ctx.moveTo(staffLeft, ty);
    ctx.lineTo(staffRight, ty);
    ctx.stroke();

    const by = bassTop + i * lineGap;
    ctx.beginPath();
    ctx.moveTo(staffLeft, by);
    ctx.lineTo(staffRight, by);
    ctx.stroke();
  }

  // Plot measure notes onto staff
  const barDur = Math.max(0.1, measure.endTime - measure.startTime);
  const plotW = Math.max(40, staffRight - staffLeft - 24);
  // Deduplicate dense overlaps per 16th-note slot for clean printability
  const seenSlots = new Set<string>();
  for (const note of measure.notes) {
    const normX = Math.max(0, Math.min(0.96, (note.time - measure.startTime) / barDur));
    const slotKey = `${Math.round(normX * 16)}_${note.midi}`;
    if (seenSlots.has(slotKey)) continue;
    seenSlots.add(slotKey);

    const info = midiToKeySigStaffNote(note.midi, tonicPc);
    const isTreble = note.midi >= 60;
    const nx = staffLeft + 12 + normX * plotW;

    // Treble bottom line E4 = step 2; Bass top line A3 = step -2
    const ny = isTreble
      ? trebleTop + 4 * lineGap - (info.diatonicStep - 2) * (lineGap / 2)
      : bassTop - (info.diatonicStep - -2) * (lineGap / 2);

    const clampedY = Math.max(trebleTop - 16, Math.min(bassTop + 4 * lineGap + 16, ny));

    // Ledger line for C4 (middle C)
    if (info.diatonicStep === 0) {
      ctx.strokeStyle = pal.staffLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(nx - 7, clampedY);
      ctx.lineTo(nx + 7, clampedY);
      ctx.stroke();
    }

    // Notehead
    ctx.fillStyle = note.hand === 'left' ? pal.lhNote : pal.rhNote;
    ctx.beginPath();
    ctx.ellipse(nx, clampedY, 4.4, 3.2, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Stem
    ctx.strokeStyle = note.hand === 'left' ? pal.lhNote : pal.rhNote;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    if (isTreble) {
      ctx.moveTo(nx + 4, clampedY);
      ctx.lineTo(nx + 4, clampedY - 18);
    } else {
      ctx.moveTo(nx - 4, clampedY);
      ctx.lineTo(nx - 4, clampedY + 18);
    }
    ctx.stroke();

    if (info.inlineAccidental) {
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const glyph =
        info.inlineAccidental === '#'
          ? '♯'
          : info.inlineAccidental === 'b'
          ? '♭'
          : '♮';
      ctx.fillText(glyph, nx - 5.5, clampedY);
    }
  }

  // Two-Line Jianpu section (RH melody row + LH bass row)
  const jpStartX = x + 22;
  const jpW = Math.max(40, w - 44);
  const rhY = bassTop + 4 * lineGap + 38;
  const lhY = rhY + 42;

  const drawRowTokens = (tokens: TaiwanBarToken[], rowY: number, color: string) => {
    const count = Math.max(1, tokens.length);
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const frac =
        beatsPerBar > 0
          ? Math.max(0.04, Math.min(0.92, (tok.beatStart + 0.2) / beatsPerBar))
          : (i + 0.5) / count;
      const tx = jpStartX + frac * jpW;
      drawJianpuTokenOnSheet(ctx, tok, tx, rowY, color, pal.rest);
    }
  };

  drawRowTokens(measure.tokens, rhY, pal.rhNote);
  drawRowTokens(measure.bassTokens, lhY, pal.lhNote);
}

export function renderFullScoreCanvas(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  theme: SheetExportTheme = 'paper'
): HTMLCanvasElement {
  const pal = theme === 'dark' ? DARK_PALETTE : PAPER_PALETTE;
  const tonicPc = config.fingeringDisplayKey ?? 0;
  const visualShift = getVisualSemitoneShift(config);
  const keyOpt = KEY_SIGNATURE_OPTIONS[tonicPc] ?? KEY_SIGNATURE_OPTIONS[0];

  const score = analyzeMidiMeasureScore(parsedMidi, tonicPc, {
    chordGranularity: 'bar',
    taiwanVoice: 'grand',
    semitoneShift: visualShift,
  });

  const barsPerRow = 4;
  const maxBars = Math.min(score.measures.length, 160); // safety cap for canvas height limits
  const measures = score.measures.slice(0, maxBars);
  const rows = Math.max(1, Math.ceil(measures.length / barsPerRow));

  const canvasW = 2000;
  const padX = 72;
  const headerH = 152;
  const footerH = 64;
  const rowH = 228;
  const rowGap = 24;
  const canvasH = headerH + rows * rowH + Math.max(0, rows - 1) * rowGap + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(tl('无法创建乐谱导出画布', 'Failed to create score export canvas'));
  }

  // Background
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Header
  ctx.fillStyle = pal.title;
  ctx.font = '700 40px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(title.trim() || parsedMidi.name || 'Untitled Score', canvasW / 2, 40);

  const metaLine = `1 = ${keyOpt.shortLabel}   ·   ${score.beatsPerBar}/${score.beatUnit}   ·   ♩ = ${score.bpm} BPM   ·   ${measures.length} ${tl('小节', 'Bars')}`;
  ctx.fillStyle = pal.muted;
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(metaLine, canvasW / 2, 98);

  // Divider line
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, headerH - 18);
  ctx.lineTo(canvasW - padX, headerH - 18);
  ctx.stroke();

  // Measure Systems
  const usableW = canvasW - padX * 2;
  const cellW = usableW / barsPerRow;

  for (let r = 0; r < rows; r++) {
    const rowY = headerH + r * (rowH + rowGap);
    if (r % 2 === 1) {
      ctx.fillStyle = pal.rowStripe;
      ctx.fillRect(padX, rowY, usableW, rowH);
    }
    for (let c = 0; c < barsPerRow; c++) {
      const idx = r * barsPerRow + c;
      if (idx >= measures.length) break;
      const cellX = padX + c * cellW;
      drawMeasureCell(
        ctx,
        measures[idx],
        cellX,
        rowY,
        cellW,
        rowH,
        score.beatsPerBar,
        tonicPc,
        pal
      );
    }
  }

  // Footer
  ctx.fillStyle = pal.muted;
  ctx.font = '500 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    `Chordvis MIDI Studio · ${tl('五线谱 + 简谱 + 和弦对照谱', 'Grand Staff + Jianpu + Chords Sheet')}`,
    canvasW / 2,
    canvasH - 22
  );

  return canvas;
}

export function downloadScorePng(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  theme: SheetExportTheme = 'paper'
): void {
  const canvas = renderFullScoreCanvas(parsedMidi, config, title, theme);
  const safeName = (title.trim() || parsedMidi.name || 'chordvis-score').replace(
    /[\\/:*?"<>|]/g,
    '_'
  );
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}_sheet.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Print-ready PDF export via hidden sandbox-safe iframe (no window.open popup required).
 */
export function printScorePdf(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  theme: SheetExportTheme = 'paper'
): void {
  const canvas = renderFullScoreCanvas(parsedMidi, config, title, theme);
  const dataUrl = canvas.toDataURL('image/png');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${(title || parsedMidi.name || 'Score').replace(/</g, '&lt;')}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  html, body { margin: 0; padding: 0; background: ${theme === 'dark' ? '#0A0C12' : '#FFFFFF'}; }
  img { width: 100%; height: auto; display: block; }
</style>
</head>
<body>
  <img id="sheet-img" src="${dataUrl}" />
</body>
</html>`);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };

  const imgEl = doc.getElementById('sheet-img') as HTMLImageElement | null;
  if (imgEl && !imgEl.complete) {
    imgEl.onload = triggerPrint;
    imgEl.onerror = triggerPrint;
  } else {
    window.setTimeout(triggerPrint, 120);
  }
}
