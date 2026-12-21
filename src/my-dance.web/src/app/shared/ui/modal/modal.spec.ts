import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Modal, anyModalOpen } from './modal';
import { ConfirmHost } from '../confirm/confirm-host';
import { ConfirmService } from '../confirm/confirm.service';

@Component({
  imports: [Modal],
  template: `
    <button type="button" id="opener" (click)="open.set(true)">Open</button>
    <div class="modal" [class.is-active]="open()" [appModal]="open()" (dismiss)="dismissed = dismissed + 1">
      <h2 class="modal-card-title" tabindex="-1">Title</h2>
      <input id="field" />
    </div>
  `,
})
class Host {
  readonly open = signal(false);
  dismissed = 0;
}

@Component({
  imports: [Modal],
  template: `
    <div class="modal is-active" [appModal]="true" appModalFocus="#field">
      <h2 class="modal-card-title" tabindex="-1">Title</h2>
      <input id="field" />
    </div>
  `,
})
class FocusHost {}

@Component({
  imports: [Modal],
  template: `
    <div class="modal" [appModal]="lower()" (dismiss)="lowerDismissed = lowerDismissed + 1"></div>
    <div class="modal" [appModal]="upper()" (dismiss)="upperDismissed = upperDismissed + 1"></div>
  `,
})
class StackHost {
  readonly lower = signal(true);
  readonly upper = signal(false);
  lowerDismissed = 0;
  upperDismissed = 0;
}

@Component({
  imports: [Modal],
  template: `
    @if (lowerShown()) {
      <div class="modal" [appModal]="lower()" (dismiss)="lowerDismissed = lowerDismissed + 1"></div>
    }
    <div class="modal" [appModal]="upper()" (dismiss)="upperDismissed = upperDismissed + 1"></div>
  `,
})
class RemovableStackHost {
  readonly lowerShown = signal(true);
  readonly lower = signal(true);
  readonly upper = signal(false);
  lowerDismissed = 0;
  upperDismissed = 0;
}

@Component({
  imports: [Modal, ConfirmHost],
  template: `
    <div class="modal" [appModal]="open()" (dismiss)="dismissed = dismissed + 1">
      <button type="button" id="inside">Add</button>
    </div>
    <app-confirm-host />
  `,
})
class DialogWithConfirmHost {
  readonly open = signal(true);
  dismissed = 0;
}

function setup() {
  const fixture = TestBed.createComponent(Host);
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  return { fixture, host: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}

function escape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
}

