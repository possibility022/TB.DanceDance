import { rateLabel } from '../../../../shared/playback/playback-rate';
import { Clip } from '../../model/project';
import { TimelineEntry, clipDuration } from '../../model/timeline';

const SPOKEN_SPEEDS: Record<number, string> = {
  0.25: 'quarter speed',
  0.5: 'half speed',
  2: 'double speed',
};

/** "Clip 2 of 3, Promenada, 12.4 seconds, half speed, mirrored" */
export function clipSummary(entry: TimelineEntry, count: number, name: string): string {
  const { clip } = entry;
  const parts = [
    `Clip ${entry.index + 1} of ${count}`,
    name || 'Untitled recording',
    spokenLength(clipDuration(clip)),
  ];
  if (clip.speed !== 1) parts.push(SPOKEN_SPEEDS[clip.speed] ?? `${speedLabel(clip.speed)} speed`);
  if (clip.mirrored) parts.push('mirrored');
  if (isSilent(clip)) parts.push('muted');
  if (clip.captions.length === 1) parts.push('1 caption');
  if (clip.captions.length > 1) parts.push(`${clip.captions.length} captions`);
  return parts.join(', ');
}

/** The same settings as short texts on the clip. */
export function clipBadges(clip: Clip): string[] {
  const badges = [];
  if (clip.speed !== 1) badges.push(speedLabel(clip.speed));
  if (clip.mirrored) badges.push('Mirrored');
  if (isSilent(clip)) badges.push('Muted');
  return badges;
}

export function speedLabel(speed: number): string {
  return rateLabel(speed);
}

function isSilent(clip: Clip): boolean {
  return clip.muted || clip.volume === 0;
}

function spokenLength(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = `${(tenths % 600) / 10} seconds`;
  if (minutes === 0) return rest;
  return `${minutes} minute${minutes === 1 ? '' : 's'} ${rest}`;
}
