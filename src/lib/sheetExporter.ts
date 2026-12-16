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
export type SheetExportLayout = 'dual' | 'staff' | 'jianpu';

export interface SheetExportOptions {
  theme?: SheetExportTheme;
  layout?: SheetExportLayout;
}

export interface SheetRenderSummary {
  totalBars: number;
  renderedBars: number;
  truncated: boolean;
  pageCount: number;
}

interface SheetPalette {
  bg: string;
  title: string;
  muted: string;
  border: string;
  staffLine: string;
  clef: string;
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
  clef: '#1F2937',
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
  staffLine: 'rgba(255,255,255,0.24)',
  clef: '#E4E4E7',
  chord: '#F2B705',
  rhNote: '#F4F4F5',
  lhNote: '#7DD3FC',
  rest: '#52525B',
  barNum: '#71717A',
  rowStripe: 'rgba(255,255,255,0.025)',
};

// Standard major key signature sharp/flat count by tonic pitch class (0=C .. 11=B)
const KEY_SIG_ACCIDENTALS: Record<number, { type: 'sharp' | 'flat'; count: number }> = {
  0: { type: 'sharp', count: 0 },
  1: { type: 'flat', count: 5 },  // Db
  2: { type: 'sharp', count: 2 }, // D
  3: { type: 'flat', count: 3 },  // Eb
  4: { type: 'sharp', count: 4 }, // E
  5: { type: 'flat', count: 1 },  // F
  6: { type: 'sharp', count: 6 }, // F#
  7: { type: 'sharp', count: 1 }, // G
  8: { type: 'flat', count: 4 },  // Ab
  9: { type: 'sharp', count: 3 }, // A
  10: { type: 'flat', count: 2 }, // Bb
  11: { type: 'sharp', count: 5 },// B
};

// Diatonic staff step offsets (treble bottom line E4 = 2; bass top line A3 = -2)
const TREBLE_SHARP_STEPS = [10, 7, 11, 8, 5, 9, 6]; // F5 C5 G5 D5 A4 E5 B4
const TREBLE_FLAT_STEPS = [6, 9, 5, 8, 4, 7, 3];    // B4 E5 A4 D5 G4 C5 F4
const BASS_SHARP_STEPS = [-4, -7, -3, -6, -9, -5, -8]; // F3 C3 G3 D3 A2 E3 B2
const BASS_FLAT_STEPS = [-8, -5, -9, -6, -10, -7, -11]; // B2 E3 A2 D3 G2 C3 F2

function drawSystemClefHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  headerW: number,
  rowH: number,
  tonicPc: number,
  pal: SheetPalette
): void {
  const lineGap = 7;
  const trebleTop = y + 36;
  const bassTop = trebleTop + lineGap * 4 + 22;

  ctx.save();
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x, y, headerW, rowH);

  // Continuous staff lines across the clef gutter
  ctx.strokeStyle = pal.staffLine;
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const ty = trebleTop + i * lineGap;
    ctx.beginPath();
    ctx.moveTo(x + 8, ty);
    ctx.lineTo(x + headerW, ty);
    ctx.stroke();

    const by = bassTop + i * lineGap;
    ctx.beginPath();
    ctx.moveTo(x + 8, by);
    ctx.lineTo(x + headerW, by);
    ctx.stroke();
  }

  // Left grand-staff bracket bar
  ctx.strokeStyle = pal.clef;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(x + 8, trebleTop);
  ctx.lineTo(x + 8, bassTop + 4 * lineGap);
  ctx.stroke();

  // Treble Clef (𝄞) & Bass Clef (𝄢) glyphs
  ctx.fillStyle = pal.clef;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '400 34px "Bravura", "Noto Music", "Apple Symbols", "Segoe UI Symbol", serif';
  ctx.fillText('𝄞', x + 23, trebleTop + lineGap * 2.15);
  ctx.font = '400 25px "Bravura", "Noto Music", "Apple Symbols", "Segoe UI Symbol", serif';
  ctx.fillText('𝄢', x + 23, bassTop + lineGap * 1.45);

  // Key signature sharps / flats
  const sig = KEY_SIG_ACCIDENTALS[tonicPc] ?? { type: 'sharp', count: 0 };
  if (sig.count > 0) {
    const glyph = sig.type === 'sharp' ? '♯' : '♭';
    const tSteps = sig.type === 'sharp' ? TREBLE_SHARP_STEPS : TREBLE_FLAT_STEPS;
    const bSteps = sig.type === 'sharp' ? BASS_SHARP_STEPS : BASS_FLAT_STEPS;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const startX = x + 41;
    const stepX = Math.min(8.5, Math.max(6.2, (headerW - 46) / Math.max(1, sig.count)));
    for (let i = 0; i < sig.count; i++) {
      const gx = startX + i * stepX;
      const ty = trebleTop + 4 * lineGap - (tSteps[i] - 2) * (lineGap / 2);
      const by = bassTop - (bSteps[i] - -2) * (lineGap / 2);
      ctx.fillText(glyph, gx, ty);
      ctx.fillText(glyph, gx, by);
    }
  }

  ctx.restore();
}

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
  pal: SheetPalette,
  layout: SheetExportLayout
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

  // Render up to 3 distinct chords per measure at beat-proportional positions
  const barDurForChords = Math.max(0.1, measure.endTime - measure.startTime);
  const distinctChords: { symbol: string; normX: number }[] = [];
  for (const c of measure.chords) {
    if (!c.symbol || c.symbol === 'N.C.') continue;
    const prev = distinctChords[distinctChords.length - 1];
    if (prev && prev.symbol === c.symbol) continue;
    const normX = Math.max(0, Math.min(0.85, (c.time - measure.startTime) / barDurForChords));
    distinctChords.push({ symbol: c.symbol, normX });
    if (distinctChords.length >= 3) break;
  }
  if (distinctChords.length > 0) {
    ctx.fillStyle = pal.chord;
    ctx.font =
      distinctChords.length > 1
        ? '700 16px "Outfit", "Plus Jakarta Sans", sans-serif'
        : '700 18px "Outfit", "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    let minNextX = x + 38;
    const maxRightX = x + w - 8;
    for (let i = 0; i < distinctChords.length; i++) {
      const ch = distinctChords[i];
      const desiredX = i === 0 ? x + 38 : x + 18 + ch.normX * Math.max(40, w - 36);
      const drawX = Math.max(minNextX, desiredX);
      const textW = ctx.measureText(ch.symbol).width;
      if (drawX + textW > maxRightX && i > 0) break;
      ctx.fillText(ch.symbol, drawX, y + 6);
      minNextX = drawX + textW + 10;
    }
  }

  const lineGap = 7;
  const trebleTop = y + 36;
  const bassTop = trebleTop + lineGap * 4 + 22;

  if (layout === 'dual' || layout === 'staff') {
    // Mini Grand Staff (Treble + Bass 5 lines)
    const staffLeft = x;
    const staffRight = x + w;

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
    const plotW = Math.max(40, w - 36);
    const seenSlots = new Set<string>();
    const minStaffY = trebleTop - 22;
    const maxStaffY = bassTop + 4 * lineGap + 22;
    for (const note of measure.notes) {
      const normX = Math.max(0, Math.min(0.96, (note.time - measure.startTime) / barDur));
      const slotKey = `${Math.round(normX * 16)}_${note.midi}`;
      if (seenSlots.has(slotKey)) continue;
      seenSlots.add(slotKey);

      const info = midiToKeySigStaffNote(note.midi, tonicPc);
      // Hand-aware clef assignment within comfortable ledger range (RH down to G3=55, LH up to E4=64)
      const isTreble =
        note.hand === 'right'
          ? note.midi >= 55
          : note.hand === 'left'
          ? note.midi > 64
          : note.midi >= 60;
      const nx = x + 18 + normX * plotW;

      const stepToY = (step: number): number =>
        isTreble
          ? trebleTop + 4 * lineGap - (step - 2) * (lineGap / 2)
          : bassTop - (step - -2) * (lineGap / 2);

      const ny = stepToY(info.diatonicStep);
      const clampedY = Math.max(minStaffY, Math.min(maxStaffY, ny));

      // Draw all required upper and lower ledger lines (even diatonic steps outside the 5 staff lines)
      ctx.strokeStyle = pal.staffLine;
      ctx.lineWidth = 1;
      if (isTreble) {
        if (info.diatonicStep >= 12) {
          const maxStep = Math.min(20, info.diatonicStep);
          for (let s = 12; s <= maxStep; s += 2) {
            const ly = stepToY(s);
            if (ly >= minStaffY && ly <= maxStaffY) {
              ctx.beginPath();
              ctx.moveTo(nx - 7, ly);
              ctx.lineTo(nx + 7, ly);
              ctx.stroke();
            }
          }
        } else if (info.diatonicStep <= 0) {
          const minStep = Math.max(-6, info.diatonicStep);
          for (let s = 0; s >= minStep; s -= 2) {
            const ly = stepToY(s);
            if (ly >= minStaffY && ly <= maxStaffY) {
              ctx.beginPath();
              ctx.moveTo(nx - 7, ly);
              ctx.lineTo(nx + 7, ly);
              ctx.stroke();
            }
          }
        }
      } else {
        if (info.diatonicStep >= 0) {
          const maxStep = Math.min(6, info.diatonicStep);
          for (let s = 0; s <= maxStep; s += 2) {
            const ly = stepToY(s);
            if (ly >= minStaffY && ly <= maxStaffY) {
              ctx.beginPath();
              ctx.moveTo(nx - 7, ly);
              ctx.lineTo(nx + 7, ly);
              ctx.stroke();
            }
          }
        } else if (info.diatonicStep <= -12) {
          const minStep = Math.max(-20, info.diatonicStep);
          for (let s = -12; s >= minStep; s -= 2) {
            const ly = stepToY(s);
            if (ly >= minStaffY && ly <= maxStaffY) {
              ctx.beginPath();
              ctx.moveTo(nx - 7, ly);
              ctx.lineTo(nx + 7, ly);
              ctx.stroke();
            }
          }
        }
      }

      ctx.fillStyle = note.hand === 'left' ? pal.lhNote : pal.rhNote;
      ctx.beginPath();
      ctx.ellipse(nx, clampedY, 4.4, 3.2, -0.35, 0, Math.PI * 2);
      ctx.fill();

      const stemUp = isTreble ? info.diatonicStep < 6 : info.diatonicStep <= -6;
      ctx.strokeStyle = note.hand === 'left' ? pal.lhNote : pal.rhNote;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      if (stemUp) {
        ctx.moveTo(nx + 4, clampedY);
        ctx.lineTo(nx + 4, clampedY - 17);
      } else {
        ctx.moveTo(nx - 4, clampedY);
        ctx.lineTo(nx - 4, clampedY + 17);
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
  }

  if (layout === 'dual' || layout === 'jianpu') {
    const jpStartX = x + 22;
    const jpW = Math.max(40, w - 44);
    const rhY = layout === 'jianpu' ? y + 58 : bassTop + 4 * lineGap + 38;
    const lhY = rhY + 46;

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
}

function getLayoutMetrics(layout: SheetExportLayout) {
  if (layout === 'staff') {
    return { rowH: 146, rowGap: 20, firstPageRows: 6, nextPageRows: 7, showClefGutter: true };
  }
  if (layout === 'jianpu') {
    return { rowH: 136, rowGap: 18, firstPageRows: 7, nextPageRows: 8, showClefGutter: false };
  }
  return { rowH: 228, rowGap: 22, firstPageRows: 4, nextPageRows: 5, showClefGutter: true };
}

function renderScorePageCanvas(params: {
  measuresSlice: AnalyzedMeasure[];
  totalBarsInSong: number;
  renderedBarsTotal: number;
  beatsPerBar: number;
  beatUnit: number;
  bpm: number;
  tonicPc: number;
  keyShortLabel: string;
  title: string;
  pal: SheetPalette;
  layout: SheetExportLayout;
  pageIndex: number;
  pageCount: number;
  showFullHeader: boolean;
  fixedA4Height?: number;
}): HTMLCanvasElement {
  const {
    measuresSlice,
    renderedBarsTotal,
    beatsPerBar,
    beatUnit,
    bpm,
    tonicPc,
    keyShortLabel,
    title,
    pal,
    layout,
    pageIndex,
    pageCount,
    showFullHeader,
    fixedA4Height,
  } = params;

  const barsPerRow = 4;
  const rows = Math.max(1, Math.ceil(measuresSlice.length / barsPerRow));
  const { rowH, rowGap, showClefGutter } = getLayoutMetrics(layout);

  const canvasW = 2000;
  const padX = 72;
  const headerH = showFullHeader ? 152 : 76;
  const footerH = 64;
  const contentH = headerH + rows * rowH + Math.max(0, rows - 1) * rowGap + footerH;
  const canvasH = fixedA4Height ? Math.max(fixedA4Height, contentH) : contentH;

  // Guard against Safari / iOS WebKit ~16.7M max canvas pixel area limit on very tall full-score PNGs
  const MAX_SAFE_CANVAS_PIXELS = 14_000_000;
  const rawPixels = canvasW * canvasH;
  const safeScale =
    rawPixels > MAX_SAFE_CANVAS_PIXELS ? Math.sqrt(MAX_SAFE_CANVAS_PIXELS / rawPixels) : 1;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(800, Math.floor(canvasW * safeScale));
  canvas.height = Math.max(600, Math.floor(canvasH * safeScale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(tl('无法创建乐谱导出画布', 'Failed to create score export canvas'));
  }
  if (safeScale < 1) {
    ctx.scale(canvas.width / canvasW, canvas.height / canvasH);
  }

  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, canvasW, canvasH);

  if (showFullHeader) {
    ctx.fillStyle = pal.title;
    ctx.font = '700 40px "Outfit", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, canvasW / 2, 40);

    const metaLine = `1 = ${keyShortLabel}   ·   ${beatsPerBar}/${beatUnit}   ·   ♩ = ${bpm} BPM   ·   ${renderedBarsTotal} ${tl('小节', 'Bars')}`;
    ctx.fillStyle = pal.muted;
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(metaLine, canvasW / 2, 98);

    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, headerH - 18);
    ctx.lineTo(canvasW - padX, headerH - 18);
    ctx.stroke();
  } else {
    ctx.fillStyle = pal.muted;
    ctx.font = '600 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${title}  ·  1 = ${keyShortLabel}  (${beatsPerBar}/${beatUnit})`, padX, 28);
    ctx.textAlign = 'right';
    ctx.fillText(`${pageIndex + 1} / ${pageCount}`, canvasW - padX, 28);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, headerH - 16);
    ctx.lineTo(canvasW - padX, headerH - 16);
    ctx.stroke();
  }

  const usableW = canvasW - padX * 2;
  const clefGutterW = showClefGutter ? 96 : 0;
  const cellW = (usableW - clefGutterW) / barsPerRow;

  for (let r = 0; r < rows; r++) {
    const rowY = headerH + r * (rowH + rowGap);
    if (r % 2 === 1) {
      ctx.fillStyle = pal.rowStripe;
      ctx.fillRect(padX, rowY, usableW, rowH);
    }
    if (showClefGutter) {
      drawSystemClefHeader(ctx, padX, rowY, clefGutterW, rowH, tonicPc, pal);
    }
    for (let c = 0; c < barsPerRow; c++) {
      const idx = r * barsPerRow + c;
      if (idx >= measuresSlice.length) break;
      const cellX = padX + clefGutterW + c * cellW;
      drawMeasureCell(
        ctx,
        measuresSlice[idx],
        cellX,
        rowY,
        cellW,
        rowH,
        beatsPerBar,
        tonicPc,
        pal,
        layout
      );
    }
  }

  const layoutTitle =
    layout === 'staff'
      ? tl('五线谱 + 和弦谱', 'Grand Staff + Chords')
      : layout === 'jianpu'
      ? tl('双行简谱 + 和弦谱', 'Two-Line Jianpu + Chords')
      : tl('五线谱 + 简谱 + 和弦对照谱', 'Grand Staff + Jianpu + Chords');

  ctx.fillStyle = pal.muted;
  ctx.font = '500 14px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    `Chordvis MIDI Studio · ${layoutTitle}${pageCount > 1 ? ` · ${tl(`第 ${pageIndex + 1} / ${pageCount} 页`, `Page ${pageIndex + 1} / ${pageCount}`)}` : ''}`,
    canvasW / 2,
    canvasH - 22
  );

  return canvas;
}

