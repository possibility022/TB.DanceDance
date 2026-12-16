import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LoopPanel } from './loop-panel';

describe('LoopPanel', () => {
  let fixture: ComponentFixture<LoopPanel>;
  let el: HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(LoopPanel);
    fixture.componentRef.setInput('enabled', false);
    fixture.componentRef.setInput('range', { start: 2, end: 5.25 });
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('says how long the part is and that it is off', () => {
    expect(el.textContent).toContain('Off. Turn it on to repeat 3.3 s over and over.');
    fixture.componentRef.setInput('enabled', true);
    fixture.componentRef.setInput('pauseSeconds', 2);
    fixture.detectChanges();
    expect(el.textContent).toContain(
      'Repeats 3.3 s over and over, with 2 s to get ready between repeats.',
    );
  });

  it('describes the switch with that summary', () => {
    const toggle = el.querySelector<HTMLInputElement>('input[role="switch"]')!;
    const summary = el.querySelector(`#${toggle.getAttribute('aria-describedby')}`);
    expect(summary?.textContent).toContain('Off.');
    expect(el.querySelector(`label[for="${toggle.id}"]`)?.textContent).toBe('Repeat a part');
  });

  it('reports the switch, the marks and the pause', () => {
    const enabled = vi.fn();
    const markStart = vi.fn();
    const pause = vi.fn();
    fixture.componentInstance.enabledChange.subscribe(enabled);
    fixture.componentInstance.markStart.subscribe(markStart);
    fixture.componentInstance.pauseChange.subscribe(pause);

    el.querySelector<HTMLInputElement>('input[role="switch"]')!.click();
    el.querySelector<HTMLButtonElement>('app-time-field button')!.click();
    const select = el.querySelector<HTMLSelectElement>('select')!;
    select.value = '4';
    select.dispatchEvent(new Event('change'));

    expect(enabled).toHaveBeenCalledWith(true);
    expect(markStart).toHaveBeenCalled();
    expect(pause).toHaveBeenCalledWith(4);
  });

  it('cannot be used until the recording has loaded', () => {
    fixture.componentRef.setInput('available', false);
    fixture.detectChanges();
    expect(el.querySelector('fieldset')?.disabled).toBe(true);
  });
});
