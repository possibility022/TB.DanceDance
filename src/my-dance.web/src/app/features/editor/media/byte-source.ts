import { ByteSource, MediaError } from './media-types';

const BLOCK_SIZE = 1024 * 1024;
const MAX_CACHED_BLOCKS = 64;
const MAX_BLOCKS_PER_REQUEST = 4;
const MAX_RETRIES = 3;
const FIRST_RETRY_DELAY_MS = 300;

/** Reads a file that is already on this device. */
export class BlobByteSource implements ByteSource {
  readonly size: number;

  constructor(private readonly blob: Blob) {
    this.size = blob.size;
  }

  async read(offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array> {
    signal?.throwIfAborted();
    const buffer = await this.blob.slice(offset, offset + length).arrayBuffer();
    signal?.throwIfAborted();
    return new Uint8Array(buffer);
  }
}

/** Where to send a request. The access token goes in a header, so that it does not end up in server logs. */
export interface HttpRequestTarget {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** Asked before every request, because the access token expires. `renew` after a 401: get a new token. */
export type HttpTargetProvider = (renew: boolean) => Promise<HttpRequestTarget>;

export interface HttpByteSourceOptions {
  readonly target: HttpTargetProvider;
  /** Cancels opening only; later reads take their own signal. */
  readonly signal?: AbortSignal;
}

/** One request for neighbouring blocks, shared by every reader that needs any of them. */
interface Load {
  readonly firstBlock: number;
  readonly blockCount: number;
  readonly controller: AbortController;
  readonly data: Promise<Uint8Array>;
  readers: number;
}

/** Reads a remote file with HTTP range requests and keeps recently used blocks in memory. */
export class HttpByteSource implements ByteSource {
  /** In order of use, oldest first. */
  private readonly cache = new Map<number, Uint8Array>();
  private readonly loads = new Map<number, Load>();

  private constructor(
    private readonly target: HttpTargetProvider,
    readonly size: number,
    firstBlock: Uint8Array,
  ) {
    this.cache.set(0, firstBlock);
  }

  static async open({ target, signal }: HttpByteSourceOptions): Promise<HttpByteSource> {
    // CORS hides Content-Range, so the size comes from the Content-Length of a request without a
    // range. The rest of the body is dropped once the first block is in.
    return request(target, {}, signal, async (response) => {
      const header = response.headers.get('Content-Length');
      const size = Number(header);
      if (header === null || !Number.isSafeInteger(size) || size < 0) {
        await response.body?.cancel();
        throw new MediaError('network', 'The server did not tell the size of the file');
      }
      const firstBlock = await readBody(response, 0, Math.min(size, BLOCK_SIZE));
      return new HttpByteSource(target, size, firstBlock);
    });
  }

