/**
 * Performance helpers for the editor — throttled autosave and idle detection.
 */

/**
 * Return a throttled wrapper of `fn` that runs at most once per `wait` ms.
 * The trailing invocation always runs after the pause ends.
 */
export function throttle<T extends (...args: never[]) => void>(
  fn: T,
  wait: number,
): (...args: Parameters<T>) => void {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return (...args: Parameters<T>) => {
    const now = Date.now();
    const remaining = wait - (now - last);
    if (remaining <= 0) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        last = Date.now();
        timer = null;
        fn(...args);
      }, remaining);
    }
  };
}

/**
 * A tiny idle detector. `onIdle` fires once after the caller stops calling
 * `poke()` for `idleMs` milliseconds. Useful for triggering a save after the
 * writer pauses.
 */
export function createIdleDetector(idleMs: number, onIdle: () => void): {
  poke: () => void;
  cancel: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const reset = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onIdle();
    }, idleMs);
  };

  return {
    poke: reset,
    cancel: () => {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
