import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';

import { GroupManagement } from './group-management';
import { GroupsService } from '../../core/api/groups.service';
import { AccessService } from '../../core/api/access.service';
import { InviteLinksService } from '../../core/api/invite-links.service';
import { AnonymousLinksService } from '../../core/api/anonymous-links.service';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

interface Overrides {
  admins?: { userId?: string; firstName?: string; lastName?: string; email?: string }[];
  members?: { userId?: string; email?: string; whenJoined?: Date }[];
  myGroups?: { id?: string; name?: string; seasonStart?: Date; seasonEnd?: Date }[];
  inviteLinks?: { id?: string; status?: string }[];
  addAdmin?: ReturnType<typeof vi.fn>;
  removeAdmin?: ReturnType<typeof vi.fn>;
  updateMember?: ReturnType<typeof vi.fn>;
  updateGroup?: ReturnType<typeof vi.fn>;
  removeMember?: ReturnType<typeof vi.fn>;
}

function createFixture(overrides: Overrides = {}) {
  const groups = {
    listAdmins: vi.fn(() => of({ admins: overrides.admins ?? [{ userId: 'a1', email: 'a1@x' }] })),
    listMembers: vi.fn(() => of({ members: overrides.members ?? [{ userId: 'm1', email: 'm1@x' }] })),
    listMyGroups: vi.fn(() =>
      of({
        groups: overrides.myGroups ?? [
          { id: 'g1', name: 'Beginners', seasonStart: new Date('2024-09-01'), seasonEnd: new Date('2025-08-31') },
        ],
      }),
    ),
    addAdmin: overrides.addAdmin ?? vi.fn(() => of(void 0)),
    removeAdmin: overrides.removeAdmin ?? vi.fn(() => of(void 0)),
    updateMember: overrides.updateMember ?? vi.fn(() => of(void 0)),
    removeMember: overrides.removeMember ?? vi.fn(() => of(void 0)),
    updateGroup: overrides.updateGroup ?? vi.fn(() => of(void 0)),
  };
  const access = {
    listAccessRequests: vi.fn(() => of({ accessRequests: [] })),
    approveAccessRequest: vi.fn(() => of(void 0)),
  };
  const inviteLinks = {
    listForGroup: vi.fn(() => of({ inviteLinks: overrides.inviteLinks ?? [] })),
    createForGroup: vi.fn(() => of({ id: 'l1', url: 'https://example.test/invite/l1' })),
    revoke: vi.fn(() => of(void 0)),
  };

  const anonymousLinks = {
    list: vi.fn(() => of({ links: [] })),
    create: vi.fn(() => of({ id: 'a1', url: 'https://example.test/view/token' })),
    revoke: vi.fn(() => of(void 0)),
  };

  TestBed.configureTestingModule({
    imports: [GroupManagement],
    providers: [
      provideRouter([]),
      { provide: GroupsService, useValue: groups },
      { provide: AccessService, useValue: access },
      { provide: InviteLinksService, useValue: inviteLinks },
      { provide: AnonymousLinksService, useValue: anonymousLinks },
    ],
  });

  const fixture = TestBed.createComponent(GroupManagement);
  fixture.componentRef.setInput('groupId', 'g1');
  fixture.detectChanges();
  return { fixture, groups, inviteLinks, component: fixture.componentInstance };
}

