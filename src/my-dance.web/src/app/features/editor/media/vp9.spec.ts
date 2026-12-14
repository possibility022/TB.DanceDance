import { describe, expect, it } from 'vitest';
import { parseVp9KeyFrame, vp9CodecString } from './vp9';

function bytes(bits: string): Uint8Array {
  const clean = bits.replaceAll(' ', '');
  return Uint8Array.from(clean.match(/.{1,8}/g) ?? [], (byte) => parseInt(byte.padEnd(8, '0'), 2));
}

const SYNC = '01001001 10000011 01000010';
const binary = (value: number) => value.toString(2).padStart(16, '0');
const size = (width: number, height: number) => binary(width - 1) + binary(height - 1);

describe('vp9', () => {
  it.each([
    ['vp09.00.40.08', '10 0 0 0 0 1 0', '010 0', 1280, 720],
    ['vp09.01.40.08', '10 1 0 0 0 1 0', '010 0 000', 1280, 720],
    ['vp09.02.40.10', '10 0 1 0 0 1 0', '0 101 0', 1920, 1080],
    ['vp09.02.50.12', '10 0 1 0 0 1 0', '1 101 0', 3840, 2160],
    ['vp09.03.60.10', '10 1 1 0 0 0 1 0', '0 111 0', 7680, 4320],
  ])('reads %s', (codec, start, color, width, height) => {
    const frame = parseVp9KeyFrame(bytes(start + SYNC + color + size(width, height)));
    expect(frame).toMatchObject({ width, height });
    expect(frame && vp9CodecString(frame, 30)).toBe(codec);
  });

  it.each([
    [1920, 1080, 30, '40'],
    [1920, 1080, 60, '41'],
    [1920, 1080, null, '41'],
    [1280, 720, 60, '40'],
    [3840, 2160, 60, '51'],
    [3840, 2160, 120, '52'],
  ])('picks the level for %ix%i at %s fps', (width, height, fps, level) => {
    const frame = parseVp9KeyFrame(bytes('10 0 0 0 0 1 0' + SYNC + '010 0' + size(width, height)));
    expect(frame && vp9CodecString(frame, fps)).toBe(`vp09.00.${level}.08`);
  });

  it.each([
    ['000 0', undefined, false],
    ['001 0', 'smpte170m', false],
    ['010 0', 'bt709', false],
    ['010 1', 'bt709', true],
    ['101 0', 'bt2020-ncl', false],
  ])('reads the colours %s', (color, matrix, fullRange) => {
    const frame = parseVp9KeyFrame(bytes('10 0 0 0 0 1 0' + SYNC + color + size(64, 48)));
    expect(frame?.colorSpace).toEqual({ matrix, fullRange });
  });

  it.each([
    ['an inter frame', '10 0 0 0 1 1 0' + SYNC + '010 0' + size(64, 48)],
    ['a repeated frame', '10 0 0 1 000'],
    ['a wrong sync code', '10 0 0 0 0 1 0' + '0'.repeat(80)],
    ['other data', '0'.repeat(80)],
    ['a cut off header', '10 0 0 0 0 1 0' + SYNC + '010'],
    ['nothing', ''],
  ])('does not take %s for a key frame', (_, bits) => {
    expect(parseVp9KeyFrame(bytes(bits))).toBeNull();
  });
});
