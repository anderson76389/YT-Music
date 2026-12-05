/** Leading/trailing latest-value throttling for high-frequency native
 * progress updates. Never allocate one timer per mutation. */
export function latestValueThrottle(
  emit: (value: number) => void,
  interval = 250,
  now = () => performance.now(),
): { push: (value: number, immediate?: boolean) => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastTime = -Infinity;
  let lastValue: number | undefined;
  let pending: number | undefined;
  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  };
  const flush = () => {
    timer = undefined;
    const value = pending;
    pending = undefined;
    if (value === undefined || value === lastValue) return;
    lastTime = now();
    lastValue = value;
    emit(value);
  };
  return {
    push(value, immediate = false) {
      if (!Number.isFinite(value)) return;
      pending = value;
      const delay = interval - (now() - lastTime);
      if (immediate || delay <= 0) {
        if (timer !== undefined) clearTimeout(timer);
        flush();
      } else if (timer === undefined) {
        timer = setTimeout(flush, delay);
      }
    },
    cancel,
  };
}
