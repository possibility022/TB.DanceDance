import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Clip } from '../model/project';
import { RefusalReason } from '../preview/preview-types';
import { RecordingAccess } from '../recording-access';
import { ExportService } from './export.service';
import { FromWorker, ToWorker } from './messages';
import { projectOf } from './test-projects';

class FakeWorker {
  onmessage: ((event: { data: FromWorker }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  readonly received: ToWorker[] = [];
  isTerminated = false;
  postMessage(message: ToWorker) {
    this.received.push(message);
  }
  terminate() {
    this.isTerminated = true;
  }
  send(data: FromWorker) {
    this.onmessage?.({ data });
  }
}

const worker = { current: new FakeWorker() };

@Injectable()
class TestExportService extends ExportService {
  protected override createWorker(): Worker {
    return worker.current as unknown as Worker;
  }
}

describe('ExportService', () => {
  const streamRequest = vi.fn();
  const whyRefused = vi.fn<(id: string) => Promise<RefusalReason>>();

  const start = (clips: Partial<Clip>[] = [{}]) => {
    worker.current = new FakeWorker();
    TestBed.configureTestingModule({
      providers: [
        { provide: ExportService, useClass: TestExportService },
        { provide: RecordingAccess, useValue: { streamRequest, whyRefused } },
      ],
    });
    const project = projectOf(clips);
    return { project, job: TestBed.inject(ExportService).start(project) };
  };

  it('sends the project and returns the file', async () => {
    const { project, job } = start();
    expect(worker.current.received).toEqual([{ type: 'start', project }]);
    expect([job.state(), job.progress(), job.secondsLeft()]).toEqual(['running', 0, null]);

    worker.current.send({ type: 'progress', value: 0.4 });
    expect(job.progress()).toBe(0.4);
    const file = new Blob(['x']);
    worker.current.send({ type: 'done', file });

    expect(await job.result).toBe(file);
    expect([job.state(), job.progress()]).toEqual(['done', 1]);
    expect(worker.current.isTerminated).toBe(true);
  });

  it('asks for a fresh request target every time, renewing the token when the worker asks', async () => {
    let calls = 0;
    streamRequest.mockImplementation(async (id, renew) => ({
      url: id,
      headers: { Authorization: `Bearer ${++calls}${renew ? 'r' : ''}` },
    }));
    start();
    worker.current.send({ type: 'target-request', requestId: 1, sourceId: 'a', renew: false });
    worker.current.send({ type: 'target-request', requestId: 2, sourceId: 'a', renew: true });
    await vi.waitFor(() => expect(worker.current.received).toHaveLength(3));
    expect(worker.current.received.slice(1)).toEqual([
      {
        type: 'target',
        requestId: 1,
        target: { url: 'a', headers: { Authorization: 'Bearer 1' } },
      },
      {
        type: 'target',
        requestId: 2,
        target: { url: 'a', headers: { Authorization: 'Bearer 2r' } },
      },
    ]);
  });

  it('tells the worker when there is no token', async () => {
    streamRequest.mockRejectedValue(new Error('signed out'));
    start();
    worker.current.send({ type: 'target-request', requestId: 7, sourceId: 'a', renew: false });
    await vi.waitFor(() =>
      expect(worker.current.received.at(-1)).toEqual({
        type: 'target',
        requestId: 7,
        target: null,
      }),
    );
  });

  it('stops the worker when cancelled', async () => {
    const { job } = start();
    job.cancel();
    expect(worker.current.isTerminated).toBe(true);
    expect(job.state()).toBe('cancelled');
    await expect(job.result).rejects.toMatchObject({ code: 'cancelled' });

    worker.current.send({ type: 'progress', value: 0.9 });
    expect(job.progress()).toBe(0);
  });

  it('passes on the kind of error', async () => {
    const { job } = start();
    worker.current.send({ type: 'failed', code: 'network', message: 'offline' });
    expect(job.state()).toBe('failed');
    await expect(job.result).rejects.toMatchObject({ code: 'network', message: 'offline' });
    job.cancel();
    expect(job.state()).toBe('failed');
  });

  it.each<[RefusalReason, string | undefined]>([
    ['not-found', 'b'],
    ['unauthorized', 'b'],
    ['network', undefined],
  ])('finds out which recording was refused, and why: %s', async (reason, sourceId) => {
    whyRefused.mockImplementation(async (id) => (id === 'b' ? reason : 'network'));
    const { job } = start([{}, { sourceId: 'b' }]);
    worker.current.send({ type: 'failed', code: 'unauthorized', message: '401' });
    await expect(job.result).rejects.toMatchObject({ code: reason, sourceId });
    expect(job.state()).toBe('failed');
  });

  it('notices a worker that breaks', async () => {
    const { job } = start();
    worker.current.onerror?.();
    await expect(job.result).rejects.toMatchObject({ code: 'unknown' });
    expect(worker.current.isTerminated).toBe(true);
  });

  it('fails when a message from the worker cannot be read', async () => {
    const { job } = start();
    worker.current.onmessageerror?.();
    await expect(job.result).rejects.toMatchObject({ code: 'unknown' });
    expect(job.state()).toBe('failed');
    expect(worker.current.isTerminated).toBe(true);
  });
});
