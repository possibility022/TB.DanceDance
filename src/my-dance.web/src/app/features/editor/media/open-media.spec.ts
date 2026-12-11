import { describe, expect, it } from 'vitest';
import { BlobByteSource } from './byte-source';
import { TINY_MP4_BASE64 } from './mp4-fixture';
import { openMedia } from './open-media';
import { tinyWebm } from './webm-fixture';

const open = (content: BlobPart) => openMedia(new BlobByteSource(new Blob([content])));

describe('openMedia', () => {
  it('recognises the format by content', async () => {
    expect((await open(tinyWebm() as BlobPart)).container).toBe('webm');
    const mp4 = Uint8Array.from(atob(TINY_MP4_BASE64), (char) => char.charCodeAt(0));
    expect((await open(mp4)).container).toBe('mp4');
  });

  it.each(['', 'abc', '<!doctype html><html></html>'])('rejects "%s"', async (content) => {
    await expect(open(content)).rejects.toMatchObject({ name: 'MediaError', code: 'unsupported' });
  });
});
