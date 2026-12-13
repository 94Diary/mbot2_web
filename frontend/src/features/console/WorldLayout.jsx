import { useMemo } from 'react';
import { Button, Notice, Skeleton, Toggle } from '../../ui/index.js';
import { rectCorners, useWorldLayout } from './useWorldLayout.js';

// ลำดับวาด: กำแพง → เส้น → จุดเริ่ม → เป้าหมาย · ปกติ / จาง (ใต้เส้นหุ่นบนแผนที่)
const KINDS = [
  { key: 'walls', fill: 'var(--ink)', opacity: 0.6, faint: 0.4 },
  { key: 'lines', fill: 'var(--ink)', opacity: 1, faint: 0.22 },
  { key: 'starts', fill: 'var(--blue)', opacity: 0.5, faint: 0.3 },
  { key: 'goals', fill: 'var(--red)', opacity: 0.5, faint: 0.3 },
];

/** กลุ่ม SVG ของผังสนาม · x(), y() แปลงเมตร → พิกัดภาพ (จากแผนที่หรือจากตัวอย่าง) */
export function LayoutShapes({ layout, x, y, faint = false }) {
  return (
    <g data-testid="layout" aria-hidden="true">
      {KINDS.map(({ key, fill, opacity, faint: faintOpacity }) => (layout?.[key] ?? []).map((rect, i) => (
        <polygon key={`${key}${i}`} data-kind={key} fill={fill} opacity={faint ? faintOpacity : opacity}
          points={rectCorners(rect).map(([px, py]) => `${x(px)},${y(py)}`).join(' ')} />
      )))}
    </g>
  );
}

const VIEW_W = 480;
const VIEW_PAD = 36;

function Preview({ world, layout }) {
  const view = useMemo(() => {
    const b = layout.bounds;
    const [spanX, spanY] = [Math.max(b.max_x - b.min_x, 0.1), Math.max(b.max_y - b.min_y, 0.1)];
    const scale = (VIEW_W - VIEW_PAD * 2) / spanX;
    const height = spanY * scale + VIEW_PAD * 2;
    const [cx, cy] = [(b.min_x + b.max_x) / 2, (b.min_y + b.max_y) / 2];
    return {
      height, spanX, spanY, scale,
      x: (v) => VIEW_W / 2 + (v - cx) * scale,
      y: (v) => height / 2 - (v - cy) * scale,
    };
  }, [layout]);
  const [start, goal] = [layout.starts[0], layout.goals[0]];
  const label = (rect, text, color) => rect && (
    <text x={view.x(rect.x)} y={view.y(rect.y) - (rect.h * view.scale) / 2 - 8} textAnchor="middle"
      fontSize="18" fontWeight="700" fill={color} stroke="var(--bg)" strokeWidth="5" paintOrder="stroke">{text}</text>
  );
  return (
    <>
      <div className="mapbox layout-preview">
        <svg viewBox={`0 0 ${VIEW_W} ${view.height}`} role="img" aria-label={`ตัวอย่างผังสนาม ${world}`}>
          <LayoutShapes layout={layout} x={view.x} y={view.y} />
          {label(start, 'จุดเริ่ม', 'var(--blue-ink)')}
          {label(goal, 'เป้าหมาย', 'var(--red-ink)')}
        </svg>
      </div>
      <span className="muted small">ขนาดราว {view.spanX.toFixed(1)} × {view.spanY.toFixed(1)} ม. · ทิศเหนืออยู่ด้านบน</span>
    </>
  );
}

/** ตัวอย่างผังสนามที่เลือก (หน้าเชื่อมหุ่น) · กดรันซิมได้เสมอ ไม่ว่าผังจะโหลดได้หรือไม่ */
export function WorldPreview({ world, trial = false }) {
  const { loading, data, error, reload } = useWorldLayout(world, !trial);
  let body;
  if (trial) body = <p className="muted small">เข้าสู่ระบบเพื่อดูผังสนามจริง</p>;
  else if (error) {
    body = (
      <Notice tone="warn" action={<Button size="sm" icon="refresh" onClick={reload}>ลองใหม่</Button>}>
        ดูตัวอย่างผังไม่ได้ · ยังรันซิมได้ตามปกติ
      </Notice>
    );
  } else if (loading || !data) body = <Skeleton height={220} />;
  else if (!data.bounds) body = <p className="muted small">สนามนี้ไม่มีผังที่แสดงได้ · ยังรันซิมได้ตามปกติ</p>;
  else body = <Preview world={world} layout={data} />;
  return (
    <div className="col" style={{ gap: 8 }}>
      <strong>ตัวอย่างผังสนาม</strong>
      {body}
    </div>
  );
}

/**
 * สวิตช์ "แสดงผังเขาวงกตจริง" ของการ์ดแผนที่ (หน้าควบคุมและหน้าประวัติ)
 * state = ผลของ useWorldLayout · errorText/note ต่างกันตามหน้า
 */
export function LayoutSwitch({ on, onChange, state, errorText = 'โหลดผังไม่ได้', note = null }) {
  let hint = null;
  if (on && state.loading && !state.data) hint = 'กำลังโหลดผัง…';
  else if (on && state.error) hint = errorText;
  else if (on && state.data) hint = note;
  return (
    <div className="col layout-switch" style={{ gap: 2 }}>
      <label className="row" style={{ gap: 10 }}>
        <span>แสดงผังเขาวงกตจริง</span>
        <Toggle checked={on} onChange={onChange} label="แสดงผังเขาวงกตจริง" />
      </label>
      {hint ? <span className="muted small" role="status">{hint}</span> : null}
    </div>
  );
}
