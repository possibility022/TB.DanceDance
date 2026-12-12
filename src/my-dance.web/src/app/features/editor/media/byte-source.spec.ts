import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlobByteSource, HttpByteSource } from './byte-source';

const MIB = 1024 * 1024;

/** Different in every block, so that mixed-up offsets are noticed. */
function testFile(size: number): Uint8Array {
  return Uint8Array.from({ length: size }, (_, i) => (i * 7 + (i >> 12)) & 0xff);
}

interface Call {
  readonly url: string;
  readonly range: string | null;
  readonly authorization: string | null;
  readonly signal: AbortSignal | null | undefined;
}

/** A fetch that serves one file. `intercept` may answer, throw or wait instead. */
function serve(
  file: Uint8Array,
  options: {
    ranges?: boolean;
    contentLength?: boolean;
    intercept?: (call: Call, index: number) => Response | Promise<Response | null> | null;
  } = {},
): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const sent = new Headers(init.headers);
    const range = sent.get('Range');
    const call = { url, range, authorization: sent.get('Authorization'), signal: init.signal };
    calls.push(call);
    init.signal?.throwIfAborted();
    const instead = await options.intercept?.(call, calls.length - 1);
    if (instead) return instead;
    const match = options.ranges === false ? null : /bytes=(\d+)-(\d+)/.exec(range ?? '');
    const body = match ? file.slice(Number(match[1]), Number(match[2]) + 1) : file.slice();
    const headers = new Headers();
    if (options.contentLength !== false) headers.set('Content-Length', String(body.length));
    return new Response(chunked(body), { status: match ? 206 : 200, headers });
  });
  return calls;
}

function chunked(body: Uint8Array): ReadableStream<Uint8Array> {
  let pos = 0;
  return new ReadableStream({
    pull(controller) {
      if (pos >= body.length) return controller.close();
      controller.enqueue(body.slice(pos, pos + 300_000));
      pos += 300_000;
    },
  });
}

const target = async () => ({ url: 'https://api/video', headers: {} });

/** toEqual is slow for megabytes. */
function expectSame(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.length).toBe(expected.length);
  expect(actual.every((byte, i) => byte === expected[i])).toBe(true);
}

describe('BlobByteSource', () => {
  it('shortens reads past the end', async () => {
    const source = new BlobByteSource(new Blob([Uint8Array.of(1, 2, 3)]));
    expect(source.size).toBe(3);
    expect([...(await source.read(1, 10))]).toEqual([2, 3]);
    expect((await source.read(5, 10)).length).toBe(0);
  });
});

