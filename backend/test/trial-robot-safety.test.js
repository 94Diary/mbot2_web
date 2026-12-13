// CRITICAL: a guest session must never reach the simulator, the recorder or the reset service.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { SimResetClient } from '../src/sim/reset.js';
import { SimRunner } from '../src/sim/runner.js';
import { ORIGIN, startTestApp } from './helpers.js';

const calls = { spawn: 0, kill: 0, reset: 0 };
let t;
let cookie;

before(async () => {
  const spawn = () => {
    calls.spawn += 1;
    const child = new EventEmitter();
    child.pid = 4242;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    return child;
  };
  const runner = new SimRunner({ wsPath: '/ws', spawn, kill: () => { calls.kill += 1; } });
  const simReset = new SimResetClient();
  simReset.attach({ available: () => true, call: async () => { calls.reset += 1; return { success: true }; } });
  t = await startTestApp({ runner, simReset });
  cookie = `trial=${t.app.trials.create().token}`;
});
after(() => t.close());

async function send(method, path, body, cookieHeader = cookie) {
  const headers = { Origin: ORIGIN };
  if (cookieHeader) headers.Cookie = cookieHeader;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(t.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const count = async (sql) => (await t.db.prepare(sql).get()).n;
const SIM_BODY = { count: 2, world: 'Map1', build: false, headless: true };
const ENDPOINTS = [
  ['POST', '/api/v1/sim/build', {}], ['POST', '/api/v1/sim/start', SIM_BODY],
  ['POST', '/api/v1/sim/reset', { save: false }], ['POST', '/api/v1/sim/stop', {}], ['POST', '/api/v1/sim/stop?wait=1', {}],
  ['POST', '/api/v1/sim/preview', SIM_BODY],
  ['GET', '/api/v1/sim/state'], ['GET', '/api/v1/sim/worlds'], ['GET', '/api/v1/mission/current'],
  ['POST', '/api/v1/mission/save', { map_name: null }], ['POST', '/api/v1/mission/discard', {}],
  ['GET', '/api/v1/missions'], ['GET', '/api/v1/missions/1'], ['GET', '/api/v1/missions/1/goals'],
  ['GET', '/api/v1/missions/1/routes'], ['GET', '/api/v1/missions/1/route-comparison'],
  ['PATCH', '/api/v1/missions/1', { map_name: 'x' }], ['DELETE', '/api/v1/missions/1'],
  ['GET', '/api/v1/me/robot-prefs'], ['PUT', '/api/v1/me/robot-prefs', {}],
  ['POST', '/api/v1/lessons/1/progress', {}], ['DELETE', '/api/v1/lessons/1/progress'],
  ['PATCH', '/api/v1/me', { display_name: 'x' }], ['POST', '/api/v1/me/password', { current: 'a', next: 'b' }],
  ['POST', '/api/v1/me/tour/done', {}],
  ['GET', '/api/v1/telemetry/health'], ['GET', '/api/v1/telemetry/team'], ['GET', '/api/v1/telemetry/logs'],
  ['GET', '/api/v1/admin/dashboard'], ['GET', '/api/v1/admin/users'], ['GET', '/api/v1/admin/system'],
  ['GET', '/api/v1/admin/backups'], ['POST', '/api/v1/admin/backups', {}],
];

for (const [method, path, body] of ENDPOINTS) {
  test(`guest ${method} ${path} -> 403 TRIAL_NOT_ALLOWED`, async () => {
    const res = await send(method, path, body);
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'TRIAL_NOT_ALLOWED');
    assert.equal(res.body.error.message, 'โหมด guest ทำสิ่งนี้ไม่ได้ สมัครสมาชิกเพื่อใช้งานจริง');
  });
}

for (const [method, path, body] of ENDPOINTS) {
  test(`no cookie ${method} ${path} keeps 401 UNAUTHENTICATED`, async () => {
    const res = await send(method, path, body, null);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED');
  });
}

test('guest never reaches the simulator, the recorder or the reset service', async () => {
  const before = {
    audit: await count('SELECT COUNT(*) AS n FROM audit_log'), missions: await count('SELECT COUNT(*) AS n FROM missions'),
    users: await count('SELECT COUNT(*) AS n FROM users'), sim: t.app.runner.state(), mission: t.app.recorder.status(),
  };
  for (const [method, path, body] of ENDPOINTS) await send(method, path, body);
  assert.deepEqual(calls, { spawn: 0, kill: 0, reset: 0 });
  assert.equal(await count('SELECT COUNT(*) AS n FROM audit_log'), before.audit);
  assert.equal(await count('SELECT COUNT(*) AS n FROM missions'), before.missions);
  assert.equal(await count('SELECT COUNT(*) AS n FROM users'), before.users);
  assert.deepEqual(t.app.runner.state(), before.sim);
  assert.deepEqual(t.app.recorder.status(), before.mission);
});

function openSocket(cookieHeader) {
  const ws = new WebSocket(`${t.base.replace('http:', 'ws:')}/ws/telemetry`, ['mbot2.telemetry.v1'], {
    headers: { Origin: ORIGIN, ...(cookieHeader ? { Cookie: cookieHeader } : {}) },
  });
  return new Promise((resolve) => {
    ws.once('open', () => resolve({ ws, status: 101 }));
    ws.once('unexpected-response', (_req, res) => resolve({ ws, status: res.statusCode }));
    ws.once('error', () => resolve({ ws, status: 0 }));
  });
}

test('guest cookie alone cannot open the telemetry socket', async () => {
  const socket = await openSocket(cookie);
  assert.equal(socket.status, 401);
  socket.ws.close();
});

test('expired sid plus valid trial is still a guest and the socket stays closed', async () => {
  const mixed = `sid=${'x'.repeat(43)}; ${cookie}`;
  const res = await send('POST', '/api/v1/sim/start', SIM_BODY, mixed);
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'TRIAL_NOT_ALLOWED');
  const socket = await openSocket(mixed);
  assert.equal(socket.status, 401);
  socket.ws.close();
  assert.equal(calls.spawn, 0);
});

test('an expired guest cookie is anonymous again (401)', async () => {
  let now = Date.now();
  const clock = await startTestApp({ trials: (await import('../src/auth/trials.js')).createTrialStore({ now: () => now }) });
  try {
    const made = clock.app.trials.create();
    now += 2 * 3600000;
    const res = await fetch(`${clock.base}/api/v1/sim/start`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: `trial=${made.token}`, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 401);
  } finally { await clock.close(); }
});
