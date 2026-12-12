import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';

import { SharingWithType, UploadUrlResponse } from '../../../../core/api/api-models';
import { AccessService } from '../../../../core/api/access.service';
import { BlobUploadService } from '../../../../core/api/blob-upload.service';
import { UploadService } from '../../../../core/api/upload.service';
import { VideosService } from '../../../../core/api/videos.service';
import { PRIVATE_TARGET, UploadTarget } from '../../../upload/upload-targets';
import { ExportJob, ExportService } from '../../export/export.service';
import { ExportError, ExportErrorCode } from '../../export/messages';
import { addClip, addSource, createClip, createProject, renameProject } from '../../model/edits';
import { updateOutput } from '../../model/edits';
import { EditorProject, ProjectSource } from '../../model/project';
import { SaveFlow, videoFileName } from './save-flow';

const source = (id: string, recordedAt: string | null): ProjectSource => ({
  id,
  name: id,
  recordedAt,
  duration: 10,
  width: 1280,
  height: 720,
  hasAudio: true,
});

function testProject(): EditorProject {
  const first = source('first', '2024-03-13T18:02:29Z');
  const other = source('other', '2020-01-01T00:00:00Z');
  let project = createProject('p', '  Promenada: demo ');
  project = addSource(addSource(project, other), first);
  return addClip(addClip(project, createClip('c1', first)), createClip('c2', other));
}

const group: UploadTarget = {
  key: 'g:g1',
  label: 'Group: Salsa',
  type: SharingWithType.Group,
  sharedWith: 'g1',
};

const httpError = (status: number) => throwError(() => new HttpErrorResponse({ status }));

/** Lets promises that are already settled run their callbacks. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

function setUp() {
  const exports: { resolve: (file: Blob) => void; fail: (code: ExportErrorCode) => void }[] = [];
  const progress = signal(0);
  const cancelExport = vi.fn();
  const exporter = {
    start: vi.fn((_: EditorProject): ExportJob => {
      let resolve!: (file: Blob) => void;
      let reject!: (error: unknown) => void;
      const result = new Promise<Blob>((yes, no) => ([resolve, reject] = [yes, no]));
      exports.push({ resolve, fail: (code) => reject(new ExportError(code, 'x')) });
      const cancel = () => {
        cancelExport();
        reject(new ExportError('cancelled', 'x'));
      };
      return { state: signal('running'), progress, secondsLeft: signal(90), result, cancel };
    }),
  };
  let created = 0;
  const uploads = {
    produceUploadUrl: vi.fn((): Observable<UploadUrlResponse> =>
      of({ videoId: `v${++created}`, sas: `sas${created}` }),
    ),
    refreshUploadUrl: vi.fn((videoId: string): Observable<UploadUrlResponse> =>
      of({ videoId, sas: `${videoId}-fresh` }),
    ),
  };
  const blobs = { upload: vi.fn((_: string, __: File): Observable<number> => of(50, 100)) };
  const videos = { deleteVideo: vi.fn((_: string): Observable<void> => of(undefined)) };
  const access = { getMyAccess: vi.fn((): Observable<unknown> => of({})) };
  TestBed.configureTestingModule({
    providers: [
      SaveFlow,
      { provide: ExportService, useValue: exporter },
      { provide: UploadService, useValue: uploads },
      { provide: BlobUploadService, useValue: blobs },
      { provide: VideosService, useValue: videos },
      { provide: AccessService, useValue: access },
    ],
  });
  const flow = TestBed.inject(SaveFlow);
  const file = new Blob(['video']);
  /** Starts and lets the export succeed. */
  const save = async (project: EditorProject, target: UploadTarget | null = PRIVATE_TARGET) => {
    const run = flow.start({ project, target });
    exports.at(-1)?.resolve(file);
    await run;
  };
  return {
    flow,
    file,
    save,
    exports,
    progress,
    cancelExport,
    exporter,
    uploads,
    blobs,
    videos,
    access,
  };
}

