import { describe, expect, it } from 'vitest';
import {
  UNKNOWN_SIZE,
  children,
  element,
  encodeSize,
  floatElement,
  readFloat,
  readHeader,
  readString,
  readUint,
  readVint,
  stringElement,
  uintElement,
} from './ebml';

describe('ebml', () => {
  it.each([0, 1, 126, 127, 128, 16382, 16383, 2 ** 32, Number.MAX_SAFE_INTEGER])(
    'round-trips size %i',
    (size) => {
      const bytes = encodeSize(size);
      expect(readVint(bytes, 0)).toEqual({ value: size, length: bytes.length });
      expect(readVint(encodeSize(size, 8), 0)).toEqual({ value: size, length: 8 });
    },
  );

  it.each([1, 2, 4, 8])('recognises an unknown size of %i bytes', (length) => {
    expect(readVint(encodeSize(UNKNOWN_SIZE, length), 0)).toEqual({ value: UNKNOWN_SIZE, length });
  });

  it('round-trips elements', () => {
    const parent = element(
      0x1549a966,
      uintElement(0xd7, 1_000_000),
      floatElement(0x4489, 1234.5),
      stringElement(0x4d80, 'źdźbło'),
    );
    const header = readHeader(parent, 0);
    expect(header.id).toBe(0x1549a966);
    const [uint, float, text] = children(parent.subarray(header.headerSize));
    expect([uint.id, readUint(uint.data)]).toEqual([0xd7, 1_000_000]);
    expect(readFloat(float.data)).toBe(1234.5);
    expect(readString(text.data)).toBe('źdźbło');
  });

  it('reads short floats and padded strings', () => {
    expect(readFloat(Uint8Array.of(0x3f, 0xc0, 0, 0))).toBe(1.5);
    expect(readFloat(new Uint8Array(0))).toBe(0);
    expect(readString(Uint8Array.of(0x61, 0x62, 0, 0))).toBe('ab');
  });

  it.each([
    ['an invalid length marker', () => readVint(Uint8Array.of(0, 1, 2), 0)],
    ['a cut off number', () => readVint(Uint8Array.of(0x10, 1), 0)],
    ['a number that is too large', () => readVint(Uint8Array.of(1, 0x7f, 0, 0, 0, 0, 0, 0), 0)],
    ['a child larger than its parent', () => [...children(Uint8Array.of(0xd7, 0x85, 1))]],
  ])('rejects %s', (_, read) => {
    expect(read).toThrow(expect.objectContaining({ code: 'corrupt' }));
  });
});
