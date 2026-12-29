import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LoopRange } from '../../../shared/playback/practice-loop';
import { RangeChange, Timeline } from './timeline';

describe('Timeline', () => {
  let fixture: ComponentFixture<Timeline>;
  let el: HTMLElement;
  let seek: ReturnType<typeof vi.fn<(time: number) => void>>;
  let rangeChange: ReturnType<typeof vi.fn<(change: RangeChange) => void>>;
  let rangeDone: ReturnType<typeof vi.fn<(via: 'pointer' | 'key') => void>>;
  let positionKey: ReturnType<typeof vi.fn<(event: KeyboardEvent) => void>>;
  let capture: ReturnType<typeof vi.fn>;

  const set = (name: string, value: unknown) => {
    fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
  };
  const track = () => el.querySelector<HTMLElement>('.track')!;
  const thumb = () => el.querySelector<HTMLElement>('[role="slider"][aria-label="Position"]')!;
  const band = () => el.querySelector<HTMLElement>('.loop-part');
  const handle = (part: 'Loop start' | 'Loop end') =>
    el.querySelector<HTMLElement>(`[role="slider"][aria-label="${part}"]`)!;
  const handles = () => el.querySelectorAll('.loop-handle');

  /** jsdom has no PointerEvent: a mouse event with the fields the timeline reads does for it. */
  const pointer = (
    target: Element,
    type: string,
    clientX: number,
    init: { pointerId?: number; button?: number; buttons?: number; pointerType?: string } = {},
  ) => {
    const event = new MouseEvent(type, {
      clientX,
      button: init.button ?? 0,
      buttons: init.buttons ?? 1,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    // jsdom cannot capture a pointer: the elements that take it get a stand-in.
    for (const holder of [target, target.closest('.timeline')]) {
      (holder as unknown as { setPointerCapture: unknown }).setPointerCapture = capture;
    }
    if (init.pointerType) Object.defineProperty(event, 'pointerType', { value: init.pointerType });
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  /** The pointer moves and lets go on the timeline, where its events arrive after a capture. */
  const timeline = () => el.querySelector<HTMLElement>('.timeline')!;
  const key = (target: Element, name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: name,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  const lastChange = () => rangeChange.mock.calls.at(-1)![0];

  beforeEach(() => {
    capture = vi.fn();
    fixture = TestBed.createComponent(Timeline);
    const c = fixture.componentInstance;
    seek = vi.fn();
    rangeChange = vi.fn();
    rangeDone = vi.fn();
    positionKey = vi.fn();
    c.seek.subscribe(seek);
    c.rangeChange.subscribe(rangeChange);
    c.rangeDone.subscribe(rangeDone);
    c.positionKey.subscribe(positionKey);
    const range: LoopRange = { start: 4, end: 8 };
    for (const [name, value] of Object.entries({
      duration: 20,
      time: 5,
      ready: true,
      bufferedEnd: 10,
      range,
      showLoop: true,
      positionText: '0:05.0 of 0:20.0',
    })) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    el = fixture.nativeElement;
    // 200 px for the 20 s: 10 px a second.
    track().getBoundingClientRect = () =>
      ({ left: 0, right: 200, top: 0, bottom: 44, width: 200, height: 44, x: 0, y: 0 }) as DOMRect;
  });
  describe('what it shows', () => {
    it('shows the position as a slider with its bounds, value and text', () => {
      expect(thumb().getAttribute('aria-valuemin')).toBe('0');
      expect(thumb().getAttribute('aria-valuemax')).toBe('20');
      expect(thumb().getAttribute('aria-valuenow')).toBe('5.00');
      expect(thumb().getAttribute('aria-valuetext')).toBe('0:05.0 of 0:20.0');
      expect(thumb().tabIndex).toBe(0);
      expect(thumb().hasAttribute('aria-disabled')).toBe(false);
      expect(thumb().style.left).toBe('25%');
    });

    it('shows how much is loaded and how much is played', () => {
      expect(el.querySelector<HTMLElement>('.buffered')!.style.width).toBe('50%');
      expect(el.querySelector<HTMLElement>('.played')!.style.width).toBe('25%');
      set('bufferedEnd', 20);
      set('time', 20);
      expect(el.querySelector<HTMLElement>('.buffered')!.style.width).toBe('100%');
      expect(el.querySelector<HTMLElement>('.played')!.style.width).toBe('100%');
    });

    it('keeps the widths inside 0 to 100 %', () => {
      set('bufferedEnd', 99);
      set('time', -4);
      expect(el.querySelector<HTMLElement>('.buffered')!.style.width).toBe('100%');
      expect(el.querySelector<HTMLElement>('.played')!.style.width).toBe('0%');
    });

    it('shows 0 % before the length is known', () => {
      set('duration', 0);
      set('ready', false);
      expect(el.querySelector<HTMLElement>('.buffered')!.style.width).toBe('0%');
      expect(el.querySelector<HTMLElement>('.played')!.style.width).toBe('0%');
      expect(thumb().style.left).toBe('0%');
    });

    it('shows the part between its two handles', () => {
      expect(band()!.style.left).toBe('20%');
      expect(band()!.style.width).toBe('20%');
      expect(handle('Loop start').style.left).toBe('20%');
      expect(handle('Loop end').style.left).toBe('40%');
      expect(handle('Loop end').classList.contains('is-end')).toBe(true);
      expect(handle('Loop start').classList.contains('is-end')).toBe(false);
    });

    it('gives the handles the values of a slider, with their real bounds', () => {
      const start = handle('Loop start');
      expect(start.tabIndex).toBe(0);
      expect(start.getAttribute('aria-valuemin')).toBe('0.00');
      expect(start.getAttribute('aria-valuemax')).toBe('7.90');
      expect(start.getAttribute('aria-valuenow')).toBe('4.00');
      expect(start.getAttribute('aria-valuetext')).toBe('Loop start 0:04.00');
      const end = handle('Loop end');
      expect(end.getAttribute('aria-valuemin')).toBe('4.10');
      expect(end.getAttribute('aria-valuemax')).toBe('20.00');
      expect(end.getAttribute('aria-valuenow')).toBe('8.00');
      expect(end.getAttribute('aria-valuetext')).toBe('Loop end 0:08.00');
    });

    it('follows the part when it changes', () => {
      set('range', { start: 6.5, end: 12 });
      expect(handle('Loop start').getAttribute('aria-valuetext')).toBe('Loop start 0:06.50');
      expect(handle('Loop end').getAttribute('aria-valuemin')).toBe('6.60');
      expect(band()!.style.left).toBe('32.5%');
    });

    it('shows no band and no handles when the loop is not shown', () => {
      set('showLoop', false);
      expect(band()).toBeNull();
      expect(handles()).toHaveLength(0);
      expect(thumb()).not.toBeNull();
    });

    it('shows no band and no handles before it is ready', () => {
      set('ready', false);
      expect(band()).toBeNull();
      expect(handles()).toHaveLength(0);
    });

    it('is disabled, and the thumb cannot be reached with Tab, before it is ready', () => {
      set('ready', false);
      expect(timeline().classList.contains('is-disabled')).toBe(true);
      expect(thumb().getAttribute('aria-disabled')).toBe('true');
      expect(thumb().tabIndex).toBe(-1);
      set('ready', true);
      expect(timeline().classList.contains('is-disabled')).toBe(false);
    });

    it('does nothing with a pointer before it is ready', () => {
      set('ready', false);
      const down = pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 150);
      pointer(timeline(), 'pointerup', 150);
      expect(down.defaultPrevented).toBe(false);
      expect(seek).not.toHaveBeenCalled();
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });
  });

  describe('a tap on the empty track', () => {
    it('seeks when the pointer is let go, not before', () => {
      pointer(track(), 'pointerdown', 100);
      expect(seek).not.toHaveBeenCalled();
      pointer(timeline(), 'pointerup', 100);
      expect(seek).toHaveBeenCalledTimes(1);
      expect(seek).toHaveBeenCalledWith(10);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('seeks where the pointer went down, for a wobble under 6 px', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 105.9);
      pointer(timeline(), 'pointerup', 105.9);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(seek).toHaveBeenCalledWith(10);
    });

    it('also counts a wobble to the left', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 94.5);
      pointer(timeline(), 'pointerup', 94.5);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(seek).toHaveBeenCalledWith(10);
    });

    it('seeks to the ends from beside the track', () => {
      pointer(track(), 'pointerdown', 0);
      pointer(timeline(), 'pointerup', 0);
      expect(seek).toHaveBeenLastCalledWith(0);
      pointer(track(), 'pointerdown', 200);
      pointer(timeline(), 'pointerup', 200);
      expect(seek).toHaveBeenLastCalledWith(20);
    });

    it('works on the rail and the filled parts too, which are only the track', () => {
      for (const part of ['.rail', '.buffered', '.played']) {
        seek.mockClear();
        pointer(el.querySelector(part)!, 'pointerdown', 150);
        pointer(timeline(), 'pointerup', 150);
        expect(seek, part).toHaveBeenCalledWith(15);
      }
    });

    it('takes hold of the pointer and keeps the page from selecting or scrolling', () => {
      const down = pointer(track(), 'pointerdown', 100);
      expect(capture).toHaveBeenCalledWith(1);
      expect(down.defaultPrevented).toBe(true);
    });

    it('still works when the browser refuses to capture the pointer', () => {
      capture.mockImplementation(() => {
        throw new Error('gone');
      });
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(seek).toHaveBeenCalledWith(10);
    });

    it('seeks once for one tap, however often the pointer is let go', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointerup', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(seek).toHaveBeenCalledTimes(1);
    });

    it('ignores the other mouse buttons', () => {
      const down = pointer(track(), 'pointerdown', 100, { button: 2 });
      pointer(timeline(), 'pointerup', 100);
      expect(down.defaultPrevented).toBe(false);
      expect(seek).not.toHaveBeenCalled();
    });

    it('ignores the move and the end of another pointer', () => {
      pointer(track(), 'pointerdown', 100, { pointerId: 3 });
      pointer(timeline(), 'pointermove', 160, { pointerId: 4 });
      pointer(timeline(), 'pointerup', 160, { pointerId: 4 });
      expect(seek).not.toHaveBeenCalled();
      expect(rangeChange).not.toHaveBeenCalled();
      pointer(timeline(), 'pointerup', 100, { pointerId: 3 });
      expect(seek).toHaveBeenCalledWith(10);
    });
  });

  describe('a drag on the empty track while not selecting', () => {
    beforeEach(() => set('selecting', false));

    it('moves the position and chooses no part', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 150);
      pointer(timeline(), 'pointermove', 170);
      pointer(timeline(), 'pointerup', 170);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(seek).toHaveBeenLastCalledWith(17);
    });

    it('tells the player the position is being scrubbed, like the thumb', () => {
      const start = vi.fn();
      const end = vi.fn();
      fixture.componentInstance.scrubStart.subscribe(start);
      fixture.componentInstance.scrubEnd.subscribe(end);
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 150);
      pointer(timeline(), 'pointerup', 150);
      expect(start).toHaveBeenCalledOnce();
      expect(end).toHaveBeenCalledOnce();
    });

    it('still takes a tap as a seek, and the handles still move the part', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(track(), 'pointerup', 100);
      expect(seek).toHaveBeenLastCalledWith(10);
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(lastChange().range).toEqual({ start: 6, end: 8 });
    });
  });

  describe('a drag on the empty track', () => {
    it('chooses a part from where it went down to where it is', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 150);
      expect(rangeChange).toHaveBeenCalledTimes(1);
      expect(lastChange()).toEqual({ range: { start: 10, end: 15 }, frameAt: 15 });
      pointer(timeline(), 'pointermove', 170);
      expect(lastChange()).toEqual({ range: { start: 10, end: 17 }, frameAt: 17 });
    });

    it('is a drag from 6 px on, and a tap below', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 105.99);
      expect(rangeChange).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 106);
      expect(rangeChange).toHaveBeenCalledTimes(1);
      expect(lastChange().range.start).toBe(10);
      expect(lastChange().range.end).toBeCloseTo(10.6, 10);
    });

    it('goes on as a drag after it started, even back near where it began', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 130);
      pointer(timeline(), 'pointermove', 101);
      expect(rangeChange).toHaveBeenCalledTimes(2);
      expect(lastChange().range.start).toBe(10);
      expect(lastChange().range.end).toBeCloseTo(10.1, 10);
    });

    it('chooses a part backwards, with the earlier moment first', () => {
      pointer(track(), 'pointerdown', 150);
      pointer(timeline(), 'pointermove', 50);
      expect(lastChange()).toEqual({ range: { start: 5, end: 15 }, frameAt: 5 });
    });

    it('stays inside the recording, however far the pointer goes', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 5000);
      expect(lastChange()).toEqual({ range: { start: 10, end: 20 }, frameAt: 20 });
      pointer(timeline(), 'pointermove', -5000);
      expect(lastChange()).toEqual({ range: { start: 0, end: 10 }, frameAt: 0 });
    });

    it('says it is done, once, and does not seek', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 150);
      expect(rangeDone).not.toHaveBeenCalled();
      pointer(timeline(), 'pointerup', 150);
      expect(rangeDone).toHaveBeenCalledTimes(1);
      expect(rangeDone).toHaveBeenCalledWith('pointer');
      expect(seek).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 170);
      expect(rangeChange).toHaveBeenCalledTimes(1);
    });

    it('makes a part of at least 0.1 s when it ends where it began after moving', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 110);
      pointer(timeline(), 'pointermove', 100);
      expect(lastChange().range.start).toBe(10);
      expect(lastChange().range.end).toBeCloseTo(10.1, 10);
    });
  });

  describe('what is under the pointer decides', () => {
    it('takes a handle before the thumb and the part, though they are all there', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 60);
      expect(lastChange().range).toEqual({ start: 6, end: 8 });
      expect(seek).not.toHaveBeenCalled();
      pointer(timeline(), 'pointerup', 60);
      expect(rangeDone).toHaveBeenCalledTimes(1);
    });

    it('takes the thumb before the part and the empty track', () => {
      pointer(thumb(), 'pointerdown', 50);
      pointer(timeline(), 'pointermove', 60);
      expect(seek).toHaveBeenLastCalledWith(6);
      expect(rangeChange).not.toHaveBeenCalled();
    });

    it('takes the part before the empty track: a drag from inside scrubs, and chooses nothing', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 100);
      expect(seek).toHaveBeenLastCalledWith(10);
      expect(rangeChange).not.toHaveBeenCalled();
      pointer(timeline(), 'pointerup', 100);
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('does not let a press on a child begin a second drag on the track around it', () => {
      pointer(handle('Loop end'), 'pointerdown', 80);
      pointer(timeline(), 'pointermove', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(rangeChange).toHaveBeenCalledTimes(1);
      expect(rangeDone).toHaveBeenCalledTimes(1);
      expect(seek).not.toHaveBeenCalled();
    });
  });

  describe('dragging a handle', () => {
    it('moves the start, and shows the frame at it', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      expect(capture).toHaveBeenCalledWith(1);
      pointer(timeline(), 'pointermove', 60);
      expect(lastChange()).toEqual({ range: { start: 6, end: 8 }, frameAt: 6 });
    });

    it('moves the end, and shows the frame at it', () => {
      pointer(handle('Loop end'), 'pointerdown', 80);
      pointer(timeline(), 'pointermove', 125);
      expect(lastChange()).toEqual({ range: { start: 4, end: 12.5 }, frameAt: 12.5 });
    });

    it('focuses the handle that was grabbed', () => {
      document.body.append(el);
      pointer(handle('Loop end'), 'pointerdown', 80);
      expect(document.activeElement).toBe(handle('Loop end'));
      el.remove();
    });

    it('prevents the page from selecting while dragging', () => {
      expect(pointer(handle('Loop start'), 'pointerdown', 40).defaultPrevented).toBe(true);
    });

    it('cannot make the start cross the end', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 150);
      expect(lastChange().range.end).toBe(8);
      expect(lastChange().range.start).toBeCloseTo(7.9, 10);
      expect(lastChange().frameAt).toBeCloseTo(7.9, 10);
    });

    it('cannot make the end cross the start', () => {
      pointer(handle('Loop end'), 'pointerdown', 80);
      pointer(timeline(), 'pointermove', 10);
      expect(lastChange().range.start).toBe(4);
      expect(lastChange().range.end).toBeCloseTo(4.1, 10);
    });

    it('cannot leave the recording', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', -300);
      expect(lastChange().range).toEqual({ start: 0, end: 8 });
      pointer(timeline(), 'pointerup', -300);
      pointer(handle('Loop end'), 'pointerdown', 80);
      pointer(timeline(), 'pointermove', 4000);
      expect(lastChange().range).toEqual({ start: 4, end: 20 });
    });

    it('changes nothing for a press and release without moving on a handle', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointerup', 40);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
    });

    it('seeks for a tap on the part, and changes nothing else', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(seek).toHaveBeenCalledWith(6);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('lets a second pointer neither take over nor end a drag', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(handle('Loop end'), 'pointerdown', 80, { pointerId: 2 });
      pointer(timeline(), 'pointermove', 60, { pointerId: 2 });
      expect(rangeChange).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 60);
      expect(lastChange().range.start).toBe(6);
    });

    it('says when the thumb is taken and let go', () => {
      const start = vi.fn();
      const end = vi.fn();
      fixture.componentInstance.scrubStart.subscribe(start);
      fixture.componentInstance.scrubEnd.subscribe(end);
      pointer(thumb(), 'pointerdown', 20);
      expect(start).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointerup', 20);
      expect(end).toHaveBeenCalledTimes(1);
      pointer(thumb(), 'pointerdown', 20);
      pointer(timeline(), 'pointercancel', 20);
      expect(end).toHaveBeenCalledTimes(2);
    });

    it('says nothing when the pointer comes back to where the edge was', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 40);
      pointer(timeline(), 'pointerup', 40);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('says it is done when the pointer is let go after a change', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(rangeDone).toHaveBeenCalledWith('pointer');
    });
  });

  describe('a press on the part', () => {
    let started: ReturnType<typeof vi.fn<() => void>>;
    let ended: ReturnType<typeof vi.fn<() => void>>;
    beforeEach(() => {
      started = vi.fn();
      ended = vi.fn();
      fixture.componentInstance.scrubStart.subscribe(started);
      fixture.componentInstance.scrubEnd.subscribe(ended);
    });

    it('scrubs like the thumb and never changes the part', () => {
      pointer(band()!, 'pointerdown', 60);
      expect(started).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointermove', 100);
      expect(seek).toHaveBeenLastCalledWith(10);
      pointer(timeline(), 'pointermove', 30);
      expect(seek).toHaveBeenLastCalledWith(3);
      pointer(timeline(), 'pointerup', 30);
      expect(ended).toHaveBeenCalledTimes(1);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('stays inside the recording', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 5000);
      expect(seek).toHaveBeenLastCalledWith(20);
      pointer(timeline(), 'pointermove', -5000);
      expect(seek).toHaveBeenLastCalledWith(0);
    });

    it('seeks once for a tap, with the scrub around it', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(seek).toHaveBeenCalledTimes(1);
      expect(seek).toHaveBeenCalledWith(6);
      expect(started).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledTimes(1);
    });

    it('seeks once for a tap that jitters a few pixels', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 63);
      pointer(timeline(), 'pointermove', 57);
      pointer(timeline(), 'pointerup', 62);
      expect(seek).toHaveBeenCalledTimes(1);
      expect(seek).toHaveBeenCalledWith(6);
    });

    it('goes on scrubbing once it is past the jitter, and does not seek again at the end', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 80);
      pointer(timeline(), 'pointermove', 61);
      expect(seek).toHaveBeenLastCalledWith(6.1);
      pointer(timeline(), 'pointerup', 61);
      expect(seek).toHaveBeenCalledTimes(2);
    });

    it('ends with pointercancel and lostpointercapture, with no seek', () => {
      for (const type of ['pointercancel', 'lostpointercapture']) {
        pointer(band()!, 'pointerdown', 60);
        pointer(timeline(), type, 60);
      }
      expect(ended).toHaveBeenCalledTimes(2);
      expect(seek).not.toHaveBeenCalled();
    });

    it('does not take focus, as it is not a control, and has no grab cursor', () => {
      document.body.append(el);
      pointer(band()!, 'pointerdown', 60);
      expect(document.activeElement).not.toBe(band());
      el.remove();
    });
  });

  describe('dragging the thumb', () => {
    it('seeks while dragging, and not again when let go', () => {
      pointer(thumb(), 'pointerdown', 50);
      expect(seek).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 120);
      expect(seek).toHaveBeenLastCalledWith(12);
      pointer(timeline(), 'pointermove', 30);
      expect(seek).toHaveBeenLastCalledWith(3);
      pointer(timeline(), 'pointerup', 30);
      expect(seek).toHaveBeenCalledTimes(2);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('stays inside the recording', () => {
      pointer(thumb(), 'pointerdown', 50);
      pointer(timeline(), 'pointermove', 9999);
      expect(seek).toHaveBeenLastCalledWith(20);
      pointer(timeline(), 'pointermove', -9999);
      expect(seek).toHaveBeenLastCalledWith(0);
    });

    it('seeks nothing for a press and release without moving', () => {
      pointer(thumb(), 'pointerdown', 50);
      pointer(timeline(), 'pointerup', 50);
      expect(seek).not.toHaveBeenCalled();
    });

    it('is not a drag of the loop, even when the thumb is over a handle', () => {
      pointer(thumb(), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 90);
      expect(rangeChange).not.toHaveBeenCalled();
    });

    it('focuses the thumb', () => {
      document.body.append(el);
      pointer(thumb(), 'pointerdown', 50);
      expect(document.activeElement).toBe(thumb());
      el.remove();
    });
  });

  describe('a drag that ends in another way', () => {
    const grabs: [string, () => Element, number][] = [
      ['an edge', () => handle('Loop start'), 40],
      ['a new part on the track', () => track(), 100],
    ];

    it.each(['pointercancel', 'lostpointercapture'])('is ended by %s', (type) => {
      for (const [name, target, x] of grabs) {
        rangeDone.mockClear();
        rangeChange.mockClear();
        pointer(target(), 'pointerdown', x);
        pointer(timeline(), 'pointermove', x + 30);
        expect(rangeChange, name).toHaveBeenCalledTimes(1);
        pointer(timeline(), type, x + 30);
        expect(rangeDone, name).toHaveBeenCalledTimes(1);
        expect(rangeDone).toHaveBeenCalledWith('pointer');
        pointer(timeline(), 'pointermove', x + 60);
        expect(rangeChange, name).toHaveBeenCalledTimes(1);
        pointer(timeline(), 'pointerup', x + 60);
        expect(rangeDone, name).toHaveBeenCalledTimes(1);
      }
    });

    it('says nothing when it ends before anything changed', () => {
      for (const type of ['pointercancel', 'lostpointercapture']) {
        pointer(handle('Loop start'), 'pointerdown', 40);
        pointer(timeline(), type, 40);
      }
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('does not seek for a tap that was cancelled', () => {
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointercancel', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(seek).not.toHaveBeenCalled();
    });

    it('is ended by a mouse move with no button down, and moves nothing then', () => {
      pointer(handle('Loop start'), 'pointerdown', 40, { pointerType: 'mouse' });
      pointer(timeline(), 'pointermove', 60, { pointerType: 'mouse', buttons: 1 });
      expect(rangeChange).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointermove', 90, { pointerType: 'mouse', buttons: 0 });
      expect(rangeChange).toHaveBeenCalledTimes(1);
      expect(rangeDone).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointermove', 110, { pointerType: 'mouse', buttons: 1 });
      expect(rangeChange).toHaveBeenCalledTimes(1);
    });

    it('ends a thumb drag like that too, without a done', () => {
      pointer(thumb(), 'pointerdown', 50, { pointerType: 'mouse' });
      pointer(timeline(), 'pointermove', 90, { pointerType: 'mouse', buttons: 0 });
      expect(seek).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 100, { pointerType: 'mouse', buttons: 1 });
      expect(seek).not.toHaveBeenCalled();
    });

    it('goes on for a finger, which reports no buttons', () => {
      pointer(handle('Loop start'), 'pointerdown', 40, { pointerType: 'touch', buttons: 0 });
      pointer(timeline(), 'pointermove', 60, { pointerType: 'touch', buttons: 0 });
      expect(rangeChange).toHaveBeenCalledTimes(1);
    });

    it('ignores the end of another pointer', () => {
      pointer(handle('Loop start'), 'pointerdown', 40, { pointerId: 2 });
      pointer(timeline(), 'pointercancel', 40, { pointerId: 9 });
      pointer(timeline(), 'pointermove', 60, { pointerId: 2 });
      expect(rangeChange).toHaveBeenCalledTimes(1);
    });
  });

  describe('the keyboard on a handle', () => {
    it('moves by 0.1 s with an arrow', () => {
      const event = key(handle('Loop start'), 'ArrowRight');
      expect(event.defaultPrevented).toBe(true);
      expect(rangeChange).toHaveBeenCalledTimes(1);
      expect(lastChange().range.start).toBeCloseTo(4.1, 10);
      expect(lastChange().range.end).toBe(8);
      expect(lastChange().frameAt).toBeCloseTo(4.1, 10);
      key(handle('Loop end'), 'ArrowLeft');
      expect(lastChange().range.end).toBeCloseTo(7.9, 10);
      expect(lastChange().frameAt).toBeCloseTo(7.9, 10);
    });

    it('moves the same with Up and Down', () => {
      key(handle('Loop start'), 'ArrowUp');
      expect(lastChange().range.start).toBeCloseTo(4.1, 10);
      key(handle('Loop start'), 'ArrowDown');
      expect(lastChange().range.start).toBeCloseTo(3.9, 10);
    });

    it('moves by a second with Shift', () => {
      key(handle('Loop start'), 'ArrowRight', { shiftKey: true });
      expect(lastChange().range.start).toBe(5);
      key(handle('Loop end'), 'ArrowLeft', { shiftKey: true });
      expect(lastChange().range.end).toBe(7);
    });

    it('moves by ten seconds with Page Up and Page Down, stopping at the other edge', () => {
      key(handle('Loop end'), 'PageUp');
      expect(lastChange().range).toEqual({ start: 4, end: 18 });
      key(handle('Loop start'), 'PageUp');
      expect(lastChange().range.start).toBeCloseTo(7.9, 10);
      expect(lastChange().range.end).toBe(8);
      key(handle('Loop end'), 'PageDown');
      expect(lastChange().range.start).toBe(4);
      expect(lastChange().range.end).toBeCloseTo(4.1, 10);
    });

    it('goes to the nearest and the farthest place with Home and End', () => {
      key(handle('Loop start'), 'Home');
      expect(lastChange().range).toEqual({ start: 0, end: 8 });
      key(handle('Loop start'), 'End');
      expect(lastChange().range.start).toBeCloseTo(7.9, 10);
      key(handle('Loop end'), 'Home');
      expect(lastChange().range.end).toBeCloseTo(4.1, 10);
      key(handle('Loop end'), 'End');
      expect(lastChange().range).toEqual({ start: 4, end: 20 });
    });

    it('says it is done by key, after each change', () => {
      key(handle('Loop start'), 'ArrowRight');
      expect(rangeDone).toHaveBeenCalledTimes(1);
      expect(rangeDone).toHaveBeenCalledWith('key');
      key(handle('Loop start'), 'ArrowRight');
      expect(rangeDone).toHaveBeenCalledTimes(2);
    });

    it('does not cross the other edge, however often', () => {
      for (let i = 0; i < 80; i++) {
        key(handle('Loop start'), 'ArrowRight');
        // The player takes the change; the timeline then shows it.
        set('range', lastChange().range);
      }
      expect(handle('Loop start').getAttribute('aria-valuenow')).toBe('7.90');
      expect(handle('Loop end').getAttribute('aria-valuenow')).toBe('8.00');
    });

    it('is prevented but says nothing when the edge is where it can go no further', () => {
      set('range', { start: 0, end: 8 });
      const event = key(handle('Loop start'), 'ArrowLeft');
      expect(event.defaultPrevented).toBe(true);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
      set('range', { start: 4, end: 20 });
      expect(key(handle('Loop end'), 'ArrowRight').defaultPrevented).toBe(true);
      expect(rangeChange).not.toHaveBeenCalled();
    });

    it.each([{ altKey: true }, { ctrlKey: true }, { metaKey: true }])(
      'leaves arrows with %o to the browser',
      (modifier) => {
        for (const name of ['ArrowRight', 'ArrowLeft', 'Home', 'PageUp']) {
          const event = key(handle('Loop start'), name, modifier);
          expect(event.defaultPrevented, name).toBe(false);
        }
        expect(rangeChange).not.toHaveBeenCalled();
        expect(rangeDone).not.toHaveBeenCalled();
      },
    );

    it('leaves other keys alone', () => {
      for (const name of ['a', 'Tab', 'Enter', ' ', 'm', '[', 'Escape']) {
        const event = key(handle('Loop end'), name);
        expect(event.defaultPrevented, name).toBe(false);
      }
      expect(rangeChange).not.toHaveBeenCalled();
      expect(positionKey).not.toHaveBeenCalled();
    });
  });

  describe('the keyboard on the thumb', () => {
    it('hands every key to the player', () => {
      const arrow = key(thumb(), 'ArrowRight');
      const page = key(thumb(), 'PageUp');
      const other = key(thumb(), 'm');
      expect(positionKey.mock.calls.map(([event]) => event)).toEqual([arrow, page, other]);
    });

    it('does not move the loop or prevent anything itself', () => {
      const event = key(thumb(), 'ArrowRight');
      expect(event.defaultPrevented).toBe(false);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
    });

    it('leaves the keys of a handle to the handle', () => {
      key(handle('Loop start'), 'ArrowRight');
      expect(positionKey).not.toHaveBeenCalled();
    });
  });

  describe('a press on the part, in detail', () => {
    let order: string[];
    let started: ReturnType<typeof vi.fn<() => void>>;
    let ended: ReturnType<typeof vi.fn<() => void>>;
    beforeEach(() => {
      order = [];
      started = vi.fn(() => {
        order.push('start');
      });
      ended = vi.fn(() => {
        order.push('end');
      });
      fixture.componentInstance.scrubStart.subscribe(started);
      fixture.componentInstance.scrubEnd.subscribe(ended);
      seek.mockImplementation((time) => {
        order.push(`seek ${time}`);
      });
    });

    it('says start, then the seek, then end, for a tap', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(order).toEqual(['start', 'seek 6', 'end']);
    });

    it('says start, the seeks of the drag, then end, with no seek at the end', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 90);
      pointer(timeline(), 'pointermove', 110);
      pointer(timeline(), 'pointerup', 110);
      expect(order).toEqual(['start', 'seek 9', 'seek 11', 'end']);
    });

    it('does not scrub under 6 px, and does from 6 px', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 65.99);
      expect(seek).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 66);
      expect(seek).toHaveBeenCalledTimes(1);
      expect(seek.mock.calls[0][0]).toBeCloseTo(6.6, 10);
    });

    it('also takes 6 px to the left as a drag', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 54);
      expect(seek).toHaveBeenCalledTimes(1);
      expect(seek.mock.calls[0][0]).toBeCloseTo(5.4, 10);
    });

    it('scrubs backwards from where it was pressed, past the start of the part', () => {
      pointer(band()!, 'pointerdown', 70);
      pointer(timeline(), 'pointermove', 50);
      pointer(timeline(), 'pointermove', 20);
      expect(seek.mock.calls.map(([time]) => time)).toEqual([5, 2]);
      pointer(timeline(), 'pointerup', 20);
      expect(rangeChange).not.toHaveBeenCalled();
    });

    it('scrubs past the end of the part and the end of the recording', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 150);
      pointer(timeline(), 'pointermove', 4000);
      expect(seek.mock.calls.map(([time]) => time)).toEqual([15, 20]);
    });

    it('clamps on both sides in one drag, however far the pointer goes', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', -4000);
      pointer(timeline(), 'pointermove', 4000);
      pointer(timeline(), 'pointermove', -1);
      expect(seek.mock.calls.map(([time]) => time)).toEqual([0, 20, 0]);
    });

    it('goes on scrubbing when the pointer is outside the track, as the capture sends its events', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 100);
      expect(seek).toHaveBeenCalledTimes(1);
      // The events of a captured pointer arrive at the timeline, however far from it.
      pointer(timeline(), 'pointermove', 1500);
      expect(seek).toHaveBeenLastCalledWith(20);
    });

    it.each(['pointerup', 'pointercancel', 'lostpointercapture'])(
      'says end exactly once for %s, also when the browser sends more events after it',
      (type) => {
        pointer(band()!, 'pointerdown', 60);
        pointer(timeline(), 'pointermove', 100);
        pointer(timeline(), type, 100);
        for (const after of ['pointerup', 'pointercancel', 'lostpointercapture']) {
          pointer(timeline(), after, 100);
        }
        expect(ended).toHaveBeenCalledTimes(1);
        expect(started).toHaveBeenCalledTimes(1);
        expect(rangeChange).not.toHaveBeenCalled();
        expect(rangeDone).not.toHaveBeenCalled();
      },
    );

    it('says end once for a tap too, though a browser also reports the lost capture', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointerup', 60);
      pointer(timeline(), 'lostpointercapture', 60);
      expect(ended).toHaveBeenCalledTimes(1);
      expect(seek).toHaveBeenCalledTimes(1);
    });

    it('seeks nothing for a tap that is cancelled, and says start and end once', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointercancel', 60);
      expect(seek).not.toHaveBeenCalled();
      expect(order).toEqual(['start', 'end']);
    });

    it('ends when a mouse button was let go outside the window, with no more seeks', () => {
      pointer(band()!, 'pointerdown', 60, { pointerType: 'mouse' });
      pointer(timeline(), 'pointermove', 100, { pointerType: 'mouse', buttons: 1 });
      expect(seek).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointermove', 130, { pointerType: 'mouse', buttons: 0 });
      pointer(timeline(), 'pointermove', 150, { pointerType: 'mouse', buttons: 1 });
      expect(seek).toHaveBeenCalledTimes(1);
      expect(ended).toHaveBeenCalledTimes(1);
      expect(rangeDone).not.toHaveBeenCalled();
    });

    it('goes on for a finger, which reports no buttons', () => {
      pointer(band()!, 'pointerdown', 60, { pointerType: 'touch', buttons: 0 });
      pointer(timeline(), 'pointermove', 100, { pointerType: 'touch', buttons: 0 });
      expect(seek).toHaveBeenCalledWith(10);
    });

    it('lets a second pointer neither scrub nor end the first', () => {
      pointer(band()!, 'pointerdown', 60, { pointerId: 1 });
      pointer(band()!, 'pointerdown', 70, { pointerId: 2 });
      pointer(timeline(), 'pointermove', 120, { pointerId: 2 });
      pointer(timeline(), 'pointerup', 120, { pointerId: 2 });
      pointer(timeline(), 'pointercancel', 120, { pointerId: 2 });
      expect(started).toHaveBeenCalledTimes(1);
      expect(seek).not.toHaveBeenCalled();
      expect(ended).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 100, { pointerId: 1 });
      expect(seek).toHaveBeenCalledWith(10);
    });

    it('ignores the other mouse buttons', () => {
      const down = pointer(band()!, 'pointerdown', 60, { button: 2 });
      pointer(timeline(), 'pointermove', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(down.defaultPrevented).toBe(false);
      expect(started).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
      expect(ended).not.toHaveBeenCalled();
    });

    it('prevents the page from selecting or scrolling, and takes hold of the pointer', () => {
      const down = pointer(band()!, 'pointerdown', 60);
      expect(down.defaultPrevented).toBe(true);
      expect(capture).toHaveBeenCalledWith(1);
    });

    it('does nothing before it is ready, when the press is sent to it all the same', () => {
      set('ready', false);
      const event = new MouseEvent('pointerdown', { clientX: 60, bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      fixture.componentInstance.down(event as unknown as PointerEvent, 'inside');
      pointer(timeline(), 'pointermove', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(started).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
      expect(ended).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it('starts a new drag after the last one, with its own start and end', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 100);
      pointer(timeline(), 'pointerup', 100);
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(started).toHaveBeenCalledTimes(2);
      expect(ended).toHaveBeenCalledTimes(2);
      expect(seek).toHaveBeenCalledTimes(2);
    });

    it('never emits a change of the part, whatever the drag', () => {
      for (const x of [41, 60, 79, 80, 150, -200]) {
        pointer(band()!, 'pointerdown', x);
        pointer(timeline(), 'pointermove', x + 30);
        pointer(timeline(), 'pointermove', x - 30);
        pointer(timeline(), 'pointerup', x - 30);
      }
      expect(rangeChange).not.toHaveBeenCalled();
      expect(rangeDone).not.toHaveBeenCalled();
    });
  });

  describe('which element is pressed decides', () => {
    // 5 px of movement: under the threshold of a tap, and past the point where the thumb scrubs.
    const cases: [string, () => Element, number, string][] = [
      ['a handle', () => handle('Loop start'), 40, 'edge'],
      ['the other handle', () => handle('Loop end'), 80, 'edge'],
      ['the thumb', () => thumb(), 50, 'thumb'],
      ['the part', () => band()!, 60, 'part'],
      ['the empty track', () => track(), 150, 'empty'],
      ['the rail', () => el.querySelector('.rail')!, 150, 'empty'],
    ];
    let started: ReturnType<typeof vi.fn<() => void>>;
    beforeEach(() => {
      started = vi.fn();
      fixture.componentInstance.scrubStart.subscribe(started);
    });

    it.each(cases)('%s: what a 20 px drag does', (_name, target, x, kind) => {
      pointer(target(), 'pointerdown', x);
      pointer(timeline(), 'pointermove', x + 20);
      pointer(timeline(), 'pointerup', x + 20);
      expect(started).toHaveBeenCalledTimes(kind === 'thumb' || kind === 'part' ? 1 : 0);
      expect(seek).toHaveBeenCalledTimes(kind === 'thumb' || kind === 'part' ? 1 : 0);
      expect(rangeChange).toHaveBeenCalledTimes(kind === 'edge' || kind === 'empty' ? 1 : 0);
      expect(rangeDone).toHaveBeenCalledTimes(kind === 'edge' || kind === 'empty' ? 1 : 0);
    });

    it.each(cases.filter(([, , , kind]) => kind !== 'edge'))(
      '%s: what a 3 px wobble does (a handle follows any move, so it is left out)',
      (_name, target, x) => {
        pointer(target(), 'pointerdown', x);
        pointer(timeline(), 'pointermove', x + 3);
        pointer(timeline(), 'pointerup', x + 3);
        expect(rangeChange).not.toHaveBeenCalled();
        expect(rangeDone).not.toHaveBeenCalled();
        expect(seek).toHaveBeenCalledTimes(1);
      },
    );

    it('lets the thumb scrub at once where the part would wait for 6 px', () => {
      pointer(thumb(), 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 62);
      expect(seek).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointerup', 62);
      seek.mockClear();
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 62);
      expect(seek).not.toHaveBeenCalled();
    });

    it('gives a press on the thumb over a handle to the thumb, not to the handle', () => {
      // The handle and the thumb are both at 4 s; what was pressed is what counts.
      set('time', 4);
      pointer(thumb(), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 90);
      expect(rangeChange).not.toHaveBeenCalled();
      expect(seek).toHaveBeenLastCalledWith(9);
    });

    it('gives a press on a handle at the edge of the part to the handle', () => {
      pointer(handle('Loop start'), 'pointerdown', 40);
      pointer(timeline(), 'pointermove', 20);
      expect(lastChange().range).toEqual({ start: 2, end: 8 });
      expect(started).not.toHaveBeenCalled();
    });

    it('gives a press just inside the part to the part, and one just outside to the empty track', () => {
      pointer(band()!, 'pointerdown', 41);
      pointer(timeline(), 'pointermove', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(rangeChange).not.toHaveBeenCalled();
      pointer(track(), 'pointerdown', 39);
      pointer(timeline(), 'pointermove', 100);
      pointer(timeline(), 'pointerup', 100);
      expect(rangeChange).toHaveBeenCalledTimes(1);
      expect(lastChange().range.start).toBeCloseTo(3.9, 10);
      expect(lastChange().range.end).toBe(10);
    });
  });

  describe('a press where the part would be, with the loop not shown', () => {
    beforeEach(() => set('showLoop', false));

    it('is a tap on the empty track, and seeks there', () => {
      pointer(track(), 'pointerdown', 60);
      pointer(timeline(), 'pointerup', 60);
      expect(seek).toHaveBeenCalledWith(6);
    });

    it('chooses a part when dragged, and says no scrub', () => {
      const started = vi.fn();
      fixture.componentInstance.scrubStart.subscribe(started);
      pointer(track(), 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 100);
      expect(lastChange()).toEqual({ range: { start: 6, end: 10 }, frameAt: 10 });
      pointer(timeline(), 'pointerup', 100);
      expect(rangeDone).toHaveBeenCalledWith('pointer');
      expect(started).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
    });
  });

  describe('choosing a part on the empty track, beside a part that is shown', () => {
    it('still chooses a new part, also across the old one, and never scrubs', () => {
      const started = vi.fn();
      fixture.componentInstance.scrubStart.subscribe(started);
      pointer(track(), 'pointerdown', 150);
      pointer(timeline(), 'pointermove', 30);
      expect(lastChange().range).toEqual({ start: 3, end: 15 });
      pointer(timeline(), 'pointerup', 30);
      expect(rangeDone).toHaveBeenCalledWith('pointer');
      expect(started).not.toHaveBeenCalled();
      expect(seek).not.toHaveBeenCalled();
    });
  });

  it('keeps the page from scrolling under a finger on the timeline', () => {
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('');
    expect(css).toMatch(/touch-action:\s*none/);
  });

  describe('saying that something is held', () => {
    let held: boolean[];
    beforeEach(() => {
      held = [];
      fixture.componentInstance.dragChange.subscribe((on) => held.push(on));
    });

    it('says so from the press to the release, for the thumb, a handle and the track', () => {
      for (const target of [thumb(), handle('Loop end'), track()]) {
        held.length = 0;
        pointer(target, 'pointerdown', 50);
        expect(held).toEqual([true]);
        pointer(timeline(), 'pointermove', 70);
        expect(held).toEqual([true]);
        pointer(timeline(), 'pointerup', 70);
        expect(held).toEqual([true, false]);
      }
    });

    it('says once that it is over when the browser takes the pointer away', () => {
      pointer(thumb(), 'pointerdown', 50);
      pointer(timeline(), 'pointercancel', 50);
      pointer(timeline(), 'lostpointercapture', 50);
      expect(held).toEqual([true, false]);
    });

    it('says nothing for a press that takes nothing, as of a second finger on the screen', () => {
      const second = new MouseEvent('pointerdown', { clientX: 50, bubbles: true });
      Object.defineProperty(second, 'isPrimary', { value: false });
      thumb().dispatchEvent(second);
      pointer(thumb(), 'pointerdown', 50, { button: 2 });
      set('ready', false);
      pointer(track(), 'pointerdown', 50);
      expect(held).toEqual([]);
    });
  });

  describe('what the player hears of a press', () => {
    let heard: ReturnType<typeof vi.fn<(event: Event) => void>>;
    beforeEach(() => {
      heard = vi.fn();
      el.addEventListener('pointerdown', heard);
    });

    it('is nothing when the thumb, a handle or the part takes it: they say so themselves', () => {
      for (const target of [thumb(), handle('Loop start'), handle('Loop end'), band()!]) {
        pointer(target, 'pointerdown', 50);
        expect(heard, target.className).not.toHaveBeenCalled();
        pointer(timeline(), 'pointerup', 50);
      }
    });

    it('is the press itself, once, when the timeline does nothing with it', () => {
      const pressed = (target: Element, init = {}) => {
        heard.mockClear();
        pointer(target, 'pointerdown', 50, init);
        return heard.mock.calls.length;
      };
      expect(pressed(thumb(), { button: 2 })).toBe(1);
      set('selecting', false);
      set('ready', false);
      expect(pressed(track())).toBe(1);
      expect(pressed(thumb())).toBe(1);
    });

    it('is a second finger too, and the drag of the first one goes on', () => {
      const held: boolean[] = [];
      fixture.componentInstance.dragChange.subscribe((on) => held.push(on));
      pointer(thumb(), 'pointerdown', 50, { pointerId: 1 });
      pointer(handle('Loop end'), 'pointerdown', 80, { pointerId: 2 });
      expect(heard).toHaveBeenCalledTimes(1);
      pointer(timeline(), 'pointermove', 150, { pointerId: 2 });
      pointer(timeline(), 'pointerup', 150, { pointerId: 2 });
      expect(seek).not.toHaveBeenCalled();
      expect(rangeChange).not.toHaveBeenCalled();
      pointer(timeline(), 'pointermove', 100, { pointerId: 1 });
      expect(seek).toHaveBeenLastCalledWith(10);
      pointer(timeline(), 'pointerup', 100, { pointerId: 1 });
      expect(held).toEqual([true, false]);
    });
  });

  describe('the time over the track', () => {
    const bubble = () => el.querySelector<HTMLElement>('.bubble');
    const mouse = { pointerType: 'mouse', buttons: 0 };

    it('follows a mouse, says the moment under it, and goes away with it', () => {
      expect(bubble()).toBeNull();
      pointer(timeline(), 'pointermove', 100, mouse);
      expect(bubble()?.textContent).toBe('0:10.0');
      expect(bubble()?.style.getPropertyValue('--at')).toBe('50%');
      pointer(timeline(), 'pointermove', 150, mouse);
      expect(bubble()?.textContent).toBe('0:15.0');
      pointer(timeline(), 'pointerleave', 150, mouse);
      expect(bubble()).toBeNull();
      expect(seek).not.toHaveBeenCalled();
    });

    it('follows a finger only while something is held', () => {
      const touch = { pointerType: 'touch' };
      pointer(timeline(), 'pointermove', 100, touch);
      expect(bubble()).toBeNull();
      pointer(thumb(), 'pointerdown', 50, touch);
      expect(bubble()?.textContent).toBe('0:05.0');
      pointer(timeline(), 'pointermove', 120, touch);
      expect(bubble()?.textContent).toBe('0:12.0');
      pointer(timeline(), 'pointerup', 120, touch);
      expect(bubble()).toBeNull();
    });

    it('stays at the edge of the part, to the hundredth, when a handle cannot follow', () => {
      pointer(handle('Loop end'), 'pointerdown', 82);
      expect(bubble()?.textContent).toBe('0:08.00');
      pointer(timeline(), 'pointermove', 5);
      const edge = lastChange().range.end;
      expect(edge).toBeGreaterThan(4);
      expect(bubble()?.style.getPropertyValue('--at')).toBe(`${(edge / 20) * 100}%`);
    });

    it('follows the drag that chooses a part, to the hundredth like the part itself', () => {
      set('showLoop', false);
      pointer(track(), 'pointerdown', 100);
      pointer(timeline(), 'pointermove', 123);
      expect(bubble()?.textContent).toBe('0:12.30');
      expect(bubble()?.style.getPropertyValue('--at')).toBe('61.5%');
      expect(lastChange().range).toEqual({ start: 10, end: 12.3 });
    });

    it('follows a drag from inside the part, once it is more than a tap', () => {
      pointer(band()!, 'pointerdown', 60);
      pointer(timeline(), 'pointermove', 63);
      expect(bubble()?.textContent).toBe('0:06.0');
      pointer(timeline(), 'pointermove', 150);
      expect(bubble()?.textContent).toBe('0:15.0');
    });

    it('is under the mouse again when a handle that could not follow it is let go', () => {
      const held = { pointerType: 'mouse' };
      pointer(handle('Loop end'), 'pointerdown', 80, held);
      pointer(timeline(), 'pointermove', 10, held);
      expect(bubble()?.textContent).not.toBe('0:01.0');
      pointer(timeline(), 'pointerup', 10, held);
      expect(bubble()?.textContent).toBe('0:01.0');
    });

    it('stays while something is held beside the timeline, and goes when that is taken away', () => {
      const touch = { pointerType: 'touch' };
      pointer(thumb(), 'pointerdown', 50, touch);
      pointer(timeline(), 'pointerleave', 120, touch);
      expect(bubble()?.textContent).toBe('0:05.0');
      pointer(timeline(), 'pointercancel', 120, touch);
      expect(bubble()).toBeNull();
    });

    it('is not there before the length is known, and is left out for screen readers', () => {
      pointer(timeline(), 'pointermove', 100, mouse);
      expect(bubble()?.getAttribute('aria-hidden')).toBe('true');
      pointer(timeline(), 'pointerleave', 100, mouse);
      set('ready', false);
      pointer(timeline(), 'pointermove', 100, mouse);
      expect(bubble()).toBeNull();
      // The length arrives under a resting mouse: nothing at a moment that was not known.
      set('ready', true);
      expect(bubble()).toBeNull();
    });

    it('goes away under a resting mouse when another recording is loaded', () => {
      pointer(timeline(), 'pointermove', 100, mouse);
      set('ready', false);
      expect(bubble()).toBeNull();
    });
  });
});
