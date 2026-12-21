import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { EventManagement } from './event-management';
import { InviteLinksService } from '../../core/api/invite-links.service';
import { AccessService } from '../../core/api/access.service';
import { AnonymousLinksService } from '../../core/api/anonymous-links.service';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

function createFixture() {
  const inviteLinks = {
    listForEvent: vi.fn(() => of({ inviteLinks: [{ id: 'l1', url: 'https://example.test/invite/l1' }] })),
    createForEvent: vi.fn(() => of({ id: 'l2', url: 'https://example.test/invite/l2' })),
    revoke: vi.fn(() => of(void 0)),
  };
  const access = {
    getAllEventsAndGroups: vi.fn(() => of({ events: [{ id: 'e1', name: 'Spring Ball' }], groups: [] })),
  };
  const anonymousLinks = {
    list: vi.fn(() => of({ links: [] })),
    create: vi.fn(() => of({ id: 'a1', url: 'https://example.test/view/token' })),
    revoke: vi.fn(() => of(void 0)),
  };
  TestBed.configureTestingModule({
    imports: [EventManagement],
    providers: [
      provideRouter([]),
      { provide: InviteLinksService, useValue: inviteLinks },
      { provide: AccessService, useValue: access },
      { provide: AnonymousLinksService, useValue: anonymousLinks },
    ],
  });
  const fixture = TestBed.createComponent(EventManagement);
  fixture.componentRef.setInput('eventId', 'e1');
  fixture.detectChanges();
  return { fixture, inviteLinks, component: fixture.componentInstance };
}

describe('EventManagement', () => {
  it('loads the invite links and the event name', () => {
    const { component, inviteLinks } = createFixture();
    expect(inviteLinks.listForEvent).toHaveBeenCalledWith('e1');
    expect(component.links()).toHaveLength(1);
    expect(component.eventName()).toBe('Spring Ball');
  });

  it('revokes an invite link only after confirmation, then reloads the list', async () => {
    const { component, inviteLinks } = createFixture();
    const confirm = vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

    await component.revoke({ id: 'l1' });
    expect(inviteLinks.revoke).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Revoke link', danger: true }),
    );

    confirm.mockResolvedValue(true);
    await component.revoke({ id: 'l1' });
    expect(inviteLinks.revoke).toHaveBeenCalledWith('l1');
    expect(inviteLinks.listForEvent).toHaveBeenCalledTimes(2);
    expect(component.processingLinkId()).toBeNull();
  });
});