export function renderPaginatedScoreCanvases(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  options: SheetExportOptions = {}
): { pages: HTMLCanvasElement[]; summary: SheetRenderSummary } {
  const theme = options.theme ?? 'paper';
  const layout = options.layout ?? 'dual';
  const pal = theme === 'dark' ? DARK_PALETTE : PAPER_PALETTE;
  const tonicPc = config.fingeringDisplayKey ?? 0;
  const visualShift = getVisualSemitoneShift(config);
  const keyOpt = KEY_SIGNATURE_OPTIONS[tonicPc] ?? KEY_SIGNATURE_OPTIONS[0];
  const resolvedTitle = title.trim() || parsedMidi.name || 'Untitled Score';

  const score = analyzeMidiMeasureScore(parsedMidi, tonicPc, {
    chordGranularity: 'half-bar',
    taiwanVoice: 'grand',
    semitoneShift: visualShift,
  });

  const MAX_BARS = 240;
  const totalBars = score.measures.length;
  const measures = score.measures.slice(0, MAX_BARS);
  const barsPerRow = 4;
  const { firstPageRows, nextPageRows } = getLayoutMetrics(layout);

  const slices: AnalyzedMeasure[][] = [];
  let cursor = 0;
  while (cursor < measures.length || slices.length === 0) {
    const rowsForThisPage = slices.length === 0 ? firstPageRows : nextPageRows;
    const count = rowsForThisPage * barsPerRow;
    slices.push(measures.slice(cursor, cursor + count));
    cursor += count;
    if (cursor >= measures.length) break;
  }

  // A4 portrait aspect ratio at 2000px width ≈ 2828px height
  const a4Height = 2828;
  const pages = slices.map((slice, idx) =>
    renderScorePageCanvas({
      measuresSlice: slice,
      totalBarsInSong: totalBars,
      renderedBarsTotal: measures.length,
      beatsPerBar: score.beatsPerBar,
      beatUnit: score.beatUnit,
      bpm: score.bpm,
      tonicPc,
      keyShortLabel: keyOpt.shortLabel,
      title: resolvedTitle,
      pal,
      layout,
      pageIndex: idx,
      pageCount: slices.length,
      showFullHeader: idx === 0,
      fixedA4Height: slices.length > 1 ? a4Height : undefined,
    })
  );

  return {
    pages,
    summary: {
      totalBars,
      renderedBars: measures.length,
      truncated: totalBars > MAX_BARS,
      pageCount: pages.length,
    },
  };
}

