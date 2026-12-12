import { useCallback, useEffect, useState } from 'react';

/**
 * นับถอยหลังเป็นวินาที (cooldown ส่งรหัสใหม่, Retry-After ของ 429)
 * คืน [เหลือกี่วินาที, start(วินาที)] · timer ถูกล้างเมื่อ unmount หรือเมื่อนับครบ
 */
export function useCountdown() {
  const [range, setRange] = useState({ now: 0, until: 0 });
  const remaining = Math.max(0, Math.ceil((range.until - range.now) / 1000));

  useEffect(() => {
    if (!remaining) return undefined;
    const timer = setTimeout(() => setRange((previous) => ({ ...previous, now: Date.now() })), 1000);
    return () => clearTimeout(timer);
  }, [remaining, range]);

  const start = useCallback((seconds) => {
    const now = Date.now();
    const value = Number(seconds);
    setRange({ now, until: Number.isFinite(value) && value > 0 ? now + value * 1000 : now });
  }, []);

  return [remaining, start];
}
