import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SpeedControl } from './speed-control';

describe('SpeedControl', () => {
  let fixture: ComponentFixture<SpeedControl>;
  let el: HTMLElement;
  let changed: ReturnType<typeof vi.fn<(rate: number) => void>>;

  const rate = (value: number) => {
    fixture.componentRef.setInput('rate', value);
    fixture.detectChanges();
  };
  const button = (name: string) =>
    [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name)!;

  beforeEach(() => {
    fixture = TestBed.createComponent(SpeedControl);
    changed = vi.fn();
    fixture.componentInstance.rateChange.subscribe(changed);
    rate(1);
    el = fixture.nativeElement;
  });

  it('is a group named Speed', () => {
    expect(el.getAttribute('role')).toBe('group');
    expect(el.querySelector(`#${el.getAttribute('aria-labelledby')}`)?.textContent).toBe('Speed');
  });

  it('offers the common speeds and marks the current one', () => {
    const presets = [...el.querySelectorAll<HTMLElement>('.presets button')];
    expect(presets.map((b) => b.textContent?.trim())).toEqual([
      '0.25x',
      '0.5x',
      '0.75x',
      '1x',
      '1.5x',
      '2x',
    ]);
    expect(presets.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
      'true',
      'false',
      'false',
    ]);
  });

  it('chooses a preset, but says nothing for the one that is on', () => {
    button('Speed 1.5x').click();
    expect(changed).toHaveBeenCalledWith(1.5);
    changed.mockClear();
    button('Speed 1x').click();
    expect(changed).not.toHaveBeenCalled();
  });

  it('shows a speed between the presets by its value, and nothing for a preset', () => {
    expect(el.querySelector('output')).toBeNull();
    rate(0.85);
    expect(el.querySelector('output.custom')?.textContent?.trim()).toBe('0.85x');
    rate(1.5);
    expect(el.querySelector('output')).toBeNull();
  });

  it('has no stepper and no reset: the presets are the whole control', () => {
    expect(button('Slower')).toBeUndefined();
    expect(button('Faster')).toBeUndefined();
    expect(button('Reset speed')).toBeUndefined();
  });

  it('marks no preset for a speed between them', () => {
    rate(1.2);
    expect(el.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });
});
