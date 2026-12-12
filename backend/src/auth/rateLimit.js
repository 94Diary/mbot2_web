import { createHash } from 'node:crypto';
import { HttpError } from '../http.js';

/** Bounded, fixed-window limits for a single backend process; no plaintext emails. */
export function createAuthRateLimit({ now = Date.now, maxEntries = 10000 } = {}) {
  const buckets = new Map();
  let lastSweep = 0;
  return (rules, res) => {
    const time = now();
    if (time - lastSweep >= 60000 || buckets.size >= maxEntries) {
      for (const [key, bucket] of buckets) if (bucket.until <= time) buckets.delete(key);
      lastSweep = time;
    }
    const entries = rules.map(([scope, identity, limit, windowMs]) => {
      const key = `${scope}:${createHash('sha256').update(String(identity)).digest('hex')}`;
      const old = buckets.get(key);
      return { key, limit, bucket: old?.until > time ? old : { count: 0, until: time + windowMs } };
    });
    const blocked = entries.find(({ limit, bucket }) => bucket.count >= limit);
    const needed = entries.filter(({ key }) => !buckets.has(key)).length;
    if (blocked || buckets.size + needed > maxEntries) {
      res.set('Retry-After', String(Math.max(1, Math.ceil(((blocked?.bucket.until ?? time + 60000) - time) / 1000))));
      throw new HttpError(429, 'RATE_LIMITED', 'ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่');
    }
    for (const { key, bucket } of entries) { bucket.count++; buckets.set(key, bucket); }
  };
}
