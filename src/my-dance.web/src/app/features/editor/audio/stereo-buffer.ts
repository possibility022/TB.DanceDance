/** Planar 48 kHz stereo (or any rate before resampling): left and right, same length. */
export type StereoChunk = [left: Float32Array, right: Float32Array];

/**
 * Sliding window over an endless stereo stream. Positions are absolute frame numbers in the stream;
 * frame `p` is at `left[p - origin]`.
 */
export class StereoBuffer {
  left: Float32Array;
  right: Float32Array;
  origin = 0;
  end = 0;
  private start = 0;

  constructor(capacity = 16384) {
    this.left = new Float32Array(capacity);
    this.right = new Float32Array(capacity);
  }

  append([left, right]: StereoChunk): void {
    this.reserve(left.length);
    this.left.set(left, this.end - this.origin);
    this.right.set(right, this.end - this.origin);
    this.end += left.length;
  }

  appendSilence(frames: number): void {
    this.reserve(frames);
    const at = this.end - this.origin;
    this.left.fill(0, at, at + frames);
    this.right.fill(0, at, at + frames);
    this.end += frames;
  }

  /** Frames before `position` are no longer needed. They are dropped when room is needed. */
  discardBefore(position: number): void {
    this.start = Math.max(this.start, Math.min(position, this.end));
  }

  private reserve(frames: number): void {
    if (this.end - this.origin + frames <= this.left.length) return;
    const from = this.start - this.origin;
    const to = this.end - this.origin;
    // Keeping at least half of the buffer free makes moving the rest cheap on average.
    const needed = 2 * (to - from + frames);
    const capacity = Math.max(this.left.length, needed);
    const move = (old: Float32Array) => {
      if (capacity === old.length) return old.copyWithin(0, from, to);
      const bigger = new Float32Array(capacity);
      bigger.set(old.subarray(from, to));
      return bigger;
    };
    this.left = move(this.left);
    this.right = move(this.right);
    this.origin = this.start;
  }
}
