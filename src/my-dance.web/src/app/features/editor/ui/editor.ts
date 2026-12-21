import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  viewChild,
} from '@angular/core';

import { ClipPanel } from './clip-panel/clip-panel';
import { EditorHeader } from './editor-header';
import { EditorNotices } from './editor-notices';
import { EditorSession } from './editor-session';
import { HelpDialog } from './help-dialog';
import { RecordingPicker } from './recording-picker/recording-picker';
import { LoadedRecording } from './recordings/recording-loader';
import { SaveDialog } from './save-dialog/save-dialog';
import { handleShortcut } from './shortcuts';
import { PreviewStage } from './stage/preview-stage';
import { Transport } from './stage/transport';
import { Timeline } from './timeline/timeline';
import { anyModalOpen } from '../../../shared/ui/modal/modal';

/** The whole editor for the draft in its EditorSession. */
@Component({
  selector: 'app-editor',
  imports: [
    ClipPanel,
    EditorHeader,
    EditorNotices,
    HelpDialog,
    PreviewStage,
    RecordingPicker,
    SaveDialog,
    Timeline,
    Transport,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onKeydown($event)' },
  template: `
    <h1 class="is-sr-only">Edit {{ session.project().name }}</h1>
    <app-editor-header />
    <app-editor-notices />
    <div class="workspace">
      <section class="stage" aria-label="Preview">
        <app-preview-stage [style.--shape]="shape()" />
        <app-transport />
      </section>
      <app-timeline class="timeline" />
      <app-clip-panel class="settings" />
    </div>
    <p class="is-sr-only" role="status">{{ session.announcement() }}</p>

    @switch (session.dialog()) {
      @case ('recordings') {
        <app-recording-picker (added)="addRecordings($event)" (closed)="session.closeDialog()" />
      }
      @case ('help') {
        <app-help-dialog (closed)="session.closeDialog()" />
      }
    }
    <!-- Always there: it remembers the finished video between two openings. -->
    <app-save-dialog
      [open]="session.dialog() === 'save'"
      [project]="session.project()"
      [flush]="flush"
      [refusedSources]="session.refusedSources()"
      [checkSources]="checkSources"
      (projectChange)="session.apply($event)"
      (closed)="session.closeDialog()"
    />
  `,
  styleUrl: './editor.scss',
})
export class Editor {
  readonly session = inject(EditorSession);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly element: HTMLElement = inject(ElementRef).nativeElement;
  private readonly saveDialog = viewChild.required(SaveDialog);
  readonly flush = () => this.session.flush();
  readonly checkSources = () => this.session.checkSources();

  constructor() {
    effect(() => this.session.exporting.set(this.saveDialog().busy()));
    effect(() => {
      this.session.project();
      this.keepFocus();
    });
  }

  /** False when the user stays to let a video finish. */
  confirmLeave(): boolean {
    return this.saveDialog().confirmLeave();
  }

  /** Height of the result divided by its width. Gives upright videos a taller stage on phones. */
  shape(): number {
    const [width, height] = this.session.project().output.aspect.split(':').map(Number);
    return height / width;
  }

  addRecordings(recordings: readonly LoadedRecording[]): void {
    this.session.addRecordings(recordings);
  }

  onKeydown(event: KeyboardEvent): void {
    // A Bulma dialog of the app shell over the editor has the keyboard.
    if (anyModalOpen()) return;
    if (handleShortcut(event, this.session)) event.preventDefault();
  }

  /** A change can remove what has the focus. Without this the next Tab would start at the top. */
  private keepFocus(): void {
    const { body, activeElement: before } = this.doc;
    if (!before || before === body) return;
    const refocus = () => {
      if (this.doc.activeElement !== body) return;
      const selector = '.clip[aria-pressed="true"], app-preview-stage button';
      this.element.querySelector<HTMLElement>(selector)?.focus();
    };
    afterNextRender(refocus, { injector: this.injector });
  }
}
