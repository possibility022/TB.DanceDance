import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ConfirmHost } from './confirm-host';
import { ConfirmService } from './confirm.service';

function setup() {
  const fixture: ComponentFixture<ConfirmHost> = TestBed.createComponent(ConfirmHost);
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  const service = TestBed.inject(ConfirmService);
  const el = fixture.nativeElement as HTMLElement;
  const render = () => fixture.detectChanges();
  return { fixture, service, el, render };
}

function ok(el: HTMLElement): HTMLButtonElement {
  return el.querySelector<HTMLButtonElement>('.confirm-dialog__ok')!;
}

function typeInto(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('ConfirmHost', () => {
  afterEach(() => document.documentElement.classList.remove('is-clipped'));

  it('is closed while nothing is asked', () => {
    const { el } = setup();
    expect(el.querySelector('.modal')!.classList).not.toContain('is-active');
    expect(el.querySelector('.modal-card')).toBeNull();
  });

  it('shows a confirm with its title, message and a red button named after the action', async () => {
    const { el, service, render } = setup();
    const answer = service.confirm({
      title: 'Delete recording?',
      message: 'This removes it.',
      confirmLabel: 'Delete recording',
      danger: true,
    });
    render();
    const modal = el.querySelector('.modal')!;
    expect(modal.classList).toContain('is-active');
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-labelledby')).toBe('confirm-dialog-title');
    expect(modal.getAttribute('aria-describedby')).toBe('confirm-dialog-message');
    expect(el.querySelector('#confirm-dialog-title')!.textContent!.trim()).toBe('Delete recording?');
    expect(el.querySelector('#confirm-dialog-message')!.textContent).toContain('This removes it.');
    expect(ok(el).textContent!.trim()).toBe('Delete recording');
    expect(ok(el).classList).toContain('is-danger');
    ok(el).click();
    render();
    await expect(answer).resolves.toBe(true);
    expect(modal.classList).not.toContain('is-active');
  });

  it('uses a primary button when the action is not destructive', () => {
    const { el, service, render } = setup();
    void service.confirm({ title: 'Move?', message: 'Move it.' });
    render();
    expect(ok(el).classList).toContain('is-primary');
    expect(ok(el).classList).not.toContain('is-danger');
    expect(ok(el).textContent!.trim()).toBe('OK');
  });

  it.each([
    ['Cancel', '.confirm-dialog__cancel'],
    ['the close button', '.delete'],
    ['the background', '.modal-background'],
  ])('resolves false on %s', async (_name, selector) => {
    const { el, service, render } = setup();
    const answer = service.confirm({ title: 'Delete?', message: 'Sure?' });
    render();
    el.querySelector<HTMLElement>(selector)!.click();
    render();
    await expect(answer).resolves.toBe(false);
  });

  it('resolves false on Escape', async () => {
    const { service, render } = setup();
    const answer = service.confirm({ title: 'Delete?', message: 'Sure?' });
    render();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    render();
    await expect(answer).resolves.toBe(false);
  });

  it('shows a prompt with a labelled field holding the starting text, and focuses it', async () => {
    vi.useFakeTimers();
    try {
      const { el, service, render } = setup();
      const answer = service.prompt({
        title: 'Rename competition',
        label: 'Competition name',
        value: 'Old',
        confirmLabel: 'Rename',
      });
      render();
      vi.runAllTimers();
      const input = el.querySelector<HTMLInputElement>('#confirm-dialog-field')!;
      expect(el.querySelector('label[for="confirm-dialog-field"]')!.textContent).toBe('Competition name');
      expect(input.value).toBe('Old');
      expect(document.activeElement).toBe(input);
      typeInto(input, '  New name  ');
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      render();
      vi.useRealTimers();
      await expect(answer).resolves.toBe('New name');
    } finally {
      vi.useRealTimers();
    }
  });

  it('resolves a prompt to null on Cancel', async () => {
    const { el, service, render } = setup();
    const answer = service.prompt({ title: 'Rename', label: 'Name', value: 'Old' });
    render();
    el.querySelector<HTMLElement>('.confirm-dialog__cancel')!.click();
    await expect(answer).resolves.toBeNull();
  });

  it('keeps a required prompt open and explains when the field is empty or only spaces', () => {
    const { el, service, render } = setup();
    const done = vi.fn();
    void service.prompt({ title: 'Rename', label: 'Name', value: '', required: true }).then(done);
    render();
    const input = el.querySelector<HTMLInputElement>('#confirm-dialog-field')!;
    expect(el.querySelector('#confirm-dialog-error')).toBeNull();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    render();
    expect(service.request()).not.toBeNull();
    expect(el.querySelector('#confirm-dialog-error')!.textContent).toBe('Enter a name.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('confirm-dialog-error');
    typeInto(input, '   ');
    render();
    expect(el.querySelector('#confirm-dialog-error')!.textContent).toBe('Enter a name.');
    typeInto(input, 'Ok');
    render();
    expect(el.querySelector('#confirm-dialog-error')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('limits the length of a prompt', () => {
    const { el, service, render } = setup();
    void service.prompt({ title: 'Rename', label: 'Name', value: 'abcdef', maxLength: 3 });
    render();
    const input = el.querySelector<HTMLInputElement>('#confirm-dialog-field')!;
    expect(input.getAttribute('maxlength')).toBe('3');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    render();
    expect(service.request()).not.toBeNull();
    expect(el.querySelector('#confirm-dialog-error')!.textContent).toBe('Use at most 3 characters.');
  });

  it('moves the focus to the new question when one replaces another', async () => {
    const { el, service, render, fixture } = setup();
    void service.confirm({ title: 'Delete?', message: 'Sure?' });
    render();
    el.querySelector<HTMLElement>('.confirm-dialog__cancel')!.focus();
    void service.prompt({ title: 'Rename', label: 'Name', value: 'Old' });
    render();
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('#confirm-dialog-field'));
    el.querySelector<HTMLElement>('.confirm-dialog__cancel')!.focus();
    void service.confirm({ title: 'Move?', message: 'Move it.' });
    render();
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('.modal-card-title'));
  });

  it('starts a new prompt without the errors of the last one', () => {
    const { el, service, render } = setup();
    void service.prompt({ title: 'Rename', label: 'Name', value: '', required: true });
    render();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    render();
    expect(el.querySelector('#confirm-dialog-error')).not.toBeNull();
    void service.prompt({ title: 'Rename', label: 'Name', value: '', required: true });
    render();
    expect(el.querySelector('#confirm-dialog-error')).toBeNull();
  });
});
