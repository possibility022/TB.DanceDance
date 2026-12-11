import {
  addCaption,
  addClip,
  addSource,
  createClip,
  createProject,
  duplicateClip,
  moveClip,
  removeCaption,
  removeClip,
  removeSourceAndClips,
  renameProject,
  rotateClip,
  splitClip,
  trimClip,
  updateCaption,
  updateClip,
  updateOutput,
} from './edits';
import { Caption, Clip, EditorProject, MIN_CLIP_SECONDS, ProjectSource } from './project';

const source = (id: string, duration = 10): ProjectSource => ({
  id,
  name: `Recording ${id}`,
  recordedAt: null,
  duration,
  width: 1920,
  height: 1080,
  hasAudio: true,
});

const caption = (id: string, start: number, end: number): Caption => ({
  id,
  text: `Caption ${id}`,
  start,
  end,
  position: 'bottom',
  size: 'medium',
});

/** One clip per source: clip `c-a` uses source `a`. */
function projectWith(...sources: ProjectSource[]): EditorProject {
  return sources.reduce(
    (project, s) => addClip(addSource(project, s), createClip(`c-${s.id}`, s)),
    createProject('p', 'Lesson'),
  );
}

function withClip(changes: Partial<Clip>, duration = 10): EditorProject {
  const project = projectWith(source('a', duration));
  return { ...project, clips: [{ ...project.clips[0], ...changes }] };
}

function idFactory(): () => string {
  let next = 1;
  return () => `new-${next++}`;
}

const clipIds = (project: EditorProject) => project.clips.map((c) => c.id);
const sourceIds = (project: EditorProject) => project.sources.map((s) => s.id);

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

describe('project edits', () => {
  it('creates an empty project', () => {
    expect(createProject('p', 'Lesson')).toEqual({
      version: 1,
      id: 'p',
      name: 'Lesson',
      sources: [],
      clips: [],
      output: { aspect: '16:9', quality: 720, fps: 30 },
    });
  });

  it('renames, and keeps the reference when the name is the same', () => {
    const project = createProject('p', 'Lesson');
    expect(renameProject(project, 'Other').name).toBe('Other');
    expect(renameProject(project, 'Lesson')).toBe(project);
  });

  it('updates only the given output settings', () => {
    const project = createProject('p', 'Lesson');
    expect(updateOutput(project, { aspect: '9:16' }).output).toEqual({
      aspect: '9:16',
      quality: 720,
      fps: 30,
    });
    expect(updateOutput(project, { quality: 720, fps: undefined })).toBe(project);
  });

  it('never changes its input', () => {
    const start = freeze(withClip({ captions: [caption('x', 1, 9)] }));
    expect(() => {
      trimClip(start, 'c-a', { in: 2, out: 8 });
      splitClip(start, 'c-a', 5, idFactory());
      duplicateClip(start, 'c-a', idFactory());
      updateClip(start, 'c-a', { speed: 0.5 });
      updateCaption(start, 'c-a', 'x', { text: 'New' });
      removeCaption(start, 'c-a', 'x');
      removeClip(start, 'c-a');
    }).not.toThrow();
  });

  it('returns the same project for an unknown clip', () => {
    const project = projectWith(source('a'));
    expect(trimClip(project, 'nope', { in: 1 })).toBe(project);
    expect(splitClip(project, 'nope', 5, idFactory())).toBe(project);
    expect(duplicateClip(project, 'nope', idFactory())).toBe(project);
    expect(moveClip(project, 'nope', 0)).toBe(project);
    expect(updateClip(project, 'nope', { speed: 2 })).toBe(project);
    expect(rotateClip(project, 'nope')).toBe(project);
    expect(removeClip(project, 'nope')).toBe(project);
    expect(addCaption(project, 'nope', caption('x', 0, 1))).toBe(project);
    expect(updateCaption(project, 'nope', 'x', { text: 'a' })).toBe(project);
    expect(removeCaption(project, 'nope', 'x')).toBe(project);
  });
});

describe('sources', () => {
  it('adds a source once', () => {
    const project = addSource(createProject('p', 'Lesson'), source('a'));
    expect(sourceIds(project)).toEqual(['a']);
    expect(addSource(project, source('a', 99))).toBe(project);
  });

  it('removes a source with all its clips', () => {
    const project = duplicateClip(projectWith(source('a'), source('b')), 'c-a', idFactory());
    const result = removeSourceAndClips(project, 'a');
    expect(sourceIds(result)).toEqual(['b']);
    expect(clipIds(result)).toEqual(['c-b']);
    expect(removeSourceAndClips(project, 'nope')).toBe(project);
  });
});

