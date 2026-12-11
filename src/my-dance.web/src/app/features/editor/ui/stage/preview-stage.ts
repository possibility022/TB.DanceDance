import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  viewChild,
} from '@angular/core';

import { outputSize } from '../../model/timeline';
import { EditorSession } from '../editor-session';

/** The picture. It has the shape of the result, so black bars are the ones that will be saved. */
@Component({
  selector: 'app-preview-stage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas
      #canvas
      role="img"
      aria-label="Preview"
      [class.is-empty]="player.state() === 'empty'"
      [style.--ratio]="ratio()"
      (click)="session.togglePlay()"
    ></canvas>
    @if (player.state() === 'empty') {
      <div class="overlay">
        <p>Nothing here yet. Add a recording to cut, slow down, mirror or caption it.</p>
        <button type="button" class="button" (click)="session.openDialog('recordings')">
          Add recording
        </button>
      </div>
    } @else if (player.state() === 'error') {
      <p class="overlay">This clip can’t be shown.</p>
    } @else if (player.state() === 'loading' || player.buffering()) {
      <div class="overlay is-waiting" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <span class="is-sr-only">Loading the picture</span>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: grid;
      place-items: center;
      min-height: 0;
      background: #000;
      container-type: size;
    }
    canvas {
      display: block;
      width: min(100cqw, 100cqh * var(--ratio));
      aspect-ratio: var(--ratio);
      /* Shows where the picture ends when it is black itself. */
      outline: 1px solid hsl(0 0% 100% / 0.16);
      outline-offset: -1px;
    }
    canvas.is-empty {
      visibility: hidden;
    }
    .overlay {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1rem;
      padding: 1rem;
      color: #fff;
      text-align: center;
    }
    div.overlay p {
      max-width: 24rem;
    }
    .is-waiting {
      pointer-events: none;
    }
    .spinner {
      width: 2.5rem;
      height: 2.5rem;
      border: 3px solid hsl(0 0% 100% / 0.3);
      border-top-color: #fff;
      border-radius: 50%;
      /* The delay keeps short waits, as after every seek, from flashing. */
      opacity: 0;
      animation:
        turn 0.8s linear infinite,
        appear 0.1s 0.35s forwards;
    }
    @keyframes turn {
      to {
        rotate: 1turn;
      }
    }
    @keyframes appear {
      to {
        opacity: 1;
      }
    }
  `,
})
export class PreviewStage {
  readonly session = inject(EditorSession);
  readonly player = this.session.player;
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  readonly ratio = computed(() => {
    const { width, height } = outputSize(this.session.project().output);
    return width / height;
  });

  constructor() {
    afterNextRender(() => this.player.attach(this.canvas().nativeElement));
  }
}
