import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';

import { AccessService } from '../../../../core/api/access.service';
import { UploadUrlResponse } from '../../../../core/api/api-models';
import { BlobUploadService } from '../../../../core/api/blob-upload.service';
import { UploadService } from '../../../../core/api/upload.service';
import { VideosService } from '../../../../core/api/videos.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { ExportJob, ExportService } from '../../export/export.service';
import { ExportError, ExportErrorCode } from '../../export/messages';
import { ExportSupport } from '../../export/support';
import { addClip, addSource, createClip, createProject } from '../../model/edits';
import { EditorProject } from '../../model/project';
import { stubBrowser } from '../testing/editor-fixture';
import { EXPORT_SUPPORT_CHECK, SaveDialog } from './save-dialog';

const source = {
  id: 's1',
  name: 'Lesson',
  recordedAt: '2024-03-13T18:02:29Z',
  duration: 12.4,
  width: 1280,
  height: 720,
  hasAudio: true,
};
const empty = createProject('p', 'Promenada');
const project = addClip(addSource(empty, source), createClip('c1', source));

interface Options {
  project?: EditorProject;
  support?: ExportSupport;
  upload?: () => Observable<number>;
  flush?: () => Promise<boolean>;
  getMyAccess?: () => Observable<unknown>;
}

async function setUp(options: Options = {}) {
  let finish!: { resolve: (file: Blob) => void; fail: (code: ExportErrorCode) => void };
  const progress = signal(0);
  const secondsLeft = signal<number | null>(null);
  const exporter = {
    start: vi.fn((_: EditorProject): ExportJob => {
      const result = new Promise<Blob>((resolve, reject) => {
        finish = { resolve, fail: (code) => reject(new ExportError(code, 'x', {}, source.id)) };
      });
      const cancel = () => finish.fail('cancelled');
      return { state: signal('running'), progress, secondsLeft, result, cancel };
    }),
  };
  const uploads = {
    produceUploadUrl: vi.fn((): Observable<UploadUrlResponse> => of({ videoId: 'v', sas: 's' })),
    refreshUploadUrl: vi.fn((): Observable<UploadUrlResponse> => of({ videoId: 'v', sas: 's' })),
  };
  const blobs = { upload: vi.fn(options.upload ?? (() => of(100))) };
  const videos = { deleteVideo: vi.fn(() => of(undefined)) };
  const auth = { login: vi.fn() };
  const assigned = {
    groups: [{ id: 'g1', name: 'Salsa' }],
    events: [{ id: 'e1', name: 'Gala' }],
  };
  const support = options.support ?? { supported: true, videoCodec: 'vp9', audio: true };
  TestBed.configureTestingModule({
    imports: [SaveDialog],
    providers: [
      provideRouter([]),
      { provide: ExportService, useValue: exporter },
      { provide: UploadService, useValue: uploads },
      { provide: BlobUploadService, useValue: blobs },
      { provide: VideosService, useValue: videos },
      { provide: AuthService, useValue: auth },
      {
        provide: AccessService,
        useValue: { getMyAccess: options.getMyAccess ?? (() => of({ assigned })) },
      },
      { provide: EXPORT_SUPPORT_CHECK, useValue: async () => support },
    ],
  });
  const fixture: ComponentFixture<SaveDialog> = TestBed.createComponent(SaveDialog);
  const root: HTMLElement = fixture.nativeElement;
  document.body.append(root);

  const changes: EditorProject[] = [];
  const closed = vi.fn();
  fixture.componentInstance.projectChange.subscribe((changed) => {
    changes.push(changed);
    fixture.componentRef.setInput('project', changed);
  });
  fixture.componentInstance.closed.subscribe(() => {
    closed();
    fixture.componentRef.setInput('open', false);
  });
  const flush = vi.fn(options.flush ?? (async () => true));
  fixture.componentRef.setInput('project', options.project ?? project);
  fixture.componentRef.setInput('flush', flush);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const open = async () => {
    fixture.componentRef.setInput('open', true);
    await settle();
  };
  await settle();

  const button = (text: string) =>
    [...root.querySelectorAll<HTMLElement>('button, a')].find(
      (element) => element.textContent?.trim() === text,
    );
  const click = async (text: string) => {
    const target = button(text);
    if (!target) throw new Error(`No button "${text}" in: ${root.textContent}`);
    target.click();
    await settle();
  };
  const choose = (id: string, value: string) => {
    const field = root.querySelector<HTMLInputElement | HTMLSelectElement>(`#save-dialog-${id}`);
    if (!field) throw new Error(`No field ${id}`);
    if (field instanceof HTMLSelectElement) {
      field.selectedIndex = [...field.options].findIndex((o) => o.text.trim() === value);
    } else {
      field.value = value;
    }
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
  };
  const text = () => root.textContent?.replace(/\s+/g, ' ') ?? '';
  return {
    ...{ fixture, root, changes, closed, flush, settle, open, button, click, choose, text },
    ...{ exporter, uploads, blobs, videos, auth, progress, secondsLeft },
    finish: async (outcome: Blob | ExportErrorCode = new Blob(['video'])) => {
      if (outcome instanceof Blob) finish.resolve(outcome);
      else finish.fail(outcome);
      await settle();
    },
  };
}

