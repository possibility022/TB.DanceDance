import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LoopStore, SavedSettings } from '../../../shared/playback/loop-store';
import { SHORTCUT_LIST } from './player-shortcuts';
import { PracticePlayer } from './practice-player';
import { ConfirmHost } from '../../../shared/ui/confirm/confirm-host';
import { ConfirmService } from '../../../shared/ui/confirm/confirm.service';

const STORAGE_KEY = 'practicePlayer.settings.v1';
const SRC = 'https://api.example/api/videos/stream/blob1?token=abc';

/** jsdom does not play video: the parts the player reads and calls are faked here. */
function fakeMedia(video: HTMLVideoElement, duration = 20) {
  let paused = true;
  Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
  Object.defineProperty(video, 'duration', { get: () => duration, configurable: true });
  const play = vi.fn(async () => {
    if (!paused) return;
    paused = false;
    video.dispatchEvent(new Event('play'));
  });
  const pause = vi.fn(() => {
    if (paused) return;
    paused = true;
    video.dispatchEvent(new Event('pause'));
  });
  video.play = play;
  video.pause = pause;
  const load = vi.fn();
  video.load = load;
  return { play, pause, load };
}

describe('PracticePlayer', () => {
  let fixture: ComponentFixture<PracticePlayer>;
  let el: HTMLElement;
  let video: HTMLVideoElement;
  let media: ReturnType<typeof fakeMedia>;

  const button = (name: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
    )!;
  const render = () => fixture.detectChanges();
  const click = (name: string) => {
    button(name).click();
    render();
  };
  const press = (
    key: string,
    options: KeyboardEventInit = {},
    target: EventTarget = document.body,
  ) => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    target.dispatchEvent(event);
    render();
    return event;
  };
  /** The panel nudges by a tenth; a second is what the player can do, for the keys. */
  const nudgeBy = (part: 'start' | 'end', seconds: number) => {
    fixture.componentInstance.nudgeLoop(part, seconds);
    render();
  };
  const timeUpdate = (time: number) => {
    video.currentTime = time;
    video.dispatchEvent(new Event('timeupdate'));
    render();
  };

  /** jsdom has no PointerEvent: a mouse event with the id of the pointer does for the player. */
  const pointer = (
    target: Element,
    type: string,
    clientX: number,
    init: { pointerId?: number; button?: number } = {},
  ) => {
    const event = new MouseEvent(type, {
      clientX,
      button: init.button ?? 0,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    target.dispatchEvent(event);
    render();
    return event;
  };
  /** 200 px for the 20 s: 10 px a second. */
  const mockTrack = () => {
    el.querySelector<HTMLElement>('.track')!.getBoundingClientRect = () =>
      ({ left: 0, right: 200, top: 0, bottom: 44, width: 200, height: 44, x: 0, y: 0 }) as DOMRect;
  };
  const pauseText = () => el.querySelector('output.pause-value')!.textContent!.trim();
  /** The pause is a stepper: press it until it shows the seconds. */
  const setPause = (seconds: number) => {
    for (let i = 0; i < 12 && pauseText() !== `${seconds} s`; i++) {
      click(parseInt(pauseText(), 10) < seconds ? '+1 s pause' : '−1 s pause');
    }
  };
  /** The preset that is pressed; empty for a speed between the presets. */
  const speedText = () =>
    el.querySelector('app-speed-control [aria-pressed="true"]')?.textContent?.trim() ?? '';
  const thumb = () => el.querySelector<HTMLElement>('[role="slider"][aria-label="Position"]')!;
  /** jsdom cannot capture a pointer either. */
  let capture: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    capture = vi.fn();
    (Element.prototype as unknown as { setPointerCapture: unknown }).setPointerCapture = capture;
    localStorage.clear();
    fixture = TestBed.createComponent(PracticePlayer);
    fixture.componentRef.setInput('src', SRC);
    fixture.componentRef.setInput('poster', 'https://thumbs.example/abc.jpg');
    fixture.componentRef.setInput('label', 'Recording: Waltz');
    render();
    el = fixture.nativeElement;
    video = el.querySelector('video')!;
    media = fakeMedia(video);
    video.dispatchEvent(new Event('loadedmetadata'));
    render();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (Element.prototype as unknown as { setPointerCapture?: unknown }).setPointerCapture;
  });

  describe('the video', () => {
    it('keeps the stream URL with its token, the poster and the name', () => {
      expect(video.getAttribute('src')).toBe(SRC);
      expect(video.getAttribute('poster')).toBe('https://thumbs.example/abc.jpg');
      expect(video.getAttribute('aria-label')).toBe('Recording: Waltz');
      expect(video.getAttribute('controlsList')).toBe('nodownload');
      expect(video.hasAttribute('controls')).toBe(false);
    });

    it('plays and pauses from the button, with a name that says what it does', () => {
      click('Play');
      expect(media.play).toHaveBeenCalled();
      expect(button('Pause')).toBeTruthy();
      click('Pause');
      expect(media.pause).toHaveBeenCalled();
      expect(button('Play')).toBeTruthy();
    });

    it('offers Play again at the end of the recording', () => {
      click('Play');
      Object.defineProperty(video, 'ended', { get: () => true, configurable: true });
      video.pause();
      video.dispatchEvent(new Event('ended'));
      render();
      expect(button('Pause')).toBeUndefined();
      click('Play');
      expect(media.play).toHaveBeenCalledTimes(2);
    });

    it('plays and pauses when the picture is clicked', () => {
      video.click();
      expect(media.play).toHaveBeenCalled();
    });

    it('shows the position and the length', () => {
      timeUpdate(12.3);
      expect(el.querySelector('.clock')?.textContent).toContain('0:12.3');
      expect(el.querySelector('.clock')?.textContent).toContain('/ 0:20.0');
      expect(thumb().getAttribute('aria-valuetext')).toBe('0:12.3 of 0:20.0');
      expect(thumb().getAttribute('aria-valuenow')).toBe('12.30');
    });

    it('seeks with a tap on the timeline', () => {
      mockTrack();
      const track = el.querySelector<HTMLElement>('.track')!;
      pointer(track, 'pointerdown', 75);
      pointer(track, 'pointerup', 75);
      expect(video.currentTime).toBe(7.5);
    });

    it('draws no band when no part is chosen, so taps reach the track', () => {
      expect(fixture.componentInstance.loopEnabled()).toBe(false);
      expect(el.querySelector('.loop-part')).toBeNull();
      mockTrack();
      const track = el.querySelector<HTMLElement>('.track')!;
      pointer(track, 'pointerdown', 150);
      pointer(track, 'pointerup', 150);
      expect(video.currentTime).toBe(15);
    });

    it('chooses a part by dragging on the empty track, with the options open, and clears it', () => {
      click('Select part');
      mockTrack();
      const track = el.querySelector<HTMLElement>('.track')!;
      pointer(track, 'pointerdown', 120);
      pointer(track, 'pointermove', 40);
      pointer(track, 'pointerup', 40);
      expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 12 });
      expect(fixture.componentInstance.loopEnabled()).toBe(true);
      expect(video.currentTime).toBe(4);
      click('Clear loop');
      expect(fixture.componentInstance.loopEnabled()).toBe(false);
      expect(fixture.componentInstance.rangeChosen()).toBe(false);
      expect(fixture.componentInstance.loopRange()).toEqual({ start: 0, end: 20 });
      expect(el.querySelector('.loop-part')).toBeNull();
    });

    it('moves the position, and chooses no part, by dragging on the empty track with the options closed', () => {
      mockTrack();
      const track = el.querySelector<HTMLElement>('.track')!;
      pointer(track, 'pointerdown', 120);
      pointer(track, 'pointermove', 40);
      pointer(track, 'pointerup', 40);
      expect(fixture.componentInstance.rangeChosen()).toBe(false);
      expect(fixture.componentInstance.loopEnabled()).toBe(false);
      expect(video.currentTime).toBe(4);
    });

    it('seeks with the thumb', () => {
      mockTrack();
      pointer(thumb(), 'pointerdown', 20);
      pointer(thumb(), 'pointermove', 150);
      pointer(thumb(), 'pointerup', 150);
      expect(video.currentTime).toBe(15);
    });

    it('asks to try again when the recording cannot be played', () => {
      video.dispatchEvent(new Event('error'));
      render();
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('couldn’t play');
      click('Try again');
      expect(media.load).toHaveBeenCalled();
      expect(el.querySelector('[role="alert"]')).toBeNull();
    });
  });

  describe('steps', () => {
    it('pauses and goes one frame forward and back with the arrows', () => {
      void video.play();
      press('ArrowRight');
      expect(media.pause).toHaveBeenCalled();
      expect(video.currentTime).toBeCloseTo(1.5 / 30);
      press('ArrowLeft');
      expect(video.currentTime).toBeCloseTo(0.5 / 30);
    });

    it('steps frames with the arrows and seconds with Shift', () => {
      timeUpdate(5);
      press('ArrowRight', { shiftKey: true });
      expect(video.currentTime).toBe(6);
      press('ArrowLeft');
      expect(video.currentTime).toBeCloseTo(179.5 / 30);
    });

    it('goes five seconds back and forward from the bar', () => {
      timeUpdate(10);
      click('Back 5 seconds');
      expect(video.currentTime).toBe(5);
      click('Forward 5 seconds');
      click('Forward 5 seconds');
      expect(video.currentTime).toBe(15);
    });

    it('goes back to the start of the loop, or of the recording without one', () => {
      timeUpdate(10);
      click('Back to start');
      expect(video.currentTime).toBe(0);
      timeUpdate(4);
      press('[');
      timeUpdate(9);
      press(']');
      click('Back to start of loop');
      expect(video.currentTime).toBe(4);
    });

    it('goes to the start and the end', () => {
      timeUpdate(5);
      press('End');
      expect(video.currentTime).toBe(20);
      press('Home');
      expect(video.currentTime).toBe(0);
    });

    it('moves ten seconds with Page Up and Page Down on the slider', () => {
      timeUpdate(5);
      press('PageUp', {}, thumb());
      expect(video.currentTime).toBe(15);
      press('PageDown', {}, thumb());
      expect(video.currentTime).toBe(5);
    });

    it('plays with Space, but leaves Space to a focused button', () => {
      press(' ');
      expect(media.play).toHaveBeenCalledTimes(1);
      const event = press(' ', {}, button('Pause'));
      expect(event.defaultPrevented).toBe(false);
      expect(media.pause).not.toHaveBeenCalled();
    });
  });

  describe('speed', () => {
    beforeEach(() => click('Select part'));

    it('starts at normal speed and keeps the pitch', () => {
      expect(speedText()).toBe('1x');
      expect(video.playbackRate).toBe(1);
      expect(video.preservesPitch).toBe(true);
    });

    it('takes one of the common speeds', () => {
      click('Speed 0.5x');
      expect(video.playbackRate).toBe(0.5);
      expect(video.defaultPlaybackRate).toBe(0.5);
    });

    it('goes slower and faster with the keys, to the limits', () => {
      for (let i = 0; i < 40; i++) press('+');
      expect(video.playbackRate).toBe(2);
      for (let i = 0; i < 60; i++) press('-');
      expect(video.playbackRate).toBe(0.25);
    });

    it('changes with the keys and says so', () => {
      press('-');
      press('-');
      expect(video.playbackRate).toBe(0.9);
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Speed 0.9x');
      press('r');
      expect(video.playbackRate).toBe(1);
    });

    it('is normal again when the next recording opens', () => {
      click('Speed 0.5x');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(video.playbackRate).toBe(1);
    });

    it('follows a change made outside the player', () => {
      video.playbackRate = 1.5;
      video.dispatchEvent(new Event('ratechange'));
      render();
      expect(speedText()).toBe('1.5x');
    });
  });

  describe('loop', () => {
    const play = () => {
      void video.play();
      render();
    };
    const readouts = () => [
      el.querySelector('output[id$="-start"]')!.textContent,
      el.querySelector('output[id$="-end"]')!.textContent,
    ];

    it('has no part at first', () => {
      expect(el.querySelector('.loop-part')).toBeNull();
      expect(el.querySelector('input[role="switch"]')).toBeNull();
    });

    it('takes a part when the options open: 5 s before the position to 10 s after it', () => {
      timeUpdate(8);
      click('Select part');
      expect(readouts()).toEqual(['0:03.00', '0:18.00']);
      const part = el.querySelector<HTMLElement>('.loop-part')!;
      expect(part.style.left).toBe('15%');
      expect(part.style.width).toBe('75%');
    });

    it('keeps the length of that part at the start and at the end of the recording', () => {
      click('Select part');
      expect(readouts()).toEqual(['0:00.00', '0:15.00']);
      click('Select part');
      press('l');
      timeUpdate(19);
      click('Select part');
      expect(readouts()).toEqual(['0:05.00', '0:20.00']);
    });

    it('goes back to the start of the part at its end', () => {
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      play();
      timeUpdate(6);
      expect(video.currentTime).toBe(6);
      timeUpdate(7.99);
      expect(video.currentTime).toBe(4);
      expect(media.pause).not.toHaveBeenCalled();
    });

    it('shows the part on the position slider', () => {
      timeUpdate(5);
      press('[');
      timeUpdate(10);
      press(']');
      const part = el.querySelector<HTMLElement>('.loop-part')!;
      expect(part.style.left).toBe('25%');
      expect(part.style.width).toBe('25%');
    });

    it('starts again when a part at the end of the recording ends', () => {
      timeUpdate(15);
      press('[');
      play();
      video.dispatchEvent(new Event('pause'));
      video.dispatchEvent(new Event('ended'));
      render();
      expect(video.currentTime).toBe(15);
    });

    it('is let go of with L: playback is left alone and the part is gone', () => {
      timeUpdate(4);
      press('[');
      expect(el.querySelector('.loop-part')).not.toBeNull();
      press('l');
      expect(el.querySelector('.loop-part')).toBeNull();
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Loop cleared');
      play();
      timeUpdate(19.99);
      expect(video.currentTime).toBe(19.99);
    });

    it('is taken with L from the position, and let go of with L again', () => {
      timeUpdate(8);
      press('l');
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Loop on');
      const part = el.querySelector<HTMLElement>('.loop-part')!;
      expect([part.style.left, part.style.width]).toEqual(['15%', '75%']);
      press('l');
      expect(el.querySelector('.loop-part')).toBeNull();
    });

    it('is gone again for the next recording', () => {
      press('l');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      expect(el.querySelector('.loop-part')).toBeNull();
    });

    describe('with a pause between repeats', () => {
      const countdown = () => el.querySelector('.is-countdown');

      beforeEach(() => {
        vi.useFakeTimers();
        setPause(3);
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        play();
        timeUpdate(8);
      });

      it('goes from no pause up to ten seconds', () => {
        setPause(0);
        expect(pauseText()).toBe('0 s');
        click('−1 s pause');
        expect(pauseText()).toBe('0 s');
        setPause(10);
        click('+1 s pause');
        expect(pauseText()).toBe('10 s');
      });

      it('stands at the start of the part, counts down, then plays', () => {
        expect(media.pause).toHaveBeenCalled();
        expect(video.currentTime).toBe(4);
        expect(countdown()?.textContent).toContain('Next repeat in 3 s');
        expect(button('Pause')).toBeTruthy();
        expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain(
          'Next repeat in 3 seconds',
        );
        media.play.mockClear();
        vi.advanceTimersByTime(1000);
        render();
        expect(countdown()?.textContent).toContain('Next repeat in 2 s');
        vi.advanceTimersByTime(2000);
        render();
        expect(countdown()).toBeNull();
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('plays at once with Start now', () => {
        media.play.mockClear();
        click('Start now');
        expect(media.play).toHaveBeenCalledTimes(1);
        expect(countdown()).toBeNull();
      });

      it('takes the place of the buttons in the middle, and gives it back', () => {
        expect(el.querySelector('app-transport')).toBeNull();
        click('Start now');
        expect(el.querySelector('app-transport')).not.toBeNull();
      });

      it('stays readable with the controls hidden: its shade and its buttons do not go with them', () => {
        const leave = new MouseEvent('pointerleave');
        Object.defineProperty(leave, 'pointerType', { value: 'mouse' });
        el.querySelector('.stage')!.dispatchEvent(leave);
        render();
        expect(el.classList.contains('is-idle')).toBe(true);
        expect(el.querySelector('.shade')!.classList.contains('is-strong')).toBe(true);
        expect(countdown()!.closest('.controls')).toBeNull();
        click('Start now');
        expect(el.querySelector('.shade')!.classList.contains('is-strong')).toBe(false);
      });

      it('has no spinner over its number; the repeat after it has one again', () => {
        const spinner = () => el.querySelector('.is-waiting .spinner');
        video.dispatchEvent(new Event('waiting'));
        vi.advanceTimersByTime(500);
        render();
        expect(countdown()).not.toBeNull();
        expect(spinner()).toBeNull();
        click('Start now');
        expect(countdown()).toBeNull();
        expect(spinner()).not.toBeNull();
      });

      it('stops the loop with its own Pause button', () => {
        click('Pause');
        expect(countdown()).toBeNull();
        expect(button('Play')).toBeTruthy();
        media.play.mockClear();
        vi.advanceTimersByTime(5000);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('stops the loop with Space', () => {
        press(' ');
        expect(countdown()).toBeNull();
        expect(button('Play')).toBeTruthy();
        media.play.mockClear();
        vi.advanceTimersByTime(5000);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('stops waiting when the person moves the position', () => {
        mockTrack();
        const track = el.querySelector<HTMLElement>('.track')!;
        pointer(track, 'pointerdown', 100);
        pointer(track, 'pointerup', 100);
        expect(countdown()).toBeNull();
      });

      it('stops waiting when the video is played from elsewhere', () => {
        video.dispatchEvent(new Event('play'));
        render();
        expect(countdown()).toBeNull();
      });
    });
  });

  describe('loading', () => {
    it('says Loading until the length is known, then stops', () => {
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob9'));
      render();
      expect(el.querySelector('.overlay.is-loading .spinner')).not.toBeNull();
      expect(el.querySelector('.loading-status')?.textContent).toBe('Loading');
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(el.querySelector('.is-loading')).toBeNull();
    });
  });

  describe('scrubbing with the thumb', () => {
    beforeEach(() => {
      mockTrack();
      void video.play();
      render();
    });

    it('stops playback while it is held, and goes on when it is let go', () => {
      pointer(thumb(), 'pointerdown', 20);
      expect(media.pause).toHaveBeenCalled();
      pointer(thumb(), 'pointermove', 150);
      expect(video.currentTime).toBe(15);
      media.play.mockClear();
      pointer(thumb(), 'pointerup', 150);
      expect(media.play).toHaveBeenCalledTimes(1);
    });

    it('stays paused when it was paused', () => {
      video.pause();
      render();
      media.play.mockClear();
      pointer(thumb(), 'pointerdown', 20);
      pointer(thumb(), 'pointerup', 20);
      expect(media.play).not.toHaveBeenCalled();
    });

    it('leaves the clock to the thumb while it is held', () => {
      pointer(thumb(), 'pointerdown', 20);
      pointer(thumb(), 'pointermove', 150);
      timeUpdate(3);
      expect(fixture.componentInstance.time()).toBe(15);
      pointer(thumb(), 'pointerup', 150);
    });

    it('does not restart the loop for a scrub past its end, until it is let go', () => {
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      video.currentTime = 12;
      void video.play();
      pointer(thumb(), 'pointerdown', 100);
      pointer(thumb(), 'pointermove', 150);
      timeUpdate(15);
      expect(video.currentTime).toBe(15);
      pointer(thumb(), 'pointerup', 150);
      timeUpdate(15);
      expect(video.currentTime).toBe(4);
    });

    it('ends a loop wait', () => {
      vi.useFakeTimers();
      setPause(3);
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      timeUpdate(8);
      expect(el.querySelector('.is-countdown')).not.toBeNull();
      pointer(thumb(), 'pointerdown', 20);
      expect(el.querySelector('.is-countdown')).toBeNull();
      pointer(thumb(), 'pointerup', 20);
    });
  });

  describe('loading that does not finish', () => {
    beforeEach(() => {
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'slow'));
      render();
    });
    const overlay = () => el.querySelector('.overlay.is-loading');
    const status = () => el.querySelector('.loading-status')!.textContent;

    it('has a live region that is always there and says Loading, then nothing', () => {
      expect(status()).toBe('Loading');
      Object.defineProperty(video, 'duration', { get: () => 20, configurable: true });
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(status()).toBe('');
    });

    it('takes the overlay away when the browser has data but no length', () => {
      Object.defineProperty(video, 'duration', { get: () => NaN, configurable: true });
      Object.defineProperty(video, 'readyState', { get: () => 1, configurable: true });
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(overlay()).toBeNull();
      expect(status()).toBe('');
      expect(el.querySelector('.controls')!.classList.contains('is-loading')).toBe(true);
    });

    it('goes on when play is pressed, until something has arrived', () => {
      expect(overlay()).not.toBeNull();
      click('Play');
      expect(overlay()).not.toBeNull();
      expect(status()).toBe('Loading');
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(overlay()).toBeNull();
      expect(status()).toBe('');
    });

    it('does not turn on a browser that loads nothing before play, but once it is pressed', () => {
      video.dispatchEvent(new Event('suspend'));
      render();
      expect(overlay()).toBeNull();
      expect(status()).toBe('');
      click('Play');
      expect(media.play).toHaveBeenCalledTimes(1);
      expect(overlay()).not.toBeNull();
      // It can stop again on its way: that is no wait for a person any more.
      video.dispatchEvent(new Event('suspend'));
      render();
      expect(overlay()).not.toBeNull();
    });
  });

  describe('the loaded part of the timeline', () => {
    const buffer = (end: number) =>
      Object.defineProperty(video, 'buffered', {
        get: () => ({ length: 1, start: () => 0, end: () => end }),
        configurable: true,
      });
    const loaded = () => el.querySelector<HTMLElement>('.buffered')!.style.width;

    it('follows the loading, after a seek and while playing', () => {
      buffer(10);
      video.dispatchEvent(new Event('progress'));
      render();
      expect(loaded()).toBe('50%');
      buffer(14);
      video.dispatchEvent(new Event('seeked'));
      render();
      expect(loaded()).toBe('70%');
      buffer(16);
      timeUpdate(1);
      expect(loaded()).toBe('80%');
    });
  });

  describe('saying and forgetting', () => {
    const store = () => TestBed.inject(LoopStore);
    const live = () => el.querySelector('[aria-live="polite"]')?.textContent;

    it('says the part after a nudge and the pause after a step', () => {
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      nudgeBy('start', 1);
      expect(live()).toBe('Loop on. From 0:05.00 to 0:08.00');
      click('+1 s pause');
      expect(live()).toBe('Pause 1 s between repeats');
      click('−1 s pause');
      expect(live()).toBe('No pause between repeats');
    });

    it('keeps no record of a recording that is back to how a new one is', () => {
      fixture.componentRef.setInput('videoId', 'v9');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'v9'));
      render();
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      timeUpdate(4);
      press('[');
      expect(store().get('v9')).not.toBeNull();
      click('Clear loop');
      expect(store().get('v9')).toBeNull();
    });

    it('keeps the record when the pause or the speed is not the default', () => {
      fixture.componentRef.setInput('videoId', 'v8');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'v8'));
      render();
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      click('+1 s pause');
      timeUpdate(4);
      press('[');
      click('Clear loop');
      expect(store().get('v8')).toEqual(expect.objectContaining({ range: null, pauseSeconds: 1 }));
    });
  });

  describe('the focus and the options', () => {
    const panel = () => el.querySelector<HTMLElement>('section.options')!;

    it('moves into the panel when the options open', () => {
      click('Select part');
      expect(document.activeElement).toBe(panel());
    });

    it('goes back to the Options button when the options close with the focus inside', () => {
      click('Select part');
      el.querySelector<HTMLButtonElement>('button[aria-label="+1 s pause"]')!.focus();
      expect(panel().contains(document.activeElement)).toBe(true);
      click('Select part');
      expect(document.activeElement).toBe(button('Select part'));
    });

    it('leaves the focus alone when the options close with it elsewhere', () => {
      click('Select part');
      button('Play').focus();
      click('Select part');
      expect(document.activeElement).toBe(button('Play'));
    });
  });

  describe('accessibility', () => {
    it('names every control', () => {
      const controls = el.querySelectorAll<HTMLElement>('button, input, select');
      for (const control of controls) {
        const id = control.id;
        const name =
          control.getAttribute('aria-label') ||
          control.textContent?.trim() ||
          (id && el.querySelector(`label[for="${id}"]`)?.textContent?.trim());
        expect(name, control.outerHTML).toBeTruthy();
      }
    });

    it('puts Play first in the order of the Tab key, then the timeline, then the rest', () => {
      const names = [
        ...el.querySelectorAll<HTMLElement>('.controls button, .controls [role="slider"]'),
      ].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
      expect(names.slice(0, 5)).toEqual([
        'Back 5 seconds',
        'Play',
        'Forward 5 seconds',
        'Position',
        'Back to start',
      ]);
      expect(names[5]).toBe('Select part');
    });

    it('groups the controls under names', () => {
      const groups = [...el.querySelectorAll('[role="group"]')].map(
        (g) => g.getAttribute('aria-label') ?? g.getAttribute('aria-labelledby'),
      );
      expect(groups).toContain('Playback');
      expect(groups.length).toBeGreaterThanOrEqual(2);
    });

    it('keeps unavailable controls focusable until the recording has loaded', () => {
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob3'));
      render();
      const back = button('Back 5 seconds');
      expect(back.getAttribute('aria-disabled')).toBe('true');
      expect(back.disabled).toBe(false);
    });
  });

  describe('sound', () => {
    it('turns the sound off and on', () => {
      click('Sound off');
      expect(video.muted).toBe(true);
      press('m');
      expect(video.muted).toBe(false);
      expect(button('Sound off')).toBeTruthy();
    });
  });

  describe('remembered settings and the options', () => {
    const SAVED: SavedSettings = {
      range: { start: 4, end: 8 },
      enabled: true,
      pauseSeconds: 2,
      rate: 0.5,
      muted: true,
    };
    const store = () => TestBed.inject(LoopStore);
    const section = () => el.querySelector<HTMLElement>('section.options')!;
    const band = () => el.querySelector<HTMLElement>('.loop-part');
    const handle = (part: 'Loop start' | 'Loop end') =>
      el.querySelector<HTMLElement>(`[role="slider"][aria-label="${part}"]`)!;
    const live = () => el.querySelector('[aria-live="polite"]')?.textContent;
    const optionsOpen = () => button('Select part').getAttribute('aria-expanded') === 'true';

    /** A new player for a recording, as the page opens one. The one from the outer setup goes. */
    const openPlayer = (videoId: string | null, src = SRC) => {
      fixture.destroy();
      fixture = TestBed.createComponent(PracticePlayer);
      fixture.componentRef.setInput('src', src);
      fixture.componentRef.setInput('videoId', videoId);
      fixture.componentRef.setInput('label', 'Recording: Waltz');
      render();
      el = fixture.nativeElement;
      video = el.querySelector('video')!;
      media = fakeMedia(video);
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
    };
    const seed = (videoId: string, settings: SavedSettings = SAVED) =>
      store().save(videoId, settings);

    beforeEach(() => fixture.destroy());

    describe('opening a recording with settings saved', () => {
      beforeEach(() => {
        seed('v1');
        openPlayer('v1');
      });

      it('applies the part and the pause, but not speed or sound', () => {
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(fixture.componentInstance.loopPause()).toBe(2);
        expect(pauseText()).toBe('2 s');
        expect(fixture.componentInstance.rate()).toBe(1);
        expect(fixture.componentInstance.muted()).toBe(false);
        expect(video.playbackRate).toBe(1);
        expect(video.muted).toBe(false);
      });

      it('keeps the options closed and the sound button on "Sound off"', () => {
        expect(optionsOpen()).toBe(false);
        expect(section().hidden).toBe(true);
        expect(button('Sound off')).toBeTruthy();
      });

      it('repeats the part while the options are closed', () => {
        void video.play();
        timeUpdate(7.99);
        expect(video.currentTime).toBe(4);
      });

      it('repeats a part that was saved with the loop off: a chosen part always repeats', () => {
        seed('off', { ...SAVED, enabled: false });
        openPlayer('off');
        expect(band()).not.toBeNull();
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
      });

      it('fits a saved part to a shorter recording', () => {
        seed('long', { ...SAVED, range: { start: 4, end: 90 } });
        openPlayer('long');
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 20 });
      });

      it('covers the whole recording when a part was never chosen', () => {
        seed('none', { ...SAVED, range: null, enabled: false });
        openPlayer('none');
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 0, end: 20 });
      });
    });

    describe('opening the options', () => {
      beforeEach(() => {
        seed('v1');
        openPlayer('v1');
        click('Select part');
      });

      it('applies the saved speed and sound', () => {
        expect(fixture.componentInstance.rate()).toBe(0.5);
        expect(video.playbackRate).toBe(0.5);
        expect(video.defaultPlaybackRate).toBe(0.5);
        expect(speedText()).toBe('0.5x');
        expect(video.muted).toBe(true);
        expect(button('Sound on')).toBeTruthy();
      });

      it('keeps them when the options are closed again', () => {
        click('Select part');
        expect(video.playbackRate).toBe(0.5);
        expect(video.muted).toBe(true);
      });

      it('does not write to the store just by opening', () => {
        const save = vi.spyOn(store(), 'save');
        click('Select part');
        click('Select part');
        expect(save).not.toHaveBeenCalled();
      });

      it('applies the saved settings only the first time the options open', () => {
        click('Select part');
        click('Sound on');
        click('Select part');
        expect(video.muted).toBe(false);
        expect(fixture.componentInstance.rate()).toBe(0.5);
        store().forget('v1');
        click('Select part');
        click('Select part');
        expect(video.muted).toBe(false);
      });

      it('keeps a change made while the options were closed', () => {
        seed('v1', { ...SAVED, muted: false });
        openPlayer('v1');
        click('Sound off');
        click('Select part');
        expect(video.muted).toBe(true);
        expect(button('Sound on')).toBeTruthy();
      });

      it('applies them again for the next recording', () => {
        seed('v2');
        fixture.componentRef.setInput('videoId', 'v2');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        click('Select part');
        expect(fixture.componentInstance.rate()).toBe(0.5);
      });

      it('takes 5 s before the position to 10 s after it for a recording without settings', () => {
        openPlayer('fresh');
        timeUpdate(8);
        click('Select part');
        expect(video.playbackRate).toBe(1);
        expect(video.muted).toBe(false);
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 3, end: 18 });
        expect(store().get('fresh')?.range).toEqual({ start: 3, end: 18 });
      });

      it('takes the saved part, not a new one, for a recording with settings', () => {
        timeUpdate(8);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
      });

      it('applies the speed and sound once the recording has loaded, when it opened first', () => {
        seed('late');
        fixture.componentRef.setInput('videoId', 'late');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'late'));
        render();
        click('Select part');
        expect(fixture.componentInstance.rate()).toBe(0.5);
        expect(fixture.componentInstance.muted()).toBe(true);
        // The metadata comes after: the signals win over the new <video> defaults.
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        expect(video.playbackRate).toBe(0.5);
        expect(video.muted).toBe(true);
      });
    });

    describe('a duration that is lost and comes back', () => {
      it('keeps the loop when the duration is gone for a moment', () => {
        seed('v1');
        openPlayer('v1');
        Object.defineProperty(video, 'duration', { get: () => NaN, configurable: true });
        video.dispatchEvent(new Event('durationchange'));
        render();
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
        Object.defineProperty(video, 'duration', { get: () => 20, configurable: true });
        video.dispatchEvent(new Event('durationchange'));
        render();
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
      });
    });

    describe('saving', () => {
      it('writes again when another tab dropped what this one saved', () => {
        openPlayer('plain');
        click('Select part');
        press('-');
        expect(store().get('plain')?.rate).toBe(0.95);
        store().forget('plain');
        press('+');
        press('-');
        expect(store().get('plain')?.rate).toBe(0.95);
      });

      it('saves the part the options took, and keeps it when the pause or the speed changes', () => {
        openPlayer('plain');
        click('Select part');
        expect(store().get('plain')).toEqual(
          expect.objectContaining({ range: { start: 0, end: 15 }, enabled: true }),
        );
        press('-');
        click('+1 s pause');
        expect(store().get('plain')?.range).toEqual({ start: 0, end: 15 });
      });

      it('saves the range once a part is chosen, and keeps a remembered one', () => {
        openPlayer('plain');
        click('Select part');
        timeUpdate(5);
        press(']');
        expect(store().get('plain')?.range).toEqual({ start: 0, end: 5 });
        seed('kept', { ...SAVED, enabled: false });
        openPlayer('kept');
        click('Select part');
        press('-');
        expect(store().get('kept')?.range).toEqual({ start: 4, end: 8 });
      });

      it('does not save what changes while the options are closed', () => {
        seed('v1', { ...SAVED, muted: false });
        openPlayer('v1');
        press('m');
        expect(video.muted).toBe(true);
        expect(store().get('v1')?.muted).toBe(false);
      });

      it('does not save anything for a recording with no saved settings, closed', () => {
        openPlayer('v1');
        click('Sound off');
        expect(store().get('v1')).toBeNull();
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      });

      it('saves the sound, the speed and the loop of this recording while the options are open', () => {
        openPlayer('v1');
        click('Select part');
        click('Sound off');
        press('-');
        press('-');
        expect(store().get('v1')).toMatchObject({ muted: true, rate: 0.9 });
        timeUpdate(3);
        press('[');
        expect(store().get('v1')).toMatchObject({
          enabled: true,
          range: { start: 3, end: 15 },
        });
        press('l');
        expect(store().get('v1')?.enabled).toBe(false);
        expect(store().get('v1')?.range).toBeNull();
      });

      it('saves the pause from the panel', () => {
        openPlayer('v1');
        click('Select part');
        setPause(5);
        render();
        expect(store().get('v1')?.pauseSeconds).toBe(5);
      });

      it('saves a speed taken from the list', () => {
        openPlayer('v1');
        click('Select part');
        click('Speed 0.75x');
        render();
        expect(store().get('v1')?.rate).toBe(0.75);
      });

      it('saves nothing for another recording', () => {
        openPlayer('v1');
        click('Select part');
        click('Sound off');
        expect(store().get('v1')).not.toBeNull();
        expect(store().get('v2')).toBeNull();
      });

      it('saves nothing without a recording id', () => {
        openPlayer(null);
        click('Select part');
        click('Sound off');
        press('-');
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      });

      it('stops saving when the options are closed again', () => {
        openPlayer('v1');
        click('Select part');
        click('Sound off');
        click('Select part');
        click('Sound on');
        expect(video.muted).toBe(false);
        expect(store().get('v1')?.muted).toBe(true);
      });

      it('writes only real changes', () => {
        seed('v1');
        openPlayer('v1');
        click('Select part');
        const save = vi.spyOn(store(), 'save');
        press('r');
        press('r');
        click('Speed 0.5x');
        render();
        // Back to 1 once, then to 0.5 from the list: the second 'r' changed nothing.
        expect(save).toHaveBeenCalledTimes(2);
        expect(save.mock.calls[0][1].rate).toBe(1);
        expect(save.mock.calls[1][1].rate).toBe(0.5);
        press('-');
        press('-');
        expect(save).toHaveBeenCalledTimes(4);
      });

      it('brings a saved sound and speed back when the options open again', () => {
        openPlayer('v1');
        click('Select part');
        click('Sound off');
        press('-');
        // A new visit: closed, normal speed and sound; the options bring them back.
        openPlayer('v1');
        expect(video.muted).toBe(false);
        expect(video.playbackRate).toBe(1);
        click('Select part');
        expect(video.muted).toBe(true);
        expect(video.playbackRate).toBe(0.95);
      });
    });

    describe('another recording', () => {
      it('gets its own settings, and sound and speed back at normal', () => {
        seed('v1');
        seed('v2', {
          range: { start: 10, end: 12 },
          enabled: false,
          pauseSeconds: 0,
          rate: 1.5,
          muted: false,
        });
        openPlayer('v1');
        click('Select part');
        expect(video.playbackRate).toBe(0.5);

        fixture.componentRef.setInput('videoId', 'v2');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        expect(optionsOpen()).toBe(false);
        expect(video.playbackRate).toBe(1);
        expect(video.muted).toBe(false);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 10, end: 12 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(fixture.componentInstance.loopPause()).toBe(0);
        click('Select part');
        expect(video.playbackRate).toBe(1.5);
        expect(video.muted).toBe(false);
      });

      it('starts clean when the new recording has no settings', () => {
        seed('v1');
        openPlayer('v1');
        fixture.componentRef.setInput('videoId', 'v3');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob3'));
        render();
        expect(fixture.componentInstance.loopEnabled()).toBe(false);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 0, end: 0 });
        expect(fixture.componentInstance.loopPause()).toBe(0);
        click('Select part');
        expect(fixture.componentInstance.rate()).toBe(1);
      });

      it('does not write the old settings under the new id', () => {
        seed('v1');
        openPlayer('v1');
        click('Select part');
        fixture.componentRef.setInput('videoId', 'v2');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        expect(store().get('v2')).toBeNull();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        click('Select part');
        click('Sound off');
        expect(store().get('v2')).toMatchObject({
          muted: true,
          rate: 1,
          enabled: true,
          range: { start: 0, end: 15 },
        });
        expect(store().get('v1')).toEqual(SAVED);
      });
    });

    describe('nudging an edge from the options', () => {
      it('moves the edge, shows the frame and saves', () => {
        seed('v1');
        openPlayer('v1');
        click('Select part');
        nudgeBy('start', 1);
        expect(fixture.componentInstance.loopRange().start).toBe(5);
        expect(video.currentTime).toBe(5);
        expect(store().get('v1')?.range?.start).toBe(5);
        click('Loop end −0.1 s');
        expect(fixture.componentInstance.loopRange().end).toBeCloseTo(7.9);
      });
    });

    describe('storage that does not work', () => {
      it('plays on with damaged data', () => {
        localStorage.setItem(STORAGE_KEY, '{{{ not json');
        openPlayer('v1');
        click('Select part');
        click('Sound off');
        press('-');
        expect(video.muted).toBe(true);
        expect(video.playbackRate).toBe(0.95);
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
      });

      it('plays on when storage cannot be read or written', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new Error('denied');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new Error('full');
        });
        openPlayer('v1');
        expect(() => {
          click('Select part');
          click('Sound off');
          press('-');
          timeUpdate(5);
          press('[');
        }).not.toThrow();
        expect(video.muted).toBe(true);
        expect(video.playbackRate).toBe(0.95);
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        vi.restoreAllMocks();
      });

      it('ignores an entry that is not a loop', () => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ v1: { start: 'a' }, v2: 7 }));
        openPlayer('v1');
        click('Select part');
        expect(fixture.componentInstance.rate()).toBe(1);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 0, end: 15 });
      });
    });

    describe('the Options button and its panel', () => {
      beforeEach(() => openPlayer('v1'));

      it('says it opens the panel, and whether it is open', () => {
        const options = button('Select part');
        expect(options.getAttribute('aria-controls')).toBe(section().id);
        expect(section().id).toBeTruthy();
        expect(options.getAttribute('aria-expanded')).toBe('false');
        expect(options.hasAttribute('aria-pressed')).toBe(false);
        click('Select part');
        expect(button('Select part').getAttribute('aria-expanded')).toBe('true');
      });

      it('hides and shows the panel', () => {
        expect(section().hidden).toBe(true);
        click('Select part');
        expect(section().hidden).toBe(false);
        click('Select part');
        expect(section().hidden).toBe(true);
      });

      it('says so for screen readers', () => {
        click('Select part');
        expect(live()).toBe('Options open');
        click('Select part');
        expect(live()).toBe('Options closed');
      });

      it('gives the panel a name and keeps the panel id apart from other players', () => {
        expect(section().getAttribute('aria-label')).toBe('Practice options');
        const other = TestBed.createComponent(PracticePlayer);
        other.componentRef.setInput('src', SRC);
        other.detectChanges();
        expect(other.nativeElement.querySelector('section.options').id).not.toBe(section().id);
      });

      it('has no speed or loop controls over the picture, open or closed', () => {
        const main = () => el.querySelector<HTMLElement>('.controls')!;
        for (let round = 0; round < 2; round++) {
          expect(main().querySelector('select')).toBeNull();
          expect(main().querySelector('input')).toBeNull();
          expect(main().querySelector('app-speed-control, app-loop-panel')).toBeNull();
          const names = [...main().querySelectorAll('button')].map(
            (b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '',
          );
          expect(
            names.filter(
              (n) => n !== 'Back to start of loop' && /loop|slower|faster|speed|reset/i.test(n),
            ),
          ).toEqual([]);
          click('Select part');
        }
      });

      it('has them in the panel', () => {
        expect(section().querySelector('app-speed-control')).not.toBeNull();
        expect(section().querySelector('app-loop-panel')).not.toBeNull();
      });

      it('starts closed again for the next recording', () => {
        click('Select part');
        fixture.componentRef.setInput('videoId', 'v2');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        expect(optionsOpen()).toBe(false);
        expect(section().hidden).toBe(true);
      });
    });

    describe('the loop on the position strip', () => {
      beforeEach(() => {
        seed('v1');
        openPlayer('v1');
      });

      it('shows the part with its handles, with the options closed', () => {
        expect(band()).not.toBeNull();
        expect(band()!.style.left).toBe('20%');
        expect(band()!.style.width).toBe('20%');
        expect(el.querySelectorAll('[role="slider"][aria-label^="Loop"]')).toHaveLength(2);
      });

      it('shows two handles that are sliders', () => {
        const start = handle('Loop start');
        const end = handle('Loop end');
        expect(start.getAttribute('role')).toBe('slider');
        expect(start.tabIndex).toBe(0);
        expect(start.getAttribute('aria-valuemin')).toBe('0.00');
        expect(start.getAttribute('aria-valuemax')).toBe('7.90');
        expect(end.getAttribute('aria-valuemin')).toBe('4.10');
        expect(end.getAttribute('aria-valuemax')).toBe('20.00');
        expect(start.getAttribute('aria-valuenow')).toBe('4.00');
        expect(start.getAttribute('aria-valuetext')).toBe('Loop start 0:04.00');
        expect(end.getAttribute('aria-valuenow')).toBe('8.00');
        expect(end.getAttribute('aria-valuetext')).toBe('Loop end 0:08.00');
        expect(start.style.left).toBe('20%');
        expect(end.style.left).toBe('40%');
      });

      it('shows no handles once the loop is cleared', () => {
        click('Select part');
        click('Clear loop');
        expect(band()).toBeNull();
        expect(el.querySelectorAll('[role="slider"][aria-label^="Loop"]')).toHaveLength(0);
      });
    });

    describe('the keyboard on a handle', () => {
      beforeEach(() => {
        seed('v1');
        openPlayer('v1');
        click('Select part');
      });

      it('stops playback when the end is moved, so the loop does not restart', () => {
        void video.play();
        render();
        press('ArrowRight', { shiftKey: true }, handle('Loop end'));
        expect(media.pause).toHaveBeenCalled();
        timeUpdate(9);
        expect(video.currentTime).toBe(9);
      });

      it.each([{ altKey: true }, { ctrlKey: true }, { metaKey: true }])(
        'leaves %o and an arrow to the browser',
        (modifier) => {
          const event = press('ArrowRight', modifier, handle('Loop start'));
          expect(event.defaultPrevented).toBe(false);
          expect(fixture.componentInstance.loopRange().start).toBe(4);
        },
      );

      it('moves like a slider: Up, Down, Page Up, Page Down, Home and End', () => {
        const range = () => fixture.componentInstance.loopRange();
        press('ArrowUp', {}, handle('Loop start'));
        expect(range().start).toBeCloseTo(4.1);
        press('ArrowDown', {}, handle('Loop start'));
        expect(range().start).toBeCloseTo(4);
        press('PageUp', {}, handle('Loop end'));
        expect(range().end).toBeCloseTo(18);
        press('PageDown', {}, handle('Loop end'));
        expect(range().end).toBeCloseTo(8);
        press('Home', {}, handle('Loop start'));
        expect(range().start).toBe(0);
        press('End', {}, handle('Loop start'));
        expect(range().start).toBeCloseTo(7.9);
        expect(range().end).toBe(8);
        press('Home', {}, handle('Loop end'));
        expect(range().end).toBeCloseTo(8);
        press('End', {}, handle('Loop end'));
        expect(range().end).toBe(20);
        press('Home', {}, handle('Loop end'));
        expect(range().end).toBeCloseTo(8);
      });

      it('keeps Home and End for the handle, not the go to start and end', () => {
        timeUpdate(10);
        const home = press('Home', {}, handle('Loop start'));
        expect(home.defaultPrevented).toBe(true);
        expect(video.currentTime).toBe(0);
        press('End', {}, handle('Loop end'));
        expect(video.currentTime).toBe(20);
        // The player's own go to start would have moved the video to 0 or 20 without the loop.
        expect(fixture.componentInstance.loopRange().end).toBe(20);
      });

      it('moves by a tenth of a second, and by a second with Shift', () => {
        press('ArrowRight', {}, handle('Loop start'));
        expect(fixture.componentInstance.loopRange().start).toBeCloseTo(4.1);
        press('ArrowRight', { shiftKey: true }, handle('Loop start'));
        expect(fixture.componentInstance.loopRange().start).toBeCloseTo(5.1);
        press('ArrowLeft', {}, handle('Loop end'));
        expect(fixture.componentInstance.loopRange().end).toBeCloseTo(7.9);
        press('ArrowLeft', { shiftKey: true }, handle('Loop end'));
        expect(fixture.componentInstance.loopRange().end).toBeCloseTo(6.9);
      });

      it('shows the frame at the edge it moves, and saves', () => {
        press('ArrowRight', { shiftKey: true }, handle('Loop start'));
        expect(video.currentTime).toBeCloseTo(5);
        expect(store().get('v1')?.range?.start).toBeCloseTo(5);
        press('ArrowRight', { shiftKey: true }, handle('Loop end'));
        expect(video.currentTime).toBeCloseTo(9);
        expect(store().get('v1')?.range?.end).toBeCloseTo(9);
      });

      it('says the new place in the value of the slider', () => {
        press('ArrowRight', { shiftKey: true }, handle('Loop start'));
        expect(handle('Loop start').getAttribute('aria-valuetext')).toBe('Loop start 0:05.00');
        expect(handle('Loop start').getAttribute('aria-valuenow')).toBe('5.00');
        press('ArrowLeft', { shiftKey: true }, handle('Loop end'));
        expect(handle('Loop end').getAttribute('aria-valuetext')).toBe('Loop end 0:07.00');
      });

      it('stops at the start and the end of the recording', () => {
        for (let i = 0; i < 6; i++) press('ArrowLeft', { shiftKey: true }, handle('Loop start'));
        expect(fixture.componentInstance.loopRange().start).toBe(0);
        for (let i = 0; i < 30; i++) press('ArrowRight', { shiftKey: true }, handle('Loop end'));
        expect(fixture.componentInstance.loopRange().end).toBe(20);
      });

      it('does not let the start pass the end', () => {
        for (let i = 0; i < 6; i++) press('ArrowRight', { shiftKey: true }, handle('Loop start'));
        const { start, end } = fixture.componentInstance.loopRange();
        expect(end).toBe(8);
        expect(start).toBeLessThan(end);
        expect(end - start).toBeGreaterThan(0.09);
      });

      it('does not let the end pass the start', () => {
        for (let i = 0; i < 6; i++) press('ArrowLeft', { shiftKey: true }, handle('Loop end'));
        const { start, end } = fixture.componentInstance.loopRange();
        expect(start).toBe(4);
        expect(end).toBeGreaterThan(start);
        expect(end - start).toBeGreaterThan(0.09);
      });

      it('is not a frame step: the video goes to the edge', () => {
        timeUpdate(10);
        media.pause.mockClear();
        const event = press('ArrowRight', {}, handle('Loop start'));
        expect(event.defaultPrevented).toBe(true);
        expect(video.currentTime).toBeCloseTo(4.1);
      });

      it('does not step seconds with Shift either', () => {
        timeUpdate(10);
        press('ArrowLeft', { shiftKey: true }, handle('Loop end'));
        expect(video.currentTime).toBeCloseTo(7);
      });

      it('leaves other keys to the page shortcuts', () => {
        // The saved sound was off; M turns it on.
        press('m', {}, handle('Loop start'));
        expect(video.muted).toBe(false);
      });

      it('ends a countdown', () => {
        vi.useFakeTimers();
        setPause(3);
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        press('ArrowRight', {}, handle('Loop start'));
        expect(el.querySelector('.is-countdown')).toBeNull();
      });
    });

    describe('dragging on the position strip', () => {
      beforeEach(() => {
        seed('v1');
        openPlayer('v1');
        click('Select part');
        mockTrack();
      });
      const range = () => fixture.componentInstance.loopRange();

      it('drags the start, shows the frame under it, and saves when let go', () => {
        const start = handle('Loop start');
        const down = pointer(start, 'pointerdown', 40);
        expect(down.defaultPrevented).toBe(true);
        expect(capture).toHaveBeenCalledWith(1);
        pointer(start, 'pointermove', 60);
        expect(range()).toEqual({ start: 6, end: 8 });
        expect(video.currentTime).toBe(6);
        expect(handle('Loop start').getAttribute('aria-valuetext')).toBe('Loop start 0:06.00');
        // Nothing is written while the finger is still on it.
        expect(store().get('v1')?.range).toEqual({ start: 4, end: 8 });
        pointer(start, 'pointerup', 60);
        expect(store().get('v1')?.range).toEqual({ start: 6, end: 8 });
        expect(live()).toBe('Loop on. From 0:06.00 to 0:08.00');
      });

      it('drags the end', () => {
        const end = handle('Loop end');
        pointer(end, 'pointerdown', 80);
        pointer(end, 'pointermove', 125);
        expect(range()).toEqual({ start: 4, end: 12.5 });
        expect(video.currentTime).toBe(12.5);
        pointer(end, 'pointerup', 125);
        expect(store().get('v1')?.range).toEqual({ start: 4, end: 12.5 });
      });

      it('stops playback while an edge is dragged, so the end does not bounce to the start', () => {
        void video.play();
        render();
        const end = handle('Loop end');
        pointer(end, 'pointerdown', 80);
        pointer(end, 'pointermove', 125);
        expect(media.pause).toHaveBeenCalled();
        timeUpdate(12.5);
        expect(video.currentTime).toBe(12.5);
        pointer(end, 'pointerup', 125);
      });

      it.each(['Loop start', 'Loop end'] as const)(
        'does nothing for a plain click on the %s handle',
        (name) => {
          vi.useFakeTimers();
          setPause(3);
          void video.play();
          timeUpdate(8);
          expect(el.querySelector('.is-countdown')).not.toBeNull();
          const save = vi.spyOn(store(), 'save');
          media.pause.mockClear();
          const target = handle(name);
          pointer(target, 'pointerdown', 40);
          pointer(target, 'pointerup', 40);
          expect(el.querySelector('.is-countdown')).not.toBeNull();
          expect(media.pause).not.toHaveBeenCalled();
          expect(save).not.toHaveBeenCalled();
          expect(live()).not.toContain('From');
        },
      );

      it('scrubs when dragged inside the part, and leaves the loop and the store as they were', () => {
        void video.play();
        render();
        media.play.mockClear();
        pointer(band()!, 'pointerdown', 60);
        expect(media.pause).toHaveBeenCalled();
        pointer(band()!, 'pointermove', 100);
        expect(video.currentTime).toBe(10);
        pointer(band()!, 'pointerup', 100);
        expect(media.play).toHaveBeenCalledTimes(1);
        expect(range()).toEqual({ start: 4, end: 8 });
        expect(store().get('v1')?.range).toEqual({ start: 4, end: 8 });
      });

      it('seeks for a tap inside the part and keeps the loop', () => {
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointerup', 60);
        expect(video.currentTime).toBe(6);
        expect(range()).toEqual({ start: 4, end: 8 });
      });

      it('ends the drag when a mouse button was let go outside the window', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        const move = new MouseEvent('pointermove', { clientX: 100, buttons: 0, bubbles: true });
        Object.defineProperty(move, 'pointerId', { value: 1 });
        Object.defineProperty(move, 'pointerType', { value: 'mouse' });
        start.dispatchEvent(move);
        render();
        expect(range()).toEqual({ start: 4, end: 8 });
        pointer(start, 'pointermove', 100);
        expect(range()).toEqual({ start: 4, end: 8 });
      });

      it('ends the drag when the pointer capture is lost', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        pointer(start, 'pointermove', 60);
        pointer(start, 'lostpointercapture', 60);
        pointer(start, 'pointermove', 100);
        expect(range().start).toBe(6);
      });

      it('still drags when the browser refuses to capture the pointer', () => {
        capture.mockImplementation(() => {
          throw new Error('no such pointer');
        });
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        pointer(start, 'pointermove', 60);
        expect(range().start).toBe(6);
      });

      it('keeps every step of the drag inside the recording', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        pointer(start, 'pointermove', -50);
        expect(range().start).toBe(0);
        pointer(start, 'pointerup', -50);
        const end = handle('Loop end');
        pointer(end, 'pointerdown', 80);
        pointer(end, 'pointermove', 5000);
        expect(range().end).toBe(20);
      });

      it('does not let the start cross the end', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        pointer(start, 'pointermove', 150);
        expect(range().end).toBe(8);
        expect(range().start).toBeLessThan(8);
        expect(range().start).toBeGreaterThan(7.8);
        pointer(start, 'pointerup', 150);
        expect(store().get('v1')?.range?.end).toBe(8);
      });

      it('does not let the end cross the start', () => {
        const end = handle('Loop end');
        pointer(end, 'pointerdown', 80);
        pointer(end, 'pointermove', 10);
        expect(range().start).toBe(4);
        expect(range().end).toBeGreaterThan(4);
        expect(range().end).toBeLessThan(4.2);
        pointer(end, 'pointerup', 10);
      });

      it('follows only the pointer that grabbed it', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40, { pointerId: 7 });
        pointer(start, 'pointermove', 100, { pointerId: 8 });
        expect(range().start).toBe(4);
        pointer(start, 'pointerup', 100, { pointerId: 8 });
        expect(store().get('v1')).toEqual(SAVED);
        pointer(start, 'pointermove', 100, { pointerId: 7 });
        expect(range().start).toBe(7.9);
      });

      it('lets go for good on pointerup and on pointercancel', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        pointer(start, 'pointercancel', 40);
        expect(store().get('v1')).toEqual(SAVED);
        pointer(start, 'pointermove', 60);
        expect(range().start).toBe(4);
      });

      it('moves nothing without a grab', () => {
        pointer(handle('Loop start'), 'pointermove', 60);
        pointer(band()!, 'pointermove', 60);
        expect(range()).toEqual({ start: 4, end: 8 });
      });

      it('ignores the other mouse buttons', () => {
        const down = pointer(handle('Loop start'), 'pointerdown', 40, { button: 2 });
        pointer(handle('Loop start'), 'pointermove', 100);
        expect(down.defaultPrevented).toBe(false);
        expect(range().start).toBe(4);
      });

      it('shows no band or handles until the next recording has loaded', () => {
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        expect(band()).toBeNull();
        expect(el.querySelectorAll('[role="slider"][aria-label^="Loop"]')).toHaveLength(0);
      });

      it('ends a countdown', () => {
        vi.useFakeTimers();
        setPause(3);
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointermove', 80);
        expect(el.querySelector('.is-countdown')).toBeNull();
      });
    });
  });

  describe('the reworked controls', () => {
    const SAVED: SavedSettings = {
      range: { start: 4, end: 8 },
      enabled: true,
      pauseSeconds: 2,
      rate: 0.5,
      muted: true,
    };
    const store = () => TestBed.inject(LoopStore);
    const state = () => fixture.componentInstance;
    const live = () => el.querySelector('[aria-live="polite"]')?.textContent;
    const unavailable = (name: string) => button(name).getAttribute('aria-disabled') === 'true';
    const clearButton = () =>
      el.querySelector<HTMLButtonElement>('button[aria-label="Clear loop"]') ?? undefined;
    const openPlayer = (videoId: string | null, saved?: SavedSettings) => {
      fixture.destroy();
      if (saved && videoId) store().save(videoId, saved);
      fixture = TestBed.createComponent(PracticePlayer);
      fixture.componentRef.setInput('src', SRC);
      fixture.componentRef.setInput('videoId', videoId);
      render();
      el = fixture.nativeElement;
      video = el.querySelector('video')!;
      media = fakeMedia(video);
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
    };
    /** A new recording whose length is not known yet. */
    const unload = () => {
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'unloaded'));
      render();
    };
    const setBuffered = (ranges: [number, number][]) =>
      Object.defineProperty(video, 'buffered', {
        configurable: true,
        get: () => ({
          length: ranges.length,
          start: (i: number) => ranges[i][0],
          end: (i: number) => ranges[i][1],
        }),
      });

    describe('before the length is known', () => {
      beforeEach(() => unload());

      it('shows a spinner over the picture and no other overlay', () => {
        expect(el.querySelectorAll('.overlay').length).toBe(1);
        expect(el.querySelector('.overlay.is-loading .spinner')).not.toBeNull();
        expect(el.querySelector('[role="alert"]')).toBeNull();
      });

      it('leaves Play in reach: a browser can wait for it before it loads anything', () => {
        click('Play');
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('marks the controls as loading and disables the timeline', () => {
        expect(el.querySelector('.controls')!.classList.contains('is-loading')).toBe(true);
        expect(el.querySelector('.timeline')!.classList.contains('is-disabled')).toBe(true);
        expect(thumb().getAttribute('aria-disabled')).toBe('true');
        expect(thumb().tabIndex).toBe(-1);
      });

      it('makes the steps unavailable, though they can still be focused', () => {
        for (const name of ['Back 5 seconds', 'Back to start', 'Forward 5 seconds']) {
          expect(unavailable(name), name).toBe(true);
          expect(button(name).disabled, name).toBe(false);
        }
      });

      it('does not step or seek', () => {
        click('Forward 5 seconds');
        click('Back 5 seconds');
        press('ArrowRight');
        press('End');
        expect(video.currentTime).toBe(0);
        expect(state().time()).toBe(0);
      });

      it('cannot turn the loop on, from the keys or the panel', () => {
        press('l');
        press('[');
        press(']');
        expect(state().loopEnabled()).toBe(false);
        click('Select part');
        expect(el.querySelector('fieldset')!.disabled).toBe(true);
      });

      it('still opens the options and turns the sound off', () => {
        click('Select part');
        expect(button('Select part').getAttribute('aria-expanded')).toBe('true');
        click('Sound off');
        expect(video.muted).toBe(true);
      });

      it('takes the Loading away, and enables the controls, when the length arrives', () => {
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        expect(el.querySelector('.overlay.is-loading')).toBeNull();
        expect(el.querySelector('.controls')!.classList.contains('is-loading')).toBe(false);
        expect(unavailable('Back 5 seconds')).toBe(false);
        expect(thumb().tabIndex).toBe(0);
      });

      it('says there is a problem instead of Loading when the recording fails', () => {
        video.dispatchEvent(new Event('error'));
        render();
        expect(el.querySelector('[role="alert"]')).not.toBeNull();
        expect(el.querySelector('.overlay.is-loading')).toBeNull();
      });

      it('shows Loading again after Try again, and then the picture', () => {
        video.dispatchEvent(new Event('error'));
        render();
        click('Try again');
        expect(media.load).toHaveBeenCalledTimes(1);
        expect(el.querySelector('[role="alert"]')).toBeNull();
        expect(el.querySelector('.overlay.is-loading')).not.toBeNull();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        expect(el.querySelector('.overlay')).toBeNull();
      });

      it('keeps the loop it had when Try again reports no length yet', () => {
        openPlayer('v1', SAVED);
        video.dispatchEvent(new Event('error'));
        render();
        click('Try again');
        expect(state().loopRange()).toEqual({ start: 4, end: 8 });
      });
    });

    describe('when the recording failed after it had loaded', () => {
      beforeEach(() => {
        video.dispatchEvent(new Event('error'));
        render();
      });

      it('shows the problem and not Loading', () => {
        expect(el.querySelector('[role="alert"]')?.textContent).toContain('couldn’t play');
        expect(el.querySelector('.overlay.is-loading')).toBeNull();
      });

      it('takes the place of the buttons in the middle, which come back with Try again', () => {
        expect(el.querySelector('app-transport')).toBeNull();
        click('Try again');
        expect(el.querySelector('app-transport')).not.toBeNull();
      });

      it('keeps the other controls working', () => {
        timeUpdate(10);
        click('Back to start');
        expect(video.currentTime).toBe(0);
        timeUpdate(5);
        press('[');
        expect(state().loopEnabled()).toBe(true);
        click('Select part');
        expect(button('Select part').getAttribute('aria-expanded')).toBe('true');
      });

      it('takes the focus of Play to Try again, and gives it back', () => {
        click('Try again');
        button('Play').focus();
        video.dispatchEvent(new Event('error'));
        render();
        expect(document.activeElement).toBe(button('Try again'));
        click('Try again');
        expect(document.activeElement).toBe(button('Play'));
      });

      it('ends a countdown, whose repeat could not play', () => {
        vi.useFakeTimers();
        click('Try again');
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        click('Select part');
        setPause(3);
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        media.play.mockClear();
        video.dispatchEvent(new Event('error'));
        render();
        expect(el.querySelector('.is-countdown')).toBeNull();
        vi.advanceTimersByTime(5000);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('stays for a click on the picture beside Try again', () => {
        video.click();
        render();
        expect(media.play).not.toHaveBeenCalled();
        expect(media.load).not.toHaveBeenCalled();
        expect(el.querySelector('[role="alert"]')).not.toBeNull();
      });

      it('is tried again by the keys that play', () => {
        for (const key of [' ', 'k']) {
          media.load.mockClear();
          video.dispatchEvent(new Event('error'));
          render();
          press(key);
          expect(media.load, key).toHaveBeenCalledTimes(1);
          expect(media.play, key).not.toHaveBeenCalled();
          expect(el.querySelector('[role="alert"]'), key).toBeNull();
        }
      });

      it('goes away with another recording, which is loading and has Play again', () => {
        unload();
        expect(el.querySelector('[role="alert"]')).toBeNull();
        expect(el.querySelector('.overlay.is-loading')).not.toBeNull();
        expect(button('Play')).toBeTruthy();
      });

      it('goes away when the video plays', () => {
        video.dispatchEvent(new Event('play'));
        render();
        expect(el.querySelector('[role="alert"]')).toBeNull();
      });
    });

    describe('Clear loop', () => {
      it('is not there without a loop', () => {
        expect(clearButton()).toBeUndefined();
      });

      it('appears when a part is chosen, with a name', () => {
        timeUpdate(4);
        press('[');
        expect(clearButton()).toBeDefined();
        expect(clearButton()!.disabled).toBe(false);
      });

      it('turns the loop off, forgets the part and shows the whole recording', () => {
        timeUpdate(4);
        press('[');
        timeUpdate(9);
        press(']');
        click('Clear loop');
        expect(state().loopEnabled()).toBe(false);
        expect(state().rangeChosen()).toBe(false);
        expect(state().loopRange()).toEqual({ start: 0, end: 20 });
        expect(el.querySelector('.loop-part')).toBeNull();
        expect(el.querySelectorAll('.loop-handle')).toHaveLength(0);
        expect(clearButton()).toBeUndefined();
        expect(live()).toBe('Loop cleared');
      });

      it('lets the video play on past the old end', () => {
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        click('Clear loop');
        void video.play();
        timeUpdate(15);
        expect(video.currentTime).toBe(15);
      });

      it('goes back to Back to start for the bar', () => {
        timeUpdate(4);
        press('[');
        timeUpdate(9);
        press(']');
        expect(el.querySelector('[aria-label="Back to start of loop"]')).not.toBeNull();
        click('Clear loop');
        expect(el.querySelector('[aria-label="Back to start of loop"]')).toBeNull();
        timeUpdate(7);
        click('Back to start');
        expect(video.currentTime).toBe(0);
      });

      it('ends a countdown', () => {
        vi.useFakeTimers();
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        click('Select part');
        setPause(3);
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        click('Clear loop');
        expect(el.querySelector('.is-countdown')).toBeNull();
        media.play.mockClear();
        vi.advanceTimersByTime(5000);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('is stored as off and without a part, also with the options closed', () => {
        openPlayer('v1', SAVED);
        expect(clearButton()).toBeDefined();
        click('Clear loop');
        expect(store().get('v1')).toEqual({
          range: null,
          enabled: false,
          pauseSeconds: 2,
          rate: 0.5,
          muted: true,
        });
      });

      it('is stored as off and without a part, with the options open', () => {
        openPlayer('v1', SAVED);
        click('Select part');
        click('Clear loop');
        expect(store().get('v1')).toMatchObject({ range: null, enabled: false });
      });

      it('comes back with the part chosen the next time', () => {
        openPlayer('v1', SAVED);
        click('Clear loop');
        openPlayer('v1');
        expect(state().loopEnabled()).toBe(false);
        expect(state().rangeChosen()).toBe(false);
        expect(state().loopRange()).toEqual({ start: 0, end: 20 });
        expect(clearButton()).toBeUndefined();
      });

      it('writes nothing for a recording that was never touched', () => {
        openPlayer('plain');
        const save = vi.spyOn(store(), 'save');
        press('m');
        press('f');
        timeUpdate(5);
        expect(save).not.toHaveBeenCalled();
        expect(store().get('plain')).toBeNull();
      });
    });

    describe('the nudge buttons', () => {
      beforeEach(() => {
        openPlayer('v1', SAVED);
        click('Select part');
      });
      const range = () => state().loopRange();
      /** The panel has the steps of a tenth; the player moves by a second too, for the keys. */
      const clickNudge = (name: string) => {
        const [, part, sign, amount] = /^Loop (start|end) ([−+])([\d.]+) s$/.exec(name)!;
        const seconds = (sign === '−' ? -1 : 1) * Number(amount);
        if (Math.abs(seconds) === 1) {
          fixture.componentInstance.nudgeLoop(part as 'start' | 'end', seconds);
          render();
        } else {
          click(name);
        }
      };

      it('has no button for a second: the panel moves by a tenth', () => {
        expect(button('Loop start +1 s')).toBeUndefined();
        expect(button('Loop end −1 s')).toBeUndefined();
      });

      it.each([
        ['Loop start −1 s', { start: 3, end: 8 }],
        ['Loop start −0.1 s', { start: 3.9, end: 8 }],
        ['Loop start +0.1 s', { start: 4.1, end: 8 }],
        ['Loop start +1 s', { start: 5, end: 8 }],
        ['Loop end −1 s', { start: 4, end: 7 }],
        ['Loop end −0.1 s', { start: 4, end: 7.9 }],
        ['Loop end +0.1 s', { start: 4, end: 8.1 }],
        ['Loop end +1 s', { start: 4, end: 9 }],
      ])('%s moves the edge', (name, expected) => {
        clickNudge(name);
        expect(range().start).toBeCloseTo(expected.start, 10);
        expect(range().end).toBeCloseTo(expected.end, 10);
      });

      it('shows the frame at the edge that moved and stops playback', () => {
        void video.play();
        clickNudge('Loop end +1 s');
        expect(media.pause).toHaveBeenCalled();
        expect(video.currentTime).toBe(9);
        clickNudge('Loop start −1 s');
        expect(video.currentTime).toBe(3);
      });

      it('saves each move', () => {
        clickNudge('Loop start +1 s');
        expect(store().get('v1')?.range).toEqual({ start: 5, end: 8 });
        clickNudge('Loop end +1 s');
        expect(store().get('v1')?.range).toEqual({ start: 5, end: 9 });
      });

      it('stops the start at 0 and the end at the end of the recording', () => {
        clickNudge('Loop start −1 s');
        clickNudge('Loop start −1 s');
        clickNudge('Loop start −1 s');
        clickNudge('Loop start −1 s');
        clickNudge('Loop start −1 s');
        expect(range().start).toBe(0);
        for (let i = 0; i < 14; i++) clickNudge('Loop end +1 s');
        expect(range().end).toBe(20);
      });

      it('does nothing at the limit: no jump, no save', () => {
        for (let i = 0; i < 4; i++) clickNudge('Loop start −1 s');
        expect(range().start).toBe(0);
        video.currentTime = 11;
        const save = vi.spyOn(store(), 'save');
        clickNudge('Loop start −1 s');
        clickNudge('Loop start −0.1 s');
        expect(save).not.toHaveBeenCalled();
        expect(video.currentTime).toBe(11);
      });

      it('does not let the start pass the end', () => {
        for (let i = 0; i < 6; i++) clickNudge('Loop start +1 s');
        expect(range().end).toBe(8);
        expect(range().start).toBeCloseTo(7.9, 10);
      });

      it('does not let the end pass the start', () => {
        for (let i = 0; i < 6; i++) clickNudge('Loop end −1 s');
        expect(range().start).toBe(4);
        expect(range().end).toBeCloseTo(4.1, 10);
      });

      it('shows the new place in the readouts and on the timeline', () => {
        clickNudge('Loop start +1 s');
        expect(el.querySelector('output[id$="-start"]')!.textContent).toBe('0:05.00');
        expect(el.querySelector('output[id$="-end"]')!.textContent).toBe('0:08.00');
        expect(handle('Loop start').getAttribute('aria-valuenow')).toBe('5.00');
      });

      const handle = (part: string) =>
        el.querySelector<HTMLElement>(`[role="slider"][aria-label="${part}"]`)!;
    });

    describe('the pause stepper', () => {
      beforeEach(() => {
        openPlayer('v1');
        click('Select part');
      });

      it('starts at 0 s, which cannot go lower', () => {
        expect(pauseText()).toBe('0 s');
        expect(unavailable('−1 s pause')).toBe(true);
        expect(unavailable('+1 s pause')).toBe(false);
        click('−1 s pause');
        expect(pauseText()).toBe('0 s');
        expect(state().loopPause()).toBe(0);
      });

      it('goes up and down one second at a time', () => {
        click('+1 s pause');
        click('+1 s pause');
        expect(pauseText()).toBe('2 s');
        click('−1 s pause');
        expect(pauseText()).toBe('1 s');
        expect(unavailable('−1 s pause')).toBe(false);
      });

      it('stops at 10 s', () => {
        for (let i = 0; i < 15; i++) click('+1 s pause');
        expect(pauseText()).toBe('10 s');
        expect(state().loopPause()).toBe(10);
        expect(unavailable('+1 s pause')).toBe(true);
        expect(unavailable('−1 s pause')).toBe(false);
      });

      it('is a group with a name, and the readout is an output', () => {
        const group = el.querySelector<HTMLElement>('.edge[aria-labelledby]')!;
        expect(group.getAttribute('role')).toBe('group');
        expect(
          el.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent,
        ).toContain('Pause');
        expect(el.querySelector('output.pause-value')).not.toBeNull();
      });

      it('is saved, and shown again the next time', () => {
        click('+1 s pause');
        click('+1 s pause');
        click('+1 s pause');
        expect(store().get('v1')?.pauseSeconds).toBe(3);
        openPlayer('v1');
        expect(pauseText()).toBe('3 s');
        expect(state().loopPause()).toBe(3);
      });

      it('does not save a click that changes nothing', () => {
        const save = vi.spyOn(store(), 'save');
        click('−1 s pause');
        expect(save).not.toHaveBeenCalled();
      });

      it('makes the loop wait that long', () => {
        vi.useFakeTimers();
        setPause(2);
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')?.textContent).toContain('Next repeat in 2 s');
      });
    });

    describe('the speed card', () => {
      beforeEach(() => click('Select part'));
      const pressed = (name: string) => button(name).getAttribute('aria-pressed');

      it('marks the matching preset as pressed', () => {
        expect(speedText()).toBe('1x');
        expect(pressed('Speed 1x')).toBe('true');
        for (const name of ['Speed 0.25x', 'Speed 0.5x', 'Speed 0.75x', 'Speed 1.5x', 'Speed 2x']) {
          expect(pressed(name), name).toBe('false');
        }
      });

      it('moves the mark and the readout with a preset', () => {
        click('Speed 0.75x');
        expect(speedText()).toBe('0.75x');
        expect(pressed('Speed 0.75x')).toBe('true');
        expect(pressed('Speed 1x')).toBe('false');
        expect(video.playbackRate).toBe(0.75);
        expect(state().rate()).toBe(0.75);
      });

      it('marks no preset for a speed between them', () => {
        click('Speed 0.5x');
        press('+');
        expect(video.playbackRate).toBe(0.55);
        expect(speedText()).toBe('');
        expect(el.querySelectorAll('.presets [aria-pressed="true"]')).toHaveLength(0);
      });

      it('names the presets by speed, in a group', () => {
        const names = [...el.querySelectorAll('.presets button')].map((b) =>
          b.getAttribute('aria-label'),
        );
        expect(names).toEqual([
          'Speed 0.25x',
          'Speed 0.5x',
          'Speed 0.75x',
          'Speed 1x',
          'Speed 1.5x',
          'Speed 2x',
        ]);
        expect(el.querySelector('.presets')!.getAttribute('aria-label')).toBe('Common speeds');
      });

      it('follows the keys', () => {
        press('+');
        expect(speedText()).toBe('');
        press('r');
        expect(pressed('Speed 1x')).toBe('true');
      });
    });

    describe('the keys with the options closed', () => {
      it('[ and ] mark the start and the end of the loop', () => {
        timeUpdate(4);
        const open = press('[');
        expect(open.defaultPrevented).toBe(true);
        timeUpdate(9);
        press(']');
        expect(state().loopRange()).toEqual({ start: 4, end: 9 });
        expect(state().loopEnabled()).toBe(true);
        expect(state().rangeChosen()).toBe(true);
        expect(live()).toBe('Loop on. From 0:04.00 to 0:09.00');
      });

      it('l turns the loop on and off', () => {
        const event = press('l');
        expect(event.defaultPrevented).toBe(true);
        expect(state().loopEnabled()).toBe(true);
        press('L');
        expect(state().loopEnabled()).toBe(false);
      });

      it('show the loop on the timeline though the options are closed', () => {
        timeUpdate(4);
        press('[');
        expect(el.querySelector('.loop-part')).not.toBeNull();
        expect(el.querySelectorAll('.loop-handle')).toHaveLength(2);
      });

      it.each(['-', '+', '=', '_', 'r'])('%s is left alone, and changes no speed', (key) => {
        const event = press(key);
        expect(event.defaultPrevented).toBe(false);
        expect(state().rate()).toBe(1);
        expect(video.playbackRate).toBe(1);
      });

      it('the speed keys work once the options are open', () => {
        click('Select part');
        expect(press('-').defaultPrevented).toBe(true);
        expect(state().rate()).toBe(0.95);
        click('Select part');
        expect(press('-').defaultPrevented).toBe(false);
        expect(state().rate()).toBe(0.95);
      });
    });

    describe('the buttons of the bar', () => {
      it('go five seconds back and forward', () => {
        timeUpdate(12);
        click('Back 5 seconds');
        expect(video.currentTime).toBe(7);
        click('Forward 5 seconds');
        expect(video.currentTime).toBe(12);
        expect(state().time()).toBe(12);
      });

      it('stop at the start and at the end of the recording', () => {
        timeUpdate(3);
        click('Back 5 seconds');
        expect(video.currentTime).toBe(0);
        click('Back 5 seconds');
        expect(video.currentTime).toBe(0);
        timeUpdate(18);
        click('Forward 5 seconds');
        expect(video.currentTime).toBe(20);
        click('Forward 5 seconds');
        expect(video.currentTime).toBe(20);
      });

      it('go back to the start of the loop when there is a part, and say so', () => {
        expect(button('Back to start')).toBeTruthy();
        timeUpdate(6);
        press('[');
        timeUpdate(12);
        press(']');
        timeUpdate(10);
        expect(button('Back to start of loop')).toBeTruthy();
        click('Back to start of loop');
        expect(video.currentTime).toBe(6);
      });

      it('go back to the start of the recording when the loop is off or has no part', () => {
        timeUpdate(6);
        press('[');
        timeUpdate(12);
        press(']');
        press('l');
        expect(button('Back to start')).toBeTruthy();
        timeUpdate(10);
        click('Back to start');
        expect(video.currentTime).toBe(0);
        press('l');
        expect(button('Back to start of loop')).toBeTruthy();
      });

      it('has no buttons for one frame: the arrows step and pause', () => {
        expect(button('One frame forward')).toBeUndefined();
        expect(button('One frame back')).toBeUndefined();
        timeUpdate(5);
        void video.play();
        press('ArrowRight');
        expect(media.pause).toHaveBeenCalled();
        // The frame steps go to the middle of a frame, as in the steps above.
        expect(video.currentTime).toBeCloseTo(151.5 / 30, 4);
        press('ArrowLeft');
        expect(video.currentTime).toBeCloseTo(150.5 / 30, 4);
      });

      it('end a countdown when the position moves', () => {
        vi.useFakeTimers();
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        click('Select part');
        setPause(3);
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        click('Back to start of loop');
        expect(el.querySelector('.is-countdown')).toBeNull();
      });
    });

    describe('the Options panel', () => {
      const section = () => el.querySelector<HTMLElement>('section.options')!;

      it('is hidden until Options is pressed, and the player says so', () => {
        expect(section().hidden).toBe(true);
        expect(el.classList.contains('has-options')).toBe(false);
        click('Select part');
        expect(section().hidden).toBe(false);
        expect(el.classList.contains('has-options')).toBe(true);
        click('Select part');
        expect(section().hidden).toBe(true);
        expect(el.classList.contains('has-options')).toBe(false);
      });

      it('has the Options button with aria-expanded and aria-controls', () => {
        expect(button('Select part').getAttribute('aria-expanded')).toBe('false');
        expect(button('Select part').getAttribute('aria-controls')).toBe(section().id);
        click('Select part');
        expect(button('Select part').getAttribute('aria-expanded')).toBe('true');
      });

      it('is one card: the part, then the speed, with no cards of their own', () => {
        expect(section().querySelector('app-option-card')).toBeNull();
        const order = [...section().children].map((c) => c.tagName.toLowerCase());
        expect(order).toEqual(['app-loop-panel', 'app-speed-control']);
        expect(section().querySelector('.heading')?.textContent).toBe('Part');
        expect(el.querySelector('app-speed-control')!.getAttribute('role')).toBe('group');
      });

      it('holds the part, the pause and the speed, and not the shortcuts', () => {
        expect(section().querySelector('input[role="switch"]')).toBeNull();
        expect(section().querySelector('output.pause-value')).not.toBeNull();
        expect(section().querySelector('app-speed-control')).not.toBeNull();
        expect(section().querySelector('app-shortcut-list')).toBeNull();
      });

      it('has the part with readouts for the start and the end, and no typed fields', () => {
        expect(section().querySelectorAll('app-time-field')).toHaveLength(0);
        expect(section().querySelector('input[type="text"]')).toBeNull();
        expect(section().querySelectorAll('app-loop-panel .edge[aria-label] output')).toHaveLength(
          2,
        );
      });

      it('keeps the timeline and the Options button outside of it, on the picture', () => {
        expect(section().querySelector('app-timeline')).toBeNull();
        expect(section().contains(button('Select part'))).toBe(false);
        expect(el.querySelector('.stage app-timeline')).not.toBeNull();
        expect(el.querySelector('.stage')!.contains(button('Select part'))).toBe(true);
      });
    });

    describe('what is saved with the options closed', () => {
      beforeEach(() => openPlayer('v1', SAVED));

      it('saves a loop change, and keeps the stored speed and sound', () => {
        expect(store().get('v1')).toEqual(SAVED);
        timeUpdate(10);
        press(']');
        expect(store().get('v1')).toEqual({ ...SAVED, range: { start: 4, end: 10 } });
      });

      it('does not save the sound chosen meanwhile, nor write it with a later loop change', () => {
        openPlayer('v1', { ...SAVED, muted: false });
        press('m');
        expect(state().muted()).toBe(true);
        expect(store().get('v1')?.muted).toBe(false);
        timeUpdate(10);
        press(']');
        expect(store().get('v1')?.muted).toBe(false);
        expect(store().get('v1')?.enabled).toBe(true);
      });

      it('does not save a speed that the video reports by itself', () => {
        video.playbackRate = 1.5;
        video.dispatchEvent(new Event('ratechange'));
        timeUpdate(10);
        press(']');
        expect(store().get('v1')?.rate).toBe(0.5);
      });

      it('saves a dragged part, which needs the options open', () => {
        timeUpdate(1);
        click('Select part');
        const track = el.querySelector<HTMLElement>('.track')!;
        mockTrack();
        pointer(track, 'pointerdown', 100);
        pointer(track, 'pointermove', 160);
        pointer(track, 'pointerup', 160);
        expect(store().get('v1')).toEqual({ ...SAVED, range: { start: 10, end: 16 } });
      });

      it('saves the speed and the sound, with the loop, once the options are open', () => {
        click('Select part');
        click('Speed 1.5x');
        expect(store().get('v1')).toMatchObject({ rate: 1.5, muted: true });
        click('Sound on');
        expect(store().get('v1')?.muted).toBe(false);
      });
    });

    describe('the sound chosen before the options open', () => {
      it('wins over the saved sound, while the saved speed applies', () => {
        openPlayer('v1', { ...SAVED, muted: false });
        press('m');
        expect(video.muted).toBe(true);
        click('Select part');
        expect(state().muted()).toBe(true);
        expect(video.muted).toBe(true);
        expect(state().rate()).toBe(0.5);
        expect(video.playbackRate).toBe(0.5);
      });

      it('wins the other way round too', () => {
        openPlayer('v1', { ...SAVED, muted: true });
        press('m');
        press('m');
        click('Select part');
        expect(video.muted).toBe(false);
      });

      it('is what the options then save', () => {
        openPlayer('v1', { ...SAVED, muted: false });
        press('m');
        click('Select part');
        click('Speed 2x');
        expect(store().get('v1')).toMatchObject({ muted: true, rate: 2 });
      });

      it('does not apply when nothing was chosen: the saved sound comes', () => {
        openPlayer('v1', { ...SAVED, muted: true });
        expect(video.muted).toBe(false);
        click('Select part');
        expect(video.muted).toBe(true);
      });

      it('is forgotten for the next recording', () => {
        openPlayer('v1', { ...SAVED, muted: false });
        press('m');
        store().save('v2', { ...SAVED, muted: false, rate: 1.25 });
        fixture.componentRef.setInput('videoId', 'v2');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        click('Select part');
        expect(state().muted()).toBe(false);
        expect(state().rate()).toBe(1.25);
      });
    });

    describe('what is loaded', () => {
      const bufferedWidth = () => el.querySelector<HTMLElement>('.buffered')!.style.width;

      it('is nothing at first', () => {
        expect(state().bufferedEnd()).toBe(0);
        expect(bufferedWidth()).toBe('0%');
      });

      it('is the end of the loaded range around the playhead, from the progress event', () => {
        setBuffered([
          [0, 3],
          [4, 12],
        ]);
        video.currentTime = 5;
        video.dispatchEvent(new Event('progress'));
        render();
        expect(state().bufferedEnd()).toBe(12);
        expect(bufferedWidth()).toBe('60%');
      });

      it('takes a range that begins just after the playhead, as the next frames are close', () => {
        setBuffered([[5.4, 9]]);
        video.currentTime = 5;
        video.dispatchEvent(new Event('progress'));
        expect(state().bufferedEnd()).toBe(9);
      });

      it('ignores a range that is far ahead of or behind the playhead', () => {
        setBuffered([[8, 15]]);
        video.currentTime = 5;
        video.dispatchEvent(new Event('progress'));
        expect(state().bufferedEnd()).toBe(0);
        setBuffered([[0, 4]]);
        video.dispatchEvent(new Event('progress'));
        expect(state().bufferedEnd()).toBe(0);
      });

      it('is nothing when nothing is loaded', () => {
        setBuffered([]);
        video.dispatchEvent(new Event('progress'));
        expect(state().bufferedEnd()).toBe(0);
      });

      it('starts again for the next recording', () => {
        setBuffered([[0, 12]]);
        video.dispatchEvent(new Event('progress'));
        expect(state().bufferedEnd()).toBe(12);
        unload();
        expect(state().bufferedEnd()).toBe(0);
      });
    });
  });

  describe('the list of keys and Escape', () => {
    const help = () => button('Keyboard shortcuts');
    const pop = () => el.querySelector<HTMLElement>('.shortcuts-pop')!;
    const opened = () => fixture.componentInstance.optionsOpen();

    it('has a button for it, with the popup attributes, and the list hidden', () => {
      expect(help().getAttribute('aria-haspopup')).toBe('dialog');
      expect(help().getAttribute('aria-expanded')).toBe('false');
      expect(help().getAttribute('aria-controls')).toBe(pop().id);
      expect(pop().hidden).toBe(true);
      expect(pop().getAttribute('role')).toBe('dialog');
    });

    it('opens the list flat, with the note and the Options tags, and moves into it', () => {
      click('Keyboard shortcuts');
      expect(pop().hidden).toBe(false);
      expect(help().getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(pop());
      expect(pop().querySelector('details')).toBeNull();
      expect(pop().textContent).toContain('Speed keys work only while Select part is open.');
      expect(pop().textContent).toContain('Close the options / this list');
      expect(pop().textContent).toContain('(Select part)');
    });

    it('closes with Escape and gives the focus back to its button', () => {
      click('Keyboard shortcuts');
      const event = press('Escape', {}, pop());
      expect(event.defaultPrevented).toBe(true);
      expect(pop().hidden).toBe(true);
      expect(document.activeElement).toBe(help());
    });

    it('closes before the options do', () => {
      click('Select part');
      click('Keyboard shortcuts');
      press('Escape', {}, pop());
      expect(opened()).toBe(true);
      press('Escape');
      expect(opened()).toBe(false);
    });

    it('closes by a click outside it, but not by a click inside it', () => {
      click('Keyboard shortcuts');
      pop().click();
      render();
      expect(pop().hidden).toBe(false);
      document.body.click();
      render();
      expect(pop().hidden).toBe(true);
    });

    it('closes with its own button', () => {
      click('Keyboard shortcuts');
      click('Keyboard shortcuts');
      expect(pop().hidden).toBe(true);
    });

    it('closes the options with Escape and puts the focus on the Options button', () => {
      click('Select part');
      button('+1 s pause').focus();
      press('Escape', {}, button('+1 s pause'));
      expect(opened()).toBe(false);
      expect(document.activeElement).toBe(button('Select part'));
    });

    it('closes the options with Escape on the page, leaving the focus where it is', () => {
      click('Select part');
      button('Play').focus();
      press('Escape', {}, button('Play'));
      expect(opened()).toBe(false);
      expect(document.activeElement).toBe(button('Play'));
    });

    it('does not act on a held Escape, but does not let it through either', () => {
      click('Select part');
      click('Keyboard shortcuts');
      expect(press('Escape', { repeat: true }, pop()).defaultPrevented).toBe(true);
      expect(pop().hidden).toBe(false);
      press('Escape', {}, pop());
      expect(opened()).toBe(true);
      expect(press('Escape', { repeat: true }).defaultPrevented).toBe(true);
      expect(opened()).toBe(true);
      press('Escape');
      expect(opened()).toBe(false);
      expect(press('Escape', { repeat: true }).defaultPrevented).toBe(false);
    });

    it('does nothing with Escape when nothing is open', () => {
      expect(press('Escape').defaultPrevented).toBe(false);
    });

    it('leaves Escape to a text field, to a handler that took it, and to full screen', () => {
      click('Select part');
      const input = document.createElement('input');
      input.type = 'text';
      el.append(input);
      press('Escape', {}, input);
      expect(opened()).toBe(true);
      const taken = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      taken.preventDefault();
      document.body.dispatchEvent(taken);
      expect(opened()).toBe(true);
      Object.defineProperty(document, 'fullscreenElement', {
        get: () => document.body,
        configurable: true,
      });
      press('Escape');
      expect(opened()).toBe(true);
      delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement;
    });

    it('says when the options open and close, and false for a new recording', () => {
      const seen: boolean[] = [];
      fixture.componentInstance.optionsOpenChange.subscribe((open) => seen.push(open));
      click('Select part');
      press('Escape');
      click('Select part');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob7'));
      render();
      expect(seen).toEqual([true, false, true, false]);
    });

    it('puts the list away for a new recording', () => {
      click('Keyboard shortcuts');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob7'));
      render();
      expect(pop().hidden).toBe(true);
    });
  });

  describe('the readouts of the part', () => {
    const startText = () =>
      el.querySelector('app-loop-panel output[id$="-start"]')!.textContent!.trim();
    const endText = () =>
      el.querySelector('app-loop-panel output[id$="-end"]')!.textContent!.trim();
    /** "Repeating 5.30 s": only there once a part is chosen. */
    const lengthText = () =>
      el.querySelector('app-loop-panel .length')!.textContent!.replace('Repeating', '').trim();

    it('show the whole recording at first: start and end, with no length until a part is chosen', () => {
      expect(startText()).toBe('0:00.00');
      expect(endText()).toBe('0:20.00');
      expect(el.querySelector('app-loop-panel .length')).toBeNull();
    });

    it('name what they show', () => {
      const labels = [...el.querySelectorAll('app-loop-panel .edge .name')].map((span) =>
        span.textContent?.trim(),
      );
      expect(labels).toEqual(['Start', 'End', 'Pause']);
    });

    it('follow [ and ]', () => {
      timeUpdate(4.2);
      press('[');
      expect(startText()).toBe('0:04.20');
      expect(endText()).toBe('0:20.00');
      expect(lengthText()).toBe('15.80 s');
      timeUpdate(9.5);
      press(']');
      expect(endText()).toBe('0:09.50');
      expect(lengthText()).toBe('5.30 s');
    });

    it('follow the nudges, to the tenth of a second', () => {
      click('Select part');
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      click('Loop start +0.1 s');
      expect(startText()).toBe('0:04.10');
      nudgeBy('end', -1);
      expect(endText()).toBe('0:07.00');
      expect(lengthText()).toBe('2.90 s');
    });

    it('follow a drag on the timeline, with the options open', () => {
      click('Select part');
      mockTrack();
      const track = el.querySelector<HTMLElement>('.track')!;
      pointer(track, 'pointerdown', 120);
      pointer(track, 'pointermove', 40);
      pointer(track, 'pointerup', 40);
      expect(startText()).toBe('0:04.00');
      expect(endText()).toBe('0:12.00');
      expect(lengthText()).toBe('8.00 s');
    });

    it('show minutes in a longer recording', () => {
      fixture.destroy();
      fixture = TestBed.createComponent(PracticePlayer);
      fixture.componentRef.setInput('src', SRC);
      render();
      el = fixture.nativeElement;
      video = el.querySelector('video')!;
      media = fakeMedia(video, 200);
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      timeUpdate(65.5);
      press('[');
      expect(startText()).toBe('1:05.50');
      expect(endText()).toBe('3:20.00');
    });

    it('go back to the whole recording with Clear loop', () => {
      timeUpdate(4);
      press('[');
      click('Clear loop');
      expect(startText()).toBe('0:00.00');
      expect(endText()).toBe('0:20.00');
    });

    it('say the same times as the handles', () => {
      timeUpdate(4.25);
      press('[');
      timeUpdate(9.5);
      press(']');
      const handle = (name: string) =>
        el.querySelector(`[role="slider"][aria-label="${name}"]`)!.getAttribute('aria-valuetext');
      expect(handle('Loop start')).toBe(`Loop start ${startText()}`);
      expect(handle('Loop end')).toBe(`Loop end ${endText()}`);
    });

    it('show the saved part when a recording opens', () => {
      fixture.destroy();
      TestBed.inject(LoopStore).save('v1', {
        range: { start: 4.25, end: 9.5 },
        enabled: true,
        pauseSeconds: 0,
        rate: 1,
        muted: false,
      });
      fixture = TestBed.createComponent(PracticePlayer);
      fixture.componentRef.setInput('src', SRC);
      fixture.componentRef.setInput('videoId', 'v1');
      render();
      el = fixture.nativeElement;
      video = el.querySelector('video')!;
      media = fakeMedia(video);
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(startText()).toBe('0:04.25');
      expect(endText()).toBe('0:09.50');
      expect(lengthText()).toBe('5.25 s');
    });

    it('are text only: nothing in the options takes typing', () => {
      expect(el.querySelector('section.options input[type="text"]')).toBeNull();
      expect(el.querySelector('section.options app-time-field')).toBeNull();
    });

    it('are in the group of their edge, named by it', () => {
      const groups = el.querySelectorAll('app-loop-panel .edge[aria-label]');
      expect(groups).toHaveLength(2);
      expect(groups[0].querySelector('output')).toBe(el.querySelector('output[id$="-start"]'));
      expect(groups[1].querySelector('output')).toBe(el.querySelector('output[id$="-end"]'));
      timeUpdate(6);
      press('[');
      expect(groups[0].querySelector('output')!.textContent?.trim()).toBe('0:06.00');
    });
  });

  describe('the popover of keys, in detail', () => {
    const help = () => button('Keyboard shortcuts');
    const pop = () => el.querySelector<HTMLElement>('.shortcuts-pop')!;
    const options = () => fixture.componentInstance.optionsOpen();
    const shortcuts = () => fixture.componentInstance.shortcutsOpen();
    const escape = (target?: EventTarget, init: KeyboardEventInit = {}) =>
      press('Escape', init, target);

    it('has its button first among the extras, named after what it opens', () => {
      const first = el.querySelector('.extras button')!;
      expect(first.getAttribute('aria-label')).toBe('Keyboard shortcuts');
    });

    it('is a dialog with a name that the focus can be put on', () => {
      expect(pop().getAttribute('role')).toBe('dialog');
      expect(pop().getAttribute('aria-label')).toBe('Keyboard shortcuts');
      expect(pop().tabIndex).toBe(-1);
      expect(pop().closest('.stage')).not.toBeNull();
    });

    it('keeps aria-expanded in step with the list', () => {
      click('Keyboard shortcuts');
      expect(help().getAttribute('aria-expanded')).toBe('true');
      escape(pop());
      expect(help().getAttribute('aria-expanded')).toBe('false');
    });

    it('lists every shortcut, with the Esc line and the Options tags on the speed ones', () => {
      click('Keyboard shortcuts');
      const rows = [...pop().querySelectorAll('dl > div')];
      expect(rows).toHaveLength(SHORTCUT_LIST.length);
      const esc = rows.find((row) => row.textContent?.includes('Close the options / this list'))!;
      expect(esc.querySelector('kbd')!.textContent).toBe('Esc');
      expect(esc.querySelector('dt span')).toBeNull();
      const tagged = rows
        .filter((row) => row.querySelector('dt span')?.textContent === '(Select part)')
        .map((row) => row.querySelector('dt')!.textContent!.replace('(Select part)', '').trim());
      expect(tagged).toEqual(['Slower or faster', 'Normal speed']);
    });

    it('is not the folded list of the old Options card', () => {
      expect(el.querySelector('details')).toBeNull();
      expect(el.querySelectorAll('app-shortcut-list')).toHaveLength(1);
    });

    it('opens again after it was closed, with the focus moved into it', () => {
      click('Keyboard shortcuts');
      escape(pop());
      click('Keyboard shortcuts');
      expect(pop().hidden).toBe(false);
      expect(document.activeElement).toBe(pop());
    });

    it('closes with Escape from the page, and the focus goes back to its button', () => {
      click('Keyboard shortcuts');
      const event = escape(document.body);
      expect(event.defaultPrevented).toBe(true);
      expect(shortcuts()).toBe(false);
      expect(document.activeElement).toBe(help());
    });

    it('closes with Escape from elsewhere, and leaves the focus where it is', () => {
      click('Keyboard shortcuts');
      button('Play').focus();
      escape(button('Play'));
      expect(shortcuts()).toBe(false);
      expect(document.activeElement).toBe(button('Play'));
    });

    it('closes with Escape from inside its content', () => {
      click('Keyboard shortcuts');
      escape(pop().querySelector('kbd')!);
      expect(shortcuts()).toBe(false);
      expect(document.activeElement).toBe(help());
    });

    it('leaves the options open and unannounced when Escape closes only the list', () => {
      click('Select part');
      click('Keyboard shortcuts');
      const seen: boolean[] = [];
      fixture.componentInstance.optionsOpenChange.subscribe((open) => seen.push(open));
      escape(pop());
      expect(options()).toBe(true);
      expect(seen).toEqual([]);
      escape(document.body);
      expect(options()).toBe(false);
      expect(seen).toEqual([false]);
    });

    it('closes the list when the focus goes to the options, and Escape then closes those', () => {
      click('Select part');
      click('Keyboard shortcuts');
      button('+1 s pause').focus();
      expect(shortcuts()).toBe(false);
      escape(button('+1 s pause'));
      expect(options()).toBe(false);
    });

    it('stays when a click lands inside it, or on the text of its list', () => {
      click('Keyboard shortcuts');
      pop().querySelector<HTMLElement>('kbd')!.click();
      pop().querySelector<HTMLElement>('dt')!.click();
      render();
      expect(shortcuts()).toBe(true);
    });

    it('is closed once, not closed and opened again, by a click on its own button', () => {
      click('Keyboard shortcuts');
      click('Keyboard shortcuts');
      expect(shortcuts()).toBe(false);
      click('Keyboard shortcuts');
      expect(shortcuts()).toBe(true);
    });

    it('closes by a click on another button of the player', () => {
      click('Keyboard shortcuts');
      click('Back 5 seconds');
      expect(shortcuts()).toBe(false);
    });

    it('closes by a click on the video, and the click still plays', () => {
      click('Keyboard shortcuts');
      video.click();
      render();
      expect(shortcuts()).toBe(false);
      expect(media.play).toHaveBeenCalled();
    });

    it('does nothing for a click when it is closed', () => {
      document.body.click();
      render();
      expect(shortcuts()).toBe(false);
      expect(options()).toBe(false);
    });

    it('is put away, with the options, for a new recording', () => {
      click('Select part');
      click('Keyboard shortcuts');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob8'));
      render();
      expect(pop().hidden).toBe(true);
      expect(shortcuts()).toBe(false);
      expect(help().getAttribute('aria-expanded')).toBe('false');
      expect(options()).toBe(false);
    });
  });

  describe('Escape', () => {
    const options = () => fixture.componentInstance.optionsOpen();

    it('does nothing, and is not prevented, with nothing open', () => {
      const event = press('Escape');
      expect(event.defaultPrevented).toBe(false);
      expect(options()).toBe(false);
      expect(fixture.componentInstance.shortcutsOpen()).toBe(false);
    });

    it('closes the options, and is prevented', () => {
      click('Select part');
      const event = press('Escape');
      expect(event.defaultPrevented).toBe(true);
      expect(options()).toBe(false);
      expect(el.querySelector<HTMLElement>('section.options')!.hidden).toBe(true);
      expect(el.classList.contains('has-options')).toBe(false);
    });

    it('says Options closed to screen readers', () => {
      click('Select part');
      press('Escape');
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toBe('Options closed');
    });

    it('keeps still while a dialog is open over the page: no play, seek or Escape', () => {
      click('Select part');
      const dialog = TestBed.createComponent(ConfirmHost);
      dialog.detectChanges();
      const confirm = TestBed.inject(ConfirmService);
      const answer = vi.fn();
      void confirm.confirm({ title: 'Delete?', message: 'Sure?' }).then(answer);
      dialog.detectChanges();
      press('k');
      expect(media.play).not.toHaveBeenCalled();
      const before = video.currentTime;
      press('ArrowRight');
      expect(video.currentTime).toBe(before);
      const escape = press('Escape');
      dialog.detectChanges();
      expect(escape.defaultPrevented).toBe(true);
      expect(confirm.request()).toBeNull();
      expect(options()).toBe(true);
      dialog.destroy();
    });

    it('moves the focus into the options when they open', () => {
      click('Select part');
      expect(document.activeElement).toBe(el.querySelector('section.options'));
    });

    describe('scrolling the options into view', () => {
      let scrolled: ReturnType<typeof vi.fn<(options?: ScrollIntoViewOptions) => void>>;
      const screen = (desktop: boolean) =>
        ((window as unknown as { matchMedia: unknown }).matchMedia = vi.fn(() => ({
          matches: desktop,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        })));

      beforeEach(() => {
        scrolled = vi.fn<(options?: ScrollIntoViewOptions) => void>();
        el.querySelector<HTMLElement>('section.options')!.scrollIntoView = scrolled;
      });
      afterEach(() => delete (window as unknown as { matchMedia?: unknown }).matchMedia);

      it('brings the card into view on a desktop, where it opens under the picture', () => {
        screen(true);
        click('Select part');
        expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' });
      });

      it('leaves the card to the focus on a phone, and keeps the picture with its timeline in view', () => {
        screen(false);
        const stage = vi.fn<(options?: ScrollIntoViewOptions) => void>();
        el.querySelector<HTMLElement>('.stage')!.scrollIntoView = stage;
        click('Select part');
        expect(scrolled).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(el.querySelector('section.options'));
        expect(stage).toHaveBeenCalledWith({ block: 'nearest' });
      });
    });

    it('puts the focus back on the Options button when it was inside the panel', () => {
      click('Select part');
      button('+1 s pause').focus();
      press('Escape', {}, button('+1 s pause'));
      expect(document.activeElement).toBe(button('Select part'));
      expect(button('Select part').getAttribute('aria-expanded')).toBe('false');
    });

    it('also does that when the focus is on the panel itself', () => {
      click('Select part');
      const panel = el.querySelector<HTMLElement>('section.options')!;
      press('Escape', {}, panel);
      expect(document.activeElement).toBe(button('Select part'));
    });

    it('leaves the focus where it is when it was outside the panel', () => {
      click('Select part');
      button('Back 5 seconds').focus();
      press('Escape', {}, button('Back 5 seconds'));
      expect(document.activeElement).toBe(button('Back 5 seconds'));
    });

    it.each(['text', 'search', 'number'])('is left to a %s field', (type) => {
      click('Select part');
      const field = document.createElement('input');
      field.type = type;
      el.append(field);
      const event = press('Escape', {}, field);
      expect(event.defaultPrevented).toBe(false);
      expect(options()).toBe(true);
    });

    it('is left to a text area', () => {
      click('Select part');
      const area = document.createElement('textarea');
      el.append(area);
      press('Escape', {}, area);
      expect(options()).toBe(true);
    });

    it('is left to a select, which is no text field, so the options close', () => {
      click('Select part');
      const select = document.createElement('select');
      el.append(select);
      press('Escape', {}, select);
      expect(options()).toBe(false);
    });

    it('is left to something that composes text', () => {
      click('Select part');
      press('Escape', { isComposing: true });
      expect(options()).toBe(true);
    });

    it('is left to a handler that already used it', () => {
      click('Select part');
      const target = document.createElement('div');
      el.append(target);
      target.addEventListener('keydown', (e) => e.preventDefault());
      press('Escape', {}, target);
      expect(options()).toBe(true);
    });

    describe('in full screen', () => {
      beforeEach(() =>
        Object.defineProperty(document, 'fullscreenElement', {
          get: () => el,
          configurable: true,
        }),
      );
      afterEach(
        () => delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement,
      );

      it('leaves the options open, for the browser to leave full screen', () => {
        click('Select part');
        const event = press('Escape');
        expect(event.defaultPrevented).toBe(false);
        expect(options()).toBe(true);
      });

      it('leaves the list of keys open too', () => {
        click('Keyboard shortcuts');
        press('Escape');
        expect(fixture.componentInstance.shortcutsOpen()).toBe(true);
      });
    });

    it('closes the options after full screen has ended', () => {
      click('Select part');
      Object.defineProperty(document, 'fullscreenElement', {
        get: () => el,
        configurable: true,
      });
      press('Escape');
      delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement;
      press('Escape');
      expect(options()).toBe(false);
    });

    it('does not play, step or toggle anything else', () => {
      click('Select part');
      press('Escape');
      expect(media.play).not.toHaveBeenCalled();
      expect(video.currentTime).toBe(0);
    });
  });

  describe('the controls in full screen', () => {
    const enter = () => {
      Object.defineProperty(document, 'fullscreenElement', { get: () => el, configurable: true });
      document.dispatchEvent(new Event('fullscreenchange'));
      render();
    };
    const leave = () => {
      delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement;
      document.dispatchEvent(new Event('fullscreenchange'));
      render();
    };
    afterEach(() => leave());

    it('has no Select part button, and closes the options that were open', () => {
      click('Select part');
      expect(fixture.componentInstance.optionsOpen()).toBe(true);
      enter();
      expect(fixture.componentInstance.optionsOpen()).toBe(false);
      expect(button('Select part')).toBeUndefined();
      leave();
      expect(button('Select part')).toBeTruthy();
    });

    it('shows the name of the recording, which the page around it says otherwise', () => {
      const heading = () => el.querySelector('.recording-name')?.textContent;
      fixture.componentRef.setInput('heading', 'Waltz');
      render();
      expect(heading()).toBeUndefined();
      enter();
      expect(heading()).toBe('Waltz');
      fixture.componentRef.setInput('heading', '');
      render();
      expect(heading()).toBeUndefined();
      leave();
    });

    it('keeps the transport, the sound and the timeline', () => {
      enter();
      for (const name of ['Play', 'Back 5 seconds', 'Forward 5 seconds', 'Sound off']) {
        expect(button(name), name).toBeTruthy();
      }
      expect(el.querySelector('.stage app-timeline')).not.toBeNull();
    });
  });

  describe('the button for full screen', () => {
    const phone = HTMLVideoElement.prototype as { webkitEnterFullscreen?: () => void };
    const ofTheVideo = vi.fn();
    const ofThePage = vi.fn(async () => undefined);
    /** A browser is asked for these when the player opens. */
    const openWith = (can: { video: boolean; page: boolean }) => {
      if (can.video) phone.webkitEnterFullscreen = ofTheVideo;
      Object.defineProperty(document, 'fullscreenEnabled', {
        value: can.page,
        configurable: true,
      });
      fixture.destroy();
      fixture = TestBed.createComponent(PracticePlayer);
      fixture.componentRef.setInput('src', SRC);
      render();
      el = fixture.nativeElement;
      if (can.page) el.requestFullscreen = ofThePage;
      video = el.querySelector('video')!;
      media = fakeMedia(video);
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
    };
    beforeEach(() => {
      ofTheVideo.mockClear();
      ofThePage.mockClear();
    });
    afterEach(() => {
      delete phone.webkitEnterFullscreen;
      delete (document as unknown as { fullscreenEnabled?: unknown }).fullscreenEnabled;
    });

    it('opens the player of an iPhone, where only the video can fill the screen', () => {
      openWith({ video: true, page: false });
      click('Full screen');
      press('f');
      expect(ofTheVideo).toHaveBeenCalledTimes(2);
      // The page under it stays as it was, also when the person comes back.
      expect(button('Full screen')).toBeTruthy();
      expect(button('Select part')).toBeTruthy();
    });

    it('shows what was done in that player: played, paused, and without sound', () => {
      openWith({ video: true, page: false });
      click('Full screen');
      video.dispatchEvent(new Event('play'));
      video.muted = true;
      video.dispatchEvent(new Event('volumechange'));
      render();
      expect(button('Pause')).toBeTruthy();
      expect(button('Sound on')).toBeTruthy();
      video.dispatchEvent(new Event('pause'));
      render();
      expect(button('Play')).toBeTruthy();
    });

    it('fills the screen with the whole player where the browser can, for its own controls', () => {
      openWith({ video: true, page: true });
      click('Full screen');
      expect(ofThePage).toHaveBeenCalledTimes(1);
      expect(ofTheVideo).not.toHaveBeenCalled();
    });

    it('is not there where nothing can fill the screen, and F then does no harm', () => {
      openWith({ video: false, page: false });
      expect(button('Full screen')).toBeUndefined();
      expect(() => press('f')).not.toThrow();
    });
  });

  describe('when the controls show', () => {
    const hidden = () => el.classList.contains('is-idle');
    const later = (ms = 3000) => {
      vi.advanceTimersByTime(ms);
      render();
    };
    const stage = () => el.querySelector<HTMLElement>('.stage')!;
    /** jsdom has no PointerEvent; the player reads only the kind of pointer. */
    const touchOrMouse = (kind: 'mouse' | 'touch', type: string, target: Element) => {
      const event = new MouseEvent(type, { bubbles: type !== 'pointerleave', cancelable: true });
      Object.defineProperty(event, 'pointerType', { value: kind });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      target.dispatchEvent(event);
      render();
    };
    /**
     * As the browser does it: the press is on the video, and the click on the stage when a control
     * came under the pointer meanwhile, or when it is in the black round the video.
     */
    const pressAndClick = (kind: 'mouse' | 'touch', on: Element = video, type = 'click') => {
      touchOrMouse(kind, 'pointerdown', on);
      stage().dispatchEvent(new MouseEvent(type, { bubbles: true }));
      render();
    };
    const tap = (on?: Element) => pressAndClick('touch', on);
    const start = () => {
      void video.play();
      render();
    };
    /** Plays the part from 4 to 8 s up to its end, where it waits this long for the next repeat. */
    const countDown = (seconds: number) => {
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      setPause(seconds);
      start();
      timeUpdate(8);
    };
    const count = () => el.querySelector('.is-countdown .count')?.textContent;
    const failure = () => el.querySelector('[role="alert"]');
    const fail = () => {
      video.dispatchEvent(new Event('error'));
      render();
    };
    const inFullscreen = (on: boolean) => {
      Object.defineProperty(document, 'fullscreenElement', {
        get: () => (on ? el : null),
        configurable: true,
      });
      document.dispatchEvent(new Event('fullscreenchange'));
      render();
    };
    afterEach(
      () => delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement,
    );
    beforeEach(() => vi.useFakeTimers());

    it('stay before the first play, however long and wherever the mouse is', () => {
      later(60000);
      expect(hidden()).toBe(false);
      touchOrMouse('mouse', 'pointerleave', stage());
      expect(hidden()).toBe(false);
    });

    it('hide 3 s after the last sign of the person, and not only in full screen', () => {
      start();
      later(2999);
      expect(hidden()).toBe(false);
      later(1);
      expect(hidden()).toBe(true);
    });

    it('hide while paused too, so a position can be looked at', () => {
      start();
      video.pause();
      render();
      later();
      expect(hidden()).toBe(true);
    });

    it('come back for a move of the mouse and for a key of the player, and hide again', () => {
      start();
      later();
      touchOrMouse('mouse', 'pointermove', video);
      expect(hidden()).toBe(false);
      later();
      expect(hidden()).toBe(true);
      press('m');
      expect(hidden()).toBe(false);
      later();
      expect(hidden()).toBe(true);
    });

    it('stay away for a step of one frame, and come back for a step of a second', () => {
      start();
      later();
      const before = video.currentTime;
      press('ArrowRight');
      expect(video.currentTime).toBeGreaterThan(before);
      expect(hidden()).toBe(true);
      press('ArrowLeft');
      expect(hidden()).toBe(true);
      press('ArrowRight', { shiftKey: true });
      expect(hidden()).toBe(false);
    });

    it('stay away for keys that go to the rest of the page', () => {
      start();
      later();
      const field = document.body.appendChild(document.createElement('textarea'));
      press('m', {}, field);
      press('x');
      field.remove();
      expect(hidden()).toBe(true);
      expect(video.muted).toBe(false);
    });

    it('come back in full screen for any key: there is nothing else to use it', () => {
      Object.defineProperty(document, 'fullscreenElement', { get: () => el, configurable: true });
      document.dispatchEvent(new Event('fullscreenchange'));
      start();
      later();
      expect(hidden()).toBe(true);
      press('x');
      expect(hidden()).toBe(false);
      delete (document as unknown as { fullscreenElement?: unknown }).fullscreenElement;
      later();
      document.dispatchEvent(new Event('fullscreenchange'));
      render();
      expect(hidden()).toBe(false);
    });

    it('hide at once when the mouse leaves the picture, but not when a finger lets go', () => {
      start();
      touchOrMouse('touch', 'pointerleave', stage());
      expect(hidden()).toBe(false);
      touchOrMouse('mouse', 'pointerleave', stage());
      expect(hidden()).toBe(true);
    });

    it('stay while the list of keys is open, and get their 3 s again after it', () => {
      start();
      click('Keyboard shortcuts');
      later(20000);
      expect(hidden()).toBe(false);
      press('Escape');
      later(2999);
      expect(hidden()).toBe(false);
      later(1);
      expect(hidden()).toBe(true);
    });

    it('stay while the thumb is held, and get their 3 s again when it is let go', () => {
      mockTrack();
      start();
      pointer(thumb(), 'pointerdown', 100);
      later(20000);
      expect(hidden()).toBe(false);
      pointer(thumb(), 'pointerup', 100);
      later(2999);
      expect(hidden()).toBe(false);
      later(1);
      expect(hidden()).toBe(true);
    });

    it('give up the middle of the picture while something is held on the timeline', () => {
      mockTrack();
      const layer = el.querySelector('.controls')!;
      expect(layer.classList.contains('is-dragging')).toBe(false);
      pointer(thumb(), 'pointerdown', 100);
      expect(layer.classList.contains('is-dragging')).toBe(true);
      pointer(thumb(), 'pointerup', 100);
      expect(layer.classList.contains('is-dragging')).toBe(false);
      pointer(thumb(), 'pointerdown', 100);
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      expect(layer.classList.contains('is-dragging')).toBe(false);
    });

    it('stay for a recording that fails while the thumb is held, and letting go does nothing', () => {
      mockTrack();
      start();
      video.pause();
      pointer(thumb(), 'pointerdown', 100);
      fail();
      media.play.mockClear();
      pointer(thumb(), 'pointerup', 60);
      // The drag ended over the picture, beside Try again.
      stage().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      later(20000);
      expect(failure()).not.toBeNull();
      expect(media.load).not.toHaveBeenCalled();
      expect(media.play).not.toHaveBeenCalled();
      expect(hidden()).toBe(false);
      click('Try again');
      later(20000);
      expect(hidden()).toBe(false);
    });

    describe('with the message of a failure', () => {
      const seek = (target: Element, from: number, to: number) => {
        pointer(target, 'pointerdown', from);
        if (to !== from) pointer(target, 'pointermove', to);
        pointer(target, 'pointerup', to);
      };
      beforeEach(() => mockTrack());

      it('stay when the thumb is let go that was taken while it played', () => {
        start();
        pointer(thumb(), 'pointerdown', 100);
        expect(media.pause).toHaveBeenCalledTimes(1);
        fail();
        media.play.mockClear();
        pointer(thumb(), 'pointermove', 150);
        pointer(thumb(), 'pointerup', 150);
        expect(media.play).not.toHaveBeenCalled();
        expect(failure()).not.toBeNull();
        later(20000);
        expect(hidden()).toBe(false);
      });

      it('stay for a tap and a drag on the timeline, though the video never said it stopped', () => {
        for (const [target, from, to] of [
          [el.querySelector('.track')!, 60, 60],
          [el.querySelector('.track')!, 60, 120],
          [thumb(), 120, 160],
        ] as const) {
          void video.play();
          media.play.mockClear();
          fail();
          seek(target, from, to);
          expect(media.play, `${from} to ${to}`).not.toHaveBeenCalled();
          expect(failure(), `${from} to ${to}`).not.toBeNull();
        }
      });

      it('stay when something else asks a broken video to play', () => {
        Object.defineProperty(video, 'error', { get: () => ({ code: 2 }), configurable: true });
        fail();
        // The browser says `play` at once, and nothing after it.
        video.dispatchEvent(new Event('play'));
        later(20000);
        expect(failure()).not.toBeNull();
        expect(hidden()).toBe(false);
      });
    });

    it('stay when the recording fails', () => {
      start();
      later();
      video.dispatchEvent(new Event('error'));
      render();
      later(20000);
      expect(hidden()).toBe(false);
    });

    describe('until the recording has arrived', () => {
      const ring = () => el.querySelector('.overlay.is-loading .spinner');
      const says = () => el.querySelector('.loading-status')!.textContent;
      /** What the browser says about a load: its length and how much of it is there. */
      const report = (type: string, duration: number, readyState: number) => {
        Object.defineProperty(video, 'duration', { get: () => duration, configurable: true });
        Object.defineProperty(video, 'readyState', { get: () => readyState, configurable: true });
        video.dispatchEvent(new Event(type));
        render();
      };

      it('stay after Try again, with the ring, though it had played before', () => {
        start();
        fail();
        click('Try again');
        // A reload first says that the length is gone.
        report('durationchange', NaN, 0);
        expect(ring()).not.toBeNull();
        expect(says()).toBe('Loading');
        later(20000);
        expect(hidden()).toBe(false);
        expect(button('Play')).toBeTruthy();
        expect(button('Pause')).toBeUndefined();

        report('loadedmetadata', 20, 1);
        expect(ring()).toBeNull();
        expect(says()).toBe('');
        // It is back at its first picture, as when it was opened.
        later(20000);
        expect(hidden()).toBe(false);
        // The video stopped itself when it was loaded again.
        media = fakeMedia(video);
        start();
        later();
        expect(hidden()).toBe(true);
      });

      it('stay for Play on one that never loads, first and after Try again', () => {
        const wait = () => {
          report('durationchange', NaN, 0);
          media = fakeMedia(video, NaN);
          click('Play');
          expect(media.play).toHaveBeenCalledTimes(1);
          later(20000);
          expect(hidden()).toBe(false);
          expect(ring()).not.toBeNull();
        };
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        wait();
        fail();
        click('Try again');
        wait();
        report('loadedmetadata', 20, 1);
        later(2999);
        expect(hidden()).toBe(false);
        later(1);
        expect(hidden()).toBe(true);
      });

      it('hide in one whose length is never known', () => {
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'live'));
        render();
        media = fakeMedia(video, Infinity);
        report('loadedmetadata', Infinity, 1);
        expect(ring()).toBeNull();
        start();
        later();
        expect(hidden()).toBe(true);
      });
    });

    it('come back at the end of the recording, but not when a part starts again there', () => {
      start();
      later();
      video.dispatchEvent(new Event('ended'));
      render();
      expect(hidden()).toBe(false);

      timeUpdate(15);
      press('[');
      later();
      expect(hidden()).toBe(true);
      video.dispatchEvent(new Event('ended'));
      render();
      expect(hidden()).toBe(true);
    });

    it('stay again for the next recording until it plays', () => {
      start();
      later();
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      later(20000);
      expect(hidden()).toBe(false);
      // Loaded, which on its own is no reason to hide them. The browser stops the old one itself.
      video.pause();
      video.dispatchEvent(new Event('loadedmetadata'));
      later(20000);
      expect(hidden()).toBe(false);
      start();
      later();
      expect(hidden()).toBe(true);
    });

    describe('and another recording comes', () => {
      const next = () => {
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        // The browser stops the old one itself, and says how long the new one is.
        video.pause();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
      };

      it('stay in full screen too until it plays, and are those of full screen', () => {
        inFullscreen(true);
        start();
        later();
        expect(hidden()).toBe(true);
        next();
        later(20000);
        expect(hidden()).toBe(false);
        expect(button('Select part')).toBeUndefined();
        start();
        later();
        expect(hidden()).toBe(true);
      });

      it('owe nothing to a thumb that is still held: it does not play or stop the new one', () => {
        mockTrack();
        start();
        pointer(thumb(), 'pointerdown', 100);
        next();
        media.play.mockClear();
        timeUpdate(3);
        expect(el.querySelector('.clock')?.textContent).toContain('0:03.0');
        pointer(thumb(), 'pointerup', 100);
        expect(media.play).not.toHaveBeenCalled();
        start();
        later();
        expect(hidden()).toBe(true);
      });
    });

    it('let a countdown go on into full screen and out of it, and play the next repeat on time', () => {
      countDown(3);
      media.play.mockClear();
      later(1000);
      inFullscreen(true);
      expect(count()).toBe('2');
      pressAndClick('mouse');
      expect(count()).toBe('2');
      later(1000);
      inFullscreen(false);
      expect(count()).toBe('1');
      expect(media.play).not.toHaveBeenCalled();
      later(1000);
      expect(count()).toBeUndefined();
      expect(media.play).toHaveBeenCalledTimes(1);
    });

    it('leave no timer behind when the player goes away', () => {
      start();
      fixture.destroy();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('take the timers of a countdown and of the ring with them, and play nothing after it', () => {
      countDown(3);
      video.dispatchEvent(new Event('waiting'));
      render();
      media.play.mockClear();
      fixture.destroy();
      expect(vi.getTimerCount()).toBe(0);
      expect(media.play).not.toHaveBeenCalled();
    });

    it('leave the ring of a slow connection in view when they hide; a short wait shows none', () => {
      const ring = () => el.querySelector('.is-waiting .spinner');
      start();
      later();
      video.dispatchEvent(new Event('waiting'));
      later(299);
      expect(ring()).toBeNull();
      video.dispatchEvent(new Event('canplay'));
      later(1000);
      expect(ring()).toBeNull();
      video.dispatchEvent(new Event('waiting'));
      later(300);
      expect(hidden()).toBe(true);
      expect(ring()).not.toBeNull();
      expect(ring()!.closest('.controls')).toBeNull();
      video.dispatchEvent(new Event('playing'));
      render();
      expect(ring()).toBeNull();
    });

    describe('a click and a tap on the picture', () => {
      it('plays and pauses with a mouse, and leaves the controls in view', () => {
        start();
        later();
        expect(hidden()).toBe(true);
        pressAndClick('mouse');
        expect(media.pause).toHaveBeenCalledTimes(1);
        expect(hidden()).toBe(false);
      });

      it('does nothing for a button that is pressed and left', () => {
        start();
        pressAndClick('mouse', button('Sound off'));
        expect(media.pause).not.toHaveBeenCalled();
        expect(video.muted).toBe(false);
      });

      it('does nothing for a press on a timeline that is still loading, let go on the picture', () => {
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        // The last press before it was on the picture.
        touchOrMouse('mouse', 'pointerdown', video);
        for (const target of [el.querySelector('.track')!, thumb()]) {
          pressAndClick('mouse', target);
          expect(media.play, target.className).not.toHaveBeenCalled();
        }
        pressAndClick('mouse');
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('does one thing for a click on a button over the picture', () => {
        start();
        touchOrMouse('mouse', 'pointerdown', video);
        click('Sound off');
        expect(video.muted).toBe(true);
        expect(media.pause).not.toHaveBeenCalled();
      });

      it('works in the black round the picture too', () => {
        start();
        tap(stage());
        expect(hidden()).toBe(true);
        tap(stage());
        expect(hidden()).toBe(false);
        pressAndClick('mouse', stage());
        expect(media.pause).toHaveBeenCalledTimes(1);
      });

      it('shows and hides the controls with a finger, and never plays or pauses', () => {
        start();
        media.play.mockClear();
        later();
        tap();
        expect(hidden()).toBe(false);
        tap();
        expect(hidden()).toBe(true);
        tap();
        expect(hidden()).toBe(false);
        expect(media.play).not.toHaveBeenCalled();
        expect(media.pause).not.toHaveBeenCalled();
      });

      it('plays with a mouse before the length is known, and does nothing with a finger', () => {
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'slow'));
        render();
        tap();
        expect(hidden()).toBe(false);
        expect(media.play).not.toHaveBeenCalled();
        pressAndClick('mouse');
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('leaves the controls alone for a finger that scrolls the page over the picture', () => {
        start();
        later();
        touchOrMouse('touch', 'pointerdown', video);
        touchOrMouse('touch', 'pointermove', video);
        expect(hidden()).toBe(true);
      });

      describe('that is double', () => {
        const enter = vi.fn(async () => undefined);
        const leave = vi.fn(async () => undefined);
        const inFullscreen = (on: boolean) =>
          Object.defineProperty(document, 'fullscreenElement', {
            get: () => (on ? el : null),
            configurable: true,
          });
        beforeEach(() => {
          enter.mockClear();
          leave.mockClear();
          el.requestFullscreen = enter;
          document.exitFullscreen = leave;
          Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
          fixture.componentInstance.canFullscreen.set(true);
        });
        afterEach(() => {
          for (const name of ['fullscreenElement', 'fullscreenEnabled', 'exitFullscreen']) {
            delete (document as unknown as Record<string, unknown>)[name];
          }
        });

        it('goes to full screen and back with a mouse', () => {
          pressAndClick('mouse', video, 'dblclick');
          expect(enter).toHaveBeenCalledTimes(1);
          inFullscreen(true);
          pressAndClick('mouse', video, 'dblclick');
          expect(leave).toHaveBeenCalledTimes(1);
          expect(enter).toHaveBeenCalledTimes(1);
        });

        it('does during a countdown too, which goes on', () => {
          timeUpdate(4);
          press('[');
          timeUpdate(8);
          press(']');
          click('Select part');
          setPause(5);
          start();
          timeUpdate(8);
          for (const type of ['click', 'click', 'dblclick']) pressAndClick('mouse', video, type);
          expect(enter).toHaveBeenCalledTimes(1);
          expect(el.querySelector('.is-countdown')).not.toBeNull();
          later();
          tap();
          expect(hidden()).toBe(false);
          tap();
          expect(hidden()).toBe(true);
          expect(el.querySelector('.is-countdown')).not.toBeNull();
        });

        it('does not for two taps, on a button, or where there is no full screen', () => {
          pressAndClick('touch', video, 'dblclick');
          pressAndClick('mouse', button('Sound off'), 'dblclick');
          fixture.componentInstance.canFullscreen.set(false);
          pressAndClick('mouse', video, 'dblclick');
          expect(enter).not.toHaveBeenCalled();
        });
      });
    });

    describe('with Select part open', () => {
      it('hide as usual; the class that keeps the timeline in view is there', () => {
        start();
        click('Select part');
        later();
        expect(hidden()).toBe(true);
        expect(el.classList.contains('has-options')).toBe(true);
      });

      it('come back with the timeline, for their full time, when Escape closes it', () => {
        start();
        click('Select part');
        // Not in the options: from there it would go to a button, and bring them back itself.
        (document.activeElement as HTMLElement).blur();
        later();
        expect(hidden()).toBe(true);
        press('Escape');
        expect(el.classList.contains('has-options')).toBe(false);
        expect(hidden()).toBe(false);
        later(2999);
        expect(hidden()).toBe(false);
        later(1);
        expect(hidden()).toBe(true);
      });

      it('stay away while the arrows move an edge or step frames on the timeline', () => {
        mockTrack();
        start();
        click('Select part');
        const handle = el.querySelector<HTMLElement>('[role="slider"][aria-label="Loop end"]')!;
        for (const target of [handle, thumb()]) {
          pointer(target, 'pointerdown', 100);
          pointer(target, 'pointerup', 100);
          later();
          expect(hidden()).toBe(true);
          const end = handle.getAttribute('aria-valuenow');
          const time = video.currentTime;
          press('ArrowLeft', {}, target);
          expect(hidden(), target.className).toBe(true);
          if (target === handle) expect(handle.getAttribute('aria-valuenow')).not.toBe(end);
          else expect(video.currentTime).toBeLessThan(time);
        }
      });

      it('leave the focus on a handle, which the arrows go on moving', () => {
        mockTrack();
        start();
        click('Select part');
        const handle = el.querySelector<HTMLElement>('[role="slider"][aria-label="Loop end"]')!;
        pointer(handle, 'pointerdown', 100);
        pointer(handle, 'pointerup', 100);
        expect(document.activeElement).toBe(handle);
        later();
        expect(hidden()).toBe(true);
        expect(document.activeElement).toBe(handle);
      });
    });

    describe('and a loop that starts again, with the keyboard focus on a control', () => {
      /** As in a browser: the `play` event, and the end of the promise, come after the call. */
      const playsLater = () => {
        let paused = true;
        Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });
        video.pause = () => {
          paused = true;
          video.dispatchEvent(new Event('pause'));
        };
        video.play = vi.fn(() => {
          paused = false;
          return new Promise<void>((resolve) =>
            setTimeout(() => {
              video.dispatchEvent(new Event('play'));
              resolve();
            }, 50),
          );
        });
      };
      /** Everything the controls and the middle button were, in steps of 10 ms. */
      const watch = async (ms: number) => {
        const seen = new Set<string>();
        for (let i = 0; i < ms; i += 10) {
          await vi.advanceTimersByTimeAsync(10);
          render();
          seen.add(hidden() ? 'hidden' : 'shown');
          if (!el.querySelector('.is-countdown')) seen.add(button('Pause') ? 'Pause' : 'Play');
        }
        return [...seen].sort();
      };
      beforeEach(() => {
        playsLater();
        timeUpdate(4);
        press('[');
      });

      it('leaves them hidden after a countdown', async () => {
        timeUpdate(8);
        press(']');
        click('Select part');
        setPause(2);
        press('Tab');
        button('Sound off').focus();
        press('k');
        await watch(3100);
        expect(hidden()).toBe(true);
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        expect(await watch(2500)).toEqual(['Pause', 'hidden']);
        expect(document.activeElement).toBe(button('Sound off'));
      });

      it('lets them go during a countdown: the loop goes on, though the video stands', async () => {
        timeUpdate(8);
        press(']');
        setPause(9);
        press('k');
        await watch(100);
        timeUpdate(8);
        press('Tab');
        button('Sound off').focus();
        render();
        expect(hidden()).toBe(false);
        await watch(3100);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        expect(hidden()).toBe(true);
      });

      it('leaves them hidden where the part ends with the recording, without a pause', async () => {
        press('Tab');
        button('Sound off').focus();
        press('k');
        await watch(3100);
        expect(hidden()).toBe(true);
        Object.defineProperty(video, 'ended', { get: () => true, configurable: true });
        video.pause();
        expect(await watch(20)).toEqual(['Pause', 'hidden']);
        video.dispatchEvent(new Event('ended'));
        Object.defineProperty(video, 'ended', { get: () => false, configurable: true });
        expect(await watch(300)).toEqual(['Pause', 'hidden']);
        expect(video.currentTime).toBe(4);
        expect(fixture.componentInstance.playing()).toBe(true);
      });

      it('shows Play after Pause in a countdown at the end of the recording', async () => {
        click('Select part');
        setPause(3);
        press('k');
        await watch(100);
        Object.defineProperty(video, 'ended', { get: () => true, configurable: true });
        video.pause();
        video.dispatchEvent(new Event('ended'));
        Object.defineProperty(video, 'ended', { get: () => false, configurable: true });
        render();
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        click('Pause');
        await watch(20);
        expect(button('Play')).toBeTruthy();
      });

      it('shows Play when the browser refuses the next repeat', async () => {
        press('k');
        await watch(100);
        video.play = vi.fn(() => Promise.reject(new Error('refused')));
        Object.defineProperty(video, 'ended', { get: () => true, configurable: true });
        video.pause();
        video.dispatchEvent(new Event('ended'));
        await watch(20);
        expect(video.play).toHaveBeenCalledTimes(1);
        expect(button('Play')).toBeTruthy();
      });
    });

    describe('and the focus', () => {
      it('is dropped with them when a click left it there, so Space plays again', () => {
        start();
        const sound = button('Sound off');
        touchOrMouse('mouse', 'pointerdown', sound);
        sound.focus();
        sound.click();
        render();
        later();
        expect(hidden()).toBe(true);
        expect(document.activeElement).toBe(document.body);
      });

      it('brings them back when the Tab key comes to one of them, also after a mouse', () => {
        pressAndClick('mouse');
        later();
        expect(hidden()).toBe(true);
        press('Tab');
        button('Sound off').focus();
        render();
        expect(hidden()).toBe(false);
      });

      it('holds them while paused, from the keyboard, and lets them go while playing', () => {
        start();
        press('Tab');
        button('Sound off').focus();
        later(20000);
        expect(hidden()).toBe(true);
        expect(document.activeElement).toBe(button('Sound off'));
        press('k');
        later(20000);
        expect(hidden()).toBe(false);
        button('Sound off').blur();
        render();
        later();
        expect(hidden()).toBe(true);
      });

      it('leaves Space to the video and Enter to nothing while they are hidden', () => {
        start();
        press('Tab');
        const sound = button('Sound off');
        sound.focus();
        later();
        expect(hidden()).toBe(true);

        const enter = press('Enter', {}, sound);
        expect(enter.defaultPrevented).toBe(true);
        expect(hidden()).toBe(false);
        expect(media.pause).not.toHaveBeenCalled();

        later();
        const space = press(' ', {}, sound);
        expect(space.defaultPrevented).toBe(true);
        expect(media.pause).toHaveBeenCalledTimes(1);
        expect(hidden()).toBe(false);
        // Held, with the button in view again; and let go, which presses it in some browsers.
        expect(press(' ', { repeat: true }, sound).defaultPrevented).toBe(true);
        const up = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
        sound.dispatchEvent(up);
        expect(up.defaultPrevented).toBe(true);
        expect(media.pause).toHaveBeenCalledTimes(1);

        expect(press(' ', {}, sound).defaultPrevented).toBe(false);
        expect(press('Enter', {}, sound).defaultPrevented).toBe(false);
      });

      it('plays or pauses once with Space on the timeline, which has keys of its own', () => {
        timeUpdate(4);
        press('[');
        const handle = el.querySelector<HTMLElement>('[role="slider"][aria-label="Loop start"]')!;
        for (const target of [thumb(), handle]) {
          for (const away of [false, true]) {
            start();
            press('Tab');
            target.focus();
            if (away) later();
            expect(hidden()).toBe(away);
            media.pause.mockClear();
            expect(press(' ', {}, target).defaultPrevented).toBe(true);
            expect(media.pause, `${target.className}, hidden: ${away}`).toHaveBeenCalledTimes(1);
            expect(video.paused).toBe(true);
          }
        }
      });

      it('stays in the middle when the countdown takes the place of Play, and gives it back', () => {
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        click('Select part');
        setPause(3);
        button('Play').focus();
        click('Play');
        timeUpdate(8);
        expect(document.activeElement).toBe(el.querySelector('.is-countdown .is-pause'));
        press('Enter', {}, document.activeElement!);
        (document.activeElement as HTMLElement).click();
        render();
        expect(el.querySelector('.is-countdown')).toBeNull();
        expect(document.activeElement).toBe(button('Play'));
      });
    });
  });

  describe('optionsOpenChange', () => {
    let seen: boolean[];
    beforeEach(() => {
      seen = [];
      fixture.componentInstance.optionsOpenChange.subscribe((open) => seen.push(open));
    });

    it('says true when the options open and false when the button closes them', () => {
      click('Select part');
      click('Select part');
      expect(seen).toEqual([true, false]);
    });

    it('says false when Escape closes them', () => {
      click('Select part');
      press('Escape');
      expect(seen).toEqual([true, false]);
    });

    it('says nothing for Escape with nothing open, or for the list of keys', () => {
      press('Escape');
      click('Keyboard shortcuts');
      press('Escape');
      expect(seen).toEqual([]);
    });

    it('says false when a new recording opens while they were open', () => {
      click('Select part');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob5'));
      render();
      expect(seen).toEqual([true, false]);
      expect(fixture.componentInstance.optionsOpen()).toBe(false);
    });

    it('says nothing for a new recording when they were closed, nor at the first render', () => {
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob5'));
      render();
      expect(seen).toEqual([]);
    });

    it('says what it says once per change, however often the same state is asked for', () => {
      click('Select part');
      press('Escape');
      press('Escape');
      expect(seen).toEqual([true, false]);
    });
  });

  describe('a drag inside the loop part', () => {
    const SAVED: SavedSettings = {
      range: { start: 4, end: 8 },
      enabled: true,
      pauseSeconds: 0,
      rate: 1,
      muted: false,
    };
    const store = () => TestBed.inject(LoopStore);
    const state = () => fixture.componentInstance;
    const band = () => el.querySelector<HTMLElement>('.loop-part')!;
    const track = () => el.querySelector<HTMLElement>('.track')!;
    const readouts = () =>
      [...el.querySelectorAll('app-loop-panel .edge[aria-label] output')].map((o) => o.textContent);
    const openPlayer = (optionsOpen: boolean) => {
      fixture.destroy();
      store().save('v1', SAVED);
      fixture = TestBed.createComponent(PracticePlayer);
      fixture.componentRef.setInput('src', SRC);
      fixture.componentRef.setInput('videoId', 'v1');
      render();
      el = fixture.nativeElement;
      video = el.querySelector('video')!;
      media = fakeMedia(video);
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      mockTrack();
      if (optionsOpen) click('Select part');
    };

    describe.each([false, true])('with the options open: %s', (optionsOpen) => {
      beforeEach(() => openPlayer(optionsOpen));

      it('scrubs, and leaves the part, its readouts and the store alone', () => {
        const before = readouts();
        const save = vi.spyOn(store(), 'save');
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 130);
        pointer(track(), 'pointermove', 20);
        pointer(track(), 'pointerup', 20);
        expect(video.currentTime).toBe(2);
        expect(state().loopRange()).toEqual({ start: 4, end: 8 });
        expect(state().loopEnabled()).toBe(true);
        expect(state().rangeChosen()).toBe(true);
        expect(readouts()).toEqual(before);
        expect(save).not.toHaveBeenCalled();
        expect(store().get('v1')).toEqual(SAVED);
      });

      it('says nothing about the loop to screen readers', () => {
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 100);
        pointer(track(), 'pointerup', 100);
        expect(el.querySelector('[aria-live="polite"]')?.textContent).not.toContain('Loop on');
      });

      it('pauses while it is held and plays on when let go, if it was playing', () => {
        void video.play();
        render();
        media.pause.mockClear();
        media.play.mockClear();
        pointer(band(), 'pointerdown', 60);
        expect(media.pause).toHaveBeenCalledTimes(1);
        pointer(track(), 'pointermove', 100);
        expect(media.play).not.toHaveBeenCalled();
        pointer(track(), 'pointerup', 100);
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('stays paused when it was paused', () => {
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 100);
        pointer(track(), 'pointerup', 100);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('plays on once only, though the browser also reports the lost capture', () => {
        void video.play();
        render();
        media.play.mockClear();
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 100);
        pointer(track(), 'pointerup', 100);
        pointer(track(), 'lostpointercapture', 100);
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('plays on from a cancelled drag too', () => {
        void video.play();
        render();
        media.play.mockClear();
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 100);
        pointer(track(), 'pointercancel', 100);
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('does not bounce back at the end of the loop until it is let go', () => {
        video.currentTime = 6;
        void video.play();
        render();
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 150);
        timeUpdate(15);
        expect(video.currentTime).toBe(15);
        pointer(track(), 'pointerup', 150);
        timeUpdate(15);
        expect(video.currentTime).toBe(4);
      });

      it('shows the scrubbed position on the clock and the thumb meanwhile', () => {
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 120);
        expect(state().time()).toBe(12);
        expect(el.querySelector('.clock')!.textContent).toContain('0:12.0');
        timeUpdate(5);
        expect(state().time()).toBe(12);
        pointer(track(), 'pointerup', 120);
      });

      it('ends the wait of a countdown', () => {
        vi.useFakeTimers();
        const pause = el.querySelector('output.pause-value');
        click('Select part');
        click('+1 s pause');
        click('+1 s pause');
        expect(pause).not.toBeNull();
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        pointer(band(), 'pointerdown', 60);
        expect(el.querySelector('.is-countdown')).toBeNull();
        pointer(track(), 'pointerup', 60);
        media.play.mockClear();
        vi.advanceTimersByTime(5000);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('goes to the point for a tap inside the part, and keeps the loop and the store', () => {
        const save = vi.spyOn(store(), 'save');
        pointer(band(), 'pointerdown', 70);
        pointer(track(), 'pointerup', 70);
        expect(video.currentTime).toBe(7);
        expect(state().loopRange()).toEqual({ start: 4, end: 8 });
        expect(save).not.toHaveBeenCalled();
      });

      it('goes to the point for a tap that wobbles under 6 px, and not for the wobble', () => {
        pointer(band(), 'pointerdown', 70);
        pointer(track(), 'pointermove', 74);
        pointer(track(), 'pointerup', 74);
        expect(video.currentTime).toBe(7);
      });

      it('goes on playing from the point of a tap, if it was playing', () => {
        void video.play();
        render();
        media.play.mockClear();
        pointer(band(), 'pointerdown', 70);
        pointer(track(), 'pointerup', 70);
        expect(video.currentTime).toBe(7);
        expect(media.play).toHaveBeenCalledTimes(1);
      });

      it('stays inside the recording on both sides', () => {
        pointer(band(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 9999);
        expect(video.currentTime).toBe(20);
        pointer(track(), 'pointermove', -9999);
        expect(video.currentTime).toBe(0);
        pointer(track(), 'pointerup', -9999);
        expect(state().loopRange()).toEqual({ start: 4, end: 8 });
      });

      it(
        optionsOpen
          ? 'chooses a new part when the drag starts on the empty track'
          : 'chooses no part from the empty track with the options closed: it scrubs',
        () => {
          pointer(track(), 'pointerdown', 150);
          pointer(track(), 'pointermove', 100);
          pointer(track(), 'pointerup', 100);
          if (optionsOpen) {
            expect(state().loopRange()).toEqual({ start: 10, end: 15 });
            expect(store().get('v1')?.range).toEqual({ start: 10, end: 15 });
          } else {
            expect(state().loopRange()).toEqual({ start: 4, end: 8 });
            expect(video.currentTime).toBe(10);
            expect(store().get('v1')).toEqual(SAVED);
          }
          expect(state().loopEnabled()).toBe(true);
        },
      );

      it(
        optionsOpen
          ? 'does not scrub from the empty track: the video does not pause'
          : 'scrubs from the empty track, so the video pauses while it is held',
        () => {
          void video.play();
          render();
          media.pause.mockClear();
          pointer(track(), 'pointerdown', 150);
          if (optionsOpen) expect(media.pause).not.toHaveBeenCalled();
          else expect(media.pause).toHaveBeenCalledTimes(1);
          pointer(track(), 'pointerup', 150);
        },
      );

      it('keeps the handles, which still change the part', () => {
        const start = el.querySelector<HTMLElement>('[role="slider"][aria-label="Loop start"]')!;
        pointer(start, 'pointerdown', 40);
        pointer(track(), 'pointermove', 60);
        pointer(track(), 'pointerup', 60);
        expect(state().loopRange()).toEqual({ start: 6, end: 8 });
        expect(readouts()[0]).toMatch(/^0:06\./);
      });
    });

    describe('when no part is chosen', () => {
      beforeEach(() => {
        openPlayer(false);
        press('l');
      });

      it('has no part to press: a drag with the options closed scrubs', () => {
        expect(el.querySelector('.loop-part')).toBeNull();
        pointer(track(), 'pointerdown', 60);
        pointer(track(), 'pointermove', 100);
        pointer(track(), 'pointerup', 100);
        expect(video.currentTime).toBe(10);
        expect(state().rangeChosen()).toBe(false);
        expect(state().loopEnabled()).toBe(false);
      });

      it('has no part to press, so a tap goes to the point', () => {
        pointer(track(), 'pointerdown', 60);
        pointer(track(), 'pointerup', 60);
        expect(video.currentTime).toBe(6);
        expect(state().loopEnabled()).toBe(false);
      });
    });
  });

  it('no longer has the helpers of moving a loop, or of the quick loop', async () => {
    const loop = await import('../../../shared/playback/practice-loop');
    for (const name of ['moveLoop', 'loopFrom', 'QUICK_LOOP_SECONDS', 'isInLoop']) {
      expect(name in loop, name).toBe(false);
    }
  });

  it('lists the keyboard shortcuts in the popover', () => {
    const list = el.querySelector('.shortcuts-pop .shortcuts')!;
    expect(list.textContent).toContain('One frame back or forward');
  });
});
