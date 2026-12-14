import { StereoBuffer, StereoChunk } from './stereo-buffer';

// In frames at 48 kHz. Short pieces keep the timing, a wide search keeps low notes smooth. Together
// they bound the timing error: about SEARCH + HOP / 2 * |speed - 1|, in source time.
/** Output length of one cross-fade, 13.3 ms. */
const HOP = 640;
/** How far a piece may move from its ideal place, 10 ms: half a period of 50 Hz. */
const SEARCH = 480;
/** The first, rough search runs on every 8 frames averaged. */
const DECIMATION = 8;
const COARSE_HOP = HOP / DECIMATION;
/** Silence in front of the input, so that very short inputs never read before the buffer. */
const LEAD = 2 * HOP;
/** Prefers the ideal place between equally good matches, such as periods of a steady tone. */
const DISTANCE_PENALTY = 0.05;

/**
 * Changes the speed and keeps the pitch (WSOLA), for 48 kHz audio.
 *
 * The output is a chain of HOP-long cross-fades. Cross-fade k starts in the piece of input around
 * anchor k-1 and ends at anchor k. Anchor k is ideally at k * HOP * speed; it is moved by up to
 * SEARCH so that the two pieces match. As each anchor starts from its own ideal place, errors
 * never add up.
 */
export class TimeStretcher {
  private readonly input = new StereoBuffer();
  private readonly coarse = new StereoBuffer(4096);
  private readonly fadeIn = new Float32Array(HOP);
  private inputFrames = 0;
  private outputFrames = 0;
  private hops = 0;
  private anchor = 0;

  constructor(private readonly speed: number) {
    for (let i = 0; i < HOP; i++) this.fadeIn[i] = Math.sin(((i + 0.5) / HOP) * (Math.PI / 2)) ** 2;
    this.input.appendSilence(LEAD);
    this.updateCoarse();
  }

  /** At speed 1 the given arrays are returned as they are. */
  push(chunk: StereoChunk): StereoChunk {
    this.inputFrames += chunk[0].length;
    if (this.speed === 1) return chunk;

    this.input.append(chunk);
    this.updateCoarse();
    const pieces: StereoChunk[] = [];
    // The following cross-fade reads HOP frames after the anchor. Two hops are kept back, because
    // the last anchors must be placed knowing where the input ends.
    while (this.ideal(this.hops + 1) + SEARCH + 2 * HOP <= this.inputFrames) {
      pieces.push(this.nextHop(Infinity));
    }
    return this.join(pieces);
  }

  /** After this the total output is exactly round(input frames / speed). */
  flush(): StereoChunk {
    if (this.speed === 1) return [new Float32Array(0), new Float32Array(0)];

    this.input.appendSilence(4 * HOP);
    this.updateCoarse();
    const total = Math.round(this.inputFrames / this.speed);
    const pieces: StereoChunk[] = [];
    for (let left = total - this.outputFrames; left > 0; left -= HOP) {
      const [l, r] = this.nextHop(this.inputFrames - HOP);
      pieces.push([l.subarray(0, left), r.subarray(0, left)]);
    }
    return this.join(pieces);
  }

  private ideal(hop: number): number {
    return Math.round(hop * HOP * this.speed);
  }

  private nextHop(lastAnchor: number): StereoChunk {
    const ideal = this.ideal(++this.hops);
    // Near the ends the pieces stay inside the input, otherwise the sound would dip there.
    const max = Math.min(Math.max(ideal + SEARCH, HOP), lastAnchor);
    const min = Math.min(Math.max(ideal - SEARCH, HOP), max);

    const from = this.anchor + LEAD;
    this.anchor = this.findAnchor(ideal, min, max);
    const to = this.anchor - HOP + LEAD;

    const { left, right, origin } = this.input;
    const out: StereoChunk = [new Float32Array(HOP), new Float32Array(HOP)];
    for (let i = 0; i < HOP; i++) {
      const gain = this.fadeIn[i];
      const a = from - origin + i;
      const b = to - origin + i;
      out[0][i] = left[a] + (left[b] - left[a]) * gain;
      out[1][i] = right[a] + (right[b] - right[a]) * gain;
    }

    const needed = Math.min(this.anchor, this.ideal(this.hops + 1) - SEARCH - HOP) + LEAD;
    this.input.discardBefore(needed - DECIMATION);
    this.coarse.discardBefore(Math.floor(needed / DECIMATION) - 2);
    return out;
  }

