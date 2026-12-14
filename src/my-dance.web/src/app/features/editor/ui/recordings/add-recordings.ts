import { IdFactory, addClip, addSource, createClip, updateOutput } from '../../model/edits';
import { EditorProject, OutputSettings } from '../../model/project';
import { LoadedRecording } from './recording-loader';

/** Appends one clip for each recording. The first recording of an edit decides its format. */
export function addRecordings(
  project: EditorProject,
  recordings: readonly LoadedRecording[],
  newId: IdFactory,
): EditorProject {
  const first = recordings.at(0);
  let next = project;
  if (first && project.clips.length === 0) next = updateOutput(next, outputFor(first));
  for (const { source } of recordings) {
    next = addClip(addSource(next, source), createClip(newId(), source));
  }
  return next;
}

export function outputFor({ source, fps }: LoadedRecording): OutputSettings {
  return {
    aspect: source.height > source.width ? '9:16' : '16:9',
    quality: Math.min(source.width, source.height) >= 1080 ? 1080 : 720,
    fps: fps !== null && fps >= 50 ? 60 : 30,
  };
}
