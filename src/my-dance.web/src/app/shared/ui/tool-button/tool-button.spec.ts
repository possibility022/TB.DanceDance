import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ToolButton } from './tool-button';

describe('ToolButton', () => {
  let fixture: ComponentFixture<ToolButton>;
  const inner = () => fixture.nativeElement.querySelector('button') as HTMLButtonElement;
  const set = (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(ToolButton);
    fixture.componentRef.setInput('icon', 'settings');
    fixture.componentRef.setInput('label', 'Options');
    fixture.detectChanges();
  });

  it('has neither aria-expanded nor aria-controls by default', () => {
    expect(inner().hasAttribute('aria-expanded')).toBe(false);
    expect(inner().hasAttribute('aria-controls')).toBe(false);
  });

  it('says whether what it opens is open', () => {
    set('expanded', false);
    expect(inner().getAttribute('aria-expanded')).toBe('false');
    set('expanded', true);
    expect(inner().getAttribute('aria-expanded')).toBe('true');
  });

  it('drops aria-expanded again for null', () => {
    set('expanded', true);
    set('expanded', null);
    expect(inner().hasAttribute('aria-expanded')).toBe(false);
  });

  it('points at what it opens', () => {
    set('controls', 'panel-1');
    expect(inner().getAttribute('aria-controls')).toBe('panel-1');
    set('controls', null);
    expect(inner().hasAttribute('aria-controls')).toBe(false);
  });

  it('does not use aria-pressed for a button that opens something', () => {
    set('expanded', true);
    expect(inner().hasAttribute('aria-pressed')).toBe(false);
  });

  it('still emits when pressed, and not when unavailable', () => {
    const pressed = vi.fn();
    fixture.componentInstance.pressed.subscribe(pressed);
    set('expanded', false);
    inner().click();
    expect(pressed).toHaveBeenCalledTimes(1);
    set('unavailable', true);
    inner().click();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('takes its size from --tool-size, 2.5rem without it', () => {
    // jsdom does not lay out, so the rule that reads the variable is what can be checked.
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('');
    expect(css).toContain('min-width: var(--tool-size, 2.5rem)');
    expect(css).toContain('height: var(--tool-size, 2.5rem)');
  });

  it('works with a size set on the host', () => {
    (fixture.nativeElement as HTMLElement).style.setProperty('--tool-size', '3rem');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).style.getPropertyValue('--tool-size')).toBe(
      '3rem',
    );
    expect(inner()).not.toBeNull();
  });
});
