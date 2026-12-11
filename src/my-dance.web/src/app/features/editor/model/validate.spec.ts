import { addCaption, addClip, addSource, createClip, createProject, splitClip } from './edits';
import { EditorProject, ProjectSource } from './project';
import { parseProject } from './validate';

const source: ProjectSource = {
  id: 'a',
  name: 'Recording',
  recordedAt: '2026-01-02T03:04:05Z',
  duration: 10,
  width: 1920,
  height: 1080,
  hasAudio: true,
};

function validProject(): EditorProject {
  const base = addSource(createProject('p', 'Lesson'), source);
  return addCaption(addClip(base, createClip('c', source)), 'c', {
    id: 'x',
    text: 'Giro',
    start: 1,
    end: 2,
    position: 'top',
    size: 'large',
  });
}

type Path = (string | number)[];

/** A valid project with one value replaced, or removed when `value` is undefined. */
function changed(path: Path, value: unknown): unknown {
  const project = structuredClone(validProject()) as unknown as Record<string | number, unknown>;
  const parent = path
    .slice(0, -1)
    .reduce((node, key) => node[key] as Record<string | number, unknown>, project);
  const key = path[path.length - 1];
  if (value === undefined) delete parent[key];
  else parent[key] = value;
  return project;
}

const CLIP: Path = ['clips', 0];
const CAPTION: Path = ['clips', 0, 'captions', 0];

describe('parseProject', () => {
  it('reads a valid project back unchanged', () => {
    expect(parseProject(structuredClone(validProject()))).toEqual(validProject());
    expect(parseProject(createProject('p', ''))).toEqual(createProject('p', ''));
  });

  it('keeps split clips exactly as they are, with their short captions', () => {
    let next = 0;
    const base = validProject();
    const tight = { ...base, clips: [{ ...base.clips[0], in: 0.3, out: 0.5 }] };
    const projects = [
      splitClip(tight, 'c', 0.4, () => `n${next++}`),
      splitClip(base, 'c', 1.02, () => `n${next++}`),
    ];
    for (const project of projects) {
      expect(project.clips).toHaveLength(2);
      expect(parseProject(structuredClone(project))).toEqual(project);
    }
  });

  it.each([undefined, null, 1, 'text', [], {}, new Date()])('rejects %s', (value) => {
    expect(parseProject(value)).toBeNull();
  });

  it.each([0, 2, '1', undefined])('rejects version %s', (version) => {
    expect(parseProject(changed(['version'], version))).toBeNull();
  });

  it('rejects any missing field', () => {
    const paths: Path[] = [];
    const collect = (node: unknown, path: Path) => {
      if (typeof node !== 'object' || node === null) return;
      for (const [key, child] of Object.entries(node)) {
        const childPath = [...path, Array.isArray(node) ? Number(key) : key];
        if (!Array.isArray(node)) paths.push(childPath);
        collect(child, childPath);
      }
    };
    collect(validProject(), []);
    expect(paths.length).toBeGreaterThan(30);
    for (const path of paths) {
      expect(parseProject(changed(path, undefined)), path.join('.')).toBeNull();
    }
  });

  it.each<[Path, unknown]>([
    [['id'], ''],
    [['name'], 5],
    [['sources'], {}],
    [['clips'], 'none'],
    [['clips'], new Array(1)],
    [['output', 'aspect'], '2:1'],
    [['output', 'quality'], 480],
    [['output', 'fps'], '30'],
    [['sources', 0, 'duration'], 0],
    [['sources', 0, 'duration'], Infinity],
    [['sources', 0, 'width'], -1],
    [['sources', 0, 'recordedAt'], 5],
    [['sources', 0, 'hasAudio'], 1],
    [[...CLIP, 'sourceId'], 'unknown'],
    [[...CLIP, 'in'], NaN],
    [[...CLIP, 'speed'], '1'],
    [[...CLIP, 'speed'], NaN],
    [[...CLIP, 'muted'], null],
    [[...CLIP, 'rotation'], 45],
    [[...CAPTION, 'text'], null],
    [[...CAPTION, 'start'], '1'],
    [[...CAPTION, 'position'], 'left'],
    [[...CAPTION, 'size'], 'huge'],
  ])('rejects %j = %j', (path, value) => {
    expect(parseProject(changed(path, value))).toBeNull();
  });

  it('rejects repeated ids', () => {
    const project = validProject();
    const [clip] = project.clips;
    expect(parseProject({ ...project, clips: [clip, clip] })).toBeNull();
    expect(parseProject({ ...project, sources: [source, source] })).toBeNull();
    const captions = [clip.captions[0], clip.captions[0]];
    expect(parseProject({ ...project, clips: [{ ...clip, captions }] })).toBeNull();
  });

  it('accepts an unknown recorded date', () => {
    expect(parseProject(changed(['sources', 0, 'recordedAt'], null))).not.toBeNull();
  });

  it.each<[string, number, number]>([
    ['speed', 50, 2],
    ['speed', 0, 0.25],
    ['volume', -1, 0],
    ['zoom', 0, 1],
    ['panX', -3, -1],
    ['panY', 3, 1],
    ['in', -4, 0],
    ['out', 99, 10],
  ])('clamps clip %s %d to %d', (key, value, expected) => {
    const clip = parseProject(changed([...CLIP, key], value))?.clips[0];
    expect(clip).toEqual({ ...validProject().clips[0], [key]: expected });
  });

  it('repairs clip and caption ranges that are out of order', () => {
    const clip = parseProject(changed([...CLIP, 'in'], 20))?.clips[0];
    expect(clip?.in).toBeCloseTo(9.9);
    expect(clip?.out).toBe(10);
    const caption = parseProject(changed([...CAPTION, 'start'], 5))?.clips[0].captions[0];
    expect(caption).toMatchObject({ start: 5, end: 5.1 });
  });

  it('shortens long captions and drops unknown fields', () => {
    const long = parseProject(changed([...CAPTION, 'text'], 'a'.repeat(500)));
    expect(long?.clips[0].captions[0].text).toHaveLength(200);
    expect(parseProject(changed(['token'], 'secret'))).toEqual(validProject());
  });

  it('accepts a source shorter than the shortest clip', () => {
    const short = { ...source, duration: 0.04 };
    const project = addClip(addSource(createProject('p', 'Lesson'), short), createClip('c', short));
    expect(parseProject(structuredClone(project))).toEqual(project);
  });
});
