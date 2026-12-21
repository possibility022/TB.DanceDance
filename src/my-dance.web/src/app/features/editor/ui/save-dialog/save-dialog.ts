import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  InjectionToken,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { AccessService } from '../../../../core/api/access.service';
import { SharingWithType } from '../../../../core/api/api-models';
import { AuthService } from '../../../../core/auth/auth.service';
import { FileSizePipe } from '../../../../shared/format/file-size.pipe';
import { PRIVATE_TARGET, UploadTarget, loadUploadTargets } from '../../../upload/upload-targets';
import { ExportSupport, checkExportSupport, estimateSize } from '../../export/support';
import { removeSourceAndClips, renameProject, updateOutput } from '../../model/edits';
import { AspectRatio, EditorProject, OutputSettings } from '../../model/project';
import { formatTime, projectDuration } from '../../model/timeline';
import { EditorDialog } from '../shared/dialog';
import { SourceRefusal } from '../source-checks';
import { keepScreenOn } from './keep-screen-on';
import { SaveFlow, videoFileName } from './save-flow';

/** Replaced in tests, where the browser cannot create videos. */
export const EXPORT_SUPPORT_CHECK = new InjectionToken<typeof checkExportSupport>(
  'EXPORT_SUPPORT_CHECK',
  { providedIn: 'root', factory: () => checkExportSupport },
);

const MIN_NAME_LENGTH = 5;
const MAX_NAME_LENGTH = 100;
const URL_LIFETIME_MS = 60_000;
/** Percent between two spoken progress messages. */
const ANNOUNCE_EVERY = 25;

/**
 * Asks for name, place and format, then creates the video and uploads or downloads it.
 * Keep it in the page and switch `open`: between two openings it remembers a finished video.
 */
