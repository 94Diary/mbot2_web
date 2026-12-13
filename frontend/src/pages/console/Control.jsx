import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { headButtons, headState } from '../../features/console/headState.js';
import { LogList } from '../../features/console/LogList.jsx';
import { MapLegend, MazeMap } from '../../features/console/MazeMap.jsx';
import { ResetDialog } from '../../features/console/ResetDialog.jsx';
import { RobotPicker } from '../../features/console/RobotPicker.jsx';
import { robotNames } from '../../features/console/robotState.js';
import { useLayoutToggle, useWorldLayout } from '../../features/console/useWorldLayout.js';
import { LayoutSwitch } from '../../features/console/WorldLayout.jsx';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { resultInfo, fmtDuration, trialLabel } from '../../lib/format.js';
import { useRobots } from '../../lib/robots.jsx';
import { SIM_ACTIVE, useTelemetry } from '../../lib/telemetry.jsx';
import { useToast } from '../../lib/toast.jsx';
import { Button, ConfirmModal, Gate, Icon, Modal, Notice, Pill, TextInput } from '../../ui/index.js';

function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function MissionHeader({ sim, mission, sample, onClosed }) {
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState(null);
  const [mapName, setMapName] = useState('');
  const [busy, setBusy] = useState(false);
  const state = headState(sim, mission);
  const buttons = headButtons(state, { resetAvailable: Boolean(sim.reset_available) });
  const ended = mission.phase === 'ended';
  // นาฬิกาหยุดเมื่อหุ่นถึงครบ (finished_at) หรือเมื่อจบภารกิจ (ended_at)
  const stopAt = mission.finished_at ?? (ended ? mission.ended_at : null);
  const now = useNow(SIM_ACTIVE.has(sim.state) && !stopAt);
  const since = mission.started_at ?? sim.started_at;
  const elapsed = since ? ((stopAt ? new Date(stopAt).getTime() : now) - new Date(since).getTime()) / 1000 : 0;
  const trial = trialLabel(sim.sim_session, sim.attempt);
  const canStop = sample || can('console.stop');
  const canUse = !sample && can('console.use');
  const off = (key) => sample || busy || !buttons[key];
  const hasResult = mission.phase !== 'idle';

  // รีเซ็ตเสร็จ: resetting → running และ attempt เพิ่ม
  const prev = useRef({ state: sim.state, attempt: sim.attempt });
  useEffect(() => {
    if (prev.current.state === 'resetting' && sim.state === 'running' && sim.attempt > (prev.current.attempt ?? 0)) {
      toast(`รีเซ็ตเสร็จ · เริ่มรอบที่ ${sim.attempt}`);
    }
    prev.current = { state: sim.state, attempt: sim.attempt };
  }, [sim.state, sim.attempt, toast]);

  const act = async (fn, okText) => {
    setBusy(true);
    try {
      const out = await fn();
      if (okText) toast(okText);
      setDialog(null);
      return out;
    } catch (error) {
      toast(error.message, 'err');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const doReset = async (body) => {
    const out = await act(() => api('/sim/reset', { method: 'POST', body }), null);
    if (!out) return;
    toast(out.saved_mission_id != null
      ? `บันทึกรอบที่ ${out.attempt} เป็นภารกิจ #${out.saved_mission_id} แล้ว · กำลังรีเซ็ต`
      : 'กำลังรีเซ็ต หุ่นจะกลับจุดเริ่ม');
  };
  const doSave = async () => {
    const out = await act(() => api('/mission/save', { method: 'POST', body: { map_name: mapName.trim() || null } }), null);
    if (!out) return;
    if (SIM_ACTIVE.has(sim.state)) {
      toast(`บันทึกภารกิจ #${out.id} แล้ว · กด รีเซ็ตซิม เพื่อเริ่มรอบใหม่`);
    } else {
      toast('บันทึกภารกิจแล้ว');
      navigate(`/console/missions/${out.id}`);
    }
  };
  // P2: บันทึก/ทิ้งผลให้สำเร็จก่อน แล้วค่อยปิดซิม · ล้มที่ขั้นแรก = ไม่ปิดซิม กล่องยังเปิด
  const saveOrDiscardThenStop = async (body) => {
    setBusy(true);
    let saved = null;
    try {
      if (body.save) saved = await api('/mission/save', { method: 'POST', body: { map_name: body.map_name ?? null } });
      else await api('/mission/discard', { method: 'POST' });
    } catch (error) {
      toast(error.message, 'err');
      setBusy(false);
      return;
    }
    try {
      await api('/sim/stop', { method: 'POST' });
    } catch (error) {
      toast(`${saved ? `บันทึกภารกิจ #${saved.id} แล้ว` : 'ทิ้งผลแล้ว'} แต่ปิดซิมไม่สำเร็จ: ${error.message} · กด จบภารกิจ อีกครั้ง`, 'err');
      setDialog(null);
      setBusy(false);
      return;
    }
    setDialog(null);
    setBusy(false);
    onClosed({ saved_id: saved?.id ?? null, session: sim.sim_session, started_at: sim.started_at });
  };

  const result = resultInfo(mission.result);
  const endedPill = <Pill tone={result.tone}>จบแล้ว · {result.label}</Pill>;
  let status;
  if (sample) status = <Pill tone="blue">ข้อมูลตัวอย่าง · ไม่ใช่หุ่นจริง</Pill>;
  else if (state === 'ended') status = endedPill;
  else if (state === 'finished') status = ended ? endedPill : <Pill tone="go"><Icon name="check" size={14} />ถึงเป้าหมายครบทุกตัว</Pill>;
  else if (state === 'handled') status = <Pill tone="gray">รอเริ่มรอบใหม่</Pill>;
  else if (state === 'resetting') status = <Pill tone="blue"><span className="spin">↻</span>กำลังรีเซ็ต</Pill>;
  else if (state === 'running') status = <Pill tone="orange"><span className="dot led" />กำลังวิ่ง</Pill>;
  else if (state === 'stopping') status = <Pill tone="warn"><span className="spin">↻</span>กำลังหยุด</Pill>;
  else status = <Pill tone="blue"><span className="spin">↻</span>กำลังเตรียมซิม</Pill>;

  const endPopup = buttons.end === 'P2' && canUse ? 'P2' : 'P1';
  const resetNote = !sample && canStop && !sim.reset_available && ['running', 'finished', 'handled'].includes(state);

  return (
    <section className="card mission-head">
      <div className="col" style={{ gap: 4 }}>
        <span className="k">ภารกิจปัจจุบัน · ซิม · <span className="M">{mission.world ?? sim.world}</span>{trial ? ` · ${trial}` : ''}</span>
        <div className="row wrapr" style={{ gap: 10 }}>
          <h1 style={{ fontSize: 26 }}>ภารกิจใหม่</h1>
          {status}
          {state === 'resetting' || state === 'handled' ? null : <span className="clock">{fmtDuration(elapsed)}</span>}
        </div>
      </div>
      <span className="sp" />
      <div className="row wrapr">
        {canStop ? <Button variant="danger" icon="stop" disabled={off('end')} onClick={() => setDialog(endPopup)}>จบภารกิจ</Button> : null}
        {canUse ? (
          <>
            <Button variant="primary" icon="check" disabled={off('save')} onClick={() => setDialog('P3')}
              title={state === 'running' ? 'กดได้เมื่อหุ่นถึงเป้าหมายครบ หรือหลังจบภารกิจ' : undefined}>บันทึก</Button>
            <Button variant="ghostDanger" icon="trash" disabled={off('discard')} onClick={() => setDialog('P4')}
              title={state === 'running' ? 'กดได้เมื่อหุ่นถึงเป้าหมายครบ หรือหลังจบภารกิจ' : undefined}>ทิ้งผล</Button>
          </>
        ) : null}
        {canStop && !sample ? <Button icon="refresh" disabled={off('reset')} onClick={() => setDialog(buttons.reset)}>รีเซ็ตซิม</Button> : null}
      </div>
      {state === 'running' && canUse ? (
        <p className="muted small" style={{ flexBasis: '100%' }}>บันทึก และ ทิ้งผล กดได้เมื่อหุ่นถึงเป้าหมายครบ หรือหลังจบภารกิจ</p>
      ) : null}
      {state === 'handled' ? (
        <p className="muted small" style={{ flexBasis: '100%' }}>ซิมยังเปิดอยู่ · กด รีเซ็ตซิม เพื่อเล่นรอบใหม่ หรือ จบภารกิจ เพื่อปิดซิม</p>
      ) : null}
      {resetNote ? <p className="muted small" style={{ flexBasis: '100%' }}>รีเซ็ตยังใช้ไม่ได้: โค้ดหุ่นยังไม่มีบริการรีเซ็ต</p> : null}
      {dialog === 'P1' ? (
        <ConfirmModal title="จบภารกิจนี้?" danger confirmLabel="จบภารกิจ" busy={busy} onClose={busy ? undefined : () => setDialog(null)}
          onConfirm={() => act(() => api('/sim/stop', { method: 'POST' }), hasResult ? 'กำลังปิดซิม · เลือกบันทึกหรือทิ้งผลได้เลย' : 'กำลังปิดซิม')}>
          <p>{hasResult ? 'ปิดซิมและหุ่นทุกตัว แผนที่และ log ที่ได้จนถึงตอนนี้จะเก็บไว้ให้บันทึก' : 'ปิดซิมและหุ่นทุกตัว'}</p>
        </ConfirmModal>
      ) : null}
      {dialog === 'P2' ? (
        <ResetDialog intent="end" phase="ended" attempt={sim.attempt} canSave={canUse} busy={busy}
          onCancel={() => setDialog(null)} onReset={saveOrDiscardThenStop} />
      ) : null}
      {dialog === 'P3' ? (
        <Modal title="บันทึกภารกิจ" onClose={busy ? undefined : () => setDialog(null)} actions={(
          <>
            <Button disabled={busy} onClick={() => setDialog(null)}>ยกเลิก</Button>
            <Button variant="primary" loading={busy} onClick={doSave}>บันทึก</Button>
          </>
        )}>
          <p className="muted">ผล: {result.label} · ใช้เวลา {fmtDuration(elapsed)}</p>
          <TextInput label="ตั้งชื่อแผนที่ (ไม่บังคับ)" value={mapName} maxLength={60} onChange={(e) => setMapName(e.target.value)}
            hint="ตั้งชื่อไว้ถ้าอยากหาแผนที่รอบนี้ได้ง่ายในประวัติ" />
        </Modal>
      ) : null}
      {dialog === 'P4' ? (
        <ConfirmModal title="ทิ้งผลภารกิจนี้?" danger confirmLabel="ทิ้งผล" busy={busy} onClose={busy ? undefined : () => setDialog(null)}
          onConfirm={() => act(() => api('/mission/discard', { method: 'POST' }), 'ทิ้งผลแล้ว')}>
          <p>แผนที่และ log ของรอบนี้จะหายไป กู้คืนไม่ได้</p>
        </ConfirmModal>
      ) : null}
      {dialog === 'P5' || dialog === 'P6' ? (
        <ResetDialog phase={dialog === 'P6' ? 'idle' : mission.phase} attempt={sim.attempt} canSave={canUse && hasResult} busy={busy}
          onCancel={() => setDialog(null)} onReset={doReset} />
      ) : null}
    </section>
  );
}

export function Control() {
  const { sim, mission, map, logs, connection, sample } = useTelemetry();
  const { robot } = useRobots();
  const { can } = useAuth();
  const [focus, setFocus] = useState('all');
  const [closed, setClosed] = useState(null);
  const [layoutOn, setLayoutOn] = useLayoutToggle();
  const layoutAllowed = !sample && can('console.use');
  const layout = useWorldLayout(mission.world ?? sim.world ?? null, layoutOn && layoutAllowed);
  const active = SIM_ACTIVE.has(sim.state);

  const names = robotNames(sim.robots || mission.robot_count, map);
  const robots = names.map((ns) => ({
    ns, state: map.robots?.[ns]?.state, goal: Boolean(mission.goal_at?.[ns]), goal_s: mission.goal_elapsed_s?.[ns] ?? null,
  }));
  const counts = useMemo(() => {
    const out = { all: logs.length };
    for (const l of logs) out[l.ns] = (out[l.ns] ?? 0) + 1;
    return out;
  }, [logs]);
  const shownLogs = focus === 'all' ? logs : logs.filter((l) => l.ns === focus);

  // เพิ่งกด "บันทึก/ทิ้งผลแล้วจบ" ในหน้านี้ · ถ้ามีซิมใหม่ (คนละครั้งทดลอง) เปิดขึ้นมาให้กลับไปแสดงหน้าควบคุมตามจริง
  if (closed && !(active && sim.state !== 'stopping' && (sim.sim_session !== closed.session || sim.started_at !== closed.started_at))) {
    return (
      <main className="wrap page">
        <Gate icon="check" title="ซิมปิดแล้ว" action={(
          <>
            {closed.saved_id != null ? <Button variant="primary" icon="arrow" to={`/console/missions/${closed.saved_id}`}>ดูผลภารกิจ</Button> : null}
            <Button variant={closed.saved_id != null ? 'default' : 'primary'} icon="play" to="/console/connect">รันซิมอีกครั้ง</Button>
          </>
        )}>
          {closed.saved_id != null ? `บันทึกภารกิจ #${closed.saved_id} แล้ว` : 'ทิ้งผลรอบนี้แล้ว'}
        </Gate>
      </main>
    );
  }
  if (!active && mission.phase === 'idle') {
    return (
      <main className="wrap page">
        <Gate icon="plug" title="ยังไม่มีภารกิจที่กำลังทำ" action={<Button variant="primary" icon="play" to="/console/connect">ไปรันซิม</Button>}>
          {connection === 'connected' ? 'รันซิมจากหน้าเชื่อมหุ่น แล้วหน้านี้จะแสดงแผนที่และ log สดของหุ่นทุกตัว' : 'กำลังเชื่อมต่อกับ backend…'}
        </Gate>
      </main>
    );
  }
  const focusName = focus === 'all' ? 'ทุกตัว' : robot(focus).display_name;
  const since = mission.started_at ?? sim.started_at;
  const stoppedAt = since && mission.finished_at ? fmtDuration((new Date(mission.finished_at) - new Date(since)) / 1000) : null;
  return (
    <main className="wrap page">
      {!can('console.use') && !sample ? <Notice tone="blue">บัญชีนี้ดูและสั่งหยุดได้ แต่บันทึกภารกิจขึ้นเว็บไม่ได้</Notice> : null}
      <MissionHeader sim={sim} mission={mission} sample={sample} onClosed={setClosed} />
      {sim.state === 'running' && sim.error?.code === 'RESET_FAILED' ? (
        <Notice tone="red">รีเซ็ตไม่สำเร็จ: {sim.error.message} · กดรีเซ็ตอีกครั้ง หรือจบภารกิจแล้วรันใหม่</Notice>
      ) : null}
      {sim.state === 'resetting' ? <Notice tone="blue">กำลังพาหุ่นกลับจุดเริ่ม…</Notice> : null}
      {headState(sim, mission) === 'finished' && stoppedAt ? (
        <Notice tone="go">หุ่นถึงเป้าหมายครบทุกตัวแล้ว หยุดเวลาที่ {stoppedAt} · กด บันทึก หรือ ทิ้งผล ได้เลย ซิมยังเปิดอยู่</Notice>
      ) : null}
      <div className="col" style={{ gap: 8 }} data-tour="robots">
        <div className="k">เลือกหุ่นที่จะดู · กดการ์ดเพื่อสลับทั้งแผนที่และ log</div>
        <RobotPicker robots={robots} value={focus} onChange={setFocus} counts={counts} phase={mission.phase} />
      </div>
      <div className="grid g2 stack-m" style={{ alignItems: 'start' }}>
        <section className="card tight col" data-tour="map">
          <div className="row wrapr"><h2 className="sp" style={{ fontSize: 18 }}>แผนที่ · {focusName}</h2>{sample ? <Pill tone="blue">ตัวอย่าง</Pill> : null}
            <span className="muted small">ทางแยก {map.junctions?.length ?? 0} · ทางตัน {map.dead_ends?.length ?? 0}</span></div>
          {layoutAllowed ? <LayoutSwitch on={layoutOn} onChange={setLayoutOn} state={layout} /> : null}
          <MazeMap map={map} focus={focus} live={sim.state === 'running'} layout={layoutOn && layoutAllowed ? layout.data : null} />
          <MapLegend />
        </section>
        <section className="card tight col" data-tour="log">
          <div className="row wrapr"><h2 className="sp" style={{ fontSize: 18 }}>Log สด · {focusName}</h2>{sample ? <Pill tone="blue">ตัวอย่าง</Pill> : null}
            <span className="muted small">{shownLogs.length} รายการ</span></div>
          <LogList items={shownLogs} live />
        </section>
      </div>
    </main>
  );
}
