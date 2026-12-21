import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { VideoInformation } from '../../core/api/api-models';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';
import { Modal } from '../../shared/ui/modal/modal';

/** Modal: pick recordings to add to a competition. Stays open across multiple adds. */
@Component({
  selector: 'app-add-videos-dialog',
  imports: [LongDatePipe, EmptyState, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './add-videos-dialog.html',
  styles: `
    .add-list__row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.625rem 0;
      border-bottom: 1px solid var(--bulma-border-weak);
    }
    .add-list__row:last-child {
      border-bottom: 0;
    }
    .add-list__thumb {
      flex: none;
      width: 5rem;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      border-radius: var(--bulma-radius);
      background: var(--bulma-scheme-main-ter);
    }
    .add-list__text {
      flex: 1 1 auto;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class AddVideosDialog {
  readonly open = input(false);
  readonly videos = input<readonly VideoInformation[]>([]);
  /** Per-video warning badge (e.g. already grouped into another competition), keyed by videoId. */
  readonly badges = input<ReadonlyMap<string, string>>(new Map());
  readonly error = input<string | null>(null);
  readonly add = output<VideoInformation>();
  readonly closed = output<void>();

  close(): void {
    this.closed.emit();
  }
}
