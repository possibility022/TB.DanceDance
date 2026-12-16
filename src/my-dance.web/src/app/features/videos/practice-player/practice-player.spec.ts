import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PracticePlayer } from './practice-player';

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

  beforeEach(() => {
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
  afterEach(() => vi.useRealTimers());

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

    it('stays when the next recording opens', () => {
      click('Slower');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      video.dispatchEvent(new Event('loadedmetadata'));
      render();
      expect(video.playbackRate).toBe(0.95);
    });

    it('follows a change made outside the player', () => {
      video.playbackRate = 1.5;
      video.dispatchEvent(new Event('ratechange'));
      render();
      expect(select().value).toBe('1.5');
    });
  });

  describe('loop', () => {
    const loopButton = () => button('Loop');
    const switchBox = () => el.querySelector<HTMLInputElement>('input[role="switch"]')!;
    const play = () => {
      void video.play();
      render();
    };

    it('is off at first and covers the whole recording', () => {
      expect(loopButton().getAttribute('aria-pressed')).toBe('false');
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
      expect(loopButton().getAttribute('aria-pressed')).toBe('true');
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
      click('Start at current time ([)');
      timeUpdate(10);
      click('End at current time (])');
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
      expect(loopButton().getAttribute('aria-pressed')).toBe('false');
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Loop off');
      play();
      timeUpdate(19.99);
      expect(video.currentTime).toBe(19.99);
    });

    it('turns on and off with the switch', () => {
      switchBox().click();
      render();
      expect(loopButton().getAttribute('aria-pressed')).toBe('true');
      switchBox().click();
      render();
      expect(loopButton().getAttribute('aria-pressed')).toBe('false');
    });

    it('is off again for the next recording', () => {
      press('l');
      fixture.componentRef.setInput('src', SRC.replace('blob1', 'blob2'));
      render();
      expect(loopButton().getAttribute('aria-pressed')).toBe('false');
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

  it('lists the keyboard shortcuts', () => {
    const list = el.querySelector('details.shortcuts')!;
    expect(list.querySelector('summary')?.textContent).toContain('Keyboard shortcuts');
    expect(list.textContent).toContain('One frame back or forward');
  });
});