describe('adding and removing clips', () => {
  it('creates a clip over the whole source', () => {
    expect(createClip('c', source('a', 7.5))).toMatchObject({
      sourceId: 'a',
      in: 0,
      out: 7.5,
      speed: 1,
      volume: 1,
      muted: false,
      mirrored: false,
      rotation: 0,
      zoom: 1,
      captions: [],
    });
  });

  it('appends, inserts and limits the index', () => {
    const project = projectWith(source('a'), source('b'));
    const clip = createClip('n', source('a'));
    expect(clipIds(addClip(project, clip))).toEqual(['c-a', 'c-b', 'n']);
    expect(clipIds(addClip(project, clip, 1))).toEqual(['c-a', 'n', 'c-b']);
    expect(clipIds(addClip(project, clip, -5))).toEqual(['n', 'c-a', 'c-b']);
    expect(clipIds(addClip(project, clip, 99))).toEqual(['c-a', 'c-b', 'n']);
  });

  it('refuses a clip with a taken id or an unknown source', () => {
    const project = projectWith(source('a'));
    expect(addClip(project, createClip('c-a', source('a')))).toBe(project);
    expect(addClip(project, createClip('n', source('b')))).toBe(project);
  });

  it('drops the source only with its last clip', () => {
    const project = duplicateClip(projectWith(source('a'), source('b')), 'c-a', idFactory());
    const once = removeClip(project, 'c-a');
    expect(sourceIds(once)).toEqual(['a', 'b']);
    const twice = removeClip(once, 'new-1');
    expect(sourceIds(twice)).toEqual(['b']);
    expect(clipIds(twice)).toEqual(['c-b']);
  });

  it('keeps other sources that have no clips yet', () => {
    const project = addSource(projectWith(source('a')), source('b'));
    expect(sourceIds(removeClip(project, 'c-a'))).toEqual(['b']);
  });
});

describe('trimClip', () => {
  const trimmed = (project: EditorProject, patch: { in?: number; out?: number }) => {
    const { in: start, out: end } = trimClip(project, 'c-a', patch).clips[0];
    return [start, end];
  };

  it('moves one or both edges', () => {
    const project = projectWith(source('a'));
    expect(trimmed(project, { in: 2 })).toEqual([2, 10]);
    expect(trimmed(project, { out: 8 })).toEqual([0, 8]);
    expect(trimmed(project, { in: 2, out: 8 })).toEqual([2, 8]);
  });

  it('stays inside the source', () => {
    const project = withClip({ in: 2, out: 8 });
    expect(trimmed(project, { in: -3 })).toEqual([0, 8]);
    expect(trimmed(project, { out: 30 })).toEqual([2, 10]);
  });

  it('limits the moving edge, not the other one', () => {
    const project = withClip({ in: 2, out: 8 });
    expect(trimmed(project, { in: 9 })).toEqual([8 - MIN_CLIP_SECONDS, 8]);
    expect(trimmed(project, { out: 1 })).toEqual([2, 2 + MIN_CLIP_SECONDS]);
  });

  it('can move the whole range past its old place', () => {
    expect(trimmed(withClip({ in: 1, out: 2 }), { in: 5, out: 6 })).toEqual([5, 6]);
    expect(trimmed(withClip({ in: 5, out: 6 }), { in: 1, out: 2 })).toEqual([1, 2]);
  });

  it('keeps the minimum length when both edges are wrong', () => {
    const [start, end] = trimmed(projectWith(source('a')), { in: 50, out: 40 });
    expect(start).toBeCloseTo(9.9);
    expect(end).toBe(10);
  });

  it('keeps a source shorter than the minimum whole', () => {
    const project = projectWith(source('a', 0.04));
    expect(trimClip(project, 'c-a', { in: 0.02 })).toBe(project);
    expect(trimClip(project, 'c-a', { out: 0.01 })).toBe(project);
    expect(trimClip(project, 'c-a', { in: 0.03, out: 0.01 })).toBe(project);
  });

  it('keeps the reference when nothing moves', () => {
    const project = withClip({ in: 2, out: 8 });
    expect(trimClip(project, 'c-a', {})).toBe(project);
    expect(trimClip(project, 'c-a', { in: 2, out: 8 })).toBe(project);
    expect(trimClip(project, 'c-a', { in: NaN, out: NaN })).toBe(project);
  });
});

