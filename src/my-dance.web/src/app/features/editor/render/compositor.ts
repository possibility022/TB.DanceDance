import { Clip } from '../model/project';
import { layoutCaptions } from './captions';
import { Framing, placePicture, Size } from './geometry';

export interface FrameOptions {
  /** In the units of the context: canvas pixels, or CSS pixels when it is already scaled. */
  readonly output: Size;
  /** Null draws only the background and captions, for example while a source is loading. */
  readonly image: CanvasImageSource | null;
  /** Display size of the image, before the clip's own rotation. */
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly clip: Framing & Pick<Clip, 'captions'>;
  /** Seconds in the source. Decides which captions are visible. */
  readonly sourceTime: number;
}

/** Draws one frame of the result. The preview and the export both use this, so they look the same. */
export function drawFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  options: FrameOptions,
): void {
  const { output, image, clip, sourceTime } = options;
  const source = { width: options.sourceWidth, height: options.sourceHeight };

  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, output.width, output.height);
  if (image && source.width > 0 && source.height > 0) {
    ctx.save();
    ctx.transform(...placePicture(source, clip, output).matrix);
    ctx.drawImage(image, 0, 0, source.width, source.height);
    ctx.restore();
  }

  const visible = clip.captions.filter(({ start, end }) => start <= sourceTime && sourceTime < end);
  if (visible.length > 0) {
    const { scale, offsetX, offsetY, boxes } = layoutCaptions(visible, output, ctx);
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const box of boxes) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.width, box.height, box.radius);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = box.font;
      for (const line of box.lines) ctx.fillText(line.text, line.x, line.y);
    }
  }
  ctx.restore();
}
