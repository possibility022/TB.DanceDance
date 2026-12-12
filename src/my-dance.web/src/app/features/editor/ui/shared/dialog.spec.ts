import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { stubBrowser } from '../testing/editor-fixture';
import { EditorDialog } from './dialog';

@Component({
  imports: [EditorDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-editor-dialog heading="Save video" [closable]="closable()" (closed)="closed = closed + 1">
      <p class="text">Some text</p>
    </app-editor-dialog>
  `,
})
class Host {
  readonly closable = signal(true);
  closed = 0;
}

describe('EditorDialog', () => {
  let fixture: ComponentFixture<Host>;
  let dialog: HTMLDialogElement;
  const host = () => fixture.componentInstance;

  beforeEach(async () => {
    stubBrowser();
    fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    await fixture.whenStable();
    dialog = fixture.nativeElement.querySelector('dialog');
    vi.spyOn(dialog, 'showModal');
  });

  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  /** What the browser does when it does not let the page refuse: cancel, then close. */
  const closeAnyway = () => {
    dialog.dispatchEvent(new Event('cancel', { cancelable: false }));
    dialog.open = false;
    dialog.dispatchEvent(new Event('close'));
  };

  const pointer = (target: Element, type: string) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true }));

  it('reports a refusable close request once, and stays open for the page to decide', () => {
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(host().closed).toBe(1);
  });

  it('reports a close that it could not refuse, once', () => {
    closeAnyway();
    expect(host().closed).toBe(1);
  });

  it('opens again while it may not be closed', () => {
    host().closable.set(false);
    fixture.detectChanges();
    closeAnyway();
    closeAnyway();
    expect(host().closed).toBe(0);
    expect(dialog.showModal).toHaveBeenCalledTimes(2);
    expect(dialog.open).toBe(true);
  });

  it('closes on a click on the backdrop, but not after selecting text into it', () => {
    pointer(fixture.nativeElement.querySelector('.text'), 'pointerdown');
    pointer(dialog, 'click');
    expect(host().closed).toBe(0);

    pointer(dialog, 'pointerdown');
    pointer(dialog, 'click');
    expect(host().closed).toBe(1);
  });
});
