import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TimeField } from './time-field';

describe('TimeField', () => {
  let fixture: ComponentFixture<TimeField>;
  let changed: ReturnType<typeof vi.fn<(time: number) => void>>;
  const field = () => (fixture.nativeElement as HTMLElement).querySelector('input')!;
  const type = (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
    field().dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(TimeField);
    fixture.componentRef.setInput('label', 'Start');
    fixture.componentRef.setInput('value', 1.2345);
    changed = vi.fn<(time: number) => void>();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.detectChanges();
  });

  it('shows the time and reports a new one', () => {
    expect(field().value).toBe('0:01.23');
    type('1:05');
    expect(changed).toHaveBeenCalledWith(65);
  });

  it('keeps the exact value when the rounded text is left as it is', () => {
    type('0:01.23');
    expect(changed).not.toHaveBeenCalled();
  });

  it('shows the old time again when the limits gave it back', () => {
    type('99');
    expect(field().value).toBe('0:01.23');
  });

  it('explains what to type, and stops when the value changes from elsewhere', () => {
    type('soon');
    expect(changed).not.toHaveBeenCalled();
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(fixture.nativeElement.textContent).toContain('1:23.5');
    fixture.componentRef.setInput('value', 2);
    fixture.detectChanges();
    expect(field().value).toBe('0:02.00');
    expect(field().getAttribute('aria-invalid')).toBeNull();
  });

  it('names the playhead button after the field unless told otherwise', () => {
    const button = () => (fixture.nativeElement as HTMLElement).querySelector('button')!;
    expect(button().textContent?.trim()).toBe('Start at playhead');
    fixture.componentRef.setInput('buttonLabel', 'Start at current time');
    fixture.detectChanges();
    expect(button().textContent?.trim()).toBe('Start at current time');
  });

  describe('the playhead button', () => {
    const button = () => (fixture.nativeElement as HTMLElement).querySelector('button');
    const set = (name: string, value: unknown) => {
      fixture.componentRef.setInput(name, value);
      fixture.detectChanges();
    };

    it('is there by default, and reports a press', () => {
      const atPlayhead = vi.fn();
      fixture.componentInstance.atPlayhead.subscribe(atPlayhead);
      button()!.click();
      expect(atPlayhead).toHaveBeenCalledTimes(1);
    });

    it('is left out with showButton off, and the field still works', () => {
      set('showButton', false);
      expect(button()).toBeNull();
      expect(field()).not.toBeNull();
      type('1:05');
      expect(changed).toHaveBeenCalledWith(65);
    });

    it('comes back when showButton is on again', () => {
      set('showButton', false);
      set('showButton', true);
      expect(button()).not.toBeNull();
    });

    it('is disabled while the playhead cannot be used', () => {
      set('playheadUsable', false);
      expect(button()!.disabled).toBe(true);
    });

    it('keeps the label of the field when the button is gone', () => {
      set('showButton', false);
      expect(fixture.nativeElement.querySelector('label').textContent).toBe('Start');
    });
  });
});
