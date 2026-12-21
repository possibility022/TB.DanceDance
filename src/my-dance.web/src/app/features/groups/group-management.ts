import { RouterLink } from '@angular/router';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';

import { GroupsService } from '../../core/api/groups.service';
import { InviteLinksService } from '../../core/api/invite-links.service';
import {
  GroupAdminModel,
  GroupMemberModel,
  GroupModel,
  InviteLinkModel,
} from '../../core/api/api-models';
import { SeasonRangePipe } from '../../shared/format/season-range.pipe';
import { LongDatePipe } from '../../shared/format/long-date.pipe';
import { CopyLink } from '../../shared/ui/copy-link/copy-link';
import { buildShareMessage } from '../../shared/share/share-message';
import { AccessRequests } from '../access/access-requests';
import { AnonymousLinksManager } from '../anonymous-links/anonymous-links-manager';
import { Icon } from '../../shared/ui/icon/icon';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

/** Per-group admin screen: pending requests, members, admins, and invite links. Admin-only (server-enforced). */
@Component({
  selector: 'app-group-management',
  imports: [
    ReactiveFormsModule,
    AccessRequests,
    SeasonRangePipe,
    LongDatePipe,
    CopyLink,
    AnonymousLinksManager,
    RouterLink,
    Icon,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './group-management.html',
})
export class GroupManagement implements OnInit {
  /** Route param (`groups/:groupId/manage`). */
  readonly groupId = input.required<string>();

  private readonly groups = inject(GroupsService);
  private readonly confirmService = inject(ConfirmService);
  private readonly inviteLinks = inject(InviteLinksService);
  private readonly destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly failed = signal(false);

  readonly group = signal<GroupModel | null>(null);
  readonly admins = signal<readonly GroupAdminModel[]>([]);
  readonly members = signal<readonly GroupMemberModel[]>([]);

  readonly newAdminUserId = signal('');
  readonly addingAdmin = signal(false);
  readonly processingAdminId = signal<string | null>(null);
  readonly processingMemberId = signal<string | null>(null);

  readonly inviteLinksList = signal<readonly InviteLinkModel[]>([]);
  readonly generatingInviteLink = signal(false);
  readonly newInviteLinkUrl = signal<string | null>(null);
  readonly processingInviteLinkId = signal<string | null>(null);

  /** Pending edits to member join dates, keyed by user id (`yyyy-MM-dd`). */
  readonly editedJoinDates = signal<Readonly<Record<string, string>>>({});

  /** Outcome of the last join date save, shown next to that member's date. */
  readonly joinDateResult = signal<{ userId: string; saved: boolean } | null>(null);

  readonly savingGroup = signal(false);
  readonly groupSaveResult = signal<'saved' | 'failed' | null>(null);

  readonly groupForm = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(3)]],
    seasonStart: ['', Validators.required],
    seasonEnd: ['', Validators.required],
  });

  /** A group must always keep at least one admin, so the last one can't be removed. */
  readonly canRemoveAdmin = computed(() => this.admins().length > 1);

  ngOnInit(): void {
    this.load();
  }

  /** Initial load (and retry): shows the progress bar in place of the page content. */
  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.fetch();
  }

  /**
   * Re-reads the data and leaves the content on screen while doing so. Swapping it for the
   * progress bar after an action would collapse the page and lose the scroll position.
   */
  private fetch(): void {
    forkJoin({
      admins: this.groups.listAdmins(this.groupId()),
      members: this.groups.listMembers(this.groupId()),
      myGroups: this.groups.listMyGroups(),
      inviteLinks: this.inviteLinks.listForGroup(this.groupId()),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ admins, members, myGroups, inviteLinks }) => {
          this.admins.set(admins.admins ?? []);
          this.members.set(members.members ?? []);
          this.group.set((myGroups.groups ?? []).find((g) => g.id === this.groupId()) ?? null);
          this.inviteLinksList.set(inviteLinks.inviteLinks ?? []);
          // A refresh must not overwrite what the admin is typing into the group form.
          if (this.groupForm.pristine) {
            this.resetGroupForm();
          }
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  generateInviteLink(): void {
    if (this.generatingInviteLink()) {
      return;
    }
    this.generatingInviteLink.set(true);
    this.newInviteLinkUrl.set(null);

    this.inviteLinks
      .createForGroup(this.groupId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (link) => {
          this.generatingInviteLink.set(false);
          this.newInviteLinkUrl.set(link.url ?? null);
          this.fetch();
        },
        error: () => this.generatingInviteLink.set(false),
      });
  }

  async revokeInviteLink(link: InviteLinkModel): Promise<void> {
    if (!link.id || this.processingInviteLinkId()) {
      return;
    }
    const confirmed = await this.confirmService.confirm({
      title: 'Revoke invite link?',
      message: 'It can no longer be used to join.',
      confirmLabel: 'Revoke link',
      danger: true,
    });
    if (!confirmed || this.processingInviteLinkId()) {
      return;
    }
    this.processingInviteLinkId.set(link.id);
    this.inviteLinks
      .revoke(link.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.processingInviteLinkId.set(null);
          this.fetch();
        },
        error: () => this.processingInviteLinkId.set(null),
      });
  }

  /** A warm, ready-to-send invite message naming this group. */
  inviteMessage(url: string): string {
    return buildShareMessage('group', this.group()?.name, url);
  }

  memberName(entry: GroupAdminModel | GroupMemberModel): string {
    return (
      [entry.firstName, entry.lastName].filter(Boolean).join(' ').trim() ||
      (entry.email ?? 'Unknown')
    );
  }

  /** A member's join date as a `yyyy-MM-dd` string for the date input. */
  joinDateValue(member: GroupMemberModel): string {
    const edited = this.editedJoinDates()[member.userId ?? ''];
    if (edited !== undefined) {
      return edited;
    }
    return member.whenJoined ? new Date(member.whenJoined).toISOString().slice(0, 10) : '';
  }

  setJoinDate(userId: string, date: string): void {
    this.editedJoinDates.update((dates) => ({ ...dates, [userId]: date }));
  }

  saveGroup(): void {
    const { name, seasonStart, seasonEnd } = this.groupForm.getRawValue();
    if (this.groupForm.invalid || seasonStart > seasonEnd || this.savingGroup()) {
      return;
    }
    this.savingGroup.set(true);
    this.groupSaveResult.set(null);

    const changes = {
      name: name.trim(),
      seasonStart: new Date(seasonStart),
      seasonEnd: new Date(seasonEnd),
    };
    this.groups
      .updateGroup(this.groupId(), changes)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.savingGroup.set(false);
          this.groupSaveResult.set('saved');
          this.group.update((group) => group && { ...group, ...changes });
          this.resetGroupForm();
        },
        error: () => {
          this.savingGroup.set(false);
          this.groupSaveResult.set('failed');
        },
      });
  }

  private resetGroupForm(): void {
    const group = this.group();
    this.groupForm.reset({
      name: group?.name ?? '',
      seasonStart: dateInputValue(group?.seasonStart),
      seasonEnd: dateInputValue(group?.seasonEnd),
    });
  }

  addAdmin(event?: Event): void {
    // A plain <form> would otherwise submit natively and reload the whole page.
    event?.preventDefault();
    const userId = this.newAdminUserId().trim();
    if (!userId || this.addingAdmin()) {
      return;
    }
    this.addingAdmin.set(true);
    this.groups
      .addAdmin(this.groupId(), { userId })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.addingAdmin.set(false);
          this.newAdminUserId.set('');
          this.fetch();
        },
        error: () => this.addingAdmin.set(false),
      });
  }

  async removeAdmin(admin: GroupAdminModel): Promise<void> {
    if (!admin.userId || !this.canRemoveAdmin() || this.processingAdminId()) {
      return;
    }
    const confirmed = await this.confirmService.confirm({
      title: 'Remove admin?',
      message: `Remove ${this.memberName(admin)} as an admin of this group?`,
      confirmLabel: 'Remove admin',
      danger: true,
    });
    if (!confirmed || this.processingAdminId()) {
      return;
    }
    this.processingAdminId.set(admin.userId);
    this.groups
      .removeAdmin(this.groupId(), admin.userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.processingAdminId.set(null);
          this.fetch();
        },
        error: () => this.processingAdminId.set(null),
      });
  }

  saveJoinDate(member: GroupMemberModel): void {
    const userId = member.userId;
    const date = userId ? this.editedJoinDates()[userId] : undefined;
    if (!userId || !date || this.processingMemberId()) {
      return;
    }
    this.processingMemberId.set(userId);
    this.joinDateResult.set(null);
    const whenJoined = new Date(date);
    this.groups
      .updateMember(this.groupId(), userId, { whenJoined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.processingMemberId.set(null);
          this.joinDateResult.set({ userId, saved: true });
          this.members.update((members) =>
            members.map((m) => (m.userId === userId ? { ...m, whenJoined } : m)),
          );
          this.editedJoinDates.update(({ [userId]: _saved, ...rest }) => rest);
        },
        error: () => {
          this.processingMemberId.set(null);
          this.joinDateResult.set({ userId, saved: false });
        },
      });
  }

  async removeMember(member: GroupMemberModel): Promise<void> {
    if (!member.userId || this.processingMemberId()) {
      return;
    }
    const confirmed = await this.confirmService.confirm({
      title: 'Revoke access?',
      message: `Revoke access to this group for ${this.memberName(member)}?`,
      confirmLabel: 'Revoke access',
      danger: true,
    });
    if (!confirmed || this.processingMemberId()) {
      return;
    }
    this.processingMemberId.set(member.userId);
    this.groups
      .removeMember(this.groupId(), member.userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.processingMemberId.set(null);
          this.fetch();
        },
        error: () => this.processingMemberId.set(null),
      });
  }
}

/** The `yyyy-MM-dd` part of an API date. Sliced rather than parsed, to avoid timezone drift. */
function dateInputValue(value: Date | string | undefined): string {
  if (!value) {
    return '';
  }
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}
