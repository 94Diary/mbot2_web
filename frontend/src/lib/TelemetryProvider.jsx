import { useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from './auth.jsx';
import { TelemetryContext } from './telemetry.jsx';
import { trialSample } from './trialSample.js';

const MAX_LOGS = 1000;
const MAX_LINES = 400;
const RETRY_MS = 2000;

const EMPTY_SNAPSHOT = {
  health: null,
  sim: { state: 'idle', steps: {}, world: null, robots: 0, started_at: null, error: null },
  mission: { phase: 'idle', goal_at: {} },
  map: { junctions: [], dead_ends: [], paths: {}, robots: {}, goal: null },
};

/**
 * One WebSocket for the whole console: live snapshot (sim, mission, map, health),
 * the robot log, and the Terminal lines of the running command.
 */
export function TelemetryProvider({ children }) {
  const { user, can, isTrial } = useAuth();
  const allowed = Boolean(user) && can('console.view');
  const trial = !user && Boolean(isTrial);
  // เปลี่ยนผู้ใช้หรือสิทธิ์ = เริ่มสถานะใหม่หมด (ไม่ต้อง setState ใน effect เพื่อล้างของเก่า)
  return <TelemetryStream key={`${user?.id ?? 'anon'}:${allowed}:${trial}`} allowed={allowed} trial={trial}>{children}</TelemetryStream>;
}

function TelemetryStream({ allowed, trial, children }) {
  const { refresh } = useAuth();
  // guest: ข้อมูลตัวอย่างนิ่ง สร้างครั้งเดียวตอน mount · ไม่เปิด WebSocket
  const [sample] = useState(() => (trial ? trialSample() : null));
  const [connection, setConnection] = useState('connecting');
  const [snapshot, setSnapshot] = useState(sample ?? EMPTY_SNAPSHOT);
  const [logs, setLogs] = useState(sample?.logs ?? []);
  const [lines, setLines] = useState([]);
  const [lastDataAt, setLastDataAt] = useState(null);
  // null = ยังไม่เคยเห็น snapshot (เพิ่งต่อ) จึงไม่ล้าง log ที่ได้จาก hello
  const lastSim = useRef(null);

  useEffect(() => {
    if (!allowed) return undefined;
    let active = true;
    let socket;
    let retry;

    const connect = () => {
      if (!active) return;
      setConnection((c) => (c === 'connected' ? 'reconnecting' : c));
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${scheme}://${window.location.host}/ws/telemetry`, ['mbot2.telemetry.v1']);
      socket.onopen = () => active && setConnection('connected');
      socket.onmessage = (event) => {
        if (!active) return;
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.type === 'hello') {
          lastSim.current = null;
          setLogs(message.logs ?? []);
          setLines(message.lines ?? []);
        } else if (message.type === 'log') {
          setLogs((list) => [...list, ...message.items].slice(-MAX_LOGS));
        } else if (message.type === 'simlog') {
          setLines((list) => [...list, ...message.lines].slice(-MAX_LINES));
        } else if (message.type === 'snapshot') {
          // ซิมใหม่เริ่ม: ล้าง log/Terminal ของรอบก่อน
          if (lastSim.current === 'idle' && message.sim.state !== 'idle') {
            setLogs([]);
            setLines((list) => list.slice(-20));
          }
          // เริ่มรีเซ็ต: ล้าง log ของรอบเดิม
          if (lastSim.current === 'running' && message.sim.state === 'resetting') setLogs([]);
          lastSim.current = message.sim.state;
          setSnapshot(message);
          if (message.health?.team_state_fresh) setLastDataAt(Date.now());
        }
      };
      socket.onclose = (event) => {
        if (!active) return;
        if (event.code === 4401) {
          refresh();
          setSnapshot(EMPTY_SNAPSHOT); setLogs([]); setLines([]); setLastDataAt(null);
        }
        setConnection(event.code === 4401 ? 'ended' : 'disconnected');
        if (event.code !== 4401) retry = setTimeout(connect, RETRY_MS);
      };
      socket.onerror = () => socket.close();
    };
    connect();
    return () => {
      active = false;
      clearTimeout(retry);
      socket?.close();
    };
  }, [allowed, refresh]);

  const shown = allowed ? connection : trial ? 'trial' : 'ended';
  const isSample = trial;
  const value = useMemo(() => ({ connection: shown, sample: isSample, ...snapshot, logs, lines, lastDataAt }), [shown, isSample, snapshot, logs, lines, lastDataAt]);
  return <TelemetryContext.Provider value={value}>{children}</TelemetryContext.Provider>;
}
