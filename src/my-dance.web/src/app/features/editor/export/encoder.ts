import { EncodedPacket } from '../media/media-types';
import { ExportError } from './messages';
import { Wake } from './wake';

/** Adds waiting for room and one kind of error to a WebCodecs encoder. */
export class Encoder<T extends VideoEncoder | AudioEncoder> {
  private readonly encoder: T;
  private readonly wake = new Wake();
  private failure: ExportError | null = null;

  constructor(
    create: (
      output: (chunk: EncodedVideoChunk | EncodedAudioChunk) => void,
      error: (error: DOMException) => void,
    ) => T,
    onPacket: (packet: EncodedPacket) => void,
    private readonly maxQueued: number,
  ) {
    this.encoder = create(
      (chunk) => onPacket(toPacket(chunk)),
      (error) => {
        this.failure ??= encoderFailure(error);
        this.wake.notify();
      },
    );
    this.encoder.addEventListener('dequeue', this.wake.notify);
  }

  use(action: (encoder: T) => void): void {
    if (this.failure) throw this.failure;
    try {
      action(this.encoder);
    } catch (error) {
      throw encoderFailure(error);
    }
  }

  async room(): Promise<void> {
    await this.wake.until(() => !!this.failure || this.encoder.encodeQueueSize < this.maxQueued);
    if (this.failure) throw this.failure;
  }

  async finish(): Promise<void> {
    try {
      await this.encoder.flush();
    } catch (error) {
      throw this.failure ?? encoderFailure(error);
    }
  }

  close(): void {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}

export function encoderFailure(error: unknown): ExportError {
  return new ExportError('encoder', 'The browser could not write the video', { cause: error });
}

function toPacket(chunk: EncodedVideoChunk | EncodedAudioChunk): EncodedPacket {
  const data = new Uint8Array(chunk.byteLength);
  chunk.copyTo(data);
  const { timestamp, duration, type } = chunk;
  return { data, timestamp, duration, isKey: type === 'key' };
}
