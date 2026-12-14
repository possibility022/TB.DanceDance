import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { EditorSession } from '../editor-session';
import { SwitchField } from '../shared/switch-field';
import { CaptionsSection } from './captions-section';
import { FormatSettings } from './format-settings';
import { FramingSection } from './framing-section';
import { SoundSection } from './sound-section';
import { SpeedSection } from './speed-section';
import { TrimSection } from './trim-section';

/** Settings of the selected clip, or of the whole video when none is selected. */
@Component({
  selector: 'app-clip-panel',
  imports: [
    CaptionsSection,
    FormatSettings,
    FramingSection,
    SoundSection,
    SpeedSection,
    SwitchField,
    TrimSection,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'region', 'aria-labelledby': 'editor-panel-title' },
  template: `
    @if (selected(); as item) {
      <header>
        <h2 id="editor-panel-title">
          Clip {{ item.entry.index + 1 }} <span class="name">{{ item.source.name }}</span>
        </h2>
        <button type="button" class="button is-small" (click)="session.select(null)">
          Video format
        </button>
      </header>
      <app-speed-section [clip]="item.entry.clip" />
      <app-trim-section [clip]="item.entry.clip" [source]="item.source" />
      <div class="mirror">
        <app-switch-field
          label="Mirror"
          [value]="item.entry.clip.mirrored"
          (changed)="session.updateClip(item.entry.clip.id, { mirrored: $event })"
        />
        <p>Flips left and right, as in a studio mirror.</p>
      </div>
      <app-sound-section [clip]="item.entry.clip" [source]="item.source" />
      <app-framing-section [clip]="item.entry.clip" />
      <app-captions-section [clip]="item.entry.clip" />
    } @else {
      <header>
        <h2 id="editor-panel-title">Video format</h2>
      </header>
      <app-format-settings />
      @if (session.entries().length > 0) {
        <p class="tip">Select a clip in the timeline to change its speed, sound or captions.</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      background: var(--bulma-scheme-main);
      font-size: 0.875rem;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      min-height: 3.25rem;
      padding: 0.5rem 1rem;
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    h2 {
      min-width: 0;
      color: var(--bulma-text-strong);
      font-size: 1rem;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .name {
      margin-left: 0.25rem;
      color: var(--bulma-text);
      font-size: 0.875rem;
      font-weight: 400;
    }
    header .button {
      flex: none;
    }
    .mirror {
      padding: 0.6rem 1rem 0.75rem;
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    .mirror app-switch-field {
      color: var(--bulma-text-strong);
      font-weight: 600;
    }
    .mirror p {
      max-width: 15rem;
      font-size: 0.8125rem;
    }
    app-format-settings {
      padding: 1rem;
    }
    .tip {
      padding: 0 1rem 1rem;
    }
    @media (pointer: coarse) {
      header .button {
        height: 2.5rem;
      }
    }
  `,
})
export class ClipPanel {
  readonly session = inject(EditorSession);

  readonly selected = computed(() => {
    const entry = this.session.selected();
    const source = this.session.project().sources.find((s) => s.id === entry?.clip.sourceId);
    return entry && source ? { entry, source } : null;
  });
}
