import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SessionFixture, click, openSession, projectWith } from '../testing/editor-fixture';
import { Timeline } from './timeline';
import { GUTTER } from './timeline-math';

/** Wide enough for 30 seconds at 10 px per second. */
const WIDTH = 300 + 2 * GUTTER;

describe('Timeline', () => {
  let opened: SessionFixture;
  let fixture: ComponentFixture<Timeline>;
  let el: HTMLElement;

  beforeEach(() => {
    opened = openSession(projectWith({}, {}, {}));
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
    fixture = TestBed.createComponent(Timeline);
    el = fixture.nativeElement;
    document.body.append(el);
    render();
    render();
  });
  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  const clips = () => [...el.querySelectorAll<HTMLElement>('.clip')];
  const ids = () => opened.session.project().clips.map((clip) => clip.id);
  const handle = (edge: string) => el.querySelector<HTMLElement>(`app-trim-handle.${edge}`)!;
  const point = (target: Element, type: string, clientX: number, pointerType = 'mouse') => {
    const buttons = type === 'pointerup' ? 0 : 1;
    const event = new MouseEvent(type, {
      clientX,
      button: 0,
      buttons,
      bubbles: true,
      cancelable: true,
    });
    Object.assign(event, { pointerId: 1, isPrimary: true, pointerType });
    target.dispatchEvent(event);
    render();
  };
  const press = (target: Element, key: string, options: KeyboardEventInit = {}) => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...options }));
    render();
  };

  it('shows every clip at its place, with handles on the selected one', () => {
    const places = [...el.querySelectorAll('li')].map((li) => [li.style.left, li.style.width]);
    expect(places).toEqual([
      ['0px', '100px'],
      ['100px', '100px'],
      ['200px', '100px'],
    ]);
    expect(clips().map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(clips()[1].getAttribute('aria-label')).toBe('Clip 2 of 3, Waltz, 10 seconds');
    expect(el.querySelectorAll('app-trim-handle')).toHaveLength(2);
    expect(handle('in').getAttribute('aria-label')).toBe('Start of clip 1');
  });

  it('selects a clip and moves the playhead to the pressed place', () => {
    const event = new MouseEvent('click', { clientX: GUTTER + 150, detail: 1, bubbles: true });
    clips()[1].dispatchEvent(event);
    expect(opened.session.selected()?.clip.id).toBe('c2');
    expect(opened.player.time()).toBeCloseTo(15);
  });

  it('goes to the start of a clip chosen with the keyboard', () => {
    clips()[2].click();
    expect(opened.player.time()).toBe(20);
  });

  it('trims with the pointer in one undo step, showing the edge', () => {
    point(handle('out'), 'pointerdown', 128);
    point(handle('out'), 'pointermove', 108);
    point(handle('out'), 'pointermove', 88);
    expect(opened.session.project().clips[0].out).toBeCloseTo(6);
    expect(opened.player.moment).toEqual({ clipId: 'c1', sourceTime: 6 });
    expect(handle('out').textContent).toContain('0:06.0');
    expect(el.querySelectorAll('li')[1].style.left).toBe('60px');
    point(handle('out'), 'lostpointercapture', 88);
    expect(opened.player.moment).toBeNull();
    opened.session.undo();
    expect(opened.session.project().clips[0].out).toBe(10);
    expect(opened.session.canUndo()).toBe(false);
  });

  it('keeps the dragged start under the pointer', () => {
    point(handle('in'), 'pointerdown', 20);
    point(handle('in'), 'pointermove', 50);
    expect(opened.session.project().clips[0].in).toBeCloseTo(3);
    expect(el.querySelector<HTMLElement>('.strip')!.style.transform).toBe('translateX(30px)');
    point(handle('in'), 'lostpointercapture', 50);
    expect(el.querySelector<HTMLElement>('.strip')!.style.transform).toBe('');
  });

  it('puts the edge back when the drag is cancelled', () => {
    opened.session.trimClip('c2', { out: 5 });
    opened.session.undo();
    point(handle('out'), 'pointerdown', 128);
    point(handle('out'), 'pointermove', 88);
    opened.session.activeDrag()!.cancel();
    expect(opened.session.project().clips[0].out).toBe(10);
    expect(opened.session.canUndo()).toBe(false);
    expect(opened.session.activeDrag()).toBeNull();
    opened.session.redo();
    expect(opened.session.project().clips[0].out).toBe(10);
    expect(opened.session.project().clips[1].out).toBe(5);
    point(handle('out'), 'pointermove', 68);
    expect(opened.session.project().clips[0].out).toBe(10);
  });

  it('trims from the keyboard', () => {
    press(handle('out'), 'ArrowLeft');
    expect(opened.session.project().clips[0].out).toBeCloseTo(10 - 1 / 30);
    press(handle('out'), 'PageDown');
    expect(opened.session.project().clips[0].out).toBeCloseTo(9 - 1 / 30);
    press(handle('out'), 'Home');
    expect(opened.session.project().clips[0].out).toBeCloseTo(0.1);
    press(handle('out'), 'End');
    expect(handle('out').getAttribute('aria-valuetext')).toBe('0:10.00');
  });

  it('moves a clip with the mouse', () => {
    point(clips()[0], 'pointerdown', 60);
    point(clips()[0], 'pointermove', 62);
    expect(opened.session.activeDrag()).toBeNull();
    point(clips()[0], 'pointermove', GUTTER + 180);
    expect(el.querySelector<HTMLElement>('.drop-marker')!.style.left).toBe('200px');
    point(clips()[0], 'pointerup', GUTTER + 180);
    expect(ids()).toEqual(['c2', 'c1', 'c3']);
  });

  it('leaves the clip where it was when that drag is cancelled', () => {
    point(clips()[0], 'pointerdown', 60);
    point(clips()[0], 'pointermove', GUTTER + 280);
    opened.session.activeDrag()!.cancel();
    point(clips()[0], 'pointerup', GUTTER + 280);
    expect(ids()).toEqual(['c1', 'c2', 'c3']);
  });

  it('needs a long press on a touch screen, so that swipes scroll', () => {
    vi.useFakeTimers();
    point(clips()[0], 'pointerdown', 60, 'touch');
    point(clips()[0], 'pointermove', 160, 'touch');
    vi.advanceTimersByTime(1000);
    expect(opened.session.activeDrag()).toBeNull();

    point(clips()[0], 'pointerdown', 60, 'touch');
    vi.advanceTimersByTime(400);
    expect(opened.session.activeDrag()).not.toBeNull();
    point(clips()[0], 'pointermove', GUTTER + 280, 'touch');
    point(clips()[0], 'pointerup', GUTTER + 280, 'touch');
    expect(ids()).toEqual(['c2', 'c3', 'c1']);
  });

  it('moves the playhead from the ruler and from the keyboard', () => {
    const ruler = el.querySelector('app-ruler')!;
    point(ruler, 'pointerdown', GUTTER + 50);
    expect(opened.player.time()).toBeCloseTo(5);
    point(ruler, 'pointermove', GUTTER + 120);
    expect(opened.player.time()).toBeCloseTo(12);
    const playhead = el.querySelector('app-playhead')!;
    press(playhead, 'PageUp');
    expect(opened.player.time()).toBeCloseTo(13);
    expect(playhead.getAttribute('aria-valuetext')).toBe('0:13.0');
  });

  it('asks only for the thumbnails in view, and drops the request of those that leave', async () => {
    vi.useFakeTimers();
    for (let i = 0; i < 7; i++) click(el, 'Zoom in');
    render();
    vi.advanceTimersByTime(100);
    const { requests } = opened.thumbnails;
    const pictures = el.querySelectorAll('canvas').length;
    expect(pictures).toBeGreaterThan(0);
    expect(pictures).toBeLessThan(20);
    expect(requests.filter((r) => !r.options.signal.aborted)).toHaveLength(pictures);
    const first = requests.find((r) => !r.options.signal.aborted)!;
    opened.session.exporting.set(true);
    render();
    expect(first.options.signal.aborted).toBe(true);
  });

  it('asks for the pictures again after a retry', () => {
    vi.useFakeTimers();
    click(el, 'Zoom in');
    render();
    vi.advanceTimersByTime(100);
    const before = opened.thumbnails.requests.length;
    expect(before).toBeGreaterThan(0);
    opened.thumbnails.version.update((v) => v + 1);
    render();
    vi.advanceTimersByTime(100);
    expect(opened.thumbnails.requests.length).toBe(before * 2);
  });

  it('shows the nearest picture at once and asks for the first one of each clip first', () => {
    vi.useFakeTimers();
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
    opened.thumbnails.standIn = { width: 128, height: 72 } as ImageBitmap;
    click(el, 'Zoom in');
    render();
    expect(drawImage).toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    const wanted = opened.thumbnails.requests.filter((r) => !r.options.signal.aborted);
    const count = clips().filter((_, i) => el.querySelectorAll('li')[i].querySelector('canvas'));
    expect(wanted.filter((r) => r.options.rank === 0)).toHaveLength(count.length);
  });

  it('deselects when the place beside the clips is pressed', () => {
    el.querySelector<HTMLElement>('.track')!.click();
    expect(opened.session.selected()).toBeNull();
  });
});
