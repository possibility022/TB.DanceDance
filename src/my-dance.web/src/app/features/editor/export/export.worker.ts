import { HttpByteSource } from '../media/byte-source';
import { MediaError } from '../media/media-types';
import { openMedia } from '../media/open-media';
import { EditorProject } from '../model/project';
import { FromWorker, toExportError, ToWorker } from './messages';
import { exportProject } from './pipeline';

const PROGRESS_INTERVAL_MS = 100;

const urlRequests = new Map<number, (url: string | null) => void>();
let lastRequestId = 0;

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'start') {
    void run(data.project);
  } else {
    urlRequests.get(data.requestId)?.(data.url);
    urlRequests.delete(data.requestId);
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
    const openSource = async (sourceId: string, signal: AbortSignal) =>
      openMedia(await HttpByteSource.open({ url: () => requestUrl(sourceId), signal }), signal);
    send({ type: 'done', file: await exportProject(project, { openSource }, { onProgress }) });
  } catch (error) {
    const { code, message } = toExportError(error);
    send({ type: 'failed', code, message });
  }
}

/** Only the page can get a fresh access token, which is part of the address. */
async function requestUrl(sourceId: string): Promise<string> {
  const requestId = ++lastRequestId;
  const url = await new Promise<string | null>((resolve) => {
    urlRequests.set(requestId, resolve);
    send({ type: 'url-request', requestId, sourceId });
  });
  if (url === null) throw new MediaError('unauthorized', 'The session has expired');
  return url;
}
