import {
  CUSTOM_ELEMENTS_SCHEMA,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  signal,
  viewChild,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { IDLE_CONTROLS_MS } from './controls-visibility';
import { StageCentre, StageInput } from './stage-input';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      #stage
      class="stage"
      (pointermove)="input.onPointer($event)"
      (pointerdown)="input.onPointer($event)"
      (pointerleave)="input.onLeave($event)"
    >
      <video></video>
      <div #layer (focusin)="input.onFocusIn($event)" (focusout)="input.onFocusOut()">
        @if (centre() === 'transport') {
          <app-transport><button class="play">Play</button></app-transport>
        }
        <div #foot>
          <button class="in-foot">Thumb</button><button class="loop-handle">Loop end</button>
        </div>
        @if (!fullscreen()) {
          <button class="part">Select part</button>
        }
        <button class="sound">Sound</button>
      </div>
      @if (centre() === 'countdown') {
        <div class="is-countdown">
          <button>Start now</button><button class="is-pause">Pause</button>
        </div>
      }
      @if (centre() === 'failed') {
        <div class="is-failed"><button>Try again</button></div>
      }
    </div>
  `,
  // A stand-in for the real buttons: only the name of the element counts here.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
class Host {
  readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  readonly layer = viewChild.required<ElementRef<HTMLElement>>('layer');
  readonly foot = viewChild.required<ElementRef<HTMLElement>>('foot');
  readonly held = signal(false);
  readonly playing = signal(true);
  readonly fullscreen = signal(false);
  readonly footStays = signal(false);
  readonly centre = signal<StageCentre>('transport');
  readonly input = new StageInput(
    {
      stage: () => this.stage().nativeElement,
      layer: () => this.layer().nativeElement,
      foot: () => this.foot().nativeElement,
    },
    {
      held: () => this.held(),
      playing: () => this.playing(),
      fullscreen: () => this.fullscreen(),
      footStays: () => this.footStays(),
      centre: () => this.centre(),
    },
  );
}

describe('StageInput', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let el: HTMLElement;
  const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
  const render = () => fixture.detectChanges();
  const hidden = () => host.input.controls.hidden();
  const later = (ms = IDLE_CONTROLS_MS) => {
    vi.advanceTimersByTime(ms);
    render();
  };
  /** jsdom has no PointerEvent; only the kind of pointer is read. */
  const pointer = (kind: string, type: string, target: Element) => {
    const event = new MouseEvent(type, { bubbles: type !== 'pointerleave', cancelable: true });
    Object.defineProperty(event, 'pointerType', { value: kind });
    target.dispatchEvent(event);
    render();
  };
  const key = (name: string, used = false, target: Element = document.body, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key: name, shiftKey });
    Object.defineProperty(event, 'target', { value: target });
    host.input.onKey();
    host.input.afterKey(event, used);
    render();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    render();
    el = fixture.nativeElement;
  });
  afterEach(() => vi.useRealTimers());

  describe('a pointer', () => {
    it('shows the controls with a mouse anywhere, and hides them when it leaves', () => {
      later();
      expect(hidden()).toBe(true);
      pointer('mouse', 'pointermove', get('video'));
      expect(hidden()).toBe(false);
      pointer('mouse', 'pointerleave', get('.stage'));
      expect(hidden()).toBe(true);
    });

    it('gives a finger on a control the full time again, and not one on the picture', () => {
      later(IDLE_CONTROLS_MS - 1);
      pointer('touch', 'pointerdown', get('.sound'));
      later(IDLE_CONTROLS_MS - 1);
      expect(hidden()).toBe(false);
      pointer('touch', 'pointerdown', get('video'));
      later(1);
      expect(hidden()).toBe(true);
    });

    it('takes a pen for a finger: over the picture it is no sign yet, so its tap shows them', () => {
      later();
      pointer('pen', 'pointermove', get('video'));
      expect(hidden()).toBe(true);
      host.input.tap();
      pointer('pen', 'pointerleave', get('.stage'));
      expect(hidden()).toBe(false);
    });

    it('shows and hides with a tap', () => {
      host.input.tap();
      expect(hidden()).toBe(true);
      host.input.tap();
      expect(hidden()).toBe(false);
    });
  });

  describe('a click', () => {
    /** What the player makes of a click that lands on this element. */
    const click = (target: Element) => {
      let by: string | null = 'nothing';
      const look = (event: Event) => (by = host.input.clickOnPicture(event as MouseEvent));
      get('.stage').addEventListener('click', look);
      target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      get('.stage').removeEventListener('click', look);
      return by;
    };

    it('is with what the last press was with', () => {
      pointer('touch', 'pointerdown', get('video'));
      expect(click(get('video'))).toBe('touch');
      pointer('mouse', 'pointermove', get('video'));
      expect(click(get('video'))).toBe('touch');
      pointer('mouse', 'pointerdown', get('video'));
      expect(click(get('video'))).toBe('mouse');
      pointer('pen', 'pointerdown', get('video'));
      expect(click(get('video'))).toBe('touch');
      // A device that the browser does not know.
      pointer('', 'pointerdown', get('video'));
      expect(click(get('video'))).toBe('mouse');
    });

    it('is on the picture without a press too, as from a screen reader', () => {
      expect(click(get('video'))).toBe('mouse');
    });

    it('is on the picture when the press was, though a control came under the pointer', () => {
      pointer('mouse', 'pointerdown', get('video'));
      expect(click(get('.stage'))).toBe('mouse');
    });

    it('is on the picture in the black round it', () => {
      pointer('touch', 'pointerdown', get('.stage'));
      expect(click(get('.stage'))).toBe('touch');
    });

    it('is nothing for a button that is pressed and left, or for the button itself', () => {
      pointer('mouse', 'pointerdown', get('.sound'));
      expect(click(get('.stage'))).toBeNull();
      expect(click(get('.sound'))).toBeNull();
      // Enter on a button, after an earlier click on the picture.
      pointer('mouse', 'pointerdown', get('video'));
      expect(click(get('.sound'))).toBeNull();
    });

    it('is nothing after a drag on the timeline that ends over the picture', () => {
      pointer('mouse', 'pointerdown', get('video'));
      host.input.onDragChange(true);
      host.input.onDragChange(false);
      expect(click(get('.stage'))).toBeNull();
    });
  });

  describe('something held on the timeline', () => {
    it('keeps the controls until it is let go, or another recording comes', () => {
      host.input.onDragChange(true);
      render();
      later(IDLE_CONTROLS_MS * 4);
      expect(hidden()).toBe(false);
      host.input.onDragChange(false);
      render();
      later();
      expect(hidden()).toBe(true);

      host.input.controls.wake();
      host.input.onDragChange(true);
      render();
      host.input.reset();
      render();
      later();
      expect(hidden()).toBe(true);
    });

    it('counts as a pointer: the focus it leaves is not one from the keyboard', () => {
      host.playing.set(false);
      key('Tab');
      host.input.onDragChange(true);
      get('.in-foot').focus();
      host.input.onDragChange(false);
      render();
      later();
      expect(hidden()).toBe(true);
      expect(document.activeElement).toBe(document.body);
    });
  });

  describe('a key', () => {
    it('shows them when the player used it, but not for a step of one frame', () => {
      later();
      key('ArrowRight', true);
      expect(hidden()).toBe(true);
      key('ArrowRight', true, document.body, true);
      expect(hidden()).toBe(false);
      later();
      key('m', true);
      expect(hidden()).toBe(false);
    });

    it('that steps one frame does not, though the timeline or full screen used it first', () => {
      later();
      host.fullscreen.set(true);
      render();
      for (const target of [get('.in-foot'), get('.loop-handle'), get('.sound')]) {
        for (const name of ['ArrowLeft', 'ArrowRight']) {
          key(name, false, target);
          expect(hidden(), `${name} on ${target.className}`).toBe(true);
        }
      }
      key('ArrowRight', false, get('.in-foot'), true);
      expect(hidden()).toBe(false);
    });

    it('that moves an edge of the part does not while the foot stays, however far', () => {
      const names = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
      host.footStays.set(true);
      render();
      later();
      for (const name of names) {
        for (const shift of [false, true]) key(name, false, get('.loop-handle'), shift);
        expect(hidden(), name).toBe(true);
      }
      // The position is not an edge: a second further there shows them.
      key('ArrowRight', true, get('.in-foot'), true);
      expect(hidden()).toBe(false);
      later();
      host.footStays.set(false);
      key('ArrowUp', false, get('.loop-handle'));
      expect(hidden()).toBe(false);
    });

    it('that only modifies another does not, on a control or in full screen', () => {
      later();
      host.fullscreen.set(true);
      render();
      for (const name of ['Shift', 'Control', 'Alt', 'Meta']) {
        key(name, false, get('.loop-handle'));
        expect(hidden(), name).toBe(true);
      }
    });

    it('that nothing used shows them on a control or in full screen, not on the page', () => {
      later();
      key('x');
      expect(hidden()).toBe(true);
      key('x', false, get('.sound'));
      expect(hidden()).toBe(false);
      later();
      host.fullscreen.set(true);
      render();
      key('x');
      expect(hidden()).toBe(false);
    });
  });

  describe('Space and Enter on a button', () => {
    const takes = (name: string, target: Element, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: name, cancelable: true, ...init });
      Object.defineProperty(event, 'target', { value: target });
      return host.input.takesFromHidden(event);
    };
    const letGo = (name: string) => {
      const event = new KeyboardEvent('keyup', { key: name, cancelable: true });
      host.input.onKeyUp(event);
      return event.defaultPrevented;
    };

    it('are for the button while it is there to be seen', () => {
      expect(takes(' ', get('.sound'))).toBe(false);
      expect(takes('Enter', get('.sound'))).toBe(false);
      expect(letGo(' ')).toBe(false);
      // Held until the controls hide: still the press of that button.
      later();
      expect(takes('Enter', get('.sound'), { repeat: true })).toBe(false);
    });

    it('are taken from it while it is hidden, until the key is let go', () => {
      later();
      expect(takes(' ', get('.sound'))).toBe(true);
      host.input.controls.wake();
      expect(takes(' ', get('.sound'), { repeat: true })).toBe(true);
      expect(letGo('Enter')).toBe(false);
      expect(letGo(' ')).toBe(true);
      expect(letGo(' ')).toBe(false);
      expect(takes(' ', get('.sound'))).toBe(false);
    });

    it('are for the button again after a press that never ended, as when the window lost it', () => {
      later();
      expect(takes(' ', get('.sound'))).toBe(true);
      host.input.controls.wake();
      expect(takes(' ', get('.sound'))).toBe(false);
      expect(letGo(' ')).toBe(false);
    });

    it('are not taken with a modifier, on the page, or in a foot that stays', () => {
      later();
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
        expect(takes('Enter', get('.sound'), { [modifier]: true }), modifier).toBe(false);
      }
      expect(takes('x', get('.sound'))).toBe(false);
      expect(takes(' ', document.body)).toBe(false);
      expect(takes(' ', get('.in-foot'))).toBe(true);
      host.footStays.set(true);
      expect(takes(' ', get('.in-foot'))).toBe(false);
    });
  });

  describe('the focus', () => {
    it('from the keyboard brings them back, and holds them while the video stands', () => {
      later();
      key('Tab');
      get('.sound').focus();
      render();
      expect(hidden()).toBe(false);
      later();
      expect(hidden()).toBe(true);
      expect(document.activeElement).toBe(get('.sound'));
      host.playing.set(false);
      key('m', true);
      later(IDLE_CONTROLS_MS * 4);
      expect(hidden()).toBe(false);
      get('.sound').blur();
      render();
      later();
      expect(hidden()).toBe(true);
    });

    it('does not bring hidden ones back when the video stops, wherever it is', () => {
      for (const target of ['.sound', '.in-foot']) {
        host.playing.set(true);
        key('Tab');
        get(target).focus();
        later();
        host.playing.set(false);
        render();
        expect(hidden(), target).toBe(true);
        expect(document.activeElement).toBe(get(target));
      }
    });

    it('on the timeline holds them while the video stands, until the foot stays without them', () => {
      host.playing.set(false);
      get('.in-foot').focus();
      render();
      later(IDLE_CONTROLS_MS * 4);
      expect(hidden()).toBe(false);
      host.footStays.set(true);
      render();
      later();
      expect(hidden()).toBe(true);
    });

    it('in a foot that stays does not hold the rest: it is seen without it', () => {
      host.playing.set(false);
      host.footStays.set(true);
      get('.loop-handle').focus();
      render();
      later();
      expect(hidden()).toBe(true);
      expect(document.activeElement).toBe(get('.loop-handle'));
      get('.sound').focus();
      render();
      later(IDLE_CONTROLS_MS * 4);
      expect(hidden()).toBe(false);
    });

    it('left by a click goes with them, but not from a foot that stays', () => {
      pointer('mouse', 'pointerdown', get('.sound'));
      get('.sound').focus();
      later();
      expect(document.activeElement).toBe(document.body);

      host.footStays.set(true);
      pointer('mouse', 'pointerdown', get('.in-foot'));
      get('.in-foot').focus();
      later();
      expect(hidden()).toBe(true);
      expect(document.activeElement).toBe(get('.in-foot'));
    });

    it('in a field elsewhere on the page stays there when they hide', () => {
      const comment = document.body.appendChild(document.createElement('textarea'));
      pointer('mouse', 'pointerdown', get('.sound'));
      comment.focus();
      later();
      expect(hidden()).toBe(true);
      expect(document.activeElement).toBe(comment);
      comment.remove();
    });

    it('holds nothing any more when the button that had it is gone', () => {
      host.playing.set(false);
      get('.part').focus();
      render();
      later(IDLE_CONTROLS_MS * 4);
      expect(hidden()).toBe(false);
      host.fullscreen.set(true);
      render();
      later();
      expect(hidden()).toBe(true);
    });

    it('that the player moves itself does not bring them back', () => {
      get('.play').focus();
      later();
      host.centre.set('countdown');
      render();
      host.centre.set('transport');
      render();
      expect(document.activeElement).toBe(get('.play'));
      expect(hidden()).toBe(true);
    });

    it('goes from Play to Try again when the recording fails, and back to Play', () => {
      get('.play').focus();
      host.centre.set('failed');
      render();
      expect(document.activeElement).toBe(get('.is-failed button'));
      host.centre.set('transport');
      render();
      expect(document.activeElement).toBe(get('.play'));

      get('.sound').focus();
      host.centre.set('failed');
      render();
      expect(document.activeElement).toBe(get('.sound'));
    });

    it('goes from Play to the countdown and back, for the keyboard only', () => {
      get('.play').focus();
      host.centre.set('countdown');
      render();
      expect(document.activeElement).toBe(get('.is-pause'));
      host.centre.set('transport');
      render();
      expect(document.activeElement).toBe(get('.play'));

      pointer('mouse', 'pointerdown', get('.play'));
      host.centre.set('countdown');
      render();
      expect(document.activeElement).toBe(document.body);
    });
  });
});
