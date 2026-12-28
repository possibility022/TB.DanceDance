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

  it('names the kind of popup it opens, and nothing by default', () => {
    expect(inner().hasAttribute('aria-haspopup')).toBe(false);
    set('popup', 'dialog');
    expect(inner().getAttribute('aria-haspopup')).toBe('dialog');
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

  it('can name a popup together with what it opens, and drops it again', () => {
    set('popup', 'dialog');
    set('expanded', false);
    set('controls', 'pop-1');
    expect(inner().getAttribute('aria-haspopup')).toBe('dialog');
    expect(inner().getAttribute('aria-expanded')).toBe('false');
    expect(inner().getAttribute('aria-controls')).toBe('pop-1');
    set('popup', null);
    expect(inner().hasAttribute('aria-haspopup')).toBe(false);
  });

  it('takes other kinds of popup', () => {
    set('popup', 'menu');
    expect(inner().getAttribute('aria-haspopup')).toBe('menu');
  });

  it('is big enough for a finger, and as big as asked for when that is bigger', () => {
    // jsdom applies no media queries: this is what the rule says.
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('');
    const coarse = /@media \(pointer: ?coarse\) ?\{\s*\.tool[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    for (const side of ['min-width', 'height']) {
      expect(coarse).toMatch(
        new RegExp(`${side}: ?max\\(2\\.75rem, ?var\\(--tool-size, ?2\\.5rem\\)\\)`),
      );
    }
  });
});