export function renderFullScoreCanvas(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  themeOrOptions: SheetExportTheme | SheetExportOptions = 'paper'
): HTMLCanvasElement {
  const opts: SheetExportOptions =
    typeof themeOrOptions === 'string' ? { theme: themeOrOptions } : themeOrOptions;
  const theme = opts.theme ?? 'paper';
  const layout = opts.layout ?? 'dual';
  const pal = theme === 'dark' ? DARK_PALETTE : PAPER_PALETTE;
  const tonicPc = config.fingeringDisplayKey ?? 0;
  const visualShift = getVisualSemitoneShift(config);
  const keyOpt = KEY_SIGNATURE_OPTIONS[tonicPc] ?? KEY_SIGNATURE_OPTIONS[0];
  const resolvedTitle = title.trim() || parsedMidi.name || 'Untitled Score';

  const score = analyzeMidiMeasureScore(parsedMidi, tonicPc, {
    chordGranularity: 'half-bar',
    taiwanVoice: 'grand',
    semitoneShift: visualShift,
  });

  const MAX_BARS = 160;
  const measures = score.measures.slice(0, MAX_BARS);

  return renderScorePageCanvas({
    measuresSlice: measures,
    totalBarsInSong: score.measures.length,
    renderedBarsTotal: measures.length,
    beatsPerBar: score.beatsPerBar,
    beatUnit: score.beatUnit,
    bpm: score.bpm,
    tonicPc,
    keyShortLabel: keyOpt.shortLabel,
    title: resolvedTitle,
    pal,
    layout,
    pageIndex: 0,
    pageCount: 1,
    showFullHeader: true,
  });
}

