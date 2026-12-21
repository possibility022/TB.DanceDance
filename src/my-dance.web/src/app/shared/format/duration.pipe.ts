import { Pipe, PipeTransform } from '@angular/core';

/**
 * A recording length as `m:ss` or `h:mm:ss`. Accepts the API's .NET TimeSpan
 * (`[d.]hh:mm:ss[.fffffff]`), ISO 8601 (`PT1M47S`) or plain seconds; anything else is shown
 * as given, and a missing value as an empty string.
 */
@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return formatDuration(value ?? undefined);
  }
}

export function formatDuration(duration: string | undefined): string {
  const trimmed = duration?.trim();
  if (!trimmed) {
    return '';
  }

  const seconds = parseDurationSeconds(trimmed);
  if (seconds === null) {
    return trimmed;
  }

  return formatSeconds(seconds);
}

function parseDurationSeconds(duration: string): number | null {
  const iso = duration.match(
    /^P(?:\d+D)?T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i,
  );
  if (iso) {
    const [, hours = '0', minutes = '0', seconds = '0'] = iso;
    return Math.round(Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds));
  }

  if (/^\d+(?:\.\d+)?$/.test(duration)) {
    return Math.round(Number(duration));
  }

  const timeSpan = duration.match(/^(?:(\d+)\.)?(\d+):(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?$/);
  if (timeSpan) {
    const [, days = '0', first, second, third] = timeSpan;
    const hours = third === undefined ? '0' : first;
    const minutes = third === undefined ? first : second;
    const seconds = third === undefined ? second : third;

    return Math.round(
      Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds),
    );
  }

  return null;
}

function formatSeconds(totalSeconds: number): string {
  const clampedSeconds = Math.max(0, totalSeconds);
  const hours = Math.floor(clampedSeconds / 3600);
  const minutes = Math.floor((clampedSeconds % 3600) / 60);
  const seconds = clampedSeconds % 60;

  if (hours > 0) {
    return `${hours}:${padTimePart(minutes)}:${padTimePart(seconds)}`;
  }

  return `${minutes}:${padTimePart(seconds)}`;
}

function padTimePart(value: number): string {
  return value.toString().padStart(2, '0');
}
