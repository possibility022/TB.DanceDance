import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ShortcutsPopover } from './shortcuts-popover';

describe('ShortcutsPopover', () => {
  let fixture: ComponentFixture<ShortcutsPopover>;
  let el: HTMLElement;
  let outside: HTMLButtonElement;
  let said: boolean[];
  const render = () => fixture.detectChanges();
  const button = () => el.querySelector('button')!;
  const press = () => {
    button().click();
    render();
  };
  const pop = () => el.querySelector<HTMLElement>('.shortcuts-pop')!;
  const focusOut = (to: Element | null, from: Element = pop()) => {
    from.dispatchEvent(new FocusEvent('focusout', { relatedTarget: to, bubbles: true }));
    render();
  };
  let listeners: Map<string, ((event: { matches: boolean }) => void)[]>;
  let removed: number;
  let matches: boolean;

  beforeEach(() => {
    listeners = new Map();
    removed = 0;
    matches = true;
    (window as unknown as { matchMedia: unknown }).matchMedia = vi.fn(() => ({
      get matches() {
        return matches;
      },
      addEventListener: (type: string, fn: (event: { matches: boolean }) => void) =>
        listeners.set(type, [...(listeners.get(type) ?? []), fn]),
      removeEventListener: () => removed++,
    }));
    fixture = TestBed.createComponent(ShortcutsPopover);
    el = fixture.nativeElement;
    said = [];
    fixture.componentInstance.open.subscribe((open) => said.push(open));
    outside = document.body.appendChild(document.createElement('button'));
    render();
  });
  afterEach(() => {
    outside.remove();
    vi.restoreAllMocks();
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });

  it('closes when the screen stops having the button for it', () => {
    press();
    expect(listeners.get('change')).toHaveLength(1);
    listeners.get('change')![0]({ matches: false });
    render();
    expect(pop().hidden).toBe(true);
    expect(removed).toBe(1);
  });

  it('stays when the screen still has the button', () => {
    press();
    listeners.get('change')![0]({ matches: true });
    render();
    expect(pop().hidden).toBe(false);
  });

  it('asks nothing of the screen while it is closed, and stops asking when it closes', () => {
    expect(window.matchMedia).not.toHaveBeenCalled();
    press();
    press();
    expect(removed).toBe(1);
  });

  it('stops asking when the player goes away', () => {
    press();
    fixture.destroy();
    expect(removed).toBe(1);
  });

  it('closes when the focus goes to something outside it and its button', () => {
    press();
    focusOut(outside);
    expect(pop().hidden).toBe(true);
  });

  it('closes by a click on something that takes no focus, and does not take it back', () => {
    press();
    document.body.click();
    render();
    expect(pop().hidden).toBe(true);
    expect(document.activeElement).not.toBe(button());
  });

  it('stays when the focus goes to its button, inside it, or nowhere (a window that lost it)', () => {
    press();
    focusOut(button());
    focusOut(pop().querySelector('kbd'));
    focusOut(null);
    expect(pop().hidden).toBe(false);
  });

  it('listens to clicks only while it is open', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const clicks = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === 'click').length;
    press();
    expect(clicks(add)).toBe(1);
    press();
    expect(clicks(remove)).toBe(1);
  });

  it('says when it opens and closes, once each, and gives the focus back to its button', () => {
    press();
    expect(document.activeElement).toBe(pop());
    press();
    expect(said).toEqual([true, false]);
    expect(document.activeElement).toBe(button());
  });

  it('is opened and closed from outside too, and then listens and stops', () => {
    fixture.componentRef.setInput('open', true);
    render();
    expect(pop().hidden).toBe(false);
    outside.click();
    render();
    expect(pop().hidden).toBe(true);
    expect(said).toEqual([false]);
    outside.click();
    expect(said).toEqual([false]);
  });

  it('leaves the focus alone when it is closed without asking for it back', () => {
    press();
    outside.focus();
    fixture.componentInstance.close(false);
    expect(document.activeElement).toBe(outside);
  });

  it('knows what belongs to it', () => {
    const { componentInstance: list } = fixture;
    expect(list.contains(button())).toBe(true);
    expect(list.contains(pop().querySelector('kbd'))).toBe(true);
    expect(list.contains(outside)).toBe(false);
    expect(list.contains(null)).toBe(false);
  });
});