describe('Modal', () => {
  afterEach(() => vi.useRealTimers());

  it('marks the element as a modal dialog', () => {
    const { el } = setup();
    const modal = el.querySelector('.modal')!;
    expect(modal.getAttribute('role')).toBe('dialog');
    expect(modal.getAttribute('aria-modal')).toBe('true');
  });

  it('marks the Escape it uses as handled, and says whether a dialog is open', () => {
    const { fixture, host } = setup();
    const unused = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(unused);
    expect(unused.defaultPrevented).toBe(false);
    expect(anyModalOpen()).toBe(false);
    host.open.set(true);
    fixture.detectChanges();
    expect(anyModalOpen()).toBe(true);
    const used = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(used);
    expect(used.defaultPrevented).toBe(true);
    host.open.set(false);
    fixture.detectChanges();
    expect(anyModalOpen()).toBe(false);
  });

  it('asks to close on Escape only while open', () => {
    const { fixture, host } = setup();
    escape();
    expect(host.dismissed).toBe(0);
    host.open.set(true);
    fixture.detectChanges();
    escape();
    expect(host.dismissed).toBe(1);
  });

  it('moves focus to the title when it opens and gives it back when it closes', () => {
    vi.useFakeTimers();
    const { fixture, host, el } = setup();
    const opener = el.querySelector<HTMLButtonElement>('#opener')!;
    opener.focus();
    host.open.set(true);
    fixture.detectChanges();
    vi.runAllTimers();
    expect(document.activeElement).toBe(el.querySelector('.modal-card-title'));
    host.open.set(false);
    fixture.detectChanges();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab inside the dialog: from the last control back to the first, and the other way', () => {
    const { fixture, host, el } = setup();
    host.open.set(true);
    fixture.detectChanges();
    const modal = el.querySelector<HTMLElement>('.modal')!;
    const field = el.querySelector<HTMLInputElement>('#field')!;
    const items = [...modal.querySelectorAll<HTMLElement>('input')];
    // jsdom has no layout, so pretend every control is rendered.
    for (const item of items) {
      item.getClientRects = () => [{}] as unknown as DOMRectList;
    }
    field.focus();
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    field.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field);
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    field.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
  });

  it('moves focus to the element named by appModalFocus instead of the title', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(FocusHost);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    vi.runAllTimers();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('#field'));
  });

  it('stops the page behind from scrolling while open', () => {
    const { fixture, host } = setup();
    host.open.set(true);
    fixture.detectChanges();
    expect(document.documentElement.classList).toContain('is-clipped');
    host.open.set(false);
    fixture.detectChanges();
    expect(document.documentElement.classList).not.toContain('is-clipped');
  });

  it('gives Escape only to the topmost of two open dialogs, and keeps the page clipped until both close', () => {
    const fixture = TestBed.createComponent(StackHost);
    const host = fixture.componentInstance;
    fixture.detectChanges();
    host.upper.set(true);
    fixture.detectChanges();
    escape();
    expect(host.upperDismissed).toBe(1);
    expect(host.lowerDismissed).toBe(0);
    host.upper.set(false);
    fixture.detectChanges();
    expect(document.documentElement.classList).toContain('is-clipped');
    escape();
    expect(host.lowerDismissed).toBe(1);
    host.lower.set(false);
    fixture.detectChanges();
    expect(document.documentElement.classList).not.toContain('is-clipped');
  });

  describe('stacking edge cases', () => {
    afterEach(() => document.documentElement.classList.remove('is-clipped'));

    it('keeps Escape on the upper dialog when the lower one closes first', () => {
      const fixture = TestBed.createComponent(StackHost);
      const host = fixture.componentInstance;
      fixture.detectChanges();
      host.upper.set(true);
      fixture.detectChanges();
      host.lower.set(false);
      fixture.detectChanges();
      expect(anyModalOpen()).toBe(true);
      expect(document.documentElement.classList).toContain('is-clipped');
      escape();
      expect(host.upperDismissed).toBe(1);
      expect(host.lowerDismissed).toBe(0);
      host.upper.set(false);
      fixture.detectChanges();
      expect(anyModalOpen()).toBe(false);
      expect(document.documentElement.classList).not.toContain('is-clipped');
    });

    it('puts a dialog opened again on top of the one that stayed open', () => {
      const fixture = TestBed.createComponent(StackHost);
      const host = fixture.componentInstance;
      fixture.detectChanges();
      host.upper.set(true);
      fixture.detectChanges();
      host.lower.set(false);
      fixture.detectChanges();
      host.lower.set(true);
      fixture.detectChanges();
      escape();
      expect(host.lowerDismissed).toBe(1);
      expect(host.upperDismissed).toBe(0);
    });

    it('takes a dialog removed while open off the stack: Escape goes to the one left', () => {
      const fixture = TestBed.createComponent(RemovableStackHost);
      const host = fixture.componentInstance;
      fixture.detectChanges();
      host.lowerShown.set(false);
      fixture.detectChanges();
      expect(anyModalOpen()).toBe(false);
      expect(document.documentElement.classList).not.toContain('is-clipped');
      host.upper.set(true);
      fixture.detectChanges();
      escape();
      expect(host.upperDismissed).toBe(1);
      expect(host.lowerDismissed).toBe(0);
    });

    it('sends every Escape to the upper dialog until its owner closes it, never to the one below', () => {
      const fixture = TestBed.createComponent(StackHost);
      const host = fixture.componentInstance;
      fixture.detectChanges();
      host.upper.set(true);
      fixture.detectChanges();
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(event);
      escape();
      expect(event.defaultPrevented).toBe(true);
      expect(host.upperDismissed).toBe(2);
      expect(host.lowerDismissed).toBe(0);
    });

    it('cancels a confirm asked over another dialog on Escape, leaving that dialog open', async () => {
      const fixture = TestBed.createComponent(DialogWithConfirmHost);
      document.body.appendChild(fixture.nativeElement);
      const host = fixture.componentInstance;
      fixture.detectChanges();
      const answer = TestBed.inject(ConfirmService).confirm({ title: 'Move?', message: 'Sure?' });
      fixture.detectChanges();
      escape();
      fixture.detectChanges();
      await expect(answer).resolves.toBe(false);
      expect(host.dismissed).toBe(0);
      expect(anyModalOpen()).toBe(true);
      escape();
      expect(host.dismissed).toBe(1);
    });

    it('gives the focus back inside the dialog below once the confirm over it is answered', () => {
      vi.useFakeTimers();
      const fixture = TestBed.createComponent(DialogWithConfirmHost);
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
      vi.runAllTimers();
      const inside = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('#inside')!;
      inside.focus();
      const service = TestBed.inject(ConfirmService);
      void service.confirm({ title: 'Move?', message: 'Sure?' });
      fixture.detectChanges();
      vi.runAllTimers();
      expect(document.activeElement).not.toBe(inside);
      service.answer(true);
      fixture.detectChanges();
      expect(document.activeElement).toBe(inside);
    });
  });
});
