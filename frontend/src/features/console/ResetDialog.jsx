import { useState } from 'react';
import { Button, Modal, TextInput } from '../../ui/index.js';

/**
 * กล่องถามก่อนรีเซ็ตซิม (P5/P6) หรือก่อนจบภารกิจตอนผลค้าง (P2)
 * intent: 'reset' | 'end' · phase: 'recording' | 'ended' | 'idle' (idle = ไม่มีผลค้าง → "เริ่มรอบใหม่?" ไม่มีช่องชื่อ)
 * canSave = false (ไม่มีสิทธิ์ console.use หรือไม่มีรอบให้บันทึก) → ซ่อนทางเลือกบันทึกและช่องชื่อแผนที่
 * onReset({ save, map_name? }) ส่งผลที่เลือกกลับไปให้หน้าเรียก API เอง
 */
export function ResetDialog({ intent = 'reset', phase = 'recording', attempt, canSave, busy, onCancel, onReset }) {
  const [mapName, setMapName] = useState('');
  const [last, setLast] = useState(null);
  const close = busy ? undefined : onCancel;
  const send = (kind, body) => {
    setLast(kind);
    onReset(body);
  };
  const ending = intent === 'end';
  const fresh = !ending && phase === 'idle';
  const round = attempt ?? '—';
  const save = canSave && !fresh;

  let title = 'รีเซ็ตซิม?';
  let text = `หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มเดินใหม่ โดยไม่ปิด Gazebo · รอบที่ ${round} จะจบลง`;
  if (ending) {
    title = 'จบภารกิจนี้?';
    text = `ผลรอบที่ ${round} ยังไม่ได้บันทึก · เลือกก่อนปิดซิม`;
  } else if (fresh) {
    title = 'เริ่มรอบใหม่?';
    text = 'หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มเดินใหม่ โดยไม่ปิด Gazebo';
  } else if (phase === 'ended') {
    text = `หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มรอบใหม่ โดยไม่ปิด Gazebo · ผลรอบที่ ${round} ยังไม่ได้บันทึก`;
  }
  const discardLabel = ending ? 'ทิ้งผลแล้วจบ' : 'ไม่บันทึก รีเซ็ตเลย';
  const saveLabel = ending ? 'บันทึกแล้วจบ' : 'บันทึกแล้วรีเซ็ต';

  return (
    <Modal title={title} onClose={close} actions={(
      <>
        <Button disabled={busy} onClick={onCancel}>ยกเลิก</Button>
        {fresh ? (
          <Button variant="primary" loading={busy} onClick={() => send('discard', { save: false })}>รีเซ็ตซิม</Button>
        ) : (
          <Button variant="ghostDanger" disabled={busy && last !== 'discard'} loading={busy && last === 'discard'}
            onClick={() => send('discard', { save: false })}>{discardLabel}</Button>
        )}
        {save ? (
          <Button variant="primary" disabled={busy && last !== 'save'} loading={busy && last === 'save'}
            onClick={() => send('save', { save: true, map_name: mapName.trim() || null })}>{saveLabel}</Button>
        ) : null}
      </>
    )}>
      <p>{text}</p>
      {save ? (
        <TextInput label="ตั้งชื่อแผนที่ (ไม่บังคับ)" value={mapName} maxLength={60} disabled={busy}
          onChange={(e) => setMapName(e.target.value)}
          hint={`ใช้เมื่อกด ${saveLabel} · ตั้งชื่อไว้จะหาแผนที่รอบนี้ในประวัติได้ง่าย`} />
      ) : null}
    </Modal>
  );
}