export function downloadScorePng(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  themeOrOptions: SheetExportTheme | SheetExportOptions = 'paper'
): void {
  const canvas = renderFullScoreCanvas(parsedMidi, config, title, themeOrOptions);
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
 * Paginated A4 print-ready PDF export via hidden sandbox-safe iframe.
 * Each page is rendered as its own exact system group so browsers never cut through a staff mid-row.
 */
export function printScorePdf(
  parsedMidi: ParsedMidi,
  config: VisualizerConfig,
  title: string,
  themeOrOptions: SheetExportTheme | SheetExportOptions = 'paper'
): void {
  const opts: SheetExportOptions =
    typeof themeOrOptions === 'string' ? { theme: themeOrOptions } : themeOrOptions;
  const theme = opts.theme ?? 'paper';
  const { pages } = renderPaginatedScoreCanvases(parsedMidi, config, title, opts);
  const pageUrls = pages.map((p) => p.toDataURL('image/png'));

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

  const pageHtml = pageUrls
    .map(
      (url, idx) =>
        `<div class="sheet-page${idx < pageUrls.length - 1 ? ' page-break' : ''}"><img src="${url}" /></div>`
    )
    .join('');

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${(title || parsedMidi.name || 'Score').replace(/</g, '&lt;')}</title>
<style>
  @page { size: A4 portrait; margin: 8mm; }
  html, body { margin: 0; padding: 0; background: ${theme === 'dark' ? '#0A0C12' : '#FFFFFF'}; }
  .sheet-page { width: 100%; }
  .page-break { page-break-after: always; break-after: page; }
  img { width: 100%; height: auto; display: block; }
</style>
</head>
<body>
  ${pageHtml}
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
      }, 1800);
    }
  };

  const imgs = Array.from(doc.querySelectorAll('img'));
  let remaining = imgs.filter((img) => !img.complete).length;
  if (remaining === 0) {
    window.setTimeout(triggerPrint, 120);
  } else {
    const onDone = () => {
      remaining--;
      if (remaining <= 0) triggerPrint();
    };
    imgs.forEach((img) => {
      if (!img.complete) {
        img.onload = onDone;
        img.onerror = onDone;
      }
    });
  }
}