describe('HttpByteSource', () => {
  const file = testFile(6 * MIB + 1234);

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('takes the size from the first answer and keeps its first block', async () => {
    const calls = serve(file);
    const source = await HttpByteSource.open({ target });
    expect(source.size).toBe(file.length);
    expectSame(await source.read(10, 1000), file.subarray(10, 1010));
    expect(calls.map((call) => call.range)).toEqual([null]);
  });

  it('merges neighbouring blocks, up to a limit, and shortens reads past the end', async () => {
    const calls = serve(file);
    const source = await HttpByteSource.open({ target });
    expectSame(await source.read(MIB - 5, 100 * MIB), file.subarray(MIB - 5));
    expect(calls.slice(1).map((call) => call.range)).toEqual([
      `bytes=${MIB}-${4 * MIB - 1}`,
      `bytes=${4 * MIB}-${file.length - 1}`,
    ]);
    expectSame(await source.read(2 * MIB + 1, 5), file.subarray(2 * MIB + 1, 2 * MIB + 6));
    expect((await source.read(file.length, 10)).length).toBe(0);
    expect(calls.length).toBe(3);
  });

  it('forgets the blocks that were not used for the longest time', async () => {
    const big = new Uint8Array(66 * MIB);
    const calls = serve(big);
    const source = await HttpByteSource.open({ target });
    for (let block = 1; block < 66; block++) {
      await source.read(0, 1);
      await source.read(block * MIB, 1);
    }
    const before = calls.length;
    await source.read(0, 1);
    await source.read(65 * MIB, 1);
    expect(calls.length).toBe(before);
    await source.read(MIB, 1);
    expect(calls.length).toBe(before + 1);
  });

  it('downloads blocks again after forgetting them', async () => {
    const calls = serve(file);
    const source = await HttpByteSource.open({ target });
    await source.read(MIB, 1);
    await source.read(MIB, 1);
    expect(calls.length).toBe(2);
    source.forgetBlocks();
    expectSame(await source.read(MIB, 5), file.subarray(MIB, MIB + 5));
    expect(calls.length).toBe(3);
  });

  it('shares a running request between readers', async () => {
    const calls = serve(file);
    const source = await HttpByteSource.open({ target });
    const [a, b] = await Promise.all([source.read(MIB, 3 * MIB), source.read(2 * MIB, 10)]);
    expectSame(a, file.subarray(MIB, 4 * MIB));
    expectSame(b, file.subarray(2 * MIB, 2 * MIB + 10));
    expect(calls.length).toBe(2);
  });

  it('sends the token in a header, never in the address', async () => {
    let token = 0;
    const calls = serve(file);
    const source = await HttpByteSource.open({
      target: async () => ({
        url: 'https://api/videos/b1/stream',
        headers: { Authorization: `Bearer t${++token}` },
      }),
    });
    await source.read(0, file.length);
    expect(calls.length).toBe(3);
    for (const call of calls) expect(call.url).not.toContain('token=');
    expect(calls.map((call) => call.authorization)).toEqual([
      'Bearer t1',
      'Bearer t2',
      'Bearer t3',
    ]);
  });

  it('asks for a renewed token after a 401, once', async () => {
    const asked: boolean[] = [];
    const calls = serve(file, {
      intercept: (_, index) => (index === 2 ? new Response(null, { status: 401 }) : null),
    });
    const source = await HttpByteSource.open({
      target: async (renew) => {
        asked.push(renew);
        return { url: 'https://api/video', headers: { Authorization: `Bearer ${asked.length}` } };
      },
    });
    await source.read(MIB, 1);
    expectSame(await source.read(4 * MIB, 5), file.subarray(4 * MIB, 4 * MIB + 5));
    expect(asked).toEqual([false, false, false, true]);
    expect(calls.map((call) => call.authorization)).toEqual([
      'Bearer 1',
      'Bearer 2',
      'Bearer 3',
      'Bearer 4',
    ]);
  });

  it.each([
    [401, 'unauthorized', 2],
    [403, 'unauthorized', 1],
    [404, 'not-found', 1],
    [416, 'network', 1],
    [503, 'network', 4],
  ])('maps status %i to %s', async (status, code, requests) => {
    const calls = serve(file, { intercept: () => new Response(null, { status }) });
    await expect(HttpByteSource.open({ target })).rejects.toMatchObject({
      name: 'MediaError',
      code,
    });
    expect(calls.length).toBe(requests);
  });

  it('retries server errors, network errors and answers that end too early', async () => {
    const calls = serve(file, {
      intercept: (_, index) => {
        if (index === 1) return new Response(null, { status: 502 });
        if (index === 2) throw new TypeError('Failed to fetch');
        if (index === 3) return new Response(new Uint8Array(10), { status: 206 });
        return null;
      },
    });
    const source = await HttpByteSource.open({ target });
    expectSame(await source.read(MIB, 10), file.subarray(MIB, MIB + 10));
    expect(calls.length).toBe(5);
  });

  it('can read again after a failure', async () => {
    let broken = false;
    serve(file, { intercept: () => (broken ? new Response(null, { status: 404 }) : null) });
    const source = await HttpByteSource.open({ target });
    broken = true;
    await expect(source.read(MIB, 1)).rejects.toMatchObject({ code: 'not-found' });
    broken = false;
    expectSame(await source.read(MIB, 1), file.subarray(MIB, MIB + 1));
  });

  it('finds the right bytes when the server ignores ranges', async () => {
    serve(file, { ranges: false });
    const source = await HttpByteSource.open({ target });
    expectSame(await source.read(3 * MIB + 7, MIB), file.subarray(3 * MIB + 7, 4 * MIB + 7));
  });

  it('fails when the size is unknown', async () => {
    serve(file, { contentLength: false });
    await expect(HttpByteSource.open({ target })).rejects.toMatchObject({ code: 'network' });
  });

  describe('abort', () => {
    /** Holds back range requests until `release` is called. */
    function serveSlowly() {
      let release = (): void => undefined;
      const released = new Promise<void>((resolve) => (release = resolve));
      const calls = serve(file, {
        intercept: ({ range, signal }) =>
          range === null
            ? null
            : new Promise((resolve, reject) => {
                signal?.addEventListener('abort', () => reject(signal.reason));
                void released.then(() => resolve(null));
              }),
      });
      return { calls, release };
    }

    it('does not disturb another reader of the same blocks', async () => {
      const { calls, release } = serveSlowly();
      const source = await HttpByteSource.open({ target });
      const controller = new AbortController();
      const aborted = source.read(MIB, 10, controller.signal);
      const other = source.read(MIB, 10);
      controller.abort();
      await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
      release();
      expectSame(await other, file.subarray(MIB, MIB + 10));
      expect(calls.length).toBe(2);
    });

    it('stops the request when nobody waits, and the blocks can be read later', async () => {
      const { calls, release } = serveSlowly();
      const source = await HttpByteSource.open({ target });
      const controller = new AbortController();
      const aborted = source.read(MIB, 10, controller.signal);
      await vi.waitFor(() => expect(calls.length).toBe(2));
      controller.abort();
      await expect(aborted).rejects.toMatchObject({ name: 'AbortError' });
      expect(calls[1].signal?.aborted).toBe(true);
      release();
      expectSame(await source.read(MIB, 10), file.subarray(MIB, MIB + 10));
    });

    it('works while opening and between retries', async () => {
      serve(file, { intercept: () => new Response(null, { status: 500 }) });
      const controller = new AbortController();
      const opening = HttpByteSource.open({ target, signal: controller.signal });
      controller.abort();
      await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    });
  });
});
