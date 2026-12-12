import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';

import { addCaption, removeCaption } from '../../model/edits';
import { Caption, Clip } from '../../model/project';
import { EditorSession } from '../editor-session';
import { formatTime } from '../../model/timeline';
import { CaptionEditor } from './caption-editor';
import { PanelSection } from './panel-section';

/** How long a new caption is on screen. */
const DEFAULT_SECONDS = 3;
/** With less than this left in the clip, a new caption starts a bit earlier. */
const SHORTEST_USEFUL_SECONDS = 1;

@Component({
  selector: 'app-captions-section',
  imports: [CaptionEditor, PanelSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-panel-section heading="Captions" [note]="count()">
      @if (captions().length > 0) {
        <ul>
          @for (caption of captions(); track caption.id) {
            <li>
              <button
                type="button"
                class="caption"
                [attr.aria-expanded]="openId() === caption.id"
                (click)="toggle(caption)"
              >
                <span class="text">{{ caption.text || 'Empty caption' }}</span>
                <span class="time">{{ formatTime(caption.start) }}</span>
              </button>
              @if (openId() === caption.id) {
                <app-caption-editor
                  [clip]="clip()"
                  [caption]="caption"
                  (removed)="remove(caption)"
                />
              }
            </li>
          }
        </ul>
      }
      <button type="button" class="button is-small add" (click)="add()">Add caption</button>
    </app-panel-section>
  `,
  styles: `
    li {
      border: 1px solid var(--bulma-border);
      border-radius: var(--bulma-radius);
    }
    li + li {
      margin-top: 0.5rem;
    }
    .caption {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      width: 100%;
      min-height: 2.5rem;
      padding: 0 0.75rem;
      border: 0;
      border-radius: inherit;
      background: none;
      color: var(--bulma-text-strong);
      font: inherit;
      font-size: 0.875rem;
      text-align: left;
      cursor: pointer;
    }
    .caption:hover {
      background: var(--bulma-background);
    }
    .caption:focus-visible {
      outline: 2px solid var(--bulma-link);
      outline-offset: -2px;
    }
    .text {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .time {
      color: var(--bulma-text);
      font-size: 0.8125rem;
      font-variant-numeric: tabular-nums;
    }
    .add {
      justify-self: start;
    }
    @media (pointer: coarse) {
      .add {
        height: 2.5rem;
      }
    }
  `,
})
export class CaptionsSection {
  readonly clip = input.required<Clip>();

  private readonly session = inject(EditorSession);
  private readonly injector = inject(Injector);
  private readonly element: HTMLElement = inject(ElementRef).nativeElement;

  readonly openId = signal<string | null>(null);
  readonly captions = computed(() => [...this.clip().captions].sort((a, b) => a.start - b.start));
  readonly count = computed(() => (this.captions().length > 0 ? `${this.captions().length}` : ''));
  readonly formatTime = formatTime;

  toggle(caption: Caption): void {
    this.openId.update((id) => (id === caption.id ? null : caption.id));
  }

  add(): void {
    const clip = this.clip();
    // Captions live in the footage, so a slow clip needs less of it for the same time on screen.
    const longest = DEFAULT_SECONDS * clip.speed;
    const latestStart = clip.out - SHORTEST_USEFUL_SECONDS * clip.speed;
    const playhead = this.session.playheadInSelected() ?? clip.in;
    const start = Math.max(clip.in, Math.min(playhead, latestStart));
    const caption: Caption = {
      id: crypto.randomUUID(),
      text: 'New caption',
      start,
      end: Math.min(clip.out, start + longest),
      position: 'bottom',
      size: 'medium',
    };
    this.session.apply(addCaption(this.session.project(), clip.id, caption));
    this.session.announce('Caption added');
    if (this.session.playheadInSelected() === null) {
      this.session.seek(this.session.selected()?.start ?? 0);
    }
    this.openId.set(caption.id);
    this.afterRender(() => {
      const field = this.element.querySelector('textarea');
      field?.focus();
      field?.select();
    });
  }

  remove(caption: Caption): void {
    this.session.apply(removeCaption(this.session.project(), this.clip().id, caption.id));
    this.session.announce('Caption deleted');
    this.afterRender(() => this.element.querySelector<HTMLElement>('.add')?.focus());
  }

  private afterRender(run: () => void): void {
    afterNextRender(run, { injector: this.injector });
  }
}