@Component({
  selector: 'app-save-dialog',
  imports: [EditorDialog, FileSizePipe, ReactiveFormsModule, RouterLink],
  providers: [SaveFlow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './save-dialog.html',
  styles: `
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    .error {
      color: var(--bulma-danger-on-scheme);
    }
    .text {
      overflow-wrap: anywhere;
    }
  `,
  host: {
    '(window:beforeunload)': 'onBeforeUnload($event)',
    '(window:pagehide)': 'onPageHide($event)',
  },
})
export class SaveDialog {
  private readonly flow = inject(SaveFlow);
  private readonly access = inject(AccessService);
  private readonly auth = inject(AuthService);
  private readonly checkSupport = inject(EXPORT_SUPPORT_CHECK);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly open = input(false);
  readonly project = input.required<EditorProject>();
  /** Stores the draft. False when that failed. */
  readonly flush = input.required<() => Promise<boolean>>();
  /** Recordings of the edit that the user may not use. They block saving. */
  readonly refusedSources = input<ReadonlyMap<string, SourceRefusal>>(new Map());
  /** Finishes the owner checks of the recordings; saving waits for it. */
  readonly checkSources = input<() => Promise<unknown>>(async () => undefined);
  readonly closed = output<void>();
  /** Name and output settings chosen here, as one change, when saving starts. */
  readonly projectChange = output<EditorProject>();

  /** True while a video is being created or uploaded. */
  readonly busy = this.flow.busy;

  protected readonly step = this.flow.step;
  protected readonly percent = this.flow.percent;
  protected readonly problem = this.flow.problem;
  protected readonly finishedFile = this.flow.finishedFile;
  protected readonly targets = signal<readonly UploadTarget[]>([PRIVATE_TARGET]);
  protected readonly targetsFailed = signal(false);
  protected readonly draftStored = signal(true);
  private readonly support = signal<ExportSupport | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', checkName],
    targetKey: [PRIVATE_TARGET.key],
    aspect: ['16:9' as AspectRatio],
    quality: [720 as OutputSettings['quality']],
    fps: [30 as OutputSettings['fps']],
  });
  private readonly choices = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );
  /** The edit with what is chosen here. */
  private readonly chosenProject = computed(() => {
    const { name, aspect, quality, fps } = this.choices();
    const renamed = renameProject(this.project(), name.trim());
    return updateOutput(renamed, { aspect, quality, fps });
  });

  protected readonly isEmpty = computed(() => this.project().clips.length === 0);
  protected readonly refused = computed(() => {
    const refused = this.refusedSources();
    return this.project().sources.flatMap(({ id, name }) => {
      const refusal = refused.get(id);
      if (!refusal) return [];
      const quoted = `“${name || 'Untitled recording'}”`;
      const text =
        refusal === 'not-owner'
          ? `${quoted} can’t be saved: only its owner can edit it. Remove its clips first.`
          : `${quoted} is no longer available. Remove its clips first.`;
      return [{ id, text }];
    });
  });
  /** Why neither saving nor downloading can start. */
  protected readonly blocked = computed(
    () => this.isEmpty() || !!this.unsupportedMessage() || this.refused().length > 0,
  );
  protected readonly length = computed(() => formatTime(projectDuration(this.project())));
  protected readonly size = computed(() => estimateSize(this.chosenProject()));
  protected readonly unsupportedMessage = computed(() => {
    if (this.support()?.supported !== false) return null;
    const { quality, fps } = this.choices();
    return quality === 720 && fps === 30
      ? 'Your browser can’t create videos. Use a current Chrome, Edge, Firefox or Safari 26 on a computer.'
      : 'Your browser can’t create a video with these settings. Choose 720p and 30 frames per second.';
  });
  protected readonly losesSound = computed(() => {
    const { clips, sources } = this.project();
    const support = this.support();
    const hasSound = clips.some(
      (clip) =>
        !clip.muted &&
        clip.volume > 0 &&
        sources.some((source) => source.id === clip.sourceId && source.hasAudio),
    );
    return hasSound && support?.supported === true && !support.audio;
  });

  protected readonly title = computed(() => {
    switch (this.step()) {
      case 'form':
        return 'Save video';
      case 'creating':
        return 'Creating video';
      case 'uploading':
        return 'Uploading video';
      case 'done':
        return this.target() ? 'Video saved' : 'Video ready';
      case 'failed':
        return this.finishedFile() ? 'Video not uploaded' : 'Video not created';
    }
  });
  protected readonly timeLeft = computed(() => {
    const seconds = this.flow.secondsLeft();
    if (seconds === null) return '';
    return seconds < 60 ? ', less than 1 min left' : `, about ${Math.round(seconds / 60)} min left`;
  });
  protected readonly announcement = computed(() => {
    const percent = Math.floor(this.percent() / ANNOUNCE_EVERY) * ANNOUNCE_EVERY;
    return this.busy() && percent > 0 ? `${this.title()}, ${percent} percent` : '';
  });
  private readonly target = computed(() => this.flow.request()?.target ?? null);
  /** Where the new recording will be found. */
  protected readonly destination = computed(() => {
    const target = this.target();
    if (!target) return null;
    const name = target.label.replace(/^(Group|Event): /, '');
    switch (target.type) {
      case SharingWithType.Group:
        return { place: `the group “${name}”`, link: '/videos', text: 'Go to lesson recordings' };
      case SharingWithType.Event:
        return { place: `the event “${name}”`, link: '/events', text: 'Go to events' };
      default:
        return { place: 'My recordings', link: '/videos/my', text: 'Go to my recordings' };
    }
  });

  private readonly dialog = viewChild(EditorDialog, { read: ElementRef<HTMLElement> });
  private readonly nameField = viewChild<ElementRef<HTMLElement>>('nameField');

  constructor() {
    keepScreenOn(this.busy);

    effect(() => {
      if (this.open()) untracked(() => this.onOpened());
    });
    // The focused button disappears together with its step.
    effect(() => {
      this.step();
      afterNextRender(() => this.dialog()?.nativeElement.querySelector('h2')?.focus(), {
        injector: this.injector,
      });
    });
    effect((onCleanup) => {
      if (!this.open()) return;
      const { aspect, quality, fps } = this.choices();
      let outdated = false;
      onCleanup(() => (outdated = true));
      void this.checkSupport({ aspect, quality, fps }).then((support) => {
        if (!outdated) this.support.set(support);
      });
    });
  }

  /**
   * For the route guard: false when the user stays to let the work finish. The browser's own confirm
   * on purpose: the guard needs the answer at once, and this dialog sits in the top layer, above any
   * Bulma modal of the shared ConfirmService.
   */
  confirmLeave(): boolean {
    if (!this.busy()) return true;
    const leave =
      this.doc.defaultView?.confirm(
        'The video is not saved yet. Leave this page and stop saving it?',
      ) ?? true;
    if (leave) this.flow.cancel();
    return leave;
  }

  protected save(): void {
    const { targetKey } = this.form.getRawValue();
    const target = this.targets().find(({ key }) => key === targetKey) ?? PRIVATE_TARGET;
    void this.start(target);
  }

  protected downloadOnly(): void {
    void this.start(null);
  }

  protected async retry(): Promise<void> {
    await this.flow.retry();
    this.downloadIfOnlyThat();
  }

  protected cancel(): void {
    this.flow.cancel();
  }

  protected removeClipsOf(sourceId: string): void {
    this.projectChange.emit(removeSourceAndClips(this.project(), sourceId));
    this.flow.reset();
  }

  protected changeSettings(): void {
    this.flow.reset();
  }

  protected async signIn(): Promise<void> {
    await Promise.all([this.flush()(), this.flow.discardBeforeLeaving()]);
    this.auth.login();
  }

  protected download(): void {
    const file = this.finishedFile();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = this.doc.createElement('a');
    link.href = url;
    link.download = videoFileName(this.flow.request()?.project.name ?? '');
    link.click();
    // The browser needs the address until it has started reading.
    setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS);
  }

  /** Chrome lets a page refuse Escape only once; the second one would close the dialog anyway. */
  protected onEscape(event: Event): void {
    if (this.busy()) event.preventDefault();
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.busy()) event.preventDefault();
  }

  /** Angular does not clean up when the page goes; a page kept for Back stays as it is. */
  protected onPageHide(event: PageTransitionEvent): void {
    if (!event.persisted) void this.flow.discardPending();
  }

  private onOpened(): void {
    this.flow.reset();
    const { name, output } = this.project();
    const { targetKey } = this.form.getRawValue();
    this.form.reset({ name, targetKey, ...output });
    this.loadTargets();
  }

  private async start(target: UploadTarget | null): Promise<void> {
    if (this.busy() || this.blocked()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.nameField()?.nativeElement.focus();
      return;
    }
    // A check that is still running may refuse a recording; the form then says which.
    await this.checkSources()();
    if (this.busy() || this.blocked()) return;
    const project = this.chosenProject();
    if (project !== this.project()) this.projectChange.emit(project);
    // Not awaited: storing the draft must not hold up the video.
    void this.flush()().then((stored) => this.draftStored.set(stored));
    await this.flow.start({ project, target });
    this.downloadIfOnlyThat();
  }

  private downloadIfOnlyThat(): void {
    if (this.step() === 'done' && !this.target()) this.download();
  }

  private loadTargets(): void {
    this.targetsFailed.set(false);
    loadUploadTargets(this.access)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (targets) => {
          this.targets.set(targets);
          const { targetKey } = this.form.controls;
          if (!targets.some(({ key }) => key === targetKey.value)) {
            targetKey.setValue(PRIVATE_TARGET.key);
          }
        },
        error: () => this.targetsFailed.set(true),
      });
  }
}

/** The API's rule, applied to the name as it is sent. */
function checkName(control: AbstractControl<string>): Record<string, true> | null {
  const { length } = control.value.trim();
  if (length < MIN_NAME_LENGTH) return { tooShort: true };
  return length > MAX_NAME_LENGTH ? { tooLong: true } : null;
}
