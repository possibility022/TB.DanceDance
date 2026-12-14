/** For tests only. */
import { createClip, createProject } from '../model/edits';
import { Clip, EditorProject, OutputSettings, ProjectSource } from '../model/project';

export const source: ProjectSource = {
  id: 'a',
  name: 'Recording',
  recordedAt: null,
  duration: 1000,
  width: 1280,
  height: 720,
  hasAudio: true,
};

export function projectOf(
  clips: readonly Partial<Clip>[],
  output: Partial<OutputSettings> = {},
): EditorProject {
  const project = createProject('p', 'Lesson');
  return {
    ...project,
    sources: [source],
    clips: clips.map((clip, i) => ({ ...createClip(`c${i}`, source), ...clip })),
    output: { aspect: '16:9', quality: 720, fps: 30, ...output },
  };
}