describe('GroupManagement', () => {
  it('loads admins and members for the group', () => {
    const { component, groups } = createFixture();
    expect(groups.listAdmins).toHaveBeenCalledWith('g1');
    expect(groups.listMembers).toHaveBeenCalledWith('g1');
    expect(component.loading()).toBe(false);
    expect(component.admins()).toHaveLength(1);
    expect(component.members()).toHaveLength(1);
  });

  it('shows the group name and season in the header', () => {
    const { fixture } = createFixture();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Beginners');
    expect(el.querySelector('header')?.textContent).toContain('Sep 2024 – Aug 2025');
  });

  it('disallows removing the only admin (last-admin guard)', () => {
    const { component } = createFixture({ admins: [{ userId: 'a1', email: 'a1@x' }] });
    expect(component.canRemoveAdmin()).toBe(false);
  });

  it('allows removing an admin when more than one remains', () => {
    const { component } = createFixture({
      admins: [
        { userId: 'a1', email: 'a1@x' },
        { userId: 'a2', email: 'a2@x' },
      ],
    });
    expect(component.canRemoveAdmin()).toBe(true);
  });

  it('does not call removeAdmin while the last-admin guard is active', () => {
    const removeAdmin = vi.fn(() => of(void 0));
    const { component, groups } = createFixture({ admins: [{ userId: 'a1', email: 'a1@x' }], removeAdmin });
    component.removeAdmin({ userId: 'a1' });
    expect(groups.removeAdmin).not.toHaveBeenCalled();
  });

  it('adds an admin by user id then reloads', () => {
    const { component, groups } = createFixture();
    component.newAdminUserId.set('u9');
    component.addAdmin();
    expect(groups.addAdmin).toHaveBeenCalledWith('g1', { userId: 'u9' });
    expect(component.newAdminUserId()).toBe('');
    expect(groups.listAdmins).toHaveBeenCalledTimes(2);
  });

  it('saves an edited member join date', () => {
    const { component, groups } = createFixture({ members: [{ userId: 'm1', email: 'm1@x' }] });
    component.setJoinDate('m1', '2024-03-04');
    component.saveJoinDate({ userId: 'm1' });
    expect(groups.updateMember).toHaveBeenCalledWith('g1', 'm1', { whenJoined: new Date('2024-03-04') });
  });

  it('keeps the page content in place when saving a join date', () => {
    const { component, groups, fixture } = createFixture();
    component.setJoinDate('m1', '2024-03-04');
    component.saveJoinDate({ userId: 'm1' });
    fixture.detectChanges();

    expect(component.loading()).toBe(false);
    expect(groups.listMembers).toHaveBeenCalledTimes(1);
    expect(component.joinDateValue(component.members()[0])).toBe('2024-03-04');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Saved.');
  });

  it('does not show the progress bar while refreshing after an action', () => {
    const { component, groups } = createFixture();
    groups.listMembers.mockReturnValue(NEVER);
    component.newAdminUserId.set('u9');
    component.addAdmin();
    expect(component.loading()).toBe(false);
  });

  it('stops the add-admin form from reloading the page', () => {
    const { fixture } = createFixture();
    const form = (fixture.nativeElement as HTMLElement)
      .querySelector('[aria-label="User id to add as admin"]')!
      .closest('form')!;
    const submit = new Event('submit', { cancelable: true });
    form.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
  });

  it('prefills the group form and saves a new name and season', () => {
    const { component, groups, fixture } = createFixture();
    expect(component.groupForm.getRawValue()).toEqual({
      name: 'Beginners',
      seasonStart: '2024-09-01',
      seasonEnd: '2025-08-31',
    });

    component.groupForm.setValue({ name: 'Advanced', seasonStart: '2025-09-01', seasonEnd: '2026-06-30' });
    component.saveGroup();
    fixture.detectChanges();

    expect(groups.updateGroup).toHaveBeenCalledWith('g1', {
      name: 'Advanced',
      seasonStart: new Date('2025-09-01'),
      seasonEnd: new Date('2026-06-30'),
    });
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent).toContain('Advanced');
  });

  it('does not save a season that ends before it starts', () => {
    const { component, groups } = createFixture();
    component.groupForm.setValue({ name: 'Advanced', seasonStart: '2026-09-01', seasonEnd: '2025-06-30' });
    component.saveGroup();
    expect(groups.updateGroup).not.toHaveBeenCalled();
  });

  it('removes a member only after confirmation', async () => {
    const { component, groups } = createFixture({ members: [{ userId: 'm1', email: 'm1@x' }] });
    const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

    await component.removeMember({ userId: 'm1', email: 'm1@x' });
    expect(groups.removeMember).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Revoke access', danger: true }),
    );

    confirm.mockResolvedValue(true);
    await component.removeMember({ userId: 'm1', email: 'm1@x' });
    expect(groups.removeMember).toHaveBeenCalledWith('g1', 'm1');
  });

  it('removes an admin only after confirmation', async () => {
    const { component, groups } = createFixture({
      admins: [
        { userId: 'a1', email: 'a1@x' },
        { userId: 'a2', email: 'a2@x' },
      ],
    });
    const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

    await component.removeAdmin({ userId: 'a2', email: 'a2@x' });
    expect(groups.removeAdmin).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    await component.removeAdmin({ userId: 'a2', email: 'a2@x' });
    expect(groups.removeAdmin).toHaveBeenCalledWith('g1', 'a2');
  });

  it('revokes an invite link only after confirmation', async () => {
    const { component, inviteLinks } = createFixture();
    const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

    await component.revokeInviteLink({ id: 'l1' });
    expect(inviteLinks.revoke).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    await component.revokeInviteLink({ id: 'l1' });
    expect(inviteLinks.revoke).toHaveBeenCalledWith('l1');
  });
});
