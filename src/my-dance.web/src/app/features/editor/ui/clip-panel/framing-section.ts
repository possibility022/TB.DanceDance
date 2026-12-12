import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { ClipPatch, rotateClip } from '../../model/edits';
import { Clip, MAX_ZOOM, MIN_ZOOM } from '../../model/project';
import { EditorSession } from '../editor-session';
import { EditorIcon } from '../shared/icon';
import { SliderField } from '../shared/slider-field';
import { PanelSection } from './panel-section';

const DEFAULTS: ClipPatch = { rotation: 0, zoom: 1, panX: 0, panY: 0 };

@Component({
  selector: 'app-framing-section',
  imports: [EditorIcon, PanelSection, SliderField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-panel-section heading="Framing" [note]="note()">
      <div class="row">
        <button type="button" class="button is-small" (click)="rotate()">
          <app-editor-icon name="rotate" /><span class="ml-1">Rotate 90°</span>
        </button>
        <button type="button" class="button is-small" [disabled]="!changed()" (click)="reset()">
          Reset
        </button>
      </div>
      <app-slider-field
        label="Zoom"
        [min]="minZoom"
        [max]="maxZoom"
        [step]="0.05"
        [value]="clip().zoom"
        [text]="zoomText()"
        (moved)="set({ zoom: $event }, 'zoom')"
        (released)="session.endGroup()"
      />
      @if (clip().zoom > 1) {
        <app-slider-field
          label="Left or right"
          [min]="-1"
          [max]="1"
          [step]="0.02"
          [value]="clip().panX"
          [text]="position(clip().panX, 'left', 'right')"
          (moved)="set({ panX: $event }, 'panX')"
          (released)="session.endGroup()"
        />
        <app-slider-field
          label="Up or down"
          [min]="-1"
          [max]="1"
          [step]="0.02"
          [value]="clip().panY"
          [text]="position(clip().panY, 'up', 'down')"
          (moved)="set({ panY: $event }, 'panY')"
          (released)="session.endGroup()"
        />
      } @else {
        <p class="is-size-7">Zoom in to choose which part is shown.</p>
      }
    </app-panel-section>
  `,
  styles: `
    .row {
      display: flex;
      justify-content: space-between;
    }
    @media (pointer: coarse) {
      .button {
        height: 2.5rem;
      }
    }
  `,
})
export class FramingSection {
  readonly clip = input.required<Clip>();
  readonly session = inject(EditorSession);

  readonly minZoom = MIN_ZOOM;
  readonly maxZoom = MAX_ZOOM;
  readonly zoomText = computed(() => `${Math.round(this.clip().zoom * 100)} %`);
  readonly changed = computed(() => {
    const { rotation, zoom, panX, panY } = this.clip();
    return rotation !== 0 || zoom !== 1 || panX !== 0 || panY !== 0;
  });
  readonly note = computed(() => {
    const { rotation, zoom } = this.clip();
    return [rotation ? `${rotation}°` : '', zoom > 1 ? this.zoomText() : '']
      .filter(Boolean)
      .join(', ');
  });

  set(patch: ClipPatch, group: string): void {
    this.session.updateClip(this.clip().id, patch, group);
  }

  rotate(): void {
    this.session.apply(rotateClip(this.session.project(), this.clip().id));
    this.session.announce(`Rotated to ${this.session.selected()?.clip.rotation} degrees`);
  }

  reset(): void {
    this.session.updateClip(this.clip().id, DEFAULTS);
    this.session.announce('Framing reset');
  }

  position(pan: number, before: string, after: string): string {
    const percent = Math.round(Math.abs(pan) * 100);
    return percent === 0 ? 'Centre' : `${percent} % ${pan < 0 ? before : after}`;
  }
}
