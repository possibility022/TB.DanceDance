import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { EditorSession } from '../editor-session';
import { SHORTCUTS } from '../shortcuts';
import { ToolButton } from '../shared/tool-button';
import { TimelineView } from './timeline-view';

const ZOOM_STEP = 0.15;

@Component({
  selector: 'app-timeline-toolbar',
  imports: [ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', 'aria-label': 'Timeline tools' },
  template: `
    <div class="group">
      <app-tool-button
        icon="split"
        label="Split"
        [showLabel]="true"
        [shortcut]="shortcuts.split"
        [unavailable]="!session.canSplit()"
        (pressed)="session.split()"
      />
      <app-tool-button
        icon="duplicate"
        label="Duplicate"
        [showLabel]="true"
        [shortcut]="shortcuts.duplicate"
        [unavailable]="!session.selected()"
        (pressed)="session.duplicate()"
      />
      <app-tool-button
        icon="delete"
        label="Delete"
        [showLabel]="true"
        [shortcut]="shortcuts.delete"
        [unavailable]="!session.selected()"
        (pressed)="session.deleteSelected()"
      />
      <app-tool-button
        icon="moveLeft"
        label="Move clip left"
        [unavailable]="!canMoveLeft()"
        (pressed)="session.moveSelected(-1)"
      />
      <app-tool-button
        icon="moveRight"
        label="Move clip right"
        [unavailable]="!canMoveRight()"
        (pressed)="session.moveSelected(1)"
      />
    </div>
    <div class="group">
      <app-tool-button
        icon="add"
        label="Add recording"
        [showLabel]="true"
        (pressed)="session.openDialog('recordings')"
      />
    </div>
    <div class="group zoom">
      <app-tool-button
        icon="remove"
        label="Zoom out"
        [unavailable]="!canZoom() || view.level() <= 0"
        (pressed)="view.zoomBy(-zoomStep)"
      />
      <input
        type="range"
        min="0"
        max="100"
        step="1"
        aria-label="Timeline zoom"
        [value]="view.level() * 100"
        [disabled]="!canZoom()"
        (input)="view.zoomToLevel($any($event.target).valueAsNumber / 100)"
      />
      <app-tool-button
        icon="add"
        label="Zoom in"
        [unavailable]="!canZoom() || view.level() >= 1"
        (pressed)="view.zoomBy(zoomStep)"
      />
      <app-tool-button
        icon="fit"
        label="Fit"
        [showLabel]="true"
        [unavailable]="!canZoom() || view.level() <= 0"
        (pressed)="view.zoomToFit()"
      />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.35rem 0.5rem;
      overflow-x: auto;
      overscroll-behavior-x: contain;
      scrollbar-width: none;
    }
    .group {
      display: flex;
      flex: none;
      align-items: center;
    }
    .group + .group {
      padding-left: 0.75rem;
      border-left: 1px solid var(--bulma-border-weak);
    }
    .zoom {
      margin-left: auto;
    }
    input {
      width: 7rem;
      accent-color: var(--bulma-link);
    }
    @media (max-width: 1023px) {
      :host {
        /* Fades out at the side, to show that there is more to scroll to. */
        padding-right: 1.5rem;
        mask-image: linear-gradient(to left, transparent, #000 1.5rem);
      }
      input {
        display: none;
      }
    }
  `,
})
export class TimelineToolbar {
  readonly session = inject(EditorSession);
  readonly view = inject(TimelineView);
  readonly shortcuts = SHORTCUTS;
  readonly zoomStep = ZOOM_STEP;

  readonly canMoveLeft = computed(() => (this.session.selected()?.index ?? 0) > 0);
  readonly canMoveRight = computed(() => {
    const selected = this.session.selected();
    return selected !== null && selected.index < this.session.entries().length - 1;
  });
  readonly canZoom = computed(() => this.session.duration() > 0);
}
