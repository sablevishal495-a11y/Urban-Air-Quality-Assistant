/**
 * Fixed-window, in-memory rate limiter keyed by client address.
 * Good enough for a single instance; put a shared store in front for scale-out.
 */
export function createRateLimiter({ limit = 10, windowMs = 60_000, now = Date.now, maxKeys = 10_000 } = {}) {
  /** @type {Map<string, {count: number, resetAt: number}>} */
  const hits = new Map();

  return {
    /**
     * @param {string} key
     * @returns {{allowed: boolean, remaining: number, retryAfterSec: number}}
     */
    take(key) {
      const t = now();
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= t) {
        if (hits.size >= maxKeys) prune(t);
        entry = { count: 0, resetAt: t + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      const allowed = entry.count <= limit;
      return {
        allowed,
        remaining: Math.max(0, limit - entry.count),
        retryAfterSec: allowed ? 0 : Math.ceil((entry.resetAt - t) / 1000),
      };
    },
    size: () => hits.size,
  };

  function prune(t) {
    for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    // Still full of live keys: drop the oldest so memory stays bounded.
    while (hits.size >= maxKeys) hits.delete(hits.keys().next().value);
  }
}