describe('splitClip', () => {
  it('makes two clips with the same settings', () => {
    const project = withClip({ in: 2, out: 8, speed: 0.5, mirrored: true });
    const [first, second] = splitClip(project, 'c-a', 5, idFactory()).clips;
    expect(first).toEqual({ ...project.clips[0], out: 5 });
    expect(second).toEqual({ ...project.clips[0], id: 'new-1', in: 5 });
  });

  it('keeps the order of the other clips', () => {
    const project = projectWith(source('a'), source('b'), source('c'));
    expect(clipIds(splitClip(project, 'c-b', 5, idFactory()))).toEqual([
      'c-a',
      'c-b',
      'new-1',
      'c-c',
    ]);
  });

  it('divides captions and gives those in the second half new ids', () => {
    const project = withClip({
      captions: [caption('x', 1, 3), caption('y', 4, 6), caption('z', 7, 8)],
    });
    const [first, second] = splitClip(project, 'c-a', 5, idFactory()).clips;
    expect(first.captions).toEqual([caption('x', 1, 3), caption('y', 4, 5)]);
    expect(second.captions).toEqual([
      { ...caption('y', 5, 6), id: 'new-2' },
      { ...caption('z', 7, 8), id: 'new-3' },
    ]);
  });

  it('gives a caption that touches the split point to one half only', () => {
    const project = withClip({ captions: [caption('x', 4, 5), caption('y', 5, 6)] });
    const [first, second] = splitClip(project, 'c-a', 5, idFactory()).clips;
    expect(first.captions.map((c) => c.text)).toEqual(['Caption x']);
    expect(second.captions.map((c) => c.text)).toEqual(['Caption y']);
  });

  it('keeps captions hidden by a trim', () => {
    const project = withClip({
      in: 2,
      out: 8,
      captions: [caption('x', 0, 1), caption('y', 7, 9.5)],
    });
    const [first, second] = splitClip(project, 'c-a', 5, idFactory()).clips;
    expect(first.captions).toEqual([caption('x', 0, 1)]);
    expect(second.captions).toEqual([{ ...caption('y', 7, 9.5), id: 'new-2' }]);
  });

  it('does nothing when a half would be too short', () => {
    const project = withClip({ in: 2, out: 8 });
    for (const time of [0, 2, 2.05, 7.95, 8, 9, NaN]) {
      expect(splitClip(project, 'c-a', time, idFactory())).toBe(project);
    }
  });

  it('allows halves of exactly the minimum, whatever the rounding', () => {
    // 0.5 - 0.4 is slightly less than 0.1.
    const project = withClip({ in: 0.3, out: 0.5 });
    expect(splitClip(project, 'c-a', 0.4, idFactory()).clips).toHaveLength(2);
  });
});

describe('duplicateClip', () => {
  it('puts the copy right after, with new ids', () => {
    const base = projectWith(source('a'), source('b'));
    const project = addCaption(base, 'c-a', caption('x', 1, 2));
    const result = duplicateClip(project, 'c-a', idFactory());
    expect(clipIds(result)).toEqual(['c-a', 'new-1', 'c-b']);
    expect(result.clips[1].captions).toEqual([{ ...caption('x', 1, 2), id: 'new-2' }]);
    expect(result.clips[0]).toBe(project.clips[0]);
  });
});

describe('moveClip', () => {
  const project = projectWith(source('a'), source('b'), source('c'));

  it('puts the clip at the final index', () => {
    expect(clipIds(moveClip(project, 'c-a', 1))).toEqual(['c-b', 'c-a', 'c-c']);
    expect(clipIds(moveClip(project, 'c-a', 2))).toEqual(['c-b', 'c-c', 'c-a']);
    expect(clipIds(moveClip(project, 'c-c', 0))).toEqual(['c-c', 'c-a', 'c-b']);
  });

  it('limits the index and ignores moves to the same place', () => {
    expect(clipIds(moveClip(project, 'c-b', 99))).toEqual(['c-a', 'c-c', 'c-b']);
    expect(moveClip(project, 'c-c', 99)).toBe(project);
    expect(moveClip(project, 'c-a', -1)).toBe(project);
    expect(moveClip(project, 'c-a', NaN)).toBe(project);
  });
});

describe('updateClip', () => {
  const project = projectWith(source('a'));

  it('changes the given settings only', () => {
    expect(updateClip(project, 'c-a', { speed: 0.5, muted: true }).clips[0]).toEqual({
      ...project.clips[0],
      speed: 0.5,
      muted: true,
    });
  });

  it.each([
    [
      { speed: 9, volume: 9, zoom: 9, panX: 9, panY: 9 },
      { speed: 2, volume: 1, zoom: 4, panX: 1, panY: 1 },
    ],
    [
      { speed: -9, volume: -9, zoom: -9, panX: -9, panY: -9 },
      { speed: 0.25, volume: 0, zoom: 1, panX: -1, panY: -1 },
    ],
  ])('clamps %j', (patch, expected) => {
    expect(updateClip(project, 'c-a', patch).clips[0]).toMatchObject(expected);
  });

  it('keeps the same part of the picture in view when mirroring', () => {
    const panned = updateClip(project, 'c-a', { zoom: 2, panX: 0.5 });
    const mirrored = updateClip(panned, 'c-a', { mirrored: true });
    expect(mirrored.clips[0].panX).toBe(-0.5);
    expect(updateClip(mirrored, 'c-a', { mirrored: true })).toBe(mirrored);
    expect(updateClip(mirrored, 'c-a', { mirrored: false }).clips[0].panX).toBe(0.5);
    expect(updateClip(project, 'c-a', { mirrored: true }).clips[0].panX).toBe(0);
  });

  it('ignores NaN and unchanged values', () => {
    const patch = { speed: NaN, volume: NaN, zoom: NaN, panX: NaN, panY: NaN };
    expect(updateClip(project, 'c-a', patch)).toBe(project);
    expect(updateClip(project, 'c-a', { rotation: NaN as 0 })).toBe(project);
    expect(updateClip(project, 'c-a', { speed: 1, mirrored: false, muted: undefined })).toBe(
      project,
    );
    expect(updateClip(project, 'c-a', {})).toBe(project);
  });

  it('turns clockwise and comes back after four turns', () => {
    let turned = project;
    const seen = [1, 2, 3, 4].map(() => {
      turned = rotateClip(turned, 'c-a');
      return turned.clips[0].rotation;
    });
    expect(seen).toEqual([90, 180, 270, 0]);
  });
});

