import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AccessService } from '../../../core/api/access.service';
import { AuthService } from '../../../core/auth/auth.service';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DraftError } from '../drafts/draft-database';
import { DraftStore } from '../drafts/draft-store';
import { EditorPage } from './editor-page';
import { EditorSession } from './editor-session';
import { PREVIEW_FACTORY } from './preview-factory';
import { click, fakeAccess, projectWith, settle, stubBrowser } from './testing/editor-fixture';
import { FakePlayer, FakeThumbnails } from './testing/fake-preview';
import { ConfirmHost } from '../../../shared/ui/confirm/confirm-host';
import { ConfirmService } from '../../../shared/ui/confirm/confirm.service';

describe('EditorPage', () => {
  const get = vi.fn();
  const save = vi.fn(async (..._: unknown[]) => undefined);
  const login = vi.fn();
  let players: FakePlayer[];
  let access: ReturnType<typeof fakeAccess>;
  let fixture: ComponentFixture<EditorPage>;
  let el: HTMLElement;

  async function open(id = 'p1'): Promise<void> {
    stubBrowser();
    players = [];
    TestBed.configureTestingModule({
      providers: [
        access.provider,
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DraftStore, useValue: { get, save } },
        { provide: AuthService, useValue: { login, getAccessToken: () => of('token') } },
        { provide: AccessService, useValue: { getMyAccess: () => of({}) } },
        {
          provide: PREVIEW_FACTORY,
          useValue: () => {
            players.push(new FakePlayer());
            return { player: players.at(-1), thumbnails: new FakeThumbnails() };
          },
        },
      ],
    });
    fixture = TestBed.createComponent(EditorPage);
    fixture.componentRef.setInput('draftId', id);
    el = fixture.nativeElement;
    document.body.append(el);
    fixture.detectChanges();
    await settle(fixture);
  }

  beforeEach(() => {
    access = fakeAccess();
    get.mockReset().mockImplementation(async () => projectWith({}, {}));
    save.mockClear();
  });
  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  const key = (name: string) =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    );

  it('opens the draft', async () => {
    await open();
    expect(el.querySelector('h1')?.textContent).toBe('Edit My edit');
    expect(el.querySelectorAll('.clip')).toHaveLength(2);
    expect(fixture.componentInstance.confirmLeave()).toBe(true);
  });

  it.each([
    [async () => null, 'Edit not found'],
    [() => Promise.reject(new DraftError('signed-out')), 'Sign in again'],
    [() => Promise.reject(new DraftError('unreadable')), 'This edit can’t be opened'],
    [() => Promise.reject(new DraftError('unavailable')), 'We couldn’t open this edit'],
  ])('explains why it cannot open', async (result, title) => {
    get.mockImplementation(result);
    await open();
    expect(el.querySelector('h1')?.textContent).toBe(title);
  });

  it('closes one draft before it opens another', async () => {
    await open();
    fixture.componentRef.setInput('draftId', 'p2');
    fixture.detectChanges();
    await settle(fixture);
    expect(players).toHaveLength(2);
    expect(players[0].destroyed).toBe(true);
    expect(players[1].destroyed).toBe(false);
  });

  it('opens only the newest of overlapping loads', async () => {
    const waiting: (() => void)[] = [];
    get.mockImplementation(
      (id: string) =>
        new Promise((resolve) => waiting.push(() => resolve(projectWith({}, { id: `c-${id}` })))),
    );
    await open('a');
    const page = fixture.componentInstance;
    fixture.componentRef.setInput('draftId', 'b');
    fixture.detectChanges();
    fixture.componentRef.setInput('draftId', 'a');
    fixture.detectChanges();
    await settle(fixture);
    expect(waiting).toHaveLength(3);
    waiting[0]();
    waiting[1]();
    await settle(fixture);
    expect(players).toHaveLength(0);
    expect(page.state()).toBe('loading');
    waiting[2]();
    await settle(fixture);
    expect(players).toHaveLength(1);
    expect(page.state()).toBe('open');
  });

  it('keeps the focus in the editor when the focused clip is deleted', async () => {
    await open();
    el.querySelector<HTMLElement>('.clip')!.focus();
    key('Delete');
    await settle(fixture);
    expect(document.activeElement).toBe(el.querySelector('.clip'));
    key('Delete');
    await settle(fixture);
    expect(document.activeElement?.textContent?.trim()).toBe('Add recording');
    expect(el.querySelector('.save')?.hasAttribute('disabled')).toBe(true);
  });

  it('leaves its keys alone while a dialog of the app is open over it', async () => {
    await open();
    const dialog = TestBed.createComponent(ConfirmHost);
    dialog.detectChanges();
    void TestBed.inject(ConfirmService).confirm({ title: 'Sure?', message: 'Sure?' });
    dialog.detectChanges();
    el.querySelector<HTMLElement>('.clip')!.focus();
    key('Delete');
    await settle(fixture);
    expect(el.querySelectorAll('.clip')).toHaveLength(2);
    TestBed.inject(ConfirmService).answer(null);
    dialog.detectChanges();
    key('Delete');
    await settle(fixture);
    expect(el.querySelectorAll('.clip')).toHaveLength(1);
    dialog.destroy();
  });

  it('tells what is wrong with a recording and can remove its clips', async () => {
    await open();
    players[0].problems.set(new Map([['s1', 'not-found']]));
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('“Waltz” is no longer');
    click(el, 'Try again');
    expect(players[0].retried).toEqual(['s1']);
    click(el, 'Remove its 2 clips');
    await settle(fixture);
    expect(el.querySelectorAll('.clip')).toHaveLength(0);
    expect(el.querySelector('app-notice [role="alert"]')).toBeNull();
  });

  it('says when a recording is no longer the user’s, and can remove its clips', async () => {
    access.getVideo.mockResolvedValue({ blobId: 's1', isOwner: false, converted: true });
    await open();
    await settle(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      '“Waltz” can’t be used any more: only its owner can edit it.',
    );
    expect(el.querySelectorAll('.clip')).toHaveLength(2);
    click(el, 'Remove its 2 clips');
    await settle(fixture);
    expect(el.querySelectorAll('.clip')).toHaveLength(0);
    expect(el.querySelector('app-notice [role="alert"]')).toBeNull();
  });

  it('asks to sign in when the session has expired, after storing the draft', async () => {
    await open();
    players[0].problems.set(new Map([['s1', 'unauthorized']]));
    fixture.detectChanges();
    click(el, 'Sign in');
    await settle(fixture);
    expect(login).toHaveBeenCalled();
  });

  it('does not store an edit deleted in another tab again unless asked', async () => {
    await open();
    const session = fixture.componentInstance.session()!.get(EditorSession);
    save.mockRejectedValueOnce(new DraftError('deleted'));
    session.deleteSelected();
    expect(await session.flush()).toBe(false);
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'This edit was deleted in another tab',
    );
    click(el, 'Keep this edit');
    await settle(fixture);
    expect(save).toHaveBeenLastCalledWith(session.project(), { create: true });
    expect(el.textContent).not.toContain('deleted in another tab');
  });

  it('says that this browser cannot create videos', async () => {
    await open();
    await settle(fixture);
    // jsdom has no video encoder.
    expect(el.textContent).toContain('Your browser can’t create videos.');
  });
});