  /** The anchor in min..max whose preceding HOP frames look most like those after the last one. */
  private findAnchor(ideal: number, min: number, max: number): number {
    const template = this.anchor + LEAD;
    // The anchor that simply continues the input. Rough candidates are multiples of DECIMATION away.
    const natural = this.anchor + HOP;
    const firstStep = Math.ceil((min - natural) / DECIMATION);
    const lastStep = Math.floor((max - natural) / DECIMATION);
    let rough = min;
    if (firstStep <= lastStep) {
      const at = Math.round(template / DECIMATION);
      const scores = similarities(this.coarse, at, at + firstStep, at + lastStep, COARSE_HOP, 2);
      const step = indexOfMax(scores, (i) => {
        const distance = natural + (firstStep + i) * DECIMATION - ideal;
        return DISTANCE_PENALTY * (distance / SEARCH) ** 2;
      });
      rough = natural + (firstStep + step) * DECIMATION;
    }

    // No penalty here: pulling every anchor a little off the best match would detune low notes.
    const first = Math.max(min, rough - DECIMATION + 1);
    const last = Math.min(max, rough + DECIMATION - 1);
    const offset = LEAD - HOP;
    const scores = similarities(this.input, template, first + offset, last + offset, HOP, 4);
    const best = indexOfMax(scores, () => 0);
    return scores[best] > 0 ? first + best : rough;
  }

  private updateCoarse(): void {
    const { left, right, origin, end } = this.input;
    const count = Math.floor(end / DECIMATION) - this.coarse.end;
    const averages: StereoChunk = [new Float32Array(count), new Float32Array(count)];
    let at = this.coarse.end * DECIMATION - origin;
    for (let n = 0; n < count; n++) {
      let sumLeft = 0;
      let sumRight = 0;
      for (let i = 0; i < DECIMATION; i++, at++) {
        sumLeft += left[at];
        sumRight += right[at];
      }
      averages[0][n] = sumLeft / DECIMATION;
      averages[1][n] = sumRight / DECIMATION;
    }
    this.coarse.append(averages);
  }

  private join(pieces: StereoChunk[]): StereoChunk {
    const length = pieces.reduce((sum, [left]) => sum + left.length, 0);
    const joined: StereoChunk = [new Float32Array(length), new Float32Array(length)];
    let at = 0;
    for (const [left, right] of pieces) {
      joined[0].set(left, at);
      joined[1].set(right, at);
      at += left.length;
    }
    this.outputFrames += length;
    return joined;
  }
}

/**
 * Normalised correlation (-1..1) of the piece at `template` with the pieces starting at first..last.
 * Both channels count, rather than their sum, which would be silent for a recording with one channel
 * inverted. A stride above 1 skips samples to save time.
 */
function similarities(
  { left, right, origin }: StereoBuffer,
  template: number,
  first: number,
  last: number,
  length: number,
  stride: number,
): Float64Array {
  const energyAt = (i: number) => left[i] * left[i] + right[i] * right[i];
  const a = template - origin;
  let templateEnergy = 0;
  let energy = 0;
  for (let i = 0; i < length; i++) {
    templateEnergy += energyAt(a + i);
    energy += energyAt(first - origin + i);
  }

  const result = new Float64Array(last - first + 1);
  for (let n = 0; n < result.length; n++) {
    const b = first - origin + n;
    let dot = 0;
    for (let i = 0; i < length; i += stride) {
      dot += left[a + i] * left[b + i] + right[a + i] * right[b + i];
    }
    result[n] = (dot * stride) / Math.sqrt(templateEnergy * Math.max(0, energy) + 1e-12);
    energy += energyAt(b + length) - energyAt(b);
  }
  return result;
}

function indexOfMax(scores: Float64Array, penalty: (index: number) => number): number {
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < scores.length; i++) {
    const score = scores[i] - penalty(i);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}
