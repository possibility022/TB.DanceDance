import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LoopPanel } from './loop-panel';

describe('LoopPanel', () => {
  let fixture: ComponentFixture<LoopPanel>;
  let el: HTMLElement;

  const set = (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const button = (name: string) =>
    el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const readout = (part: 'start' | 'end') => el.querySelector(`output[id$="-${part}"]`)!;

  beforeEach(() => {
    fixture = TestBed.createComponent(LoopPanel);
    fixture.componentRef.setInput('range', { start: 2, end: 5.25 });
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('has no switch: a chosen part always repeats', () => {
    expect(el.querySelector('input')).toBeNull();
    expect(el.querySelector('[role="switch"]')).toBeNull();
  });

  describe('the header', () => {
    it('asks for a drag while no part is chosen, with nothing to clear', () => {
      expect(el.textContent).toContain('Drag on the timeline');
      expect(button('Clear loop')).toBeNull();
    });

    it('says what repeats and offers Clear once a part is chosen', () => {
      set('chosen', true);
      expect(el.querySelector('.length')!.textContent).toBe('Repeating 3.25 s');
      expect(el.textContent).not.toContain('Drag on the timeline');
    });

    it('reports Clear', () => {
      set('chosen', true);
      const clear = vi.fn();
      fixture.componentInstance.clear.subscribe(clear);
      button('Clear loop').click();
      expect(clear).toHaveBeenCalledOnce();
    });
  });

  it('cannot be used until the recording has loaded', () => {
    set('available', false);
    expect(el.querySelector('fieldset')?.disabled).toBe(true);
  });

  describe('the edges', () => {
    it('shows the start, the end and the length as text, with no typed field', () => {
      set('chosen', true);
      expect(readout('start').textContent).toBe('0:02.00');
      expect(readout('end').textContent).toBe('0:05.25');
      expect(el.querySelector('.length')!.textContent).toContain('3.25 s');
      expect(el.querySelector('input[type="text"]')).toBeNull();
    });

    it('follows the range, with hundredths, minutes and hours', () => {
      set('range', { start: 4.25, end: 9.5 });
      expect(readout('start').textContent).toBe('0:04.25');
      expect(readout('end').textContent).toBe('0:09.50');
      set('range', { start: 65.5, end: 3725 });
      expect([readout('start').textContent, readout('end').textContent]).toEqual([
        '1:05.50',
        '1:02:05.00',
      ]);
    });

    it('is a group for each edge, named by it', () => {
      const groups = [...el.querySelectorAll('.edge[aria-label]')];
      expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Loop start', 'Loop end']);
    });

    it('has two nudge buttons for each edge, with the edge in the name', () => {
      const names = [...el.querySelectorAll('.edge[aria-label] button')].map((b) =>
        b.getAttribute('aria-label'),
      );
      expect(names).toEqual([
        'Loop start −0.1 s',
        'Loop start +0.1 s',
        'Loop end −0.1 s',
        'Loop end +0.1 s',
      ]);
    });

    it.each([
      ['Loop start −0.1 s', 'start', -0.1],
      ['Loop start +0.1 s', 'start', 0.1],
      ['Loop end −0.1 s', 'end', -0.1],
      ['Loop end +0.1 s', 'end', 0.1],
    ])('%s reports the nudge', (name, part, seconds) => {
      const nudge = vi.fn();
      fixture.componentInstance.nudge.subscribe(nudge);
      button(name).click();
      expect(nudge).toHaveBeenCalledWith({ part, seconds });
    });

    it('has ids of their own, which differ between panels', () => {
      const other = TestBed.createComponent(LoopPanel);
      other.componentRef.setInput('range', { start: 0, end: 1 });
      other.detectChanges();
      const ids = [
        ...el.querySelectorAll('.edge output[id]'),
        ...other.nativeElement.querySelectorAll('.edge output[id]'),
      ].map((o) => (o as HTMLElement).id);
      expect(new Set(ids).size).toBe(4);
    });
  });

  describe('the pause', () => {
    let changed: ReturnType<typeof vi.fn<(seconds: number) => void>>;
    beforeEach(() => {
      changed = vi.fn();
      fixture.componentInstance.pauseChange.subscribe(changed);
    });

    it('shows the seconds in an output', () => {
      expect(el.querySelector('output.pause-value')?.textContent?.trim()).toBe('0 s');
      set('pauseSeconds', 7);
      expect(el.querySelector('output.pause-value')?.textContent?.trim()).toBe('7 s');
    });

    it('asks for a second more or less', () => {
      set('pauseSeconds', 4);
      button('Longer pause').click();
      expect(changed).toHaveBeenLastCalledWith(5);
      button('Shorter pause').click();
      expect(changed).toHaveBeenLastCalledWith(3);
    });

    it('stops at 0 and at 10, and says so', () => {
      expect(button('Shorter pause').getAttribute('aria-disabled')).toBe('true');
      button('Shorter pause').click();
      set('pauseSeconds', 10);
      expect(button('Longer pause').getAttribute('aria-disabled')).toBe('true');
      expect(button('Shorter pause').hasAttribute('aria-disabled')).toBe(false);
      button('Longer pause').click();
      expect(changed).not.toHaveBeenCalled();
    });

    it('is a group named by its label', () => {
      const group = el.querySelector('.edge[aria-labelledby]')!;
      expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent).toBe(
        'Pause',
      );
    });
  });
});
