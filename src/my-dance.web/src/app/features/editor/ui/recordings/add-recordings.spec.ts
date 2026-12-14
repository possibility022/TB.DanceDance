import { createProject } from '../../model/edits';
import { SOURCE } from '../testing/editor-fixture';
import { addRecordings, outputFor } from './add-recordings';

describe('addRecordings', () => {
  let count = 0;
  const newId = () => `id${count++}`;

  it('adds a clip for each, in the given order, and takes the format from the first', () => {
    const upright = { ...SOURCE, id: 's2', width: 720, height: 1280 };
    const project = addRecordings(
      createProject('p', 'Edit'),
      [
        { source: upright, fps: 30 },
        { source: SOURCE, fps: 60 },
      ],
      newId,
    );
    expect(project.clips.map((clip) => clip.sourceId)).toEqual(['s2', 's1']);
    expect(project.output).toEqual({ aspect: '9:16', quality: 720, fps: 30 });

    const more = addRecordings(project, [{ source: SOURCE, fps: 60 }], newId);
    expect(more.clips).toHaveLength(3);
    expect(more.sources).toHaveLength(2);
    expect(more.output).toBe(project.output);
  });

  it.each([
    [1920, 1080, 59.94, { aspect: '16:9', quality: 1080, fps: 60 }],
    [1080, 1920, 29.97, { aspect: '9:16', quality: 1080, fps: 30 }],
    [1280, 720, null, { aspect: '16:9', quality: 720, fps: 30 }],
    [1920, 1072, 50, { aspect: '16:9', quality: 720, fps: 60 }],
  ])('chooses the output for %s x %s at %s', (width, height, fps, output) => {
    expect(outputFor({ source: { ...SOURCE, width, height }, fps })).toEqual(output);
  });
});
