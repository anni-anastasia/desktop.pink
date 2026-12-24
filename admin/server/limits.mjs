// Slows down guessing: some attempts are free, then the waiting time doubles up to "max".
// One attempt is forgotten every "decay" ms. Attempts count from their start, so parallel ones cannot slip through.
export function createLimiter({ free, base = 1000, max, decay, size = 10_000 }) {
  const entries = new Map();
  const top = free + 1 + Math.ceil(Math.log2(max / base));
  const delay = (count) => (count <= free ? 0 : Math.min(max, base * 2 ** (count - free - 1)));

  const read = (key, time) => {
    const e = entries.get(key);
    const gone = e ? Math.max(0, Math.floor((time - e.since) / decay)) : 0;
    if (!e || e.count <= gone) return { count: 0, since: time, until: e?.until ?? 0 };
    return { count: e.count - gone, since: e.since + gone * decay, until: e.until };
  };

  return {
    // Milliseconds until the next attempt. More than "max" is only possible after the clock was set back.
    wait(key, time) {
      const left = (entries.get(key)?.until ?? 0) - time;
      return left > 0 && left <= max ? left : 0;
    },
    // Counts an attempt and returns a function that takes it back.
    take(key, time) {
      const e = read(key, time);
      const before = e.until;
      e.count = Math.min(top, e.count + 1);
      e.until = time + delay(e.count);
      const { until } = e;
      // The order of the map is the order of use, so the first one is the least useful.
      entries.delete(key);
      entries.set(key, e);
      if (entries.size > size) entries.delete(entries.keys().next().value);
      return () => {
        const now = entries.get(key);
        if (!now) return;
        now.count = Math.max(0, now.count - 1);
        if (now.until === until) now.until = before;
      };
    },
    clear: (key) => entries.delete(key),
    get size() { return entries.size; },
  };
}
