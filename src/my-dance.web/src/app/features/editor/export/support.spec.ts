import { OutputSettings } from '../model/project';
import { checkExportSupport, estimateSize, videoBitrate, videoCodecString } from './support';
import { projectOf } from './test-projects';

const output = (quality: 720 | 1080, fps: 30 | 60, aspect: OutputSettings['aspect'] = '16:9') => ({
  quality,
  fps,
  aspect,
});

describe('videoCodecString', () => {
  it.each([
    [720, 30, '31'],
    [720, 60, '40'],
    [1080, 30, '40'],
    [1080, 60, '41'],
  ] as const)('gives %ip%i level %s', (quality, fps, level) => {
    expect(videoCodecString('vp9', output(quality, fps))).toBe(`vp09.00.${level}.08`);
    expect(videoCodecString('vp9', output(quality, fps, '9:16'))).toBe(`vp09.00.${level}.08`);
  });
});

describe('videoBitrate', () => {
  it('follows picture size and frame rate', () => {
    expect(videoBitrate(output(720, 30))).toBe(5_000_000);
    expect(videoBitrate(output(1080, 30))).toBe(8_000_000);
    expect(videoBitrate(output(1080, 60))).toBe(12_000_000);
    expect(videoBitrate(output(720, 30, '9:16'))).toBe(5_000_000);
    expect(videoBitrate(output(720, 30, '1:1'))).toBe(2_812_500);
  });

  it('gives the expected file size', () => {
    expect(estimateSize(projectOf([{ in: 0, out: 20, speed: 2 }]))).toBe(6_450_000);
  });
});

describe('checkExportSupport', () => {
  const stub = (isVideoSupported: (config: VideoEncoderConfig) => boolean) => {
    for (const name of ['Worker', 'OffscreenCanvas', 'VideoDecoder', 'AudioDecoder']) {
      vi.stubGlobal(name, class {});
    }
    const isConfigSupported = async (config: VideoEncoderConfig) => ({
      supported: isVideoSupported(config),
    });
    vi.stubGlobal('VideoEncoder', { isConfigSupported });
    vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the real size and rate', async () => {
    const asked: VideoEncoderConfig[] = [];
    stub((config) => asked.push(config) > 0);
    expect(await checkExportSupport(output(1080, 60))).toEqual({
      supported: true,
      videoCodec: 'vp9',
      audio: true,
    });
    expect(asked).toMatchObject([{ width: 1920, height: 1080, framerate: 60 }]);
  });

  it('falls back to VP8, also when asking for VP9 throws', async () => {
    stub(({ codec }) => {
      if (codec !== 'vp8') throw new TypeError();
      return true;
    });
    expect(await checkExportSupport()).toMatchObject({ supported: true, videoCodec: 'vp8' });
  });

  it('says why it is not possible', async () => {
    stub(() => false);
    expect(await checkExportSupport()).toMatchObject({ supported: false });
    stub(() => true);
    vi.stubGlobal('AudioEncoder', undefined);
    expect(await checkExportSupport()).toMatchObject({ supported: true, audio: false });
    vi.unstubAllGlobals();
    expect(await checkExportSupport()).toMatchObject({
      supported: false,
      reason: expect.stringContaining('VideoEncoder'),
    });
  });
});
