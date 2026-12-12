import { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { AuthService } from '../../../../core/auth/auth.service';
import { DraftStore } from '../../drafts/draft-store';
import { createClip, createProject } from '../../model/edits';
import { Clip, EditorProject, ProjectSource } from '../../model/project';
import { RecordingAccess } from '../../recording-access';
import { EditorSession, OPENED_DRAFT } from '../editor-session';
import { PREVIEW_FACTORY } from '../preview-factory';
import { FakePlayer, FakeThumbnails } from './fake-preview';

export const SOURCE: ProjectSource = {
  id: 's1',
  name: 'Waltz',
  recordedAt: null,
  duration: 10,
  width: 1920,
  height: 1080,
  hasAudio: true,
};

/** Clips c1, c2, ... of 10 seconds each, all from the same source. */
export function projectWith(...clips: Partial<Clip>[]): EditorProject {
  return {
    ...createProject('p1', 'My edit'),
    sources: clips.length > 0 ? [SOURCE] : [],
    clips: clips.map((clip, i) => ({ ...createClip(`c${i + 1}`, SOURCE), ...clip })),
  };
}

export interface SessionFixture {
  readonly session: EditorSession;
  readonly player: FakePlayer;
  readonly thumbnails: FakeThumbnails;
  readonly save: ReturnType<typeof vi.fn>;
  readonly login: ReturnType<typeof vi.fn>;
  /** Answers for the owner check of each recording. */
  readonly getVideo: ReturnType<typeof vi.fn>;
}

/** Every recording belongs to the user, unless a test says otherwise. */
export function fakeAccess() {
  const getVideo = vi.fn(async (blobId: string) => ({ blobId, isOwner: true, converted: true }));
  return { getVideo, provider: { provide: RecordingAccess, useValue: { getVideo } } };
}

/** Opens a project with nothing real behind it. Components find the session by injection. */
export function openSession(project: EditorProject, providers: Provider[] = []): SessionFixture {
  stubBrowser();
  const player = new FakePlayer();
  const thumbnails = new FakeThumbnails();
  const save = vi.fn(async () => undefined);
  const login = vi.fn();
  const access = fakeAccess();
  TestBed.configureTestingModule({
    providers: [
      { provide: PREVIEW_FACTORY, useValue: () => ({ player, thumbnails }) },
      { provide: DraftStore, useValue: { save } },
      { provide: AuthService, useValue: { login, getAccessToken: () => of('token') } },
      { provide: OPENED_DRAFT, useValue: project },
      access.provider,
      EditorSession,
      ...providers,
    ],
  });
  const session = TestBed.inject(EditorSession);
  return { session, player, thumbnails, save, login, getVideo: access.getVideo };
}

/** What jsdom does not have. */
export function stubBrowser(): void {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {
        // Sizes never change here.
      }
      disconnect(): void {
        // Nothing is observed.
      }
    },
  );
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
    this.querySelector<HTMLElement>('[autofocus]')?.focus();
  };
  HTMLElement.prototype.setPointerCapture ??= () => undefined;
}

export function click(root: HTMLElement, name: string): void {
  const button = [...root.querySelectorAll<HTMLElement>('button, summary')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
  );
  if (!button) throw new Error(`No button "${name}"`);
  button.click();
}

/** Lets promises finish, then renders. */
export async function settle(fixture: { detectChanges(): void }): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
  fixture.detectChanges();
}
