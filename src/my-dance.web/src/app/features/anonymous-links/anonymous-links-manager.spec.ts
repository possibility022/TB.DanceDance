import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';

import {
  AnonymousLinksManager,
  DEFAULT_EXPIRATION_DAYS,
  EXPIRATION_OPTIONS,
  MAX_EXPIRATION_DAYS,
} from './anonymous-links-manager';
import { AnonymousLinksService } from '../../core/api/anonymous-links.service';
import { AnonymousShareLinkResponse } from '../../core/api/api-models';
import { ConfirmService } from '../../shared/ui/confirm/confirm.service';

function createFixture(
  overrides: {
    links?: AnonymousShareLinkResponse[];
    list?: ReturnType<typeof vi.fn>;
    create?: ReturnType<typeof vi.fn>;
    revoke?: ReturnType<typeof vi.fn>;
    target?: 'group' | 'event';
  } = {},
) {
  const service = {
    list: overrides.list ?? vi.fn(() => of({ links: overrides.links ?? [] })),
    create:
      overrides.create ??
      vi.fn(() =>
        of({
          id: 'new',
          url: 'https://app.test/view/secret-token',
          expireAt: new Date('2027-01-14'),
        }),
      ),
    revoke: overrides.revoke ?? vi.fn(() => of(void 0)),
  };

  TestBed.configureTestingModule({
    imports: [AnonymousLinksManager],
    providers: [{ provide: AnonymousLinksService, useValue: service }],
  });

  const fixture: ComponentFixture<AnonymousLinksManager> =
    TestBed.createComponent(AnonymousLinksManager);
  fixture.componentRef.setInput('target', overrides.target ?? 'group');
  fixture.componentRef.setInput('targetId', 'g1');
  fixture.componentRef.setInput('targetName', 'Beginners');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, service, el, component: fixture.componentInstance };
}

describe('AnonymousLinksManager', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads the links of its target', () => {
    const { service, component } = createFixture({
      target: 'event',
      links: [{ id: 'l1', status: 'Active' }],
    });

    expect(service.list).toHaveBeenCalledWith('event', 'g1');
    expect(component.loading()).toBe(false);
    expect(component.links()).toHaveLength(1);
  });

  it('defaults to 30 days and offers at most one year', () => {
    const { component, el } = createFixture();

    expect(component.form.controls.expirationDays.value).toBe(DEFAULT_EXPIRATION_DAYS);
    expect(Math.max(...EXPIRATION_OPTIONS.map((o) => o.days))).toBe(MAX_EXPIRATION_DAYS);
    expect(el.querySelectorAll('select option')).toHaveLength(EXPIRATION_OPTIONS.length);
  });

  it('rejects an expiration beyond one year and a too long name', () => {
    const { component } = createFixture();

    component.form.controls.expirationDays.setValue(366);
    expect(component.form.invalid).toBe(true);

    component.form.controls.expirationDays.setValue(365);
    component.form.controls.name.setValue('x'.repeat(101));
    expect(component.form.invalid).toBe(true);
  });

  it('creates a link with the chosen expiration and trimmed name, then shows it once', () => {
    const { component, service, fixture, el } = createFixture();
    component.form.setValue({ expirationDays: 90, name: '  Parents  ' });

    component.create();
    fixture.detectChanges();

    expect(service.create).toHaveBeenCalledWith('group', 'g1', {
      expirationDays: 90,
      name: 'Parents',
    });
    expect(component.newLink()?.url).toBe('https://app.test/view/secret-token');
    expect(service.list).toHaveBeenCalledTimes(2);
    // The form is back to its defaults for the next link.
    expect(component.form.getRawValue()).toEqual({
      expirationDays: DEFAULT_EXPIRATION_DAYS,
      name: '',
    });

    const input = el.querySelector<HTMLInputElement>('app-copy-link input');
    expect(input?.value).toBe('https://app.test/view/secret-token');
    expect(el.textContent).toContain("it won't be shown again");
    expect(component.newLinkMessage()).toContain('“Beginners”');
  });

  it('sends no name when it is left empty', () => {
    const { component, service } = createFixture();

    component.create();

    expect(service.create).toHaveBeenCalledWith('group', 'g1', {
      expirationDays: DEFAULT_EXPIRATION_DAYS,
      name: undefined,
    });
  });

  it('explains a refusal from the server', () => {
    const { component } = createFixture({
      create: vi.fn(() => throwError(() => new HttpErrorResponse({ status: 403 }))),
    });

    component.create();

    expect(component.creating()).toBe(false);
    expect(component.newLink()).toBeNull();
    expect(component.createError()).toBe('Only admins of this group can create links.');
  });

  it('offers revoke only for active links', () => {
    const { el } = createFixture({
      links: [
        { id: 'a', status: 'Active', name: 'Parents' },
        { id: 'e', status: 'Expired' },
        { id: 'r', status: 'Revoked' },
      ],
    });

    const buttons = Array.from(el.querySelectorAll('tbody button'));
    expect(buttons).toHaveLength(1);
    expect(buttons[0].getAttribute('aria-label')).toBe('Revoke link “Parents”');
  });

  it('revokes a link after confirmation and refreshes the list', async () => {
    const { component, service } = createFixture();
    vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);

    await component.revoke({ id: 'l1', status: 'Active' });

    expect(service.revoke).toHaveBeenCalledWith('l1');
    expect(service.list).toHaveBeenCalledTimes(2);
  });

  it('does not revoke when the confirmation is cancelled', async () => {
    const { component, service } = createFixture();
    vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(false);

    await component.revoke({ id: 'l1', status: 'Active' });

    expect(service.revoke).not.toHaveBeenCalled();
  });

  it('hides the just-created url once that link is revoked', async () => {
    const { component } = createFixture();
    vi.spyOn(TestBed.inject(ConfirmService), 'confirm').mockResolvedValue(true);
    component.create();
    expect(component.newLink()).not.toBeNull();

    await component.revoke({ id: 'new', status: 'Active' });

    expect(component.newLink()).toBeNull();
  });

  it('shows the failed state when the list cannot be loaded', () => {
    const { component, el } = createFixture({
      list: vi.fn(() => throwError(() => new Error('x'))),
    });

    expect(component.failed()).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain("couldn't load the links");
  });
});