describe('SaveFlow', () => {
  it('creates the video, then a recording, then uploads', async () => {
    const t = setUp();
    const project = testProject();
    const upload = new Subject<number>();
    t.blobs.upload.mockReturnValue(upload);

    const run = t.flow.start({ project, target: PRIVATE_TARGET });
    expect(t.flow.step()).toBe('creating');
    expect(t.flow.busy()).toBe(true);
    expect(t.flow.secondsLeft()).toBe(90);
    t.progress.set(0.429);
    expect(t.flow.percent()).toBe(42);
    expect(t.uploads.produceUploadUrl).not.toHaveBeenCalled();

    t.exports[0].resolve(t.file);
    await settle();
    expect(t.flow.step()).toBe('uploading');
    upload.next(80);
    expect(t.flow.percent()).toBe(80);
    expect(t.uploads.produceUploadUrl).toHaveBeenCalledWith({
      nameOfVideo: 'Promenada: demo',
      fileName: 'Promenada demo.webm',
      recordedTimeUtc: new Date('2024-03-13T18:02:29Z'),
      sharingWithType: SharingWithType.Private,
      sharedWith: undefined,
    });
    const [sas, file] = t.blobs.upload.mock.calls[0];
    expect(sas).toBe('sas1');
    expect([file.name, file.type, file.size]).toEqual(['Promenada demo.webm', 'video/webm', 5]);

    upload.complete();
    await run;
    expect(t.flow.step()).toBe('done');
    expect(t.flow.busy()).toBe(false);
    TestBed.resetTestingModule();
    expect(t.videos.deleteVideo).not.toHaveBeenCalled();
  });

  it('sends the group and leaves out an unknown date', async () => {
    const t = setUp();
    const project = testProject();
    const sources = project.sources.map((s) => ({ ...s, recordedAt: null }));
    await t.save({ ...project, sources }, group);
    expect(t.uploads.produceUploadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        sharingWithType: SharingWithType.Group,
        sharedWith: 'g1',
        recordedTimeUtc: undefined,
      }),
    );
  });

  it('only creates the file when there is no target', async () => {
    const t = setUp();
    await t.save(testProject(), null);
    expect(t.flow.step()).toBe('done');
    expect(t.flow.finishedFile()).toBe(t.file);
    expect(t.uploads.produceUploadUrl).not.toHaveBeenCalled();
  });

  it.each<[ExportErrorCode, RegExp, boolean]>([
    ['network', /internet connection/, false],
    ['unauthorized', /Sign in again/, true],
    ['not-found', /no longer available/, false],
    ['corrupt', /can’t be read/, false],
    ['encoder', /720p, or use another browser/, false],
    ['unknown', /memory/, false],
  ])('explains the export error "%s"', async (code, message, signedOut) => {
    const t = setUp();
    const run = t.flow.start({ project: testProject(), target: PRIVATE_TARGET });
    t.exports[0].fail(code);
    await run;
    expect(t.flow.step()).toBe('failed');
    expect(t.flow.problem()?.message).toMatch(message);
    expect(t.flow.problem()?.signedOut).toBe(signedOut);
    expect(t.flow.finishedFile()).toBeNull();
    expect(t.uploads.produceUploadUrl).not.toHaveBeenCalled();
  });

  describe('after a failed upload', () => {
    async function failedUpload() {
      const t = setUp();
      const project = testProject();
      t.blobs.upload.mockReturnValueOnce(throwError(() => new Error('network')));
      await t.save(project);
      expect(t.flow.step()).toBe('failed');
      expect(t.flow.finishedFile()).toBe(t.file);
      return { ...t, project };
    }

    it('tries again with the same file and the same recording', async () => {
      const t = await failedUpload();
      await t.flow.retry();
      expect(t.flow.step()).toBe('done');
      expect(t.exporter.start).toHaveBeenCalledTimes(1);
      expect(t.uploads.produceUploadUrl).toHaveBeenCalledTimes(1);
      expect(t.uploads.refreshUploadUrl).toHaveBeenCalledWith('v1');
      expect(t.blobs.upload.mock.calls[1][0]).toBe('v1-fresh');
      expect(t.videos.deleteVideo).not.toHaveBeenCalled();
    });

    // 401 is what servers before the fix answer for an unknown recording, while signed in.
    it.each([401, 403, 404])(
      'makes a new recording when the first is gone (%i)',
      async (status) => {
        const t = await failedUpload();
        t.uploads.refreshUploadUrl.mockReturnValueOnce(httpError(status));
        await t.flow.retry();
        expect(t.flow.step()).toBe('done');
        expect(t.blobs.upload.mock.calls[1][0]).toBe('sas2');
        expect(t.exporter.start).toHaveBeenCalledTimes(1);
        expect(t.videos.deleteVideo).not.toHaveBeenCalled();
      },
    );

    it('is done when the upload before had gone through after all (409)', async () => {
      const t = await failedUpload();
      t.uploads.refreshUploadUrl.mockReturnValueOnce(httpError(409));
      await t.flow.retry();
      expect(t.flow.step()).toBe('done');
      expect(t.uploads.produceUploadUrl).toHaveBeenCalledTimes(1);
      expect(t.blobs.upload).toHaveBeenCalledTimes(1);
      TestBed.resetTestingModule();
      expect(t.videos.deleteVideo).not.toHaveBeenCalled();
    });

    it('keeps the recording when signed out, and uses it after signing in', async () => {
      const t = await failedUpload();
      t.uploads.refreshUploadUrl.mockReturnValueOnce(httpError(401));
      t.access.getMyAccess.mockReturnValueOnce(httpError(401));
      await t.flow.retry();
      expect(t.flow.step()).toBe('failed');
      expect(t.flow.problem()?.signedOut).toBe(true);
      expect(t.videos.deleteVideo).not.toHaveBeenCalled();
      expect(t.uploads.produceUploadUrl).toHaveBeenCalledTimes(1);

      await t.flow.retry();
      expect(t.flow.step()).toBe('done');
      expect(t.blobs.upload.mock.calls[1][0]).toBe('v1-fresh');
    });

    it('deletes the empty recording before signing in again', async () => {
      const t = await failedUpload();
      await t.flow.discardBeforeLeaving();
      expect(t.videos.deleteVideo).toHaveBeenCalledExactlyOnceWith('v1');
    });

    it('does not wait long for a deletion before signing in again', async () => {
      vi.useFakeTimers();
      try {
        const t = await failedUpload();
        t.videos.deleteVideo.mockReturnValueOnce(NEVER);
        const leaving = t.flow.discardBeforeLeaving();
        await vi.advanceTimersByTimeAsync(2000);
        await leaving;
        expect(t.videos.deleteVideo).toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the recording for later when the connection is still down', async () => {
      const t = await failedUpload();
      t.uploads.refreshUploadUrl.mockReturnValueOnce(httpError(0));
      await t.flow.retry();
      expect(t.flow.problem()?.message).toMatch(/interrupted/);
      await t.flow.retry();
      expect(t.flow.step()).toBe('done');
      expect(t.uploads.produceUploadUrl).toHaveBeenCalledTimes(1);
    });

    it('replaces the recording when the name or place changes, with the same file', async () => {
      const t = await failedUpload();
      t.flow.reset();
      await t.flow.start({ project: renameProject(t.project, 'Other name'), target: group });
      expect(t.videos.deleteVideo).toHaveBeenCalledExactlyOnceWith('v1');
      expect(t.blobs.upload.mock.calls[1][0]).toBe('sas2');
      expect(t.exporter.start).toHaveBeenCalledTimes(1);
    });

    it('does not reuse the file after the edit has changed', async () => {
      const t = await failedUpload();
      await t.save(updateOutput(t.project, { quality: 1080 }));
      expect(t.exporter.start).toHaveBeenCalledTimes(2);
      expect(t.flow.step()).toBe('done');
    });

    it('creates the file again when the browser has lost it', async () => {
      const t = setUp();
      const lost = Object.assign(new Error(), { name: 'NotReadableError' });
      t.blobs.upload.mockReturnValueOnce(throwError(() => lost));
      await t.save(testProject());
      expect(t.flow.problem()?.message).toMatch(/storage is full/);
      expect(t.flow.finishedFile()).toBeNull();
      const run = t.flow.retry();
      t.exports[1].resolve(t.file);
      await run;
      expect(t.flow.step()).toBe('done');
      expect(t.uploads.produceUploadUrl).toHaveBeenCalledTimes(1);
    });

    it('deletes the empty recording when the page is left', async () => {
      const t = await failedUpload();
      TestBed.resetTestingModule();
      expect(t.videos.deleteVideo).toHaveBeenCalledExactlyOnceWith('v1');
    });
  });

  it.each([
    [PRIVATE_TARGET, 401, true, /You are signed out/],
    [group, 401, true, /lost access/],
    [group, 500, false, /in a moment/],
    [group, 0, false, /internet connection/],
  ])('explains a refused recording (%#)', async (target, status, signedOut, message) => {
    const t = setUp();
    t.uploads.produceUploadUrl.mockReturnValueOnce(httpError(status));
    await t.save(testProject(), target);
    expect(t.flow.problem()).toMatchObject({ signedOut });
    expect(t.flow.problem()?.message).toMatch(message);
    expect(t.flow.finishedFile()).toBe(t.file);
  });

  describe('cancel', () => {
    it('stops the export', async () => {
      const t = setUp();
      const run = t.flow.start({ project: testProject(), target: PRIVATE_TARGET });
      t.flow.cancel();
      expect(t.flow.step()).toBe('form');
      expect(t.cancelExport).toHaveBeenCalled();
      await run;
      expect(t.flow.step()).toBe('form');
      expect(t.videos.deleteVideo).not.toHaveBeenCalled();
    });

    it('stops the upload, deletes the recording and keeps the file', async () => {
      const t = setUp();
      let stopped = false;
      t.blobs.upload.mockReturnValueOnce(new Observable(() => () => (stopped = true)));
      t.videos.deleteVideo.mockReturnValueOnce(httpError(500));
      const project = testProject();
      const run = t.save(project);
      await settle();
      expect(t.flow.step()).toBe('uploading');
      t.flow.cancel();
      await run;
      expect(stopped).toBe(true);
      expect(t.flow.step()).toBe('form');
      expect(t.videos.deleteVideo).toHaveBeenCalledExactlyOnceWith('v1');

      await t.flow.start({ project, target: PRIVATE_TARGET });
      expect(t.flow.step()).toBe('done');
      expect(t.exporter.start).toHaveBeenCalledTimes(1);
      expect(t.uploads.produceUploadUrl).toHaveBeenCalledTimes(2);
    });

    it('deletes a recording that the server creates after the cancel', async () => {
      const t = setUp();
      const late = new Subject<UploadUrlResponse>();
      t.uploads.produceUploadUrl.mockReturnValueOnce(late);
      const project = testProject();
      const run = t.save(project);
      await settle();
      t.flow.cancel();
      expect(t.videos.deleteVideo).not.toHaveBeenCalled();

      // The next save is already uploading when the answer arrives.
      t.blobs.upload.mockReturnValueOnce(NEVER);
      void t.flow.start({ project, target: PRIVATE_TARGET });
      await settle();
      late.next({ videoId: 'late', sas: 'late-sas' });
      await run;
      expect(t.videos.deleteVideo).toHaveBeenCalledExactlyOnceWith('late');
      expect(t.flow.step()).toBe('uploading');
      t.flow.cancel();
      expect(t.videos.deleteVideo).toHaveBeenLastCalledWith('v1');
    });
  });

  it.each([
    ['Zażółć gęślą', 'Zażółć gęślą.webm'],
    ['a/b\\c:d*e?f"g<h>i|j', 'a b c d e f g h i j.webm'],
    ['..hidden. ', 'hidden.webm'],
    ['???', 'video.webm'],
  ])('makes a file name of "%s"', (name, expected) => {
    expect(videoFileName(name)).toBe(expected);
  });
});
