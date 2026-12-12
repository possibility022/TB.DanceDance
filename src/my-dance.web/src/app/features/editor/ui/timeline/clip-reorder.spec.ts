import { Injector, signal } from '@angular/core';

import { EditorSession } from '../editor-session';
import { ClipReorder } from './clip-reorder';
import { TimelineView } from './timeline-view';

describe('ClipReorder', () => {
  const entries = signal(
    ['a', 'b', 'c'].map((id, index) => ({
      clip: { id },
      index,
      start: index * 10,
      end: index * 10 + 10,
    })),
  );
  let moves: [string, number][];
  let session: { activeDrag: ReturnType<typeof signal<unknown>> };
  let element: { setPointerCapture: ReturnType<typeof vi.fn> };
  let reorder: ClipReorder;

  beforeEach(() => {
    moves = [];
    session = { activeDrag: signal<unknown>(null) };
    const fakeSession = {
      ...session,
      entries,
      select: () => undefined,
      moveTo: (id: string, index: number) => moves.push([id, index]),
    };
    const view = {
      scrollLeft: signal(0),
      viewportWidth: signal(1000),
      timeAt: (x: number) => x / 10,
      positionInView: (x: number) => x,
      scrollBy: () => undefined,
    };
    const injector = Injector.create({
      providers: [
        { provide: EditorSession, useValue: fakeSession },
        { provide: TimelineView, useValue: view },
        ClipReorder,
      ],
    });
    reorder = injector.get(ClipReorder);
    element = { setPointerCapture: vi.fn() };
  });

  afterEach(() => reorder.stop());

  const pointer = (x: number, more: Partial<PointerEvent> = {}) =>
    ({
      button: 0,
      buttons: 1,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: x,
      clientY: 10,
      currentTarget: element,
      ...more,
    }) as unknown as PointerEvent;

  it('moves a clip that is dragged with the mouse', () => {
    reorder.onPointerDown(pointer(50), 'a');
    expect(element.setPointerCapture).toHaveBeenCalledWith(1);
    reorder.onPointerMove(pointer(250));
    expect(reorder.clipId()).toBe('a');
    expect(session.activeDrag()).not.toBeNull();
    reorder.onPointerUp();
    expect(moves).toEqual([['a', 1]]);
    expect(reorder.takeClick()).toBe(false);
  });

  // A release outside the clip buttons used to leave the press behind.
  it('does not lift a clip when the mouse only hovers after a lost release', () => {
    reorder.onPointerDown(pointer(50), 'a');
    reorder.onPointerMove(pointer(250, { buttons: 0 }));
    expect(session.activeDrag()).toBeNull();
    expect(reorder.clipId()).toBeNull();

    reorder.onPointerDown(pointer(150), 'b');
    reorder.onPointerUp();
    expect(moves).toEqual([]);
    expect(reorder.takeClick()).toBe(true);
  });

  it('starts afresh on the next press', () => {
    reorder.onPointerDown(pointer(50), 'a');
    reorder.onPointerMove(pointer(250));
    expect(reorder.isDragging()).toBe(true);
    // The release went missing; the next press is a plain click on another clip.
    reorder.onPointerDown(pointer(150), 'b');
    expect(reorder.isDragging()).toBe(false);
    expect(session.activeDrag()).toBeNull();
    reorder.onPointerUp();
    expect(moves).toEqual([]);
    expect(reorder.takeClick()).toBe(true);
  });
});
