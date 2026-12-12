import { Caption, Clip } from '../model/project';
import { drawFrame, FrameOptions } from './compositor';

/** Writes down every call and assignment, for example `fillRect(0,0,1920,1080)`. */
function recordingContext() {
  const log: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_target, name: string) =>
      name === 'measureText'
        ? (text: string) => ({ width: text.length * 20 })
        : (...args: unknown[]) => void log.push(`${name}(${args.join()})`),
    set: (_target, name: string, value) => {
      log.push(`${name}=${value}`);
      return true;
    },
  });
  return { log, ctx: ctx as unknown as CanvasRenderingContext2D };
}

const caption: Caption = {
  id: 'c',
  text: 'Dile que no',
  start: 5,
  end: 7,
  position: 'bottom',
  size: 'medium',
};

const clip: Clip = {
  id: 'clip',
  sourceId: 's',
  in: 4,
  out: 8,
  speed: 1,
  volume: 1,
  muted: false,
  mirrored: true,
  rotation: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
  captions: [caption],
};

function draw(options: Partial<FrameOptions> = {}): string[] {
  const { log, ctx } = recordingContext();
  drawFrame(ctx, {
    output: { width: 1920, height: 1080 },
    image: 'image' as unknown as CanvasImageSource,
    sourceWidth: 960,
    sourceHeight: 540,
    clip,
    sourceTime: 6,
    ...options,
  });
  return log;
}

const texts = (log: string[]) => log.filter((entry) => entry.startsWith('fillText'));

describe('drawFrame', () => {
  it('draws black, then the picture, then captions outside the transform of the picture', () => {
    const log = draw();
    const order = [
      'fillStyle=#000',
      'fillRect(0,0,1920,1080)',
      'transform(-2,0,0,2,1920,0)',
      'drawImage(image,0,0,960,540)',
      'restore()',
      'scale(1,1)',
    ].map((entry) => log.indexOf(entry));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(log.indexOf(texts(log)[0])).toBeGreaterThan(order[5]);
    expect(texts(log)).toHaveLength(1);
  });

  it('leaves the state of the context as it was', () => {
    const log = draw();
    expect(log.filter((entry) => entry === 'save()')).toHaveLength(2);
    expect(log.filter((entry) => entry === 'restore()')).toHaveLength(2);
    expect(log[0]).toBe('save()');
    expect(log.at(-1)).toBe('restore()');
  });

  it.each([
    [4.999, 0],
    [5, 1],
    [6.999, 1],
    [7, 0],
  ])('at %f s draws %i captions', (sourceTime, count) => {
    expect(texts(draw({ sourceTime }))).toHaveLength(count);
  });

  it('keeps a caption on the last frame when it ends with the clip', () => {
    expect(texts(draw({ clip: { ...clip, out: 7 }, sourceTime: 7 }))).toHaveLength(1);
  });

  it('draws captions without a picture', () => {
    for (const log of [draw({ image: null }), draw({ sourceWidth: 0 })]) {
      expect(log.some((entry) => entry.startsWith('drawImage'))).toBe(false);
      expect(texts(log)).toHaveLength(1);
    }
  });

  it('only scales the captions for a smaller output', () => {
    const small = draw({ output: { width: 480, height: 270 } });
    expect(small).toContain('scale(0.25,0.25)');
    expect(texts(small)).toEqual(texts(draw()));
  });
});
