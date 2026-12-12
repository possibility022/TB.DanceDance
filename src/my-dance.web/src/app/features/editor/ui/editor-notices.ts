import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { SourceProblem } from '../preview/preview-types';
import { EditorSession } from './editor-session';
import { SourceRefusal } from './source-checks';
import { Notice } from './shared/notice';

/** What stands in the way of this edit, each with a next step. */
@Component({
  selector: 'app-editor-notices',
  imports: [Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (session.exportSupport()?.supported === false) {
      <app-notice>
        Your browser can’t create videos. Use a current Chrome, Edge, Firefox or Safari 26 on a
        computer.
      </app-notice>
    }
    @if (session.saveFailure(); as failure) {
      <app-notice tone="danger">
        @switch (failure) {
          @case ('full') {
            Your latest changes are not stored: this browser has no space left for them. You can
            keep working, but don’t close this page. Deleting old edits makes room.
          }
          @case ('signed-out') {
            You’re signed out, so your latest changes are not stored. Sign in again to keep them.
          }
          @case ('deleted') {
            This edit was deleted in another tab, so your latest changes are not stored. Keep it to
            store it again.
          }
          @default {
            Your latest changes are not stored, because the browser blocks storage for this site.
            You can keep working, but don’t close this page.
          }
        }
        @if (failure === 'signed-out') {
          <button action type="button" class="button is-small" (click)="session.signIn()">
            Sign in
          </button>
        } @else if (failure === 'deleted') {
          <button action type="button" class="button is-small" (click)="session.keepDraft()">
            Keep this edit
          </button>
        } @else {
          <button action type="button" class="button is-small" (click)="session.flush()">
            Try again
          </button>
        }
      </app-notice>
    }
    @if (expired()) {
      <app-notice tone="danger">
        Your session has expired, so we can’t load your recordings. Sign in again to continue. Your
        edit is kept.
        <button action type="button" class="button is-small" (click)="session.signIn()">
          Sign in
        </button>
      </app-notice>
    }
    @for (item of sourceProblems(); track item.id) {
      <app-notice tone="danger">
        {{ item.text }}
        <button
          action
          type="button"
          class="button is-small"
          (click)="item.refused ? session.recheckSource(item.id) : session.player.retry(item.id)"
        >
          Try again
        </button>
        <button
          action
          type="button"
          class="button is-small"
          (click)="session.removeSource(item.id)"
        >
          {{ item.clipCount === 1 ? 'Remove its clip' : 'Remove its ' + item.clipCount + ' clips' }}
        </button>
      </app-notice>
    }
    @if (autoplayBlocked()) {
      <app-notice>Your browser stopped the playback. Press Play to start it.</app-notice>
    }
  `,
  styles: `
    :host {
      display: block;
      max-height: 40dvh;
      overflow-y: auto;
    }
    app-notice + app-notice {
      border-top: 1px solid var(--bulma-scheme-main);
    }
  `,
})
export class EditorNotices {
  readonly session = inject(EditorSession);

  private readonly problems = computed(() => [...this.session.player.problems()]);
  readonly expired = computed(() => this.problems().some(([, p]) => p === 'unauthorized'));
  readonly autoplayBlocked = computed(() =>
    this.problems().some(([, p]) => p === 'blocked-autoplay'),
  );

  readonly sourceProblems = computed(() => {
    const { sources, clips } = this.session.project();
    const refused = this.session.refusedSources();
    const item = (id: string, message: string | null, isRefused: boolean) => {
      const source = sources.find((s) => s.id === id);
      if (!source || !message) return [];
      return [
        {
          id,
          refused: isRefused,
          text: `“${source.name || 'Untitled recording'}” ${message}`,
          clipCount: clips.filter((clip) => clip.sourceId === id).length,
        },
      ];
    };
    return [
      ...[...refused].flatMap(([id, refusal]) => item(id, refusalMessage(refusal), true)),
      ...this.problems()
        .filter(([id]) => !refused.has(id))
        .flatMap(([id, problem]) => item(id, messageFor(problem), false)),
    ];
  });
}

function refusalMessage(refusal: SourceRefusal): string {
  return refusal === 'not-owner'
    ? 'can’t be used any more: only its owner can edit it. Remove it to continue with the rest.'
    : messageFor('not-found')!;
}

function messageFor(problem: SourceProblem): string | null {
  switch (problem) {
    case 'network':
      return 'can’t be loaded. Check your connection and try again.';
    case 'not-found':
      return 'is no longer available. Remove it to continue with the rest.';
    case 'unsupported':
      return 'can’t be played in this browser.';
    default:
      return null;
  }
}
