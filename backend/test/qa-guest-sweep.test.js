// QA (guest trial, 2026-12-13): sweep every route in src and check a guest cookie never opens more than anonymous does.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import { ORIGIN, makeUser, startTestApp } from './helpers.js';
import { createSession, revokeSession } from '../src/auth/sessions.js';

const SRC = new URL('../src/', import.meta.url).pathname;
const MOUNTS = { 'admin/routes.js': '/admin', 'modules/telemetry/routes.js': '/telemetry' };
// Routes a visitor may already use; a guest is a visitor there (spec 4.3).
const PUBLIC = /^(\/site|\/site\/status|\/announcements\/active|\/lessons|\/lessons\/x|\/search|\/contact|\/consent|\/me|\/auth\/.*)$/;

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.js') ? [path] : [];
  });
}

function routes() {
  const out = [];
  for (const file of files(SRC)) {
    const rel = file.slice(SRC.length);
    const prefix = MOUNTS[rel] ?? '';
    for (const m of readFileSync(file, 'utf8').matchAll(/\b(?:router|api)\.(get|post|put|patch|delete)\('([^']+)'/g)) {
      const path = (prefix + m[2]).replace(/:slug/g, 'x').replace(/:[a-z_]+/g, '1');
      out.push([m[1].toUpperCase(), path]);
    }
  }
  return out;
}

let t;
let guest;
before(async () => {
  t = await startTestApp();
  guest = `trial=${t.app.trials.create().token}`;
});
after(() => t.close());

async function call(method, path, cookie) {
  const headers = { Origin: ORIGIN, 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${t.base}/api/v1${path}`, { method, headers, redirect: 'manual', body: method === 'GET' ? undefined : '{}' });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, code: body?.error?.code };
}

test('the sweep finds the routes it must check', () => {
  const list = routes().map(([m, p]) => `${m} ${p}`);
  assert.ok(list.length >= 80, `found ${list.length}`);
  for (const needed of ['POST /sim/start', 'POST /sim/reset', 'POST /mission/save', 'GET /telemetry/health', 'GET /admin/dashboard', 'GET /sim/worlds/1/layout']) {
    assert.ok(list.includes(needed), needed);
  }
});

test('a guest cookie is never more open than no cookie, and non-public routes answer 403 TRIAL_NOT_ALLOWED', async () => {
  const problems = [];
  for (const [method, path] of routes()) {
    if (path === '/auth/trial' || path === '/auth/logout') continue; // they change the guest session itself
    const anon = await call(method, path);
    const asGuest = await call(method, path, guest);
    const opened = [401, 403].includes(anon.status) && ![401, 403].includes(asGuest.status);
    const wrongCode = anon.code === 'UNAUTHENTICATED' && !PUBLIC.test(path) && asGuest.code !== 'TRIAL_NOT_ALLOWED';
    if (opened || wrongCode) problems.push(`${method} ${path}: anon ${anon.status}/${anon.code} guest ${asGuest.status}/${asGuest.code}`);
    if (!PUBLIC.test(path) && asGuest.status < 300) problems.push(`${method} ${path}: guest got ${asGuest.status}`);
  }
  assert.deepEqual(problems, []);
  assert.ok(t.app.trials.find(guest.slice('trial='.length)), 'the guest session survives the sweep');
});

test('a guest cookie next to a revoked member sid cannot open the telemetry socket', async () => {
  const member = await makeUser(t.db, 'sweep');
  const token = await createSession(t.db, member.id);
  await revokeSession(t.db, token);
  const status = await new Promise((resolve) => {
    const ws = new WebSocket(`${t.base.replace('http', 'ws')}/ws/telemetry`, ['mbot2.telemetry.v1'],
      { headers: { Origin: ORIGIN, Cookie: `sid=${token}; ${guest}` } });
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('open', () => { ws.close(); resolve('open'); });
    ws.on('error', () => resolve('error'));
  });
  assert.equal(status, 401);
});
