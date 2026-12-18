import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LoopStore, SavedSettings } from '../../../shared/playback/loop-store';
import { PracticePlayer } from './practice-player';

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

    it('plays and pauses when the picture is clicked', () => {
      video.click();
      expect(media.play).toHaveBeenCalled();
    });

    it('shows the position and the length', () => {
      timeUpdate(12.3);
      expect(el.querySelector('.clock')?.textContent).toContain('0:12.3');
      expect(el.querySelector('.clock')?.textContent).toContain('/ 0:20.0');
      const slider = el.querySelector<HTMLInputElement>('input.position')!;
      expect(slider.getAttribute('aria-valuetext')).toBe('0:12.3 of 0:20.0');
    });

    it('seeks with the position slider', () => {
      const slider = el.querySelector<HTMLInputElement>('input.position')!;
      slider.value = '7.5';
      slider.dispatchEvent(new Event('input'));
      render();
      expect(video.currentTime).toBe(7.5);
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
    it('pauses and goes one frame forward and back', () => {
      void video.play();
      click('One frame forward');
      expect(media.pause).toHaveBeenCalled();
      expect(video.currentTime).toBeCloseTo(1.5 / 30);
      click('One frame back');
      expect(video.currentTime).toBeCloseTo(0.5 / 30);
    });

    it('steps frames with the arrows and seconds with Shift', () => {
      timeUpdate(5);
      press('ArrowRight', { shiftKey: true });
      expect(video.currentTime).toBe(6);
      press('ArrowLeft');
      expect(video.currentTime).toBeCloseTo(179.5 / 30);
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
      const slider = el.querySelector<HTMLInputElement>('input.position')!;
      press('PageUp', {}, slider);
      expect(video.currentTime).toBe(15);
      press('PageDown', {}, slider);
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
    beforeEach(() => click('Options'));
    const select = () => el.querySelector<HTMLSelectElement>('select[aria-label="Speed"]')!;

    it('starts at normal speed and keeps the pitch', () => {
      expect(select().value).toBe('1');
      expect(video.playbackRate).toBe(1);
      expect(video.preservesPitch).toBe(true);
    });

    it('goes slower and faster in small steps', () => {
      click('Slower');
      expect(video.playbackRate).toBe(0.95);
      click('Faster');
      click('Faster');
      expect(video.playbackRate).toBe(1.05);
      expect(select().value).toBe('1.05');
    });

    it('takes one of the common speeds', () => {
      select().value = '0.5';
      select().dispatchEvent(new Event('change'));
      render();
      expect(video.playbackRate).toBe(0.5);
      expect(video.defaultPlaybackRate).toBe(0.5);
    });

    it('goes back to normal speed', () => {
      click('Slower');
      click('Reset speed');
      expect(video.playbackRate).toBe(1);
      expect(button('Reset speed').getAttribute('aria-disabled')).toBe('true');
    });

    it('changes with the keys and says so', () => {
      press('-');
      press('-');
      expect(video.playbackRate).toBe(0.9);
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Speed 0.9x');
      press('r');
      expect(video.playbackRate).toBe(1);
    });

    it('stays between the limits', () => {
      for (let i = 0; i < 40; i++) press('+');
      expect(video.playbackRate).toBe(2);
      expect(button('Faster').getAttribute('aria-disabled')).toBe('true');
    });

    it('is normal again when the next recording opens', () => {
      click('Slower');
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
      expect(select().value).toBe('1.5');
    });
  });

  describe('loop', () => {
    beforeEach(() => click('Options'));
    const switchBox = () => el.querySelector<HTMLInputElement>('input[role="switch"]')!;
    const play = () => {
      void video.play();
      render();
    };

    it('is off at first and covers the whole recording', () => {
      expect(String(switchBox().checked)).toBe('false');
      expect(switchBox().checked).toBe(false);
      expect(el.querySelector('.loop-part')).toBeNull();
      const fields = el.querySelectorAll<HTMLInputElement>('app-loop-panel input[type="text"]');
      expect([...fields].map((f) => f.value)).toEqual(['0:00.00', '0:20.00']);
    });

    it('goes back to the start of the part at its end', () => {
      timeUpdate(4);
      press('[');
      timeUpdate(8);
      press(']');
      expect(String(switchBox().checked)).toBe('true');
      expect(switchBox().checked).toBe(true);
      play();
      timeUpdate(6);
      expect(video.currentTime).toBe(6);
      timeUpdate(7.99);
      expect(video.currentTime).toBe(4);
      expect(media.pause).not.toHaveBeenCalled();
    });

    it('shows the part on the position slider', () => {
      timeUpdate(5);
      click('Start here');
      timeUpdate(10);
      click('End here');
      const part = el.querySelector<HTMLElement>('.loop-part')!;
      expect(part.style.left).toBe('25%');
      expect(part.style.width).toBe('25%');
    });

    it('takes typed times', () => {
      const [start, end] = el.querySelectorAll<HTMLInputElement>(
        'app-loop-panel input[type="text"]',
      );
      end.value = '0:12';
      end.dispatchEvent(new Event('input'));
      end.dispatchEvent(new Event('change'));
      start.value = '3.5';
      start.dispatchEvent(new Event('input'));
      start.dispatchEvent(new Event('change'));
      render();
      expect(switchBox().checked).toBe(true);
      play();
      timeUpdate(12);
      expect(video.currentTime).toBe(3.5);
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

    it('leaves playback alone when it is turned off', () => {
      timeUpdate(4);
      press('[');
      press('l');
      expect(String(switchBox().checked)).toBe('false');
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Loop off');
      play();
      timeUpdate(19.99);
      expect(video.currentTime).toBe(19.99);
    });

    it('turns on and off with the switch', () => {
      switchBox().click();
      render();
      expect(String(switchBox().checked)).toBe('true');
      switchBox().click();
      render();
      expect(String(switchBox().checked)).toBe('false');
    });

    it('is off again for the next recording', () => {
      press('l');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      expect(String(switchBox().checked)).toBe('false');
    });

    describe('with a pause between repeats', () => {
      const pauseSelect = () => el.querySelector<HTMLSelectElement>('app-loop-panel select')!;
      const countdown = () => el.querySelector('.is-countdown');

      beforeEach(() => {
        vi.useFakeTimers();
        pauseSelect().value = '3';
        pauseSelect().dispatchEvent(new Event('change'));
        timeUpdate(4);
        press('[');
        timeUpdate(8);
        press(']');
        play();
        timeUpdate(8);
      });

      it('offers no pause up to ten seconds', () => {
        const options = [...pauseSelect().options].map((o) => o.textContent?.trim());
        expect(options[0]).toBe('No pause');
        expect(options.at(-1)).toBe('10 s');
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

      it('stops the loop with Pause or Space', () => {
        press(' ');
        expect(countdown()).toBeNull();
        expect(button('Play')).toBeTruthy();
        media.play.mockClear();
        vi.advanceTimersByTime(5000);
        expect(media.play).not.toHaveBeenCalled();
      });

      it('stops waiting when the person moves the position', () => {
        const slider = el.querySelector<HTMLInputElement>('input.position')!;
        slider.value = '10';
        slider.dispatchEvent(new Event('input'));
        render();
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
      const status = el.querySelector('.is-loading[role="status"]');
      expect(status?.textContent).toContain('Loading');
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(el.querySelector('.is-loading')).toBeNull();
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
      const back = button('One frame back');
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
    const strip = () => el.querySelector<HTMLElement>('.loop-strip')!;
    const band = () => el.querySelector<HTMLElement>('.loop-part');
    const handle = (part: 'Loop start' | 'Loop end') =>
      el.querySelector<HTMLElement>(`[role="slider"][aria-label="${part}"]`)!;
    const live = () => el.querySelector('[aria-live="polite"]')?.textContent;
    const speedSelect = () => el.querySelector<HTMLSelectElement>('select[aria-label="Speed"]')!;
    const optionsOpen = () => button('Options').getAttribute('aria-expanded') === 'true';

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

      it('applies the part, the loop switch and the pause, but not speed or sound', () => {
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(fixture.componentInstance.loopPause()).toBe(2);
        expect(el.querySelector<HTMLInputElement>('input[role="switch"]')!.checked).toBe(true);
        expect(el.querySelector<HTMLSelectElement>('app-loop-panel select')!.value).toBe('2');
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

      it('shows no part when the loop was saved as off', () => {
        seed('off', { ...SAVED, enabled: false });
        openPlayer('off');
        expect(band()).toBeNull();
        expect(fixture.componentInstance.loopEnabled()).toBe(false);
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
        click('Options');
      });

      it('applies the saved speed and sound', () => {
        expect(fixture.componentInstance.rate()).toBe(0.5);
        expect(video.playbackRate).toBe(0.5);
        expect(video.defaultPlaybackRate).toBe(0.5);
        expect(speedSelect().value).toBe('0.5');
        expect(video.muted).toBe(true);
        expect(button('Sound on')).toBeTruthy();
      });

      it('keeps them when the options are closed again', () => {
        click('Options');
        expect(video.playbackRate).toBe(0.5);
        expect(video.muted).toBe(true);
      });

      it('does not write to the store just by opening', () => {
        const save = vi.spyOn(store(), 'save');
        click('Options');
        click('Options');
        expect(save).not.toHaveBeenCalled();
      });

      it('applies the saved settings only the first time the options open', () => {
        click('Options');
        click('Sound on');
        click('Options');
        expect(video.muted).toBe(false);
        expect(fixture.componentInstance.rate()).toBe(0.5);
        store().forget('v1');
        click('Options');
        click('Options');
        expect(video.muted).toBe(false);
      });

      it('keeps a change made while the options were closed', () => {
        seed('v1', { ...SAVED, muted: false });
        openPlayer('v1');
        click('Sound off');
        click('Options');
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
        click('Options');
        expect(fixture.componentInstance.rate()).toBe(0.5);
      });

      it('does nothing for a recording without saved settings', () => {
        openPlayer('fresh');
        click('Options');
        expect(video.playbackRate).toBe(1);
        expect(video.muted).toBe(false);
        expect(fixture.componentInstance.loopEnabled()).toBe(false);
      });

      it('applies the speed and sound once the recording has loaded, when it opened first', () => {
        seed('late');
        fixture.componentRef.setInput('videoId', 'late');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'late'));
        render();
        click('Options');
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
        click('Options');
        click('Slower');
        expect(store().get('plain')?.rate).toBe(0.95);
        store().forget('plain');
        click('Faster');
        click('Slower');
        expect(store().get('plain')?.rate).toBe(0.95);
      });

      it('saves no range when only the switch, the pause or the speed changed', () => {
        openPlayer('plain');
        click('Options');
        el.querySelector<HTMLInputElement>('input[role="switch"]')!.click();
        render();
        expect(store().get('plain')).toEqual(
          expect.objectContaining({ range: null, enabled: true }),
        );
        click('Slower');
        expect(store().get('plain')?.range).toBeNull();
      });

      it('saves the range once a part is chosen, and keeps a remembered one', () => {
        openPlayer('plain');
        click('Options');
        click('Loop next 5 s');
        expect(store().get('plain')?.range).toEqual({ start: 0, end: 5 });
        seed('kept', { ...SAVED, enabled: false });
        openPlayer('kept');
        click('Options');
        click('Slower');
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
        click('Options');
        click('Sound off');
        press('-');
        press('-');
        expect(store().get('v1')).toMatchObject({ muted: true, rate: 0.9 });
        timeUpdate(3);
        press('[');
        expect(store().get('v1')).toMatchObject({
          enabled: true,
          range: { start: 3, end: 20 },
        });
        press('l');
        expect(store().get('v1')?.enabled).toBe(false);
      });

      it('saves the pause and the switch from the panel', () => {
        openPlayer('v1');
        click('Options');
        const pause = el.querySelector<HTMLSelectElement>('app-loop-panel select')!;
        pause.value = '5';
        pause.dispatchEvent(new Event('change'));
        render();
        expect(store().get('v1')?.pauseSeconds).toBe(5);
        const box = el.querySelector<HTMLInputElement>('input[role="switch"]')!;
        box.click();
        render();
        expect(store().get('v1')?.enabled).toBe(true);
      });

      it('saves a speed taken from the list', () => {
        openPlayer('v1');
        click('Options');
        speedSelect().value = '0.75';
        speedSelect().dispatchEvent(new Event('change'));
        render();
        expect(store().get('v1')?.rate).toBe(0.75);
      });

      it('saves nothing for another recording', () => {
        openPlayer('v1');
        click('Options');
        click('Sound off');
        expect(store().get('v1')).not.toBeNull();
        expect(store().get('v2')).toBeNull();
      });

      it('saves nothing without a recording id', () => {
        openPlayer(null);
        click('Options');
        click('Sound off');
        press('-');
        expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      });

      it('stops saving when the options are closed again', () => {
        openPlayer('v1');
        click('Options');
        click('Sound off');
        click('Options');
        click('Sound on');
        expect(video.muted).toBe(false);
        expect(store().get('v1')?.muted).toBe(true);
      });

      it('writes only real changes', () => {
        seed('v1');
        openPlayer('v1');
        click('Options');
        const save = vi.spyOn(store(), 'save');
        press('r');
        press('r');
        speedSelect().value = '0.5';
        speedSelect().dispatchEvent(new Event('change'));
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
        click('Options');
        click('Sound off');
        press('-');
        // A new visit: closed, normal speed and sound; the options bring them back.
        openPlayer('v1');
        expect(video.muted).toBe(false);
        expect(video.playbackRate).toBe(1);
        click('Options');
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
        click('Options');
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
        expect(fixture.componentInstance.loopEnabled()).toBe(false);
        expect(fixture.componentInstance.loopPause()).toBe(0);
        click('Options');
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
        click('Options');
        expect(fixture.componentInstance.rate()).toBe(1);
      });

      it('does not write the old settings under the new id', () => {
        seed('v1');
        openPlayer('v1');
        click('Options');
        fixture.componentRef.setInput('videoId', 'v2');
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        expect(store().get('v2')).toBeNull();
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        click('Options');
        click('Sound off');
        expect(store().get('v2')).toMatchObject({ muted: true, rate: 1, enabled: false });
        expect(store().get('v1')).toEqual(SAVED);
      });
    });

    describe('storage that does not work', () => {
      it('plays on with damaged data', () => {
        localStorage.setItem(STORAGE_KEY, '{{{ not json');
        openPlayer('v1');
        click('Options');
        click('Sound off');
        press('-');
        press('l');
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
          click('Options');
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
        click('Options');
        expect(fixture.componentInstance.rate()).toBe(1);
        expect(fixture.componentInstance.loopEnabled()).toBe(false);
      });
    });

    describe('the Options button and its panel', () => {
      beforeEach(() => openPlayer('v1'));

      it('says it opens the panel, and whether it is open', () => {
        const options = button('Options');
        expect(options.getAttribute('aria-controls')).toBe(section().id);
        expect(section().id).toBeTruthy();
        expect(options.getAttribute('aria-expanded')).toBe('false');
        expect(options.hasAttribute('aria-pressed')).toBe(false);
        click('Options');
        expect(button('Options').getAttribute('aria-expanded')).toBe('true');
      });

      it('hides and shows the panel', () => {
        expect(section().hidden).toBe(true);
        click('Options');
        expect(section().hidden).toBe(false);
        click('Options');
        expect(section().hidden).toBe(true);
      });

      it('says so for screen readers', () => {
        click('Options');
        expect(live()).toBe('Options open');
        click('Options');
        expect(live()).toBe('Options closed');
      });

      it('gives the panel a name and keeps the panel id apart from other players', () => {
        expect(section().getAttribute('aria-label')).toBe('Practice options');
        const other = TestBed.createComponent(PracticePlayer);
        other.componentRef.setInput('src', SRC);
        other.detectChanges();
        expect(other.nativeElement.querySelector('section.options').id).not.toBe(section().id);
      });

      it('has no speed or loop controls in the main bar, open or closed', () => {
        const main = () => el.querySelector<HTMLElement>('.bar')!;
        for (let round = 0; round < 2; round++) {
          expect(main().querySelector('select')).toBeNull();
          expect(main().querySelector('input')).toBeNull();
          expect(main().querySelector('app-speed-control, app-loop-panel')).toBeNull();
          const names = [...main().querySelectorAll('button')].map(
            (b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '',
          );
          expect(names.filter((n) => /loop|slower|faster|speed|reset/i.test(n))).toEqual([]);
          click('Options');
        }
      });

      it('has them in the panel', () => {
        expect(section().querySelector('app-speed-control')).not.toBeNull();
        expect(section().querySelector('app-loop-panel')).not.toBeNull();
        expect(section().textContent).toContain('Loop next 5 s');
      });

      it('starts closed again for the next recording', () => {
        click('Options');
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

      it('shows the part, read-only and hidden from screen readers, while the options are closed', () => {
        expect(band()).not.toBeNull();
        expect(band()!.style.left).toBe('20%');
        expect(band()!.style.width).toBe('20%');
        expect(strip().getAttribute('aria-hidden')).toBe('true');
        expect(strip().classList.contains('is-editable')).toBe(false);
        expect(el.querySelectorAll('[role="slider"][aria-label^="Loop"]')).toHaveLength(0);
      });

      it('ignores the pointer on the band while the options are closed', () => {
        const down = pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointermove', 100);
        pointer(band()!, 'pointerup', 100);
        expect(down.defaultPrevented).toBe(false);
        expect(fixture.componentInstance.loopRange()).toEqual({ start: 4, end: 8 });
        expect(video.currentTime).toBe(0);
        expect(store().get('v1')).toEqual(SAVED);
      });

      it('shows two handles that are sliders, and can be edited, once the options are open', () => {
        click('Options');
        expect(strip().hasAttribute('aria-hidden')).toBe(false);
        expect(strip().classList.contains('is-editable')).toBe(true);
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

      it('stays a thin strip while the loop is off, even with the options open', () => {
        click('Options');
        expect(strip().classList.contains('is-editable')).toBe(true);
        el.querySelector<HTMLInputElement>('input[role="switch"]')!.click();
        render();
        expect(strip().classList.contains('is-editable')).toBe(false);
        expect(el.querySelectorAll('.loop-handle')).toHaveLength(0);
      });

      it('takes the handles away again when the options close', () => {
        click('Options');
        click('Options');
        expect(el.querySelectorAll('[role="slider"][aria-label^="Loop"]')).toHaveLength(0);
        expect(band()).not.toBeNull();
      });

      it('shows no handles without a loop', () => {
        seed('off', { ...SAVED, enabled: false });
        openPlayer('off');
        click('Options');
        expect(band()).toBeNull();
        expect(el.querySelectorAll('[role="slider"][aria-label^="Loop"]')).toHaveLength(0);
      });
    });

    describe('the keyboard on a handle', () => {
      beforeEach(() => {
        seed('v1');
        openPlayer('v1');
        click('Options');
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
        const pause = el.querySelector<HTMLSelectElement>('app-loop-panel select')!;
        pause.value = '3';
        pause.dispatchEvent(new Event('change'));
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
        click('Options');
        // 200 px for the 20 s: 10 px a second.
        strip().getBoundingClientRect = () =>
          ({
            left: 0,
            right: 200,
            top: 0,
            bottom: 12,
            width: 200,
            height: 12,
            x: 0,
            y: 0,
          }) as DOMRect;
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
          const pause = el.querySelector<HTMLSelectElement>('app-loop-panel select')!;
          pause.value = '3';
          pause.dispatchEvent(new Event('change'));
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

      it('does nothing for a plain click on the band', () => {
        const save = vi.spyOn(store(), 'save');
        media.pause.mockClear();
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointerup', 60);
        expect(media.pause).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
      });

      it('stops playback while the band is dragged', () => {
        void video.play();
        render();
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointermove', 100);
        expect(media.pause).toHaveBeenCalled();
        pointer(band()!, 'pointerup', 100);
      });

      it('ends the drag when the options close', () => {
        const start = handle('Loop start');
        pointer(start, 'pointerdown', 40);
        click('Options');
        click('Options');
        pointer(handle('Loop start'), 'pointermove', 100);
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

      it('drags the whole band, keeping its length', () => {
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointermove', 100);
        expect(range()).toEqual({ start: 8, end: 12 });
        expect(video.currentTime).toBe(8);
        expect(store().get('v1')?.range).toEqual({ start: 4, end: 8 });
        pointer(band()!, 'pointerup', 100);
        expect(store().get('v1')?.range).toEqual({ start: 8, end: 12 });
      });

      it('moves the band by how far the pointer went, not to where it is', () => {
        pointer(band()!, 'pointerdown', 70);
        pointer(band()!, 'pointermove', 50);
        expect(range()).toEqual({ start: 2, end: 6 });
      });

      it('stops the band at either end of the recording', () => {
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointermove', 5000);
        expect(range()).toEqual({ start: 16, end: 20 });
        pointer(band()!, 'pointermove', -5000);
        expect(range()).toEqual({ start: 0, end: 4 });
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
        const pause = el.querySelector<HTMLSelectElement>('app-loop-panel select')!;
        pause.value = '3';
        pause.dispatchEvent(new Event('change'));
        void video.play();
        timeUpdate(8);
        expect(el.querySelector('.is-countdown')).not.toBeNull();
        pointer(band()!, 'pointerdown', 60);
        pointer(band()!, 'pointermove', 80);
        expect(el.querySelector('.is-countdown')).toBeNull();
      });
    });

    describe('Loop next 5 s, Start here and End here', () => {
      beforeEach(() => {
        openPlayer('v1');
        click('Options');
      });
      const range = () => fixture.componentInstance.loopRange();

      it('loops the next five seconds from the playhead, turns the loop on, says so and saves', () => {
        timeUpdate(3);
        click('Loop next 5 s');
        expect(range()).toEqual({ start: 3, end: 8 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(el.querySelector<HTMLInputElement>('input[role="switch"]')!.checked).toBe(true);
        expect(live()).toBe('Loop on. From 0:03.00 to 0:08.00');
        expect(store().get('v1')).toMatchObject({ enabled: true, range: { start: 3, end: 8 } });
      });

      it('starts earlier near the end of the recording', () => {
        timeUpdate(18);
        click('Loop next 5 s');
        expect(range()).toEqual({ start: 15, end: 20 });
      });

      it('is the whole recording when that is shorter than five seconds', () => {
        fixture.destroy();
        fixture = TestBed.createComponent(PracticePlayer);
        fixture.componentRef.setInput('src', SRC);
        fixture.componentRef.setInput('videoId', 'short');
        render();
        el = fixture.nativeElement;
        video = el.querySelector('video')!;
        fakeMedia(video, 3);
        video.dispatchEvent(new Event('loadedmetadata'));
        render();
        click('Options');
        timeUpdate(1);
        click('Loop next 5 s');
        expect(range()).toEqual({ start: 0, end: 3 });
      });

      it('repeats the five seconds', () => {
        timeUpdate(3);
        click('Loop next 5 s');
        void video.play();
        timeUpdate(7.99);
        expect(video.currentTime).toBe(3);
      });

      it('does nothing before the recording has loaded', () => {
        fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
        render();
        click('Loop next 5 s');
        expect(fixture.componentInstance.loopEnabled()).toBe(false);
        expect(store().get('v1')).toBeNull();
      });

      it('sets the start at the playhead with Start here, and saves', () => {
        timeUpdate(6);
        click('Start here');
        expect(range()).toEqual({ start: 6, end: 20 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(store().get('v1')?.range).toEqual({ start: 6, end: 20 });
      });

      it('sets the end at the playhead with End here, and saves', () => {
        timeUpdate(9);
        click('End here');
        expect(range()).toEqual({ start: 0, end: 9 });
        expect(fixture.componentInstance.loopEnabled()).toBe(true);
        expect(store().get('v1')?.range).toEqual({ start: 0, end: 9 });
      });

      it('moves the end to the end of the recording when Start here is after it', () => {
        timeUpdate(5);
        click('Loop next 5 s');
        timeUpdate(12);
        click('Start here');
        expect(range()).toEqual({ start: 12, end: 20 });
      });

      it('moves the start to 0 when End here is before it', () => {
        timeUpdate(10);
        click('Loop next 5 s');
        timeUpdate(4);
        click('End here');
        expect(range()).toEqual({ start: 0, end: 4 });
      });

      it('says what Start here and End here did', () => {
        timeUpdate(6);
        click('Start here');
        expect(live()).toBe('Loop on. From 0:06.00 to 0:20.00');
        timeUpdate(9);
        click('End here');
        expect(live()).toBe('Loop on. From 0:06.00 to 0:09.00');
      });
    });
  });

  it('lists the keyboard shortcuts', () => {
    const list = el.querySelector('details.shortcuts')!;
    expect(list.querySelector('summary')?.textContent).toContain('Keyboard shortcuts');
    expect(list.textContent).toContain('One frame back or forward');
  });
});
