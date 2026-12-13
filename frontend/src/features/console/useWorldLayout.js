import { useCallback, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAsync } from '../../lib/useAsync.js';

const KEY = 'mbot2.mapLayout';

/** ผังสนามจาก backend · ไม่เรียก API เมื่อ !enabled หรือไม่มีชื่อสนาม · เปลี่ยนสนาม = โหลดใหม่ */
export function useWorldLayout(world, enabled) {
  const on = Boolean(enabled && world);
  const state = useAsync(
    (signal) => (on ? api(`/sim/worlds/${encodeURIComponent(world)}/layout`, { signal }) : Promise.resolve(null)),
    `layout:${on ? world : ''}`,
  );
  // useAsync เก็บข้อมูลเดิมไว้ระหว่างโหลดใหม่ จึงต้องเช็กว่าเป็นของสนามที่ขอจริง
  const data = on && state.data?.world === world ? state.data : null;
  return { loading: on && state.loading, data, error: on ? state.error : null, reload: state.reload };
}

const readToggle = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
};

/** สวิตช์ "แสดงผังเขาวงกตจริง" · เริ่มปิด · จำในเบราว์เซอร์ · ใช้ได้แม้ localStorage ถูกบล็อก */
export function useLayoutToggle() {
  const [on, setOn] = useState(readToggle);
  const set = useCallback((next) => {
    setOn(Boolean(next));
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* โหมดส่วนตัว: ใช้ได้เฉพาะหน้านี้ */ }
  }, []);
  return [on, set];
}

/** มุมกรอบ 4 จุด [x, y] ของผัง · [] เมื่อไม่มีผัง */
export function layoutPoints(layout) {
  const b = layout?.bounds;
  if (!b) return [];
  return [[b.min_x, b.min_y], [b.max_x, b.min_y], [b.max_x, b.max_y], [b.min_x, b.max_y]];
}

/** สี่เหลี่ยม {x,y,w,h,yaw} → มุม 4 จุดในพิกัดโลก (หมุนรอบจุดกลาง) */
export function rectCorners({ x, y, w, h, yaw = 0 }) {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    .map(([dx, dy]) => [x + dx * c - dy * s, y + dx * s + dy * c]);
}
