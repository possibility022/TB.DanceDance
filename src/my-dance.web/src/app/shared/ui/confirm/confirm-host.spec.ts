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

  describe('edge cases', () => {
    const field = (el: HTMLElement) => el.querySelector<HTMLInputElement>('#confirm-dialog-field')!;

    it('submits a prompt with the OK button, as Enter in the field does, trimmed', async () => {
      const { el, service, render } = setup();
      const answer = service.prompt({ title: 'Rename', label: 'Name', value: 'Old' });
      render();
      expect(ok(el).getAttribute('type')).toBe('submit');
      typeInto(field(el), '\tWorlds 2026 ');
      ok(el).click();
      render();
      await expect(answer).resolves.toBe('Worlds 2026');
      expect(el.querySelector('.modal')!.classList).not.toContain('is-active');
    });

    it('accepts a prompt of exactly the longest length, and takes it once shortened', async () => {
      const { el, service, render } = setup();
      const answer = service.prompt({ title: 'Rename', label: 'Name', value: 'abcd', maxLength: 3 });
      render();
      ok(el).click();
      render();
      expect(service.request()).not.toBeNull();
      typeInto(field(el), 'abc');
      render();
      expect(el.querySelector('#confirm-dialog-error')).toBeNull();
      ok(el).click();
      render();
      await expect(answer).resolves.toBe('abc');
    });

    it('asks for text before the length when a required prompt is empty', () => {
      const { el, service, render } = setup();
      void service.prompt({ title: 'Rename', label: 'Competition name', required: true, maxLength: 5 });
      render();
      ok(el).click();
      render();
      expect(el.querySelector('#confirm-dialog-error')!.textContent).toBe('Enter a competition name.');
      expect(field(el).getAttribute('aria-required')).toBe('true');
    });

    it('lets an optional prompt be answered with nothing, as an empty text and not a cancel', async () => {
      const { el, service, render } = setup();
      const answer = service.prompt({ title: 'Note', label: 'Note' });
      render();
      expect(field(el).value).toBe('');
      expect(field(el).hasAttribute('aria-required')).toBe(false);
      expect(field(el).hasAttribute('maxlength')).toBe(false);
      typeInto(field(el), '   ');
      ok(el).click();
      render();
      await expect(answer).resolves.toBe('');
    });

    it.each([
      ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
      ['the background', (el: HTMLElement) => el.querySelector<HTMLElement>('.modal-background')!.click()],
      ['the close button', (el: HTMLElement) => el.querySelector<HTMLElement>('.delete')!.click()],
    ])('resolves a prompt to null on %s, even with text typed in', async (_name, dismiss) => {
      const { el, service, render } = setup();
      const answer = service.prompt({ title: 'Rename', label: 'Name', value: 'Old' });
      render();
      typeInto(field(el), 'Typed');
      dismiss(el);
      render();
      await expect(answer).resolves.toBeNull();
      expect(el.querySelector('.modal-card')).toBeNull();
    });

    it('starts the next prompt with its own text, not what was typed in the last one', async () => {
      const { el, service, render } = setup();
      const first = service.prompt({ title: 'Rename', label: 'Name', value: 'One' });
      render();
      typeInto(field(el), 'Typed but cancelled');
      el.querySelector<HTMLElement>('.confirm-dialog__cancel')!.click();
      render();
      await expect(first).resolves.toBeNull();

      const second = service.prompt({ title: 'Rename', label: 'Name', value: 'Two' });
      render();
      expect(field(el).value).toBe('Two');
      ok(el).click();
      await expect(second).resolves.toBe('Two');

      void service.prompt({ title: 'Name it', label: 'Name' });
      render();
      expect(field(el).value).toBe('');
    });

    it('drops the limits of the last prompt for the next one', async () => {
      const { el, service, render } = setup();
      void service.prompt({ title: 'Rename', label: 'Name', value: '', required: true, maxLength: 3 });
      render();
      el.querySelector<HTMLElement>('.confirm-dialog__cancel')!.click();
      render();
      const answer = service.prompt({ title: 'Note', label: 'Note', value: 'longer than three' });
      render();
      expect(field(el).hasAttribute('maxlength')).toBe(false);
      ok(el).click();
      render();
      await expect(answer).resolves.toBe('longer than three');
    });

    it('swaps a confirm for a prompt in place: the message and its description go, the field comes', async () => {
      const { el, service, render } = setup();
      const first = service.confirm({ title: 'Delete?', message: 'Sure?', danger: true });
      render();
      const second = service.prompt({ title: 'Rename', label: 'Name', value: 'Old' });
      render();
      await expect(first).resolves.toBe(false);
      const modal = el.querySelector('.modal')!;
      expect(modal.classList).toContain('is-active');
      expect(modal.hasAttribute('aria-describedby')).toBe(false);
      expect(el.querySelector('#confirm-dialog-message')).toBeNull();
      expect(el.querySelector('#confirm-dialog-title')!.textContent!.trim()).toBe('Rename');
      expect(ok(el).classList).toContain('is-primary');
      expect(ok(el).classList).not.toContain('is-danger');
      ok(el).click();
      await expect(second).resolves.toBe('Old');
    });

    it('answers only the question on screen when OK is pressed twice', async () => {
      const { el, service, render } = setup();
      const answer = service.confirm({ title: 'Delete?', message: 'Sure?' });
      render();
      const button = ok(el);
      button.click();
      button.click();
      render();
      await expect(answer).resolves.toBe(true);
      expect(service.request()).toBeNull();
    });

    it('gives the focus back to the button that asked once the question is answered', () => {
      vi.useFakeTimers();
      try {
        const { el, service, render } = setup();
        const opener = document.createElement('button');
        document.body.appendChild(opener);
        opener.focus();
        void service.confirm({ title: 'Delete?', message: 'Sure?' });
        render();
        vi.runAllTimers();
        expect(document.activeElement).toBe(el.querySelector('.modal-card-title'));
        el.querySelector<HTMLElement>('.confirm-dialog__cancel')!.click();
        render();
        expect(document.activeElement).toBe(opener);
        opener.remove();
      } finally {
        vi.useRealTimers();
      }
    });

    it('closes when the service cancels the question (leaving the page)', async () => {
      const { el, service, render } = setup();
      const answer = service.confirm({ title: 'Delete?', message: 'Sure?' });
      render();
      service.answer(null);
      render();
      await expect(answer).resolves.toBe(false);
      expect(el.querySelector('.modal')!.classList).not.toContain('is-active');
      expect(document.documentElement.classList).not.toContain('is-clipped');
    });
  });
});
