import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { TransfersService } from '../../core/api/transfers.service';
import { TransferSummaryResponse } from '../../core/api/api-models';
import { FileSizePipe } from '../../shared/format/file-size.pipe';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { CopyLink } from '../../shared/ui/copy-link/copy-link';
import { buildShareMessage } from '../../shared/share/share-message';
import { RouterLink } from '@angular/router';
import { EmptyState } from '../../shared/ui/empty-state/empty-state';

/** Sender-facing list of the user's outgoing transfers, with revoke on pending ones and
 * roll-back on accepted ones still inside the rollback window. */
@Component({
  selector: 'app-my-transfers',
  imports: [FileSizePipe, LongDatePipe, CopyLink, RouterLink, EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-transfers.html',
  styles: `
    .my-transfers__info {
      flex: 1 1 16rem;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class MyTransfers {
  private readonly transfers = inject(TransfersService);
  private readonly destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly items = signal<readonly TransferSummaryResponse[]>([]);
  private readonly revokingId = signal<string | null>(null);
  private readonly rollingBackId = signal<string | null>(null);

  constructor() {
    this.load();
  }

  /** The status as words: `RolledBack` reads "Rolled back". */
  statusLabel(transfer: TransferSummaryResponse): string {
    const status = transfer.status ?? '';
    const words = status.replace(/([a-z])([A-Z])/g, '$1 $2');
    return words.charAt(0) + words.slice(1).toLowerCase();
  }

  isPending(transfer: TransferSummaryResponse): boolean {
    return transfer.status === 'Pending';
  }

  isAccepted(transfer: TransferSummaryResponse): boolean {
    return transfer.status === 'Accepted';
  }

  isRollingBack(transfer: TransferSummaryResponse): boolean {
    return this.rollingBackId() === transfer.linkId;
  }

  /** Whether the rollback window is still open for this Accepted transfer. */
  canRollback(transfer: TransferSummaryResponse): boolean {
    return (
      this.isAccepted(transfer) &&
      !!transfer.rollbackDeadline &&
      new Date() < new Date(transfer.rollbackDeadline)
    );
  }

  /** Absolute, copyable transfer URL — falls back to the current origin if the API returned a relative url. */
  shareUrl(transfer: TransferSummaryResponse): string {
    const url = transfer.shareUrl ?? '';
    if (/^https?:\/\//i.test(url)) {
      return url;
    }
    return `${window.location.origin}/transfer/${transfer.linkId ?? ''}`;
  }

  /** A warm, ready-to-send message offering this transfer's recording(s) to the recipient. */
  shareMessage(transfer: TransferSummaryResponse): string {
    const items = transfer.items ?? [];
    const first = items[0]?.name;
    const title = first && items.length > 1 ? `${first} (+${items.length - 1} more)` : first;
    return buildShareMessage('transfer', title, this.shareUrl(transfer));
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);

    this.transfers
      .getMyTransfers()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.items.set(response.transfers ?? []);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  revoke(transfer: TransferSummaryResponse): void {
    const linkId = transfer.linkId;
    if (!linkId || this.revokingId() === linkId) {
      return;
    }
    this.revokingId.set(linkId);
    this.transfers
      .revokeTransfer(linkId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.items.update((items) =>
            items.map((t) => (t.linkId === linkId ? { ...t, status: 'Revoked' } : t)),
          );
          this.revokingId.set(null);
        },
        error: () => this.revokingId.set(null),
      });
  }

  rollback(transfer: TransferSummaryResponse): void {
    const linkId = transfer.linkId;
    if (!linkId || this.rollingBackId() === linkId) {
      return;
    }
    this.rollingBackId.set(linkId);
    this.transfers
      .rollbackTransfer(linkId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.items.update((items) =>
            items.map((t) => (t.linkId === linkId ? { ...t, status: 'RolledBack' } : t)),
          );
          this.rollingBackId.set(null);
        },
        error: () => this.rollingBackId.set(null),
      });
  }
}
