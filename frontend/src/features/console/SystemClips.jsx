import { useState } from 'react';
import { Button, Icon } from '../../ui/index.js';
import { CLIPS } from './clips.js';

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** วิดีโอสั้นที่อัดไว้ล่วงหน้า · ไม่มีไฟล์ = แสดงข้อความแทน */
export function ClipPlayer({ file, title, text, autoPlay = false }) {
  const [missing, setMissing] = useState(false);
  if (missing) {
    return (
      <div className="clip-missing">
        <Icon name="doc" size={20} />
        <strong>ยังไม่มีคลิป “{title}”</strong>
        <span className="muted small">{text}</span>
      </div>
    );
  }
  return (
    <div className="col" style={{ gap: 6 }}>
      <video className="clip" src={`/tour/${file}`} muted loop playsInline controls preload="metadata"
        autoPlay={autoPlay && !reducedMotion()} aria-label={title} onError={() => setMissing(true)} />
      <span className="muted small">{text}</span>
    </div>
  );
}

export function SystemClips() {
  const [open, setOpen] = useState(null);
  const clip = CLIPS.find((c) => c.file === open);
  return (
    <section className="card pad col" data-tour="clips" style={{ gap: 12 }}>
      <h2>คลิประบบ</h2>
      <div className="row wrapr">
        {CLIPS.map((c) => (
          <Button key={c.file} size="sm" icon="play" aria-pressed={open === c.file}
            onClick={() => setOpen(open === c.file ? null : c.file)}>เปิดคลิป: {c.title}</Button>
        ))}
      </div>
      {clip ? <ClipPlayer key={clip.file} {...clip} /> : <p className="muted small">เลือกคลิปเพื่อดูตัวอย่างการใช้งาน</p>}
    </section>
  );
}
