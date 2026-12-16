/** Times as people read and type them. Plain TypeScript without Angular. */

/** "m:ss.d", or "h:mm:ss.d" from one hour. Rounds down, like a clock. */
export function formatTime(seconds: number): string {
  // The small addition keeps 2.3 from showing as 2.2.
  const tenths = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds * 10 + 1e-5)) : 0;
  const whole = Math.floor(tenths / 10);
  const h = Math.floor(whole / 3600);
  const m = Math.floor(whole / 60) % 60;
  const rest = `${String(whole % 60).padStart(2, '0')}.${tenths % 10}`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

/** Understands "83.5", "1:23.5" and "1:02:03.5". Null when the text is not a time. */
export function parseTime(text: string): number | null {
  const match = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d*)?)$/.exec(text.trim());
  if (!match) return null;
  const [, hours, minutes, secondsText] = match;
  const seconds = Number(secondsText.replace(',', '.'));
  if (minutes !== undefined && seconds >= 60) return null;
  if (hours !== undefined && Number(minutes) >= 60) return null;
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + seconds;
}

/** "m:ss.cc": fine enough to tell two frames apart, unlike the clock in `formatTime`. */
export function formatExactTime(seconds: number): string {
  const hundredths = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 100)) : 0;
  const whole = Math.floor(hundredths / 100);
  const h = Math.floor(whole / 3600);
  const m = Math.floor(whole / 60) % 60;
  const rest = `${pad(whole % 60)}.${pad(hundredths % 100)}`;
  return h > 0 ? `${h}:${pad(m)}:${rest}` : `${m}:${rest}`;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