  async read(offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array> {
    signal?.throwIfAborted();
    const end = Math.min(offset + length, this.size);
    if (end <= offset) return new Uint8Array(0);

    const result = new Uint8Array(end - offset);
    const lastBlock = Math.floor((end - 1) / BLOCK_SIZE);
    for (
      let block = Math.floor(offset / BLOCK_SIZE);
      block <= lastBlock;
      block += MAX_BLOCKS_PER_REQUEST
    ) {
      const last = Math.min(block + MAX_BLOCKS_PER_REQUEST - 1, lastBlock);
      await this.copyBlocks(block, last, result, offset, signal);
    }
    return result;
  }

  /** Frees the memory of the cached blocks; they are downloaded again when needed. */
  forgetBlocks(): void {
    this.cache.clear();
  }

  private async copyBlocks(
    first: number,
    last: number,
    target: Uint8Array,
    targetOffset: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const loads = new Set<Load>();
    for (let block = first; block <= last; block++) {
      const cached = this.cache.get(block);
      if (cached) {
        this.remember(block, cached);
        copyOverlap(cached, block * BLOCK_SIZE, target, targetOffset);
      } else {
        loads.add(this.loads.get(block) ?? this.startLoad(block, last));
      }
    }
    await Promise.all(
      [...loads].map(async (load) => {
        const data = await this.join(load, signal);
        copyOverlap(data, load.firstBlock * BLOCK_SIZE, target, targetOffset);
      }),
    );
  }

  /** Requests `first` and the missing blocks right after it, up to `last`. */
  private startLoad(first: number, last: number): Load {
    let next = first + 1;
    while (next <= last && !this.cache.has(next) && !this.loads.has(next)) next++;

    const controller = new AbortController();
    const start = first * BLOCK_SIZE;
    const end = Math.min(next * BLOCK_SIZE, this.size);
    const load: Load = {
      firstBlock: first,
      blockCount: next - first,
      controller,
      readers: 0,
      data: request(
        this.target,
        { Range: `bytes=${start}-${end - 1}` },
        controller.signal,
        // A server without range support answers 200 with the whole file.
        (response) => readBody(response, response.status === 206 ? 0 : start, end - start),
      ).then(
        (data) => {
          this.forget(load);
          for (let i = 0; i < load.blockCount; i++) {
            // Copies, so that dropping one block frees its memory.
            this.remember(first + i, data.slice(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE));
          }
          return data;
        },
        (error: unknown) => {
          this.forget(load);
          throw error;
        },
      ),
    };
    for (let block = first; block < next; block++) this.loads.set(block, load);
    return load;
  }

  /** Waits for a load. It is only cancelled when nobody waits for it any more. */
  private async join(load: Load, signal?: AbortSignal): Promise<Uint8Array> {
    load.readers++;
    try {
      return await abortable(load.data, signal);
    } finally {
      if (--load.readers === 0) {
        this.forget(load);
        load.controller.abort();
      }
    }
  }

  private forget(load: Load): void {
    for (let i = 0; i < load.blockCount; i++) {
      const block = load.firstBlock + i;
      if (this.loads.get(block) === load) this.loads.delete(block);
    }
  }

  private remember(block: number, data: Uint8Array): void {
    this.cache.delete(block);
    this.cache.set(block, data);
    if (this.cache.size > MAX_CACHED_BLOCKS) {
      const [oldest] = this.cache.keys();
      this.cache.delete(oldest);
    }
  }
}

/** A failure that may go away when the request is repeated. */
class TemporaryError extends Error {}

async function request<T>(
  target: HttpTargetProvider,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  let renew = false;
  let renewed = false;
  for (let retries = 0; ;) {
    try {
      signal?.throwIfAborted();
      const { url, headers: auth } = await target(renew);
      renew = false;
      // The blocks are cached here; the browser would only keep a second copy.
      const response = await fetch(url, {
        headers: { ...auth, ...headers },
        signal,
        cache: 'no-store',
      });
      if (response.ok) return await consume(response);

      await response.body?.cancel();
      if (response.status === 401 && !renewed) {
        renew = renewed = true;
        continue;
      }
      throw statusError(response.status);
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof MediaError) throw error;
      if (retries >= MAX_RETRIES) {
        throw new MediaError('network', 'Could not read the file', { cause: error });
      }
      await delay(FIRST_RETRY_DELAY_MS * 2 ** retries, signal);
      retries++;
    }
  }
}

function statusError(status: number): Error {
  const message = `The server answered ${status}`;
  if (status >= 500) return new TemporaryError(message);
  if (status === 401 || status === 403) return new MediaError('unauthorized', message);
  if (status === 404) return new MediaError('not-found', message);
  return new MediaError('network', message);
}

/** Reads `length` bytes after skipping `skip`, then drops the rest of the body. */
async function readBody(response: Response, skip: number, length: number): Promise<Uint8Array> {
  const result = new Uint8Array(length);
  const reader = response.body?.getReader();
  let position = -skip;
  try {
    while (position < length) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) throw new TemporaryError('The response ended too early');
      copyOverlap(chunk.value, position, result, 0);
      position += chunk.value.length;
    }
  } finally {
    // Not awaited: cancelling a broken stream may reject, and nothing depends on it.
    reader?.cancel().catch(() => undefined);
  }
  return result;
}

/** Copies the part of `source` that falls inside `target`; offsets are positions in the file. */
function copyOverlap(
  source: Uint8Array,
  sourceOffset: number,
  target: Uint8Array,
  targetOffset: number,
): void {
  const start = Math.max(sourceOffset, targetOffset);
  const end = Math.min(sourceOffset + source.length, targetOffset + target.length);
  if (start < end) {
    target.set(source.subarray(start - sourceOffset, end - sourceOffset), start - targetOffset);
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return abortable(elapsed, signal).finally(() => clearTimeout(timer));
}
