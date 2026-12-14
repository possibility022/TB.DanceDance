import { ChangeDetectionStrategy, Component, output } from '@angular/core';

import { EditorDialog } from './shared/dialog';
import { SHORTCUTS } from './shortcuts';

@Component({
  selector: 'app-help-dialog',
  imports: [EditorDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-editor-dialog heading="Help" (closed)="closed.emit()">
      <h3 class="title is-6 mb-2">How it works</h3>
      <ul class="tips">
        <li>Select a clip, then drag its edges to shorten it, or type the times under Trim.</li>
        <li>To take out the middle, split before and after it, then delete that clip.</li>
        <li>Drag a clip to another place. On a touch screen, hold it for a moment first.</li>
        <li>Your recordings never change. <em>Save video</em> makes a new one.</li>
      </ul>
      <h3 class="title is-6 mb-2 mt-5">Keyboard shortcuts</h3>
      <dl>
        @for (item of items; track item.keys) {
          <div>
            <dt>{{ item.text }}</dt>
            <dd>
              <kbd>{{ item.keys }}</kbd>
            </dd>
          </div>
        }
      </dl>
      <button footer type="button" class="button" (click)="closed.emit()">Close</button>
    </app-editor-dialog>
  `,
  styles: `
    .tips {
      padding-left: 1.1rem;
      list-style: disc;
    }
    li + li {
      margin-top: 0.25rem;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
      column-gap: 2rem;
    }
    dl div {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.35rem 0;
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    kbd {
      padding: 0.1rem 0.45rem;
      border: 1px solid var(--bulma-border);
      border-radius: 4px;
      background: var(--bulma-background);
      color: var(--bulma-text-strong);
      font: inherit;
      font-size: 0.8125rem;
      white-space: nowrap;
    }
  `,
})
export class HelpDialog {
  readonly closed = output<void>();

  readonly items = [
    { text: 'Play or pause', keys: SHORTCUTS.play },
    { text: 'One frame back or forward', keys: SHORTCUTS.frame },
    { text: 'One second back or forward', keys: SHORTCUTS.second },
    { text: 'Go to the start or end', keys: SHORTCUTS.ends },
    { text: 'Split at the playhead', keys: SHORTCUTS.split },
    { text: 'Delete the clip', keys: SHORTCUTS.delete },
    { text: 'Duplicate the clip', keys: SHORTCUTS.duplicate },
    { text: 'Undo', keys: SHORTCUTS.undo },
    { text: 'Redo', keys: SHORTCUTS.redo },
    { text: 'This help', keys: SHORTCUTS.help },
  ];
}
