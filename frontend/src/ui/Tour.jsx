import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button.jsx';

const WAIT_MS = 1000;
const POLL_MS = 16;
const PAD = 8;
const GAP = 12;

const find = (name) => document.querySelector(`[data-tour="${name}"]`);
const prefersReduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isNarrow = () => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 480px)').matches;

/**
 * ทัวร์ส่องทีละจุด · target = ค่า data-tour · ไม่รู้จัก domain
 * steps: [{ target, title, body, page? }] · onStep(step) เรียกก่อนหา target ของแต่ละขั้น
 * onClose('done' | 'skip')
 */
export function Tour({ steps, onStep, onClose }) {
  const titleId = useId();
  const [index, setIndex] = useState(0);
  const [found, setFound] = useState({ index: -1, rect: null });
  const rect = found.index === index ? found.rect : null;
  const [popH, setPopH] = useState(0);
  const dir = useRef(1);
  const popRef = useRef(null);
  const primaryRef = useRef(null);
  const targetRef = useRef(null);
  const latest = useRef({ onStep, onClose });
  useEffect(() => { latest.current = { onStep, onClose }; });
  const step = steps[index];

  // ปิดแล้วคืน focus ให้ element เดิม
  useEffect(() => {
    const before = document.activeElement;
    return () => { if (before instanceof HTMLElement && document.contains(before)) before.focus(); };
  }, []);

  const measure = useCallback(() => {
    if (targetRef.current?.isConnected) setFound((f) => ({ ...f, rect: targetRef.current.getBoundingClientRect() }));
  }, []);

  // หา target ของขั้นนี้ (รอได้ 1 วินาทีให้หน้าใหม่ render) ไม่เจอ = ข้าม
  useEffect(() => {
    if (!step) { latest.current.onClose('done'); return undefined; }
    let alive = true;
    let poll;
    let giveUp;
    targetRef.current = null;
    latest.current.onStep?.(step);
    const found = (el) => {
      clearTimeout(poll); clearTimeout(giveUp);
      targetRef.current = el;
      el.scrollIntoView?.({ block: 'center', behavior: prefersReduced() ? 'auto' : 'smooth' });
      setFound({ index, rect: el.getBoundingClientRect() });
    };
    const look = () => {
      if (!alive) return;
      const el = find(step.target);
      if (el) found(el); else poll = setTimeout(look, POLL_MS);
    };
    giveUp = setTimeout(() => {
      if (!alive) return;
      clearTimeout(poll);
      const delta = dir.current;
      if (index + delta >= steps.length) latest.current.onClose('done');
      else if (index + delta < 0) { dir.current = 1; setIndex(index + 1); } else setIndex(index + delta);
    }, WAIT_MS);
    poll = setTimeout(look, 0);
    return () => { alive = false; clearTimeout(poll); clearTimeout(giveUp); };
  }, [index, step, steps.length]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [measure]);

  useLayoutEffect(() => {
    if (popRef.current) setPopH(popRef.current.offsetHeight);
  }, [rect, index]);
  const ready = Boolean(rect);
  useEffect(() => { if (ready) primaryRef.current?.focus(); }, [index, ready]);

  const go = useCallback((delta) => {
    dir.current = delta;
    if (index + delta >= steps.length) latest.current.onClose('done');
    else if (index + delta >= 0) setIndex(index + delta);
  }, [index, steps.length]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); latest.current.onClose('skip'); } else if (event.key === 'ArrowRight') { event.preventDefault(); go(1); } else if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); } else if (event.key === 'Tab' && popRef.current) {
        const buttons = [...popRef.current.querySelectorAll('button:not(:disabled)')];
        if (!buttons.length) return;
        const at = buttons.indexOf(document.activeElement);
        const next = event.shiftKey ? (at <= 0 ? buttons.length - 1 : at - 1) : (at === buttons.length - 1 ? 0 : at + 1);
        event.preventDefault();
        buttons[next].focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [go]);

  if (!step) return null;
  const last = index === steps.length - 1;
  let hole = null;
  let popStyle = null;
  if (rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    hole = { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 };
    if (isNarrow()) {
      const lower = rect.top + rect.height / 2 > vh / 2;
      popStyle = { left: GAP, right: GAP, ...(lower ? { top: GAP } : { bottom: GAP }) };
    } else {
      const width = Math.min(360, vw - GAP * 2);
      const below = hole.top + hole.height + GAP;
      const above = hole.top - GAP - popH;
      const top = below + popH + GAP <= vh ? below : above >= GAP ? above : Math.max(GAP, vh - popH - GAP);
      popStyle = { width, top, left: Math.min(Math.max(GAP, rect.left), vw - width - GAP) };
    }
  }
  return createPortal(
    <>
      <div className="tour-block" />
      {hole ? <div className="tour-hole" style={hole} /> : null}
      {rect ? (
        <div ref={popRef} className="tour-pop" role="dialog" aria-modal="true" aria-labelledby={titleId} style={popStyle}>
          <span className="k">{index + 1} / {steps.length}</span>
          <h2 id={titleId} className="tour-title">{step.title}</h2>
          <p className="tour-body">{step.body}</p>
          <div className="row tour-actions">
            <Button size="sm" variant="ghostDanger" onClick={() => onClose('skip')}>ข้าม</Button>
            <span className="sp" />
            <Button size="sm" disabled={index === 0} onClick={() => go(-1)}>ย้อน</Button>
            <Button ref={primaryRef} size="sm" variant="primary" onClick={() => go(1)}>{last ? 'เสร็จ' : 'ถัดไป'}</Button>
          </div>
        </div>
      ) : null}
    </>,
    document.body,
  );
}
