import { createClip, createProject } from './edits';
import { AspectRatio, Caption, Clip, EditorProject, ProjectSource } from './project';
import {
  clipDuration,
  clipTimeToTimeline,
  formatTime,
  frameDuration,
  layout,
  locate,
  outputSize,
  projectDuration,
  visibleCaptions,
} from './timeline';

const source: ProjectSource = {
  id: 'a',
  name: 'Recording',
  recordedAt: null,
  duration: 1000,
  width: 1920,
  height: 1080,
  hasAudio: true,
};

function projectOf(...clips: Partial<Clip>[]): EditorProject {
  return {
    ...createProject('p', 'Lesson'),
    sources: [source],
    clips: clips.map((clip, i) => ({ ...createClip(`c${i}`, source), ...clip })),
  };
}

/** Lengths and speeds that have no exact binary form. */
const awkward = projectOf(
  ...Array.from({ length: 200 }, (_, i) => ({
    in: i * 0.3,
    out: i * 0.3 + 0.1 + (i % 7) * 0.13,
    speed: [0.7, 1.1, 0.3, 1][i % 4],
  })),
);

describe('layout', () => {
  it('places clips one after another, adjusted for speed', () => {
    const project = projectOf({ in: 2, out: 6, speed: 2 }, { in: 0, out: 1, speed: 0.25 });
    expect(layout(project).map((e) => [e.index, e.start, e.end])).toEqual([
      [0, 0, 2],
      [1, 2, 6],
    ]);
    expect(projectDuration(project)).toBe(6);
    expect(clipDuration(project.clips[0])).toBe(2);
  });

  it('is empty for an empty project', () => {
    expect(layout(projectOf())).toEqual([]);
    expect(projectDuration(projectOf())).toBe(0);
  });

  it('has no gaps, whatever the speeds', () => {
    const entries = layout(awkward);
    entries.slice(1).forEach((entry, i) => expect(entry.start).toBe(entries[i].end));
    expect(projectDuration(awkward)).toBe(entries[199].end);
  });
});

describe('locate', () => {
  const project = projectOf({ in: 2, out: 6, speed: 2 }, { in: 10, out: 11, speed: 0.25 });
  const at = (t: number) => {
    const position = locate(project, t);
    return position && [position.entry.index, position.sourceTime];
  };

  it('finds the clip and the source time', () => {
    expect(at(0)).toEqual([0, 2]);
    expect(at(1.5)).toEqual([0, 5]);
    expect(at(4)).toEqual([1, 10.5]);
  });

  it('gives a boundary to the next clip and the end to the last clip', () => {
    expect(at(2)).toEqual([1, 10]);
    expect(at(6)).toEqual([1, 11]);
  });

  it('stays inside the project', () => {
    expect(at(-1)).toEqual([0, 2]);
    expect(at(100)).toEqual([1, 11]);
  });

  it('gives null without clips or for NaN', () => {
    expect(locate(projectOf(), 0)).toBeNull();
    expect(at(NaN)).toBeNull();
  });

  it('is exact at every boundary of many awkward clips', () => {
    for (const entry of layout(awkward)) {
      for (const noise of [0, 1e-9, -1e-9]) {
        const position = locate(awkward, entry.start + noise);
        expect(position?.entry.index).toBe(entry.index);
        expect(position?.sourceTime).toBeCloseTo(entry.clip.in, 7);
      }
    }
    expect(locate(awkward, projectDuration(awkward))?.sourceTime).toBe(awkward.clips[199].out);
  });

  it('puts a frame on a boundary in the next clip', () => {
    // 1.1 - 1 is slightly more than 0.1, so the computed boundaries come just after the frame times.
    const short = projectOf(...Array.from({ length: 12 }, () => ({ in: 1, out: 1.1 })));
    for (let frame = 0; frame < 36; frame++) {
      expect(locate(short, frame * frameDuration(short.output))?.entry.index).toBe(
        Math.floor(frame / 3),
      );
    }
  });

  it('never leaves the trimmed range and moves forward only', () => {
    let previous = { index: 0, sourceTime: 0 };
    const total = projectDuration(awkward);
    for (let t = 0; t <= total; t += 1 / 60) {
      const { entry, sourceTime } = locate(awkward, t)!;
      expect(sourceTime).toBeGreaterThanOrEqual(entry.clip.in);
      expect(sourceTime).toBeLessThanOrEqual(entry.clip.out);
      expect(entry.index).toBeGreaterThanOrEqual(previous.index);
      if (entry.index === previous.index) {
        expect(sourceTime).toBeGreaterThanOrEqual(previous.sourceTime);
      }
      previous = { index: entry.index, sourceTime };
    }
  });
});

