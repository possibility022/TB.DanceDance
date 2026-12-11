import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { renameProject } from '../model/edits';
import { EditorSession } from './editor-session';
import { SHORTCUTS } from './shortcuts';
import { EditorIcon } from './shared/icon';
import { ToolButton } from './shared/tool-button';

/** API rule for the name of a recording. */
const MAX_NAME_LENGTH = 100;

@Component({
  selector: 'app-editor-header',
  imports: [RouterLink, EditorIcon, ToolButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="back" routerLink="/editor" aria-label="Back to edits" title="Back to edits">
      <app-editor-icon name="back" /><span>Edits</span>
    </a>
    <input
      class="name"
      type="text"
      aria-label="Name of the edit"
      placeholder="Name of the edit"
      autocomplete="off"
      [maxLength]="maxNameLength"
      [value]="session.project().name"
      (input)="rename($any($event.target).value)"
      (change)="session.endGroup()"
    />
    <p class="status" role="status" [class.is-failed]="session.saveStatus() === 'failed'">
      {{ status() }}
    </p>
    <div class="tools">
      <app-tool-button
        icon="undo"
        label="Undo"
        [shortcut]="shortcuts.undo"
        [unavailable]="!session.canUndo()"
        (pressed)="session.undo()"
      />
      <app-tool-button
        icon="redo"
        label="Redo"
        [shortcut]="shortcuts.redo"
        [unavailable]="!session.canRedo()"
        (pressed)="session.redo()"
      />
      <app-tool-button
        icon="help"
        label="Help and shortcuts"
        [shortcut]="shortcuts.help"
        (pressed)="session.openDialog('help')"
      />
    </div>
    <button
      type="button"
      class="button is-primary save"
      [disabled]="!canSave()"
      (click)="session.openDialog('save')"
    >
      Save video
    </button>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 0.75rem;
      background: var(--bulma-scheme-main);
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    .back {
      display: inline-flex;
      align-items: center;
      height: 2.5rem;
      padding-right: 0.5rem;
      border-radius: var(--bulma-radius);
      color: var(--bulma-text-strong);
    }
    .back:hover {
      background: var(--bulma-background-hover);
    }
    .name {
      /* As wide as the name, where the browser can do that. */
      field-sizing: content;
      flex: 0 1 auto;
      min-width: 10rem;
      max-width: 26rem;
      height: 2.5rem;
      padding: 0 0.5rem;
      border: 1px solid transparent;
      border-radius: var(--bulma-radius);
      background: transparent;
      color: var(--bulma-text-strong);
      font: inherit;
      font-weight: 600;
      text-overflow: ellipsis;
    }
    .name:hover,
    .name:placeholder-shown {
      border-color: var(--bulma-border);
    }
    .name::placeholder {
      color: var(--bulma-text);
    }
    .name:focus-visible {
      border-color: var(--bulma-link);
      outline: 1px solid var(--bulma-link);
    }
    .status {
      flex: 1 1 auto;
      font-size: 0.8125rem;
      white-space: nowrap;
    }
    .status.is-failed {
      color: var(--bulma-danger-on-scheme);
      font-weight: 600;
    }
    .tools {
      display: flex;
    }
    .save {
      flex: none;
    }
    @media (max-width: 767px) {
      :host {
        flex-wrap: wrap;
        gap: 0 0.25rem;
        padding: 0.35rem 0.5rem;
      }
      .back span {
        display: none;
      }
      .name {
        flex: 1 1 0;
        min-width: 0;
        max-width: none;
        font-size: 1rem;
      }
      .save {
        order: 1;
      }
      .status {
        order: 2;
        flex: 1 1 60%;
        padding-left: 0.5rem;
      }
      .tools {
        order: 3;
      }
    }
  `,
})
export class EditorHeader {
  readonly session = inject(EditorSession);
  readonly shortcuts = SHORTCUTS;
  readonly maxNameLength = MAX_NAME_LENGTH;

  readonly status = computed(() => {
    switch (this.session.saveStatus()) {
      case 'saved':
        return 'Saved';
      case 'failed':
        return 'Not saved';
      default:
        return 'Saving…';
    }
  });

  readonly canSave = computed(
    () => this.session.duration() > 0 && this.session.exportSupport()?.supported !== false,
  );

  rename(name: string): void {
    this.session.apply(renameProject(this.session.project(), name), 'name');
  }
}
