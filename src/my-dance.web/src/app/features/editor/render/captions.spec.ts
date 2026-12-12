import { Caption } from '../model/project';
import { layoutCaptions, TextMeasurer, wrapText } from './captions';

/** Ten units per UTF-16 unit. */
const measure = (text: string) => text.length * 10;

/** Every character is half as wide as the font is high. */
class FakeMeasurer implements TextMeasurer {
  font = '';
  measureText(text: string) {
    return { width: (text.length * parseFloat(this.font.replace('bold ', ''))) / 2 };
  }
}

const caption = (changes: Partial<Caption> = {}): Caption => ({
  id: 'c',
  text: 'Enchufla',
  start: 0,
  end: 1,
  position: 'bottom',
  size: 'medium',
  ...changes,
});

const HD = { width: 1920, height: 1080 };

describe('wrapText', () => {
  it('breaks between words', () => {
    expect(wrapText('one two three four', 100, measure)).toEqual(['one two', 'three four']);
  });

  it('keeps newlines, also empty lines, but not at the ends', () => {
    expect(wrapText('\none\r\ntwo\n\nthree\n', 100, measure)).toEqual(['one', 'two', '', 'three']);
  });

  it('breaks a word longer than a line', () => {
    expect(wrapText('ab abcdefghijklm no', 50, measure)).toEqual([
      'ab',
      'abcde',
      'fghij',
      'klm',
      'no',
    ]);
  });

  it('never splits what is seen as one character', () => {
    const family = '👨‍👩‍👧';
    const accented = 'ż'; // ż as two code points
    expect(wrapText(family.repeat(3), 90, measure)).toEqual([family, family, family]);
    expect(wrapText(accented.repeat(3), 30, measure)).toEqual([accented, accented, accented]);
    expect(wrapText('zażółćgęśląjaźń', 50, measure).join('')).toBe('zażółćgęśląjaźń');
  });

  it('gives one character per line when not even that fits', () => {
    expect(wrapText('abc', 5, measure)).toEqual(['a', 'b', 'c']);
  });

  it('gives nothing for blank text', () => {
    expect(wrapText(' \n ', 100, measure)).toEqual([]);
  });
});

describe('layoutCaptions', () => {
  const lines = (text: string, output = HD) =>
    layoutCaptions([caption({ text })], output, new FakeMeasurer()).boxes[0].lines.map(
      (line) => line.text,
    );

  it('wraps the same at every scale, also when the size was rounded to whole pixels', () => {
    const text =
      'Cross body lead with an inside turn and a copa, then back to the basic step. '.repeat(2);
    const full = lines(text);
    expect(full.length).toBeGreaterThan(1);
    for (const width of [320, 333, 360, 641, 1280, 3840]) {
      expect(lines(text, { width, height: Math.round((width * 9) / 16) })).toEqual(full);
    }
  });

  it('stays inside the margins and is centred', () => {
    for (const output of [HD, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) {
      for (const position of ['top', 'middle', 'bottom'] as const) {
        const long = caption({ text: 'word '.repeat(40), position, size: 'large' });
        const { boxes, scale } = layoutCaptions([long], output, new FakeMeasurer());
        const [box] = boxes;
        expect(scale).toBe(1);
        expect(box.lines.length).toBeLessThanOrEqual(output.height > output.width ? 6 : 4);
        expect(box.width).toBeLessThanOrEqual(output.width * 0.9);
        expect(box.x + box.width / 2).toBeCloseTo(output.width / 2);
        expect(box.y).toBeGreaterThanOrEqual(54);
        expect(box.y + box.height).toBeLessThanOrEqual(output.height - 54 + 1e-6);
      }
    }
  });

  it('makes the font smaller only when there are too many lines', () => {
    const fontOf = (text: string) =>
      layoutCaptions([caption({ text, size: 'large' })], HD, new FakeMeasurer()).boxes[0].font;
    expect(fontOf('a\nb\nc\nd')).toContain('bold 84px');
    expect(parseFloat(fontOf('word '.repeat(40)).slice(5))).toBeLessThan(84);
  });

  it('stacks captions at the same position without overlap, in the given order', () => {
    for (const position of ['top', 'middle', 'bottom'] as const) {
      const captions = ['one', 'two', 'three'].map((text) => caption({ text, position }));
      const { boxes } = layoutCaptions(captions, HD, new FakeMeasurer());
      expect(boxes.map((box) => box.lines[0].text)).toEqual(['one', 'two', 'three']);
      expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height);
      expect(boxes[2].y).toBeGreaterThan(boxes[1].y + boxes[1].height);
    }
  });

  it('shrinks a stack that is higher than the picture', () => {
    const text = 'x\n'.repeat(100);
    const captions = [caption({ text }), caption({ text })];
    const { boxes } = layoutCaptions(captions, HD, new FakeMeasurer());
    expect(boxes[0].y).toBeCloseTo(54);
    expect(boxes[1].y + boxes[1].height).toBeCloseTo(1080 - 54);
  });

  it('leaves out blank captions', () => {
    expect(layoutCaptions([caption({ text: '  ' })], HD, new FakeMeasurer()).boxes).toEqual([]);
  });
});