describe('SaveDialog', () => {
  let downloads: string[];

  beforeEach(() => {
    downloads = [];
    stubBrowser();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
  });

  afterEach(() => {
    document.querySelectorAll('body > *').forEach((element) => element.remove());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the name, places, length and size of the edit', async () => {
    const t = await setUp();
    await t.open();
    expect(t.root.querySelector<HTMLInputElement>('#save-dialog-name')?.value).toBe('Promenada');
    const places = t.root.querySelectorAll('#save-dialog-target option');
    expect([...places].map((option) => option.textContent?.trim())).toEqual([
      'Private library',
      'Group: Salsa',
      'Event: Gala',
    ]);
    expect(t.text()).toMatch(/Length 0:12\.4, about \d+\.\d MB/);
  });

  it('saves with the chosen name, place and settings', async () => {
    const t = await setUp();
    await t.open();
    t.choose('name', '  New name ');
    t.choose('target', 'Group: Salsa');
    t.choose('quality', '1080p');
    t.choose('fps', '60 per second');
    t.choose('aspect', '1:1 square');
    expect(t.changes).toEqual([]);
    await t.click('Save to Dance Dance');

    expect(t.changes).toEqual([
      { ...project, name: 'New name', output: { aspect: '1:1', quality: 1080, fps: 60 } },
    ]);
    expect(t.flush).toHaveBeenCalled();
    expect(t.exporter.start).toHaveBeenCalledWith(t.changes[0]);

    t.progress.set(0.42);
    t.secondsLeft.set(65);
    await t.settle();
    expect(t.text()).toContain('Creating video 42%, about 1 min left');
    expect(t.text()).toContain('Keep this tab open.');

    await t.finish();
    expect(t.uploads.produceUploadUrl).toHaveBeenCalledWith(
      expect.objectContaining({ nameOfVideo: 'New name', sharedWith: 'g1' }),
    );
    expect(t.text()).toContain('appears in the group “Salsa”');
    expect(t.button('Go to lesson recordings')?.getAttribute('href')).toBe('/videos');
    expect(downloads).toEqual([]);
    await t.click('Download a copy');
    expect(downloads).toEqual(['New name.webm']);
  });

  it('does not report a change when nothing was changed', async () => {
    const t = await setUp();
    await t.open();
    await t.click('Save to Dance Dance');
    await t.finish();
    expect(t.changes).toEqual([]);
    expect(t.button('Go to my recordings')?.getAttribute('href')).toBe('/videos/my');
  });

  it('only downloads', async () => {
    const t = await setUp();
    await t.open();
    await t.click('Download only');
    await t.finish();
    expect(t.uploads.produceUploadUrl).not.toHaveBeenCalled();
    expect(downloads).toEqual(['Promenada.webm']);
    expect(t.text()).toContain('Video ready');
  });

  it.each([
    ['  abc ', 'at least 5 characters'],
    ['x'.repeat(101), 'at most 100 characters'],
  ])('asks for a better name than "%s"', async (name, message) => {
    const t = await setUp();
    await t.open();
    t.choose('name', name);
    await t.click('Save to Dance Dance');
    expect(t.exporter.start).not.toHaveBeenCalled();
    expect(t.text()).toContain(message);
    expect(document.activeElement?.id).toBe('save-dialog-name');
    expect(document.activeElement?.getAttribute('aria-invalid')).toBe('true');
  });

  it('offers nothing to save for an empty edit', async () => {
    const t = await setUp({ project: empty });
    await t.open();
    expect(t.text()).toContain('nothing to save yet');
    expect((t.button('Save to Dance Dance') as HTMLButtonElement).disabled).toBe(true);
  });

  it('says what the browser cannot do', async () => {
    const none = await setUp({ support: { supported: false, reason: 'x' } });
    await none.open();
    expect(none.text()).toContain('Your browser can’t create videos');
    none.choose('quality', '1080p');
    await none.settle();
    expect(none.text()).toContain('Choose 720p and 30 frames');
    expect((none.button('Download only') as HTMLButtonElement).disabled).toBe(true);

    TestBed.resetTestingModule();
    const silent = await setUp({ support: { supported: true, videoCodec: 'vp8', audio: false } });
    await silent.open();
    expect(silent.text()).toContain('the video will be silent');
  });

  it('keeps the private library when places cannot be loaded', async () => {
    const t = await setUp({ getMyAccess: () => throwError(() => new Error('x')) });
    await t.open();
    expect(t.text()).toContain('groups and events couldn’t be loaded');
    expect(t.root.querySelectorAll('#save-dialog-target option').length).toBe(1);
  });

  it('cannot be closed or left while it is working, except with Cancel', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const t = await setUp({ upload: () => NEVER });
    const dialog = t.fixture.componentInstance;
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await t.open();
    expect(unload()).toBe(false);
    expect(dialog.confirmLeave()).toBe(true);

    await t.click('Save to Dance Dance');
    await t.finish();
    expect(t.text()).toContain('Uploading 0%');
    expect(dialog.busy()).toBe(true);
    expect(unload()).toBe(true);
    const modal = t.root.querySelector('dialog');
    modal?.dispatchEvent(new Event('cancel', { cancelable: true }));
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    modal?.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(t.closed).not.toHaveBeenCalled();
    t.root.querySelector<HTMLElement>('[aria-label="Close dialog"]')?.click();
    expect(t.closed).not.toHaveBeenCalled();
    expect(dialog.confirmLeave()).toBe(false);
    expect(dialog.busy()).toBe(true);

    confirm.mockReturnValue(true);
    expect(dialog.confirmLeave()).toBe(true);
    expect(dialog.busy()).toBe(false);
    expect(t.videos.deleteVideo).toHaveBeenCalledWith('v');
  });

  it('goes back to the form on Cancel', async () => {
    const t = await setUp();
    await t.open();
    await t.click('Save to Dance Dance');
    await t.click('Cancel');
    expect(t.text()).toContain('Save to Dance Dance');
    expect(t.closed).not.toHaveBeenCalled();
  });

  it('offers to try again or to download after a failed upload', async () => {
    const t = await setUp({ flush: async () => false });
    t.blobs.upload.mockReturnValueOnce(throwError(() => new Error('x')));
    await t.open();
    await t.click('Save to Dance Dance');
    await t.finish();
    expect(t.root.querySelector('[role=alert]')?.textContent).toContain('upload was interrupted');
    expect(t.text()).toContain('could not be stored in this browser');
    await t.click('Download');
    expect(downloads).toEqual(['Promenada.webm']);
    await t.click('Try again');
    expect(t.text()).toContain('Saved.');
    expect(t.exporter.start).toHaveBeenCalledTimes(1);
  });

  it('offers signing in again, after storing the edit', async () => {
    const t = await setUp();
    await t.open();
    await t.click('Download only');
    await t.finish('unauthorized');
    expect(t.text()).toContain('Your edit is stored in this browser');
    expect(t.button('Download')).toBeUndefined();
    await t.click('Sign in again');
    expect(t.flush).toHaveBeenCalledTimes(2);
    expect(t.auth.login).toHaveBeenCalled();
  });

  it('deletes the empty recording before signing in, and when the page goes', async () => {
    const t = await setUp();
    t.blobs.upload.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401 })));
    await t.open();
    await t.click('Save to Dance Dance');
    await t.finish();
    expect(t.videos.deleteVideo).not.toHaveBeenCalled();
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(t.videos.deleteVideo).not.toHaveBeenCalled();
    await t.click('Sign in again');
    expect(t.videos.deleteVideo).toHaveBeenCalledExactlyOnceWith('v');
    expect(t.auth.login).toHaveBeenCalled();

    await t.click('Change settings');
    await t.click('Save to Dance Dance');
    await t.finish();
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    expect(t.videos.deleteVideo).toHaveBeenCalledTimes(2);
  });

  it('does not save recordings that the user may not use', async () => {
    const t = await setUp();
    t.fixture.componentRef.setInput('refusedSources', new Map([['s1', 'not-owner']]));
    await t.open();
    expect(t.text()).toContain('“Lesson” can’t be saved: only its owner can edit it.');
    expect(t.button('Save to Dance Dance')?.hasAttribute('disabled')).toBe(true);
    expect(t.button('Download only')?.hasAttribute('disabled')).toBe(true);
    await t.click('Remove its clips');
    expect(t.changes.at(-1)).toMatchObject({ sources: [], clips: [] });
  });

  it('waits for the owner checks before it starts, and stops when one refuses', async () => {
    const t = await setUp();
    let finishChecks!: () => void;
    const checkSources = vi.fn(() => new Promise<void>((resolve) => (finishChecks = resolve)));
    t.fixture.componentRef.setInput('checkSources', checkSources);
    await t.open();
    await t.click('Download only');
    expect(checkSources).toHaveBeenCalled();
    expect(t.exporter.start).not.toHaveBeenCalled();
    t.fixture.componentRef.setInput('refusedSources', new Map([['s1', 'gone']]));
    finishChecks();
    await t.settle();
    expect(t.exporter.start).not.toHaveBeenCalled();
    expect(t.text()).toContain('“Lesson” is no longer available. Remove its clips first.');
  });

  it('names a recording that is gone and can remove its clips', async () => {
    const t = await setUp();
    await t.open();
    await t.click('Download only');
    await t.finish('not-found');
    expect(t.text()).toContain('“Lesson” is no longer available. Remove its clips');
    expect(t.button('Try again')).toBeUndefined();
    await t.click('Remove its clips');
    expect(t.changes.at(-1)).toMatchObject({ sources: [], clips: [] });
    expect(t.text()).toContain('There is nothing to save yet');
  });

  it('announces progress in steps', async () => {
    const t = await setUp();
    await t.open();
    await t.click('Save to Dance Dance');
    const status = t.root.querySelector('[role=status]');
    const heard: string[] = [];
    for (let percent = 0; percent <= 60; percent++) {
      t.progress.set(percent / 100);
      await t.fixture.whenStable();
      const text = status?.textContent ?? '';
      if (text && heard.at(-1) !== text) heard.push(text);
    }
    expect(heard).toEqual(['Creating video, 25 percent', 'Creating video, 50 percent']);
  });

  it('moves the focus along with each step', async () => {
    const t = await setUp();
    await t.open();
    t.button('Save to Dance Dance')?.focus();
    await t.click('Save to Dance Dance');
    expect(document.activeElement?.textContent?.trim()).toBe('Creating video');
    await t.finish();
    expect(document.activeElement?.textContent?.trim()).toBe('Video saved');
  });

  it('keeps the screen on while it is working', async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    const t = await setUp();
    await t.open();
    expect(request).not.toHaveBeenCalled();
    await t.click('Save to Dance Dance');
    expect(request).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await t.settle();
    expect(request).toHaveBeenCalledTimes(2);
    await t.finish();
    expect(release).toHaveBeenCalled();
    Reflect.deleteProperty(navigator, 'wakeLock');
  });
});
