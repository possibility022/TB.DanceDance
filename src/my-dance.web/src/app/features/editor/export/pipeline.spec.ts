import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportContext } from './pipeline';

describe('exportContext', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('smooths pictures that are made smaller', () => {
    const context = { imageSmoothingQuality: 'low' };
    const getContext = vi.fn(() => context);
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext = getContext;
      },
    );
    expect(exportContext({ width: 1280, height: 720 })).toBe(context);
    expect(context.imageSmoothingQuality).toBe('medium');
    expect(getContext).toHaveBeenCalledWith('2d', { alpha: false });
  });
});
