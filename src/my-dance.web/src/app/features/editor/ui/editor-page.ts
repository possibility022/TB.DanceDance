import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';
import { DraftError } from '../drafts/draft-database';
import { DraftStore } from '../drafts/draft-store';
import { EditorProject } from '../model/project';
import { Editor } from './editor';
import { EditorSession, OPENED_DRAFT } from './editor-session';

type LoadState = 'loading' | 'open' | 'not-found' | 'unreadable' | 'signed-out' | 'failed';

/** Loads a draft and opens it in the editor. */
@Component({
  selector: 'app-editor-page',
  imports: [NgComponentOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state()) {
      @case ('loading') {
        <div class="section">
          <progress class="progress is-primary" max="100" aria-label="Loading edit">
            Loading…
          </progress>
        </div>
      }
      @case ('open') {
        <ng-container *ngComponentOutlet="editor; injector: session()!" />
      }
      @case ('not-found') {
        <div class="section">
          <h1 class="title">Edit not found</h1>
          <p class="block">
            This edit isn’t in this browser. It may have been deleted, or made on another device:
            edits are stored only in the browser they were made in.
          </p>
          <a class="button" routerLink="/editor">Go to edits</a>
        </div>
      }
      @case ('unreadable') {
        <div class="section">
          <h1 class="title">This edit can’t be opened</h1>
          <p class="block">
            It may be damaged, or made with a newer version of Dance Dance. Reload the page to get
            the newest version. If that doesn’t help, delete the edit on the Edits page.
          </p>
          <a class="button" routerLink="/editor">Go to edits</a>
        </div>
      }
      @case ('signed-out') {
        <div class="section">
          <h1 class="title">Sign in again</h1>
          <p class="block">Your session has expired. Your edit is kept.</p>
          <button type="button" class="button" (click)="auth.login()">Sign in</button>
        </div>
      }
      @case ('failed') {
        <div class="section">
          <h1 class="title">We couldn’t open this edit</h1>
          <p class="block">
            Your browser may be blocking storage for this site, for example in a private window.
          </p>
          <button type="button" class="button" (click)="load(draftId())">Try again</button>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class EditorPage {
  /** Bound from the route. */
  readonly draftId = input.required<string>();

  private readonly store = inject(DraftStore);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);

  readonly editor = Editor;
  private readonly outlet = viewChild(NgComponentOutlet);
  readonly state = signal<LoadState>('loading');
  /** One for each draft: the autosave inside belongs to a single draft. */
  readonly session = signal<Injector | null>(null);
  private closeSession: (() => void) | null = null;
  /** Only the newest load may open its draft. */
  private loads = 0;

  constructor() {
    effect(() => {
      const id = this.draftId();
      untracked(() => void this.load(id));
    });
    this.destroyRef.onDestroy(() => this.closeSession?.());
  }

  /** For the route guard. */
  confirmLeave(): boolean {
    const editor = this.outlet()?.componentInstance;
    return editor instanceof Editor ? editor.confirmLeave() : true;
  }

  async load(id: string): Promise<void> {
    const load = ++this.loads;
    const isStale = () => this.destroyRef.destroyed || load !== this.loads;
    this.state.set('loading');
    this.closeSession?.();
    this.closeSession = null;
    let draft: EditorProject | null;
    try {
      draft = await this.store.get(id);
    } catch (error) {
      if (isStale()) return;
      const reason = error instanceof DraftError ? error.reason : null;
      this.state.set(reason === 'signed-out' || reason === 'unreadable' ? reason : 'failed');
      return;
    }
    if (isStale()) return;
    if (draft) this.open(draft);
    this.state.set(draft ? 'open' : 'not-found');
  }

  private open(draft: EditorProject): void {
    this.closeSession?.();
    const session = Injector.create({
      providers: [{ provide: OPENED_DRAFT, useValue: draft }, EditorSession],
      parent: this.injector,
    });
    this.session.set(session);
    this.closeSession = () => session.destroy();
  }
}