describe('clipTimeToTimeline', () => {
  it('is the reverse of locate', () => {
    for (const entry of layout(awkward)) {
      const t = entry.start + (entry.end - entry.start) * 0.37;
      const { sourceTime } = locate(awkward, t)!;
      expect(clipTimeToTimeline(entry, sourceTime)).toBeCloseTo(t, 9);
    }
  });

  it('is exact at the edges and limited to the clip', () => {
    for (const entry of layout(awkward)) {
      expect(clipTimeToTimeline(entry, entry.clip.in)).toBe(entry.start);
      expect(clipTimeToTimeline(entry, entry.clip.out)).toBe(entry.end);
      expect(clipTimeToTimeline(entry, entry.clip.in - 1)).toBe(entry.start);
      expect(clipTimeToTimeline(entry, entry.clip.out + 1)).toBe(entry.end);
    }
  });
});

describe('visibleCaptions', () => {
  const caption = (id: string, start: number, end: number): Caption => ({
    id,
    text: id,
    start,
    end,
    position: 'top',
    size: 'small',
  });
  const visible = (time: number, ...captions: Caption[]) =>
    visibleCaptions({ ...createClip('c', source), in: 2, out: 8, captions }, time).map((c) => c.id);

  it('shows a caption from its start until just before its end', () => {
    const captions = [caption('x', 3, 4), caption('y', 4, 5)];
    expect(visible(2.9, ...captions)).toEqual([]);
    expect(visible(3, ...captions)).toEqual(['x']);
    expect(visible(4, ...captions)).toEqual(['y']);
    expect(visible(5, ...captions)).toEqual([]);
  });

  it('shows overlapping captions in order', () => {
    expect(visible(4, caption('x', 3, 6), caption('y', 4, 5))).toEqual(['x', 'y']);
  });

  it('keeps a caption on the last frame, and hides one that starts after the clip', () => {
    expect(visible(8, caption('x', 7, 8), caption('y', 7, 9), caption('z', 8, 9))).toEqual([
      'x',
      'y',
    ]);
  });

  it('does not show captions outside the trimmed range', () => {
    const captions = [caption('x', 0, 1), caption('y', 9, 10)];
    expect(visible(0.5, ...captions)).toEqual([]);
    expect(visible(9.5, ...captions)).toEqual([]);
  });
});

describe('output', () => {
  it.each<[AspectRatio, 720 | 1080, number, number]>([
    ['16:9', 720, 1280, 720],
    ['9:16', 720, 720, 1280],
    ['1:1', 720, 720, 720],
    ['4:3', 720, 960, 720],
    ['16:9', 1080, 1920, 1080],
    ['9:16', 1080, 1080, 1920],
    ['1:1', 1080, 1080, 1080],
    ['4:3', 1080, 1440, 1080],
  ])('sizes %s at %i', (aspect, quality, width, height) => {
    expect(outputSize({ aspect, quality, fps: 30 })).toEqual({ width, height });
  });

  it('gives the length of a frame', () => {
    expect(frameDuration({ aspect: '1:1', quality: 720, fps: 60 })).toBe(1 / 60);
  });
});

describe('formatTime', () => {
  it.each([
    [0, '0:00.0'],
    [2.3, '0:02.3'],
    [9.99, '0:09.9'],
    [59.96, '0:59.9'],
    [60, '1:00.0'],
    [725.5, '12:05.5'],
    [3599.9, '59:59.9'],
    [3600, '1:00:00.0'],
    [36061.2, '10:01:01.2'],
    [-5, '0:00.0'],
    [NaN, '0:00.0'],
    [Infinity, '0:00.0'],
  ])('formats %d as %s', (seconds, expected) => {
    expect(formatTime(seconds)).toBe(expected);
  });

  it('shows every tenth as typed', () => {
    for (let tenths = 0; tenths < 36000; tenths++) {
      expect(formatTime(tenths / 10).endsWith(`.${tenths % 10}`)).toBe(true);
    }
  });
});
