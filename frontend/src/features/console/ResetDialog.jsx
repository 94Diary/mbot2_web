import { useState } from 'react';
import { Button, Modal, TextInput } from '../../ui/index.js';

/**
 * กล่องถามก่อนรีเซ็ตซิม: บันทึกแล้วรีเซ็ต / ไม่บันทึก รีเซ็ตเลย / ยกเลิก
 * canSave = false (ไม่มีสิทธิ์ console.use หรือไม่มีรอบให้บันทึก) → ซ่อนทางเลือกบันทึกและช่องชื่อแผนที่
 */
export function ResetDialog({ attempt, canSave, busy, onCancel, onReset }) {
  const [mapName, setMapName] = useState('');
  const [last, setLast] = useState(null);
  const close = busy ? undefined : onCancel;
  const send = (kind, body) => {
    setLast(kind);
    onReset(body);
  };
  return (
    <Modal title="รีเซ็ตซิม?" onClose={close} actions={(
      <>
        <Button disabled={busy} onClick={onCancel}>ยกเลิก</Button>
        <Button variant="ghostDanger" disabled={busy && last !== 'discard'} loading={busy && last === 'discard'}
          onClick={() => send('discard', { save: false })}>ไม่บันทึก รีเซ็ตเลย</Button>
        {canSave ? (
          <Button variant="primary" disabled={busy && last !== 'save'} loading={busy && last === 'save'}
            onClick={() => send('save', { save: true, map_name: mapName.trim() || null })}>บันทึกแล้วรีเซ็ต</Button>
        ) : null}
      </>
    )}>
      <p>หุ่นทุกตัวจะกลับจุดเริ่มแล้วเริ่มเดินใหม่ โดยไม่ปิด Gazebo · รอบที่ {attempt ?? '—'} จะจบลง</p>
      {canSave ? (
        <TextInput label="ตั้งชื่อแผนที่ (ไม่บังคับ)" value={mapName} maxLength={60} disabled={busy}
          onChange={(e) => setMapName(e.target.value)} hint="ใช้เมื่อกด บันทึกแล้วรีเซ็ต · ตั้งชื่อไว้จะหาแผนที่รอบนี้ในประวัติได้ง่าย" />
      ) : null}
    </Modal>
  );
}
