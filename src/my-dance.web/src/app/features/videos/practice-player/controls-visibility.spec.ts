import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ControlsVisibility, IDLE_CONTROLS_MS } from './controls-visibility';

@Component({ template: '' })
class Host {
  readonly held = signal(false);
  readonly kept = signal(false);
  readonly controls = new ControlsVisibility(
    () => this.held(),
    () => this.kept(),
  );
}

describe('ControlsVisibility', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const hold = (held: boolean) => {
    host.held.set(held);
    fixture.detectChanges();
  };
  const hidden = () => host.controls.hidden();

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => vi.useRealTimers());

  it('shows the controls at first, and hides them after the idle time', () => {
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hidden()).toBe(true);
  });

  it('starts the time again with every sign of the person', () => {
    vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
    host.controls.wake();
    vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hidden()).toBe(true);
    host.controls.wake();
    expect(hidden()).toBe(false);
  });

  it('hides them at once when the person is done with them', () => {
    host.controls.rest();
    expect(hidden()).toBe(true);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS);
    expect(hidden()).toBe(true);
  });

  it('keeps them while something holds them, however long and whatever is asked', () => {
    hold(true);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS * 5);
    expect(hidden()).toBe(false);
    host.controls.rest();
    expect(hidden()).toBe(false);
  });

  it('gives the full time again once nothing holds them', () => {
    hold(true);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS * 5);
    hold(false);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hidden()).toBe(true);
  });

  it('gives the full time again also when the mouse left them while something held them', () => {
    hold(true);
    host.controls.rest();
    hold(false);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hidden()).toBe(true);
  });

  describe('what keeps them without holding them', () => {
    const keep = (kept: boolean) => {
      host.kept.set(kept);
      fixture.detectChanges();
    };

    it('stops them from going away, and gives the full time again after it', () => {
      vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
      keep(true);
      vi.advanceTimersByTime(IDLE_CONTROLS_MS * 5);
      host.controls.rest();
      expect(hidden()).toBe(false);
      keep(false);
      vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
      expect(hidden()).toBe(false);
      vi.advanceTimersByTime(1);
      expect(hidden()).toBe(true);
    });

    it('does not bring hidden ones back, neither when it begins nor when it ends', () => {
      vi.advanceTimersByTime(IDLE_CONTROLS_MS);
      keep(true);
      expect(hidden()).toBe(true);
      keep(false);
      expect(hidden()).toBe(true);
    });

    it('lets them show for a sign of the person, and then stay', () => {
      vi.advanceTimersByTime(IDLE_CONTROLS_MS);
      keep(true);
      host.controls.wake();
      vi.advanceTimersByTime(IDLE_CONTROLS_MS * 5);
      expect(hidden()).toBe(false);
    });
  });

  it('brings hidden ones back for what holds them, and keeps them their full time after it', () => {
    vi.advanceTimersByTime(IDLE_CONTROLS_MS);
    expect(hidden()).toBe(true);
    hold(true);
    expect(hidden()).toBe(false);
    hold(false);
    vi.advanceTimersByTime(IDLE_CONTROLS_MS - 1);
    expect(hidden()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hidden()).toBe(true);
  });

  it('leaves no timer behind when its component goes away', () => {
    fixture.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});
