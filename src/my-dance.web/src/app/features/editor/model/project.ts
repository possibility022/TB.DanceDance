/** The editable document. Plain JSON: it is stored as a draft and posted to the export worker. */

import { MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE } from '../../../shared/playback/playback-rate';

export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:3';
export type Rotation = 0 | 90 | 180 | 270;
export type CaptionPosition = 'top' | 'middle' | 'bottom';
export type CaptionSize = 'small' | 'medium' | 'large';

export const MIN_CLIP_SECONDS = 0.1;
export const MIN_SPEED = MIN_PLAYBACK_RATE;
export const MAX_SPEED = MAX_PLAYBACK_RATE;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const MAX_CAPTION_LENGTH = 200;

/** A recording used by the project. `id` is the recording's blob id. */
export interface ProjectSource {
  readonly id: string;
  readonly name: string;
  /** ISO 8601, or null when unknown. */
  readonly recordedAt: string | null;
  /** Measured from the media file. The duration in the database is not reliable. */
  readonly duration: number;
  readonly width: number;
  readonly height: number;
  readonly hasAudio: boolean;
}

/** Start and end are seconds in the source, so a caption stays on its footage. */
export interface Caption {
  readonly id: string;
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly position: CaptionPosition;
  readonly size: CaptionSize;
}

export interface Clip {
  readonly id: string;
  readonly sourceId: string;
  /** Seconds in the source. 0 <= in, in + MIN_CLIP_SECONDS <= out <= source.duration. */
  readonly in: number;
  readonly out: number;
  readonly speed: number;
  /** 0..1 */
  readonly volume: number;
  readonly muted: boolean;
  readonly mirrored: boolean;
  /** Clockwise. */
  readonly rotation: Rotation;
  readonly zoom: number;
  /** -1..1, in output space: which part of the zoomed picture is visible. 0 is the centre. */
  readonly panX: number;
  readonly panY: number;
  readonly captions: readonly Caption[];
}

export interface OutputSettings {
  readonly aspect: AspectRatio;
  /** Length of the short side in pixels. */
  readonly quality: 720 | 1080;
  readonly fps: 30 | 60;
}

export interface EditorProject {
  readonly version: 1;
  readonly id: string;
  readonly name: string;
  readonly sources: readonly ProjectSource[];
  readonly clips: readonly Clip[];
  readonly output: OutputSettings;
}
