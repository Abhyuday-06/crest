// A ready glass texture can stay on screen for hours without receiving another pixel.
// Track actual uploads without scheduling a new timeout or a React update per frame.
export function restWhenStill(
  delay: number,
  low: (trim: boolean) => void,
  subscribe: (listener: () => void) => () => void,
  clock = {
    now: () => performance.now(),
    later: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
    cancel: (id: number) => window.clearTimeout(id),
  },
) {
  let last = clock.now();
  let resting = false;
  let timer = clock.later(check, delay);
  function check() {
    const remaining = last + delay - clock.now();
    if (remaining > 0) timer = clock.later(check, remaining);
    else {
      resting = true;
      low(true);
    }
  }
  const stop = subscribe(() => {
    last = clock.now();
    if (!resting) return;
    resting = false;
    low(false);
    timer = clock.later(check, delay);
  });
  return () => {
    stop();
    clock.cancel(timer);
    if (resting) low(false);
  };
}