describe('captions', () => {
  const captionsOf = (project: EditorProject) => project.clips[0].captions;

  it('adds a caption and refuses a taken id', () => {
    const project = addCaption(projectWith(source('a')), 'c-a', caption('x', 1, 2));
    expect(captionsOf(project)).toEqual([caption('x', 1, 2)]);
    expect(addCaption(project, 'c-a', caption('x', 3, 4))).toBe(project);
  });

  it('keeps new captions inside the source and long enough', () => {
    const add = (start: number, end: number) => {
      const added = captionsOf(
        addCaption(projectWith(source('a')), 'c-a', caption('x', start, end)),
      )[0];
      return [added.start, added.end];
    };
    expect(add(-5, 50)).toEqual([0, 10]);
    expect(add(4, 3)).toEqual([4, 4.1]);
    expect(add(NaN, NaN)).toEqual([0, 10]);
    const [start, end] = add(20, 30);
    expect(start).toBeCloseTo(9.9);
    expect(end).toBe(10);
  });

  it('limits the text without cutting an emoji in half', () => {
    const add = (text: string) =>
      captionsOf(addCaption(projectWith(source('a')), 'c-a', { ...caption('x', 1, 2), text }))[0]
        .text;
    expect(add('a'.repeat(200))).toHaveLength(200);
    expect(add('a'.repeat(201))).toHaveLength(200);
    expect(add('a'.repeat(199) + '\u{1F483}')).toBe('a'.repeat(199));
  });

  it('updates fields and limits the moving edge', () => {
    const project = withClip({ captions: [caption('w', 0, 1), caption('x', 2, 4)] });
    const update = (patch: Partial<Caption>) =>
      captionsOf(updateCaption(project, 'c-a', 'x', patch))[1];
    expect(update({ text: 'Giro', position: 'top', size: 'large' })).toEqual({
      ...caption('x', 2, 4),
      text: 'Giro',
      position: 'top',
      size: 'large',
    });
    expect(update({ start: 9 })).toMatchObject({ start: 3.9, end: 4 });
    expect(update({ end: 1 })).toMatchObject({ start: 2, end: 2.1 });
    expect(update({ end: 99 })).toMatchObject({ start: 2, end: 10 });
    expect(update({ start: 6, end: 8 })).toMatchObject({ start: 6, end: 8 });
  });

  it('keeps the reference when an update changes nothing', () => {
    const project = withClip({ captions: [caption('x', 2, 4)] });
    expect(updateCaption(project, 'c-a', 'x', { start: 2, text: 'Caption x' })).toBe(project);
    expect(updateCaption(project, 'c-a', 'x', { start: NaN })).toBe(project);
    expect(updateCaption(project, 'c-a', 'nope', { text: 'a' })).toBe(project);
  });

  it('does not change the times of a short caption when only its text changes', () => {
    const project = withClip({ captions: [caption('x', 2, 2.03)] });
    const updated = updateCaption(project, 'c-a', 'x', { text: 'New' });
    expect(captionsOf(updated)[0]).toMatchObject({ start: 2, end: 2.03, text: 'New' });
  });

  it('removes a caption', () => {
    const project = withClip({ captions: [caption('x', 2, 4), caption('y', 5, 6)] });
    expect(captionsOf(removeCaption(project, 'c-a', 'x'))).toEqual([caption('y', 5, 6)]);
    expect(removeCaption(project, 'c-a', 'nope')).toBe(project);
  });

  it('survives trimming the clip past it and back', () => {
    const project = withClip({ captions: [caption('x', 1, 2)] });
    const trimmed = trimClip(project, 'c-a', { in: 5 });
    expect(captionsOf(trimmed)).toEqual([caption('x', 1, 2)]);
    expect(trimClip(trimmed, 'c-a', { in: 0 })).toEqual(project);
  });
});
