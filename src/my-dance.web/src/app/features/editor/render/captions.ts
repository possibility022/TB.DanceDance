import { Caption, CaptionPosition, CaptionSize } from '../model/project';
import { Size } from './geometry';

/**
 * Captions are laid out on a fixed canvas whose short side is 1080, then scaled to the output. Text
 * widths do not scale exactly with the font size, so measuring at the real size would wrap the
 * preview differently from the export.
 */
const SHORT_SIDE = 1080;

const FONT_SIZES: Record<CaptionSize, number> = { small: 42, medium: 58, large: 84 };
const MIN_FONT_SIZE = 28;
/** More lines than this make the font smaller. Upright pictures are narrow, but have the height. */
const MAX_LINES = { landscape: 4, portrait: 6 };
/** Share of the width, with an equal margin on both sides. */
const MAX_BOX_WIDTH = 0.9;
/** Kept free at the top and bottom, as a share of the short side. */
const SAFE_MARGIN = 0.05;
const GAP = 14;

// Shares of the font size.
const LINE_HEIGHT = 1.25;
const PADDING_X = 0.45;
const PADDING_Y = 0.22;
/** From the middle of a line down to the baseline: half the height of a capital letter. */
const BASELINE = 0.36;
const CORNER_RADIUS = 0.28;

export interface TextMeasurer {
  font: string;
  measureText(text: string): { readonly width: number };
}

export interface CaptionBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly font: string;
  /** Text is centred at `x`, with `y` as the baseline. */
  readonly lines: readonly { readonly text: string; readonly x: number; readonly y: number }[];
}

export interface CaptionLayout {
  /** Reference canvas to output: multiply by `scale`, then add the offsets. */
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly boxes: readonly CaptionBox[];
}

/** Places captions that are on screen together. Those with the same position are stacked. */
export function layoutCaptions(
  captions: readonly Caption[],
  output: Size,
  measurer: TextMeasurer,
): CaptionLayout {
  const reference = referenceSize(output);
  const scale = Math.min(output.width / reference.width, output.height / reference.height);
  const positions: CaptionPosition[] = ['top', 'middle', 'bottom'];
  return {
    scale,
    offsetX: (output.width - reference.width * scale) / 2,
    offsetY: (output.height - reference.height * scale) / 2,
    boxes: positions.flatMap((position) =>
      stack(
        position,
        captions
          .filter((caption) => caption.position === position)
          .map((caption) => wrapCaption(caption, reference, measurer))
          .filter((text) => text.lines.length > 0),
        reference,
      ),
    ),
  };
}

/**
 * The long side is rounded to 1/9 of the short side, which is exact for all formats of the editor.
 * Without it a preview of 360 x 203 pixels would get another width than the 1920 x 1080 export.
 */
function referenceSize({ width, height }: Size): Size {
  const long =
    (Math.round((Math.max(width, height) / Math.min(width, height)) * 9) / 9) * SHORT_SIDE;
  return width >= height
    ? { width: long, height: SHORT_SIDE }
    : { width: SHORT_SIDE, height: long };
}

interface WrappedCaption {
  readonly fontSize: number;
  readonly lines: readonly string[];
  /** Of the longest line. */
  readonly width: number;
}

function stack(
  position: CaptionPosition,
  captions: readonly WrappedCaption[],
  reference: Size,
): CaptionBox[] {
  const margin = SHORT_SIDE * SAFE_MARGIN;
  const boxHeight = ({ fontSize, lines }: WrappedCaption) =>
    fontSize * (lines.length * LINE_HEIGHT + 2 * PADDING_Y);
  const total = captions.reduce((sum, caption) => sum + boxHeight(caption) + GAP, -GAP);
  const available = reference.height - 2 * margin;
  const fit = Math.min(1, available / total);

  let y = margin;
  if (position === 'middle') y = (reference.height - total * fit) / 2;
  if (position === 'bottom') y = reference.height - margin - total * fit;

  return captions.map((caption) => {
    const fontSize = caption.fontSize * fit;
    const width = caption.width * fit + 2 * PADDING_X * fontSize;
    const height = boxHeight(caption) * fit;
    const top = y;
    y += height + GAP * fit;
    return {
      x: (reference.width - width) / 2,
      y: top,
      width,
      height,
      radius: CORNER_RADIUS * fontSize,
      font: fontOf(fontSize),
      lines: caption.lines.map((text, i) => ({
        text,
        x: reference.width / 2,
        y: top + fontSize * (PADDING_Y + (i + 0.5) * LINE_HEIGHT + BASELINE),
      })),
    };
  });
}

function fontOf(size: number): string {
  return `bold ${size}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif`;
}

/** Captions never change in place, and wrapping again for each of 60 frames a second is slow. */
const wrapped = new WeakMap<Caption, { reference: Size; result: WrappedCaption }>();

function wrapCaption(caption: Caption, reference: Size, measurer: TextMeasurer): WrappedCaption {
  const known = wrapped.get(caption);
  if (known?.reference.width === reference.width && known.reference.height === reference.height) {
    return known.result;
  }

  const measure = (text: string) => measurer.measureText(text).width;
  const maxLines = MAX_LINES[reference.height > reference.width ? 'portrait' : 'landscape'];
  let fontSize = FONT_SIZES[caption.size];
  let lines: string[];
  for (;;) {
    measurer.font = fontOf(fontSize);
    const maxWidth = reference.width * MAX_BOX_WIDTH - 2 * PADDING_X * fontSize;
    lines = wrapText(caption.text, maxWidth, measure);
    if (lines.length <= maxLines || fontSize <= MIN_FONT_SIZE) break;
    fontSize = Math.max(MIN_FONT_SIZE, Math.round(fontSize * 0.92));
  }
  const result = { fontSize, lines, width: Math.max(0, ...lines.map(measure)) };
  wrapped.set(caption, { reference, result });
  return result;
}

/** Breaks at newlines, then between words, and inside a word only when it is longer than a line. */
export function wrapText(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r\n|\r|\n/)) {
    let line = '';
    // \s would also split at the no-break space, which is there to keep words together.
    for (let word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word;
      if (measure(longer) <= maxWidth) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      while (measure(word) > maxWidth) {
        const head = fittingStart(word, maxWidth, measure);
        if (head === word) break;
        lines.push(head);
        word = word.slice(head.length);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines.length === 1 && lines[0] === '' ? [] : lines;
}

// Splits into characters as people see them: an emoji or a letter with a combining accent is one.
const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The longest start of the word that fits, but at least one character. */
function fittingStart(word: string, maxWidth: number, measure: (text: string) => number): string {
  let head = '';
  for (const { segment } of characters.segment(word)) {
    if (head && measure(head + segment) > maxWidth) break;
    head += segment;
  }
  return head;
}
