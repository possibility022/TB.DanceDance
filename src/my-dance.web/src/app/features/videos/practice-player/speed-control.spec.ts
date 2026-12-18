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

  it('shows the speed in an output', () => {
    expect(el.querySelector('output')?.textContent?.trim()).toBe('1x');
    rate(0.75);
    expect(el.querySelector('output')?.textContent?.trim()).toBe('0.75x');
  });

  it('steps by 0.05 with Slower and Faster', () => {
    button('Slower').click();
    expect(changed).toHaveBeenLastCalledWith(0.95);
    button('Faster').click();
    expect(changed).toHaveBeenLastCalledWith(1.05);
  });

  it('is unavailable at the limits and says nothing there', () => {
    rate(0.25);
    expect(button('Slower').getAttribute('aria-disabled')).toBe('true');
    button('Slower').click();
    rate(2);
    expect(button('Faster').getAttribute('aria-disabled')).toBe('true');
    button('Faster').click();
    expect(changed).not.toHaveBeenCalled();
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

  it('marks no preset for a speed between them', () => {
    rate(1.2);
    expect(el.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
  });

  it('resets to normal, only when it is not normal', () => {
    button('Reset speed').click();
    expect(changed).not.toHaveBeenCalled();
    expect(button('Reset speed').getAttribute('aria-disabled')).toBe('true');
    rate(1.5);
    expect(button('Reset speed').hasAttribute('aria-disabled')).toBe(false);
    button('Reset speed').click();
    expect(changed).toHaveBeenCalledWith(1);
  });
});
