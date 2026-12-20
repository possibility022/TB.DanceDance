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
    expect(el.textContent).toContain('Off. Turn it on to repeat 3.25 s over and over.');
    fixture.componentRef.setInput('enabled', true);
    fixture.componentRef.setInput('pauseSeconds', 2);
    fixture.detectChanges();
    expect(el.textContent).toContain(
      'Repeats 3.25 s over and over, with 2 s to get ready between repeats.',
    );
  });

  it('describes the switch with that summary', () => {
    const toggle = el.querySelector<HTMLInputElement>('input[role="switch"]')!;
    const summary = el.querySelector(`#${toggle.getAttribute('aria-describedby')}`);
    expect(summary?.textContent).toContain('Off.');
    expect(el.querySelector(`label[for="${toggle.id}"]`)?.textContent).toBe('Repeat a part');
  });

  it('reports the switch, the nudges and the pause', () => {
    const enabled = vi.fn();
    const nudge = vi.fn();
    const pause = vi.fn();
    fixture.componentInstance.enabledChange.subscribe(enabled);
    fixture.componentInstance.nudge.subscribe(nudge);
    fixture.componentInstance.pauseChange.subscribe(pause);

    el.querySelector<HTMLInputElement>('input[role="switch"]')!.click();
    el.querySelector<HTMLButtonElement>('button[aria-label="Loop end +1 s"]')!.click();
    el.querySelector<HTMLButtonElement>('button[aria-label="Longer pause"]')!.click();

    expect(enabled).toHaveBeenCalledWith(true);
    expect(nudge).toHaveBeenCalledWith({ part: 'end', seconds: 1 });
    expect(pause).toHaveBeenCalledWith(1);
  });

  it('cannot be used until the recording has loaded', () => {
    fixture.componentRef.setInput('available', false);
    fixture.detectChanges();
    expect(el.querySelector('fieldset')?.disabled).toBe(true);
  });

  describe('the pause stepper', () => {
    const stepper = (name: string) =>
      el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
    const pause = (value: number) => {
      fixture.componentRef.setInput('pauseSeconds', value);
      fixture.detectChanges();
    };
    let changed: ReturnType<typeof vi.fn<(seconds: number) => void>>;
    beforeEach(() => {
      changed = vi.fn();
      fixture.componentInstance.pauseChange.subscribe(changed);
    });

    it('shows the seconds in an output', () => {
      expect(el.querySelector('output.pause-value')?.textContent?.trim()).toBe('0 s');
      pause(7);
      expect(el.querySelector('output.pause-value')?.textContent?.trim()).toBe('7 s');
    });

    it('asks for a second more or less', () => {
      pause(4);
      stepper('Longer pause').click();
      expect(changed).toHaveBeenLastCalledWith(5);
      stepper('Shorter pause').click();
      expect(changed).toHaveBeenLastCalledWith(3);
    });

    it('stops at 0 and at 10, and says so', () => {
      expect(stepper('Shorter pause').getAttribute('aria-disabled')).toBe('true');
      stepper('Shorter pause').click();
      pause(10);
      expect(stepper('Longer pause').getAttribute('aria-disabled')).toBe('true');
      expect(stepper('Shorter pause').hasAttribute('aria-disabled')).toBe(false);
      stepper('Longer pause').click();
      expect(changed).not.toHaveBeenCalled();
    });

    it('is a group named by its label', () => {
      const group = el.querySelector('.stepper')!;
      expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent).toBe(
        'Pause between repeats',
      );
    });
  });

  describe('the edges', () => {
    const readout = (part: 'start' | 'end') => el.querySelector(`output[id$="-${part}"]`)!;

    it('shows the start, the end and the length as text, with no typed field', () => {
      expect(readout('start').textContent).toBe('0:02.00');
      expect(readout('end').textContent).toBe('0:05.25');
      expect(el.textContent).toContain('Length');
      expect(el.querySelector('.length output')!.textContent).toBe('3.25 s');
      expect(el.querySelector('input[type="text"]')).toBeNull();
      expect(el.querySelector('app-time-field')).toBeNull();
    });

    it('follows the range', () => {
      fixture.componentRef.setInput('range', { start: 4.25, end: 9.5 });
      fixture.detectChanges();
      expect(readout('start').textContent).toBe('0:04.25');
      expect(readout('end').textContent).toBe('0:09.50');
      expect(el.querySelector('.length output')!.textContent).toBe('5.25 s');
    });

    it('ties each readout to the nudge buttons of its edge', () => {
      for (const part of ['start', 'end'] as const) {
        const group = el.querySelectorAll('.nudges')[part === 'start' ? 0 : 1];
        expect(group.getAttribute('aria-describedby')).toBe(readout(part).id);
      }
    });

    it('has four nudge buttons for each edge, each with the edge in its name', () => {
      const names = [...el.querySelectorAll('.nudges button')].map((b) =>
        b.getAttribute('aria-label'),
      );
      expect(names).toEqual([
        'Loop start −1 s',
        'Loop start −0.1 s',
        'Loop start +0.1 s',
        'Loop start +1 s',
        'Loop end −1 s',
        'Loop end −0.1 s',
        'Loop end +0.1 s',
        'Loop end +1 s',
      ]);
      expect([...el.querySelectorAll('.nudges')].map((g) => g.getAttribute('aria-label'))).toEqual([
        'Move the loop start',
        'Move the loop end',
      ]);
    });

    it.each([
      ['Loop start −1 s', 'start', -1],
      ['Loop start −0.1 s', 'start', -0.1],
      ['Loop start +0.1 s', 'start', 0.1],
      ['Loop start +1 s', 'start', 1],
      ['Loop end −1 s', 'end', -1],
      ['Loop end +0.1 s', 'end', 0.1],
    ])('%s reports the nudge', (name, part, seconds) => {
      const nudge = vi.fn();
      fixture.componentInstance.nudge.subscribe(nudge);
      el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!.click();
      expect(nudge).toHaveBeenCalledWith({ part, seconds });
    });
  });

  it('shows the cards Part and Repeat', () => {
    expect(
      [...el.querySelectorAll('app-option-card h2')].map((h) => h.textContent?.trim()),
    ).toEqual(['Part', 'Repeat']);
  });

  it('shows the switch as on when the loop is on', () => {
    fixture.componentRef.setInput('enabled', true);
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[role="switch"]')!.checked).toBe(true);
  });

  describe('the readouts', () => {
    const readouts = () =>
      [...el.querySelectorAll('p.readout')].map((p) => ({
        label: p.querySelector('span')?.textContent?.trim(),
        value: p.querySelector('output')?.textContent?.trim(),
      }));
    const setRange = (range: { start: number; end: number }) => {
      fixture.componentRef.setInput('range', range);
      fixture.detectChanges();
    };

    it('are output elements with the label Start or End', () => {
      expect(readouts()).toEqual([
        { label: 'Start', value: '0:02.00' },
        { label: 'End', value: '0:05.25' },
      ]);
      expect(el.querySelectorAll('p.readout output')).toHaveLength(2);
    });

    it('give hundredths, like the handles, and the length to the hundredth', () => {
      setRange({ start: 1.99, end: 3.04 });
      expect(readouts().map((r) => r.value)).toEqual(['0:01.99', '0:03.04']);
      expect(el.querySelector('.length output')!.textContent).toBe('1.05 s');
    });

    it('show minutes and hours', () => {
      setRange({ start: 65.5, end: 3725 });
      expect(readouts().map((r) => r.value)).toEqual(['1:05.50', '1:02:05.00']);
    });

    it('show a part of 0 s as 0.00 s', () => {
      setRange({ start: 0, end: 0 });
      expect(el.querySelector('.length output')!.textContent).toBe('0.00 s');
    });

    it('have ids of their own, which differ between panels', () => {
      const other = TestBed.createComponent(LoopPanel);
      other.componentRef.setInput('enabled', false);
      other.componentRef.setInput('range', { start: 0, end: 1 });
      other.detectChanges();
      const ids = [
        ...el.querySelectorAll('p.readout output'),
        ...other.nativeElement.querySelectorAll('p.readout output'),
      ].map((o) => (o as HTMLElement).id);
      expect(new Set(ids).size).toBe(4);
    });

    it('are what the two nudge groups are described by, in order', () => {
      const groups = [...el.querySelectorAll('.nudges')];
      expect(groups.map((g) => g.getAttribute('role'))).toEqual(['group', 'group']);
      expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual([
        'Move the loop start',
        'Move the loop end',
      ]);
      const ids = [...el.querySelectorAll('p.readout output')].map((o) => o.id);
      expect(groups.map((g) => g.getAttribute('aria-describedby'))).toEqual(ids);
    });

    it('leave no typed field and no output for a typed time', () => {
      expect(el.querySelector('input[type="text"]')).toBeNull();
      expect(el.querySelector('app-time-field')).toBeNull();
      const panel = fixture.componentInstance as unknown as Record<string, unknown>;
      expect(panel['startChange']).toBeUndefined();
      expect(panel['endChange']).toBeUndefined();
    });
  });
});
