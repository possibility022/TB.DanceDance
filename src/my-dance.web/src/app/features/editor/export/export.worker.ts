import { HttpByteSource, HttpRequestTarget } from '../media/byte-source';
import { MediaError } from '../media/media-types';
import { openMedia } from '../media/open-media';
import { EditorProject } from '../model/project';
import { FromWorker, toExportError, ToWorker } from './messages';
import { exportProject } from './pipeline';

const PROGRESS_INTERVAL_MS = 100;

const targetRequests = new Map<number, (target: HttpRequestTarget | null) => void>();
let lastRequestId = 0;

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') {
    void run(data.project);
  } else {
    targetRequests.get(data.requestId)?.(data.target);
    targetRequests.delete(data.requestId);
  }
});

function send(message: FromWorker): void {
  postMessage(message);
}

async function run(project: EditorProject): Promise<void> {
  let lastReport = 0;
  const onProgress = (value: number) => {
    if (performance.now() - lastReport < PROGRESS_INTERVAL_MS) return;
    lastReport = performance.now();
    send({ type: 'progress', value });
  };
  try {
    const files = new Map<string, HttpByteSource>();
    const openSource = async (sourceId: string, signal: AbortSignal) => {
      const target = (renew: boolean) => requestTarget(sourceId, renew);
      const file = await HttpByteSource.open({ target, signal });
      files.set(sourceId, file);
      return openMedia(file, signal);
    };
    const cool = (sourceId: string) => files.get(sourceId)?.forgetBlocks();
    const close = (sourceId: string) => files.delete(sourceId);
    const file = await exportProject(project, { openSource, cool, close }, { onProgress });
    send({ type: 'done', file });
  } catch (error) {
    const { code, message } = toExportError(error);
    send({ type: 'failed', code, message });
  }
}

/** Only the page can get a fresh access token. */
async function requestTarget(sourceId: string, renew: boolean): Promise<HttpRequestTarget> {
  const requestId = ++lastRequestId;
  const target = await new Promise<HttpRequestTarget | null>((resolve) => {
    targetRequests.set(requestId, resolve);
    send({ type: 'target-request', requestId, sourceId, renew });
  });
  if (target === null) throw new MediaError('unauthorized', 'The session has expired');
  return target;
}
