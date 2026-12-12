import { DOCUMENT, Signal, effect, inject } from '@angular/core';

/** Phones stop a hidden or locked page, which would stall the work. Does nothing where unsupported. */
export function keepScreenOn(active: Signal<boolean>): void {
  const doc = inject(DOCUMENT);
  const wakeLock: WakeLock | undefined = doc.defaultView?.navigator.wakeLock;

  effect((onCleanup) => {
    if (!active() || !wakeLock) return;
    let current: WakeLockSentinel | null = null;
    let stopped = false;

    const acquire = async () => {
      if (doc.visibilityState !== 'visible') return;
      try {
        const lock = await wakeLock.request('screen');
        if (stopped) await lock.release();
        else current = lock;
      } catch {
        // Refused, for example on low battery. The work goes on without it.
      }
    };
    void acquire();
    // The browser drops the lock whenever the page is hidden.
    doc.addEventListener('visibilitychange', acquire);
    onCleanup(() => {
      stopped = true;
      doc.removeEventListener('visibilitychange', acquire);
      current?.release().catch(() => undefined);
    });
  });
}
