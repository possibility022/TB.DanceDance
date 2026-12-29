import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Transport } from './transport';

describe('Transport', () => {
  let fixture: ComponentFixture<Transport>;
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (name: string) =>
    el().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const set = (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(Transport);
    set('ready', true);
  });

  it('is a group with a name', () => {
    expect(el().getAttribute('role')).toBe('group');
    expect(el().getAttribute('aria-label')).toBe('Playback');
  });

  it('names and draws what the middle button does, with its key in the tooltip', () => {
    expect(button('Play').title).toBe('Play (Space)');
    const triangle = button('Play').querySelector('svg')!.innerHTML;
    set('playing', true);
    expect(button('Play')).toBeNull();
    expect(button('Pause').title).toBe('Pause (Space)');
    expect(button('Pause').querySelector('svg')!.innerHTML).not.toBe(triangle);
  });

  it('says what was pressed', () => {
    const toggle = vi.fn();
    const step = vi.fn();
    fixture.componentInstance.toggle.subscribe(toggle);
    fixture.componentInstance.step.subscribe(step);
    button('Play').click();
    button('Back 5 seconds').click();
    button('Forward 5 seconds').click();
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(step.mock.calls).toEqual([[-5], [5]]);
  });

  it('steps nowhere before the length is known, but plays', () => {
    const toggle = vi.fn();
    const step = vi.fn();
    fixture.componentInstance.toggle.subscribe(toggle);
    fixture.componentInstance.step.subscribe(step);
    set('ready', false);
    for (const name of ['Back 5 seconds', 'Forward 5 seconds']) {
      expect(button(name).getAttribute('aria-disabled'), name).toBe('true');
      button(name).click();
    }
    expect(step).not.toHaveBeenCalled();
    button('Play').click();
    expect(toggle).toHaveBeenCalledTimes(1);
  });
});
