import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createWorldLayoutReader, parseWorldLayout } from '../src/sim/worldLayout.js';
import { ORIGIN, client, loggedIn, makeUser, startTestApp } from './helpers.js';

const BLACK = '0 0 0 1';
const WALL = '0.35 0.38 0.42 1';
const RED = '0.9 0.05 0.05 1';
const BLUE = '0.02 0.27 0.9 1';

const visual = (name, size, color, pose = '') => `<visual name="${name}">${pose ? `<pose>${pose}</pose>` : ''}`
  + `<geometry><box><size>${size}</size></box></geometry><material><ambient>${color}</ambient><diffuse>${color}</diffuse></material></visual>`;
const world = (body) => `<?xml version="1.0"?><sdf version="1.6"><world name="W">${body}</world></sdf>`;
const model = (inner, pose = '') => `<model name="m">${pose ? `<pose>${pose}</pose>` : ''}<link name="l">${inner}</link></model>`;

const FIXTURE = world(`
  <model name="ground_plane"><link name="link">
    <collision name="c"><geometry><plane><normal>0 0 1</normal><size>8 8</size></plane></geometry></collision>
    <visual name="v"><geometry><plane><normal>0 0 1</normal><size>8 8</size></plane></geometry><material><diffuse>1 1 1 1</diffuse></material></visual>
  </link></model>
  <model name="maze"><link name="l">
    <collision name="col"><pose>0 0 0 0 0 0</pose><geometry><box><size>0.4 0.02 0.1</size></box></geometry></collision>
    ${visual('line', '0.025 0.4 0.001', BLACK, '-0.8 0.6 0.002 0 0 0')}
    ${visual('wall', '0.4 0.02 0.1', WALL, '0.2 -0.6 0.05 0 0 0')}
    ${visual('goal', '0.3 0.3 0.001', RED, '1.75 0.8 0.003 0 0 0')}
    ${visual('start', '0.3 0.3 0.001', BLUE, '-1.45 -0.8 0.003 0 0 0')}
    ${visual('floor', '5 5 0.01', '1 1 1 1')}
  </link></model>`);

test('parseWorldLayout classifies lines walls starts goals', () => {
  const out = parseWorldLayout(FIXTURE);
  assert.equal(out.frame, 'world');
  assert.equal(out.lines.length, 1);
  assert.equal(out.walls.length, 1);
  assert.equal(out.goals.length, 1);
  assert.equal(out.starts.length, 1);
  assert.deepEqual(out.lines[0], { x: -0.8, y: 0.6, w: 0.025, h: 0.4, yaw: 0 });
  assert.deepEqual(out.goals[0], { x: 1.75, y: 0.8, w: 0.3, h: 0.3, yaw: 0 });
  assert.ok(out.bounds.max_x >= 1.9 && out.bounds.min_x <= -1.6);
});

test('tall blue wall is a wall', () => {
  const out = parseWorldLayout(world(model(visual('w', '0.04 6.44 0.15', '0 0.5 1 1'))));
  assert.equal(out.walls.length, 1);
  assert.equal(out.starts.length, 0);
});

test('composes model and visual poses in 2D', () => {
  const out = parseWorldLayout(world(model(visual('v', '0.2 0.1 0.001', BLACK, '1 0 0 0 0 0'), '1 2 0 0 0 1.5708')));
  assert.equal(out.lines.length, 1);
  assert.ok(Math.abs(out.lines[0].x - 1) < 0.001);
  assert.ok(Math.abs(out.lines[0].y - 3) < 0.001);
  assert.ok(Math.abs(out.lines[0].yaw - 1.571) < 0.001);
});

test('model pose written after the link still applies', () => {
  const xml = world(`<model name="m"><link name="l">${visual('v', '0.2 0.1 0.001', BLACK)}</link><pose>5 6 0 0 0 0</pose></model>`);
  const out = parseWorldLayout(xml);
  assert.deepEqual([out.lines[0].x, out.lines[0].y], [5, 6]);
});

test('skips tilted shapes', () => {
  const out = parseWorldLayout(world(model(visual('v', '0.2 0.1 0.001', BLACK, '0 0 0 0.5 0 0'))));
  assert.deepEqual([out.lines, out.walls, out.starts, out.goals], [[], [], [], []]);
});

test('ignores visuals inside comments', () => {
  const out = parseWorldLayout(world(`<!-- ${model(visual('v', '0.2 0.1 0.001', BLACK))} -->`));
  assert.equal(out.bounds, null);
});

test('bounds cover rotated corners', () => {
  const out = parseWorldLayout(world(model(visual('v', '1 0.001 0.001', BLACK, `0 0 0 0 0 ${Math.PI / 2}`))));
  assert.ok(Math.abs(out.bounds.min_y + 0.5) < 0.001);
  assert.ok(Math.abs(out.bounds.max_y - 0.5) < 0.001);
});

test('empty world', () => {
  const out = parseWorldLayout(world(''));
  assert.deepEqual([out.lines, out.walls, out.starts, out.goals], [[], [], [], []]);
  assert.equal(out.bounds, null);
});

test('too many shapes', () => {
  const xml = world(model([1, 2, 3].map((i) => visual(`v${i}`, '0.2 0.1 0.001', BLACK, `${i} 0 0 0 0 0`)).join('')));
  assert.throws(() => parseWorldLayout(xml, { maxShapes: 2 }), (e) => e.code === 'WORLD_UNREADABLE' && e.status === 422);
});

let dir;
let t;
let member;
let guestCookie;
let reads;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'worlds-'));
  writeFileSync(join(dir, 'Map1.sdf'), FIXTURE);
  writeFileSync(join(dir, 'Big.sdf'), Buffer.alloc(2 * 1024 * 1024 + 1, 32));
  const real = createWorldLayoutReader({ dir });
  reads = [];
  const worldLayout = { read: (name) => { reads.push(name); return real.read(name); } };
  t = await startTestApp({ listWorlds: () => ['Map1', 'Big', 'Gone'], worldLayout });
  member = await loggedIn(t.base, await makeUser(t.db, 'lay'));
  guestCookie = `trial=${t.app.trials.create().token}`;
});
after(() => { t.close(); rmSync(dir, { recursive: true, force: true }); });

test('layout needs a session and refuses guests', async () => {
  assert.equal((await client(t.base).get('/api/v1/sim/worlds/Map1/layout')).status, 401);
  const res = await fetch(`${t.base}/api/v1/sim/worlds/Map1/layout`, { headers: { Cookie: guestCookie, Origin: ORIGIN } });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error.code, 'TRIAL_NOT_ALLOWED');
});

test('layout returns the shapes for a listed world', async () => {
  const res = await member.get('/api/v1/sim/worlds/Map1/layout');
  assert.equal(res.status, 200);
  assert.equal(res.body.world, 'Map1');
  assert.equal(res.body.frame, 'world');
  for (const key of ['lines', 'walls', 'starts', 'goals']) assert.equal(res.body[key].length, 1, key);
});

test('unknown or odd world names are 404 and never reach the reader', async () => {
  reads.length = 0;
  for (const name of ['Nope', '..%2FMap1', 'Map1.sdf', '%2e%2e%2fMap1', 'map1']) {
    const res = await member.get(`/api/v1/sim/worlds/${name}/layout`);
    assert.equal(res.status, 404, name);
    assert.equal(res.body.error.code, 'NOT_FOUND', name);
  }
  assert.deepEqual(reads, []);
});

test('listed world whose file vanished is 404; oversize file is 422', async () => {
  const gone = await member.get('/api/v1/sim/worlds/Gone/layout');
  assert.equal(gone.status, 404);
  const big = await member.get('/api/v1/sim/worlds/Big/layout');
  assert.equal(big.status, 422);
  assert.equal(big.body.error.code, 'WORLD_UNREADABLE');
});

test('reader caches by mtime and size', async () => {
  const reader = createWorldLayoutReader({ dir });
  const first = await reader.read('Map1');
  assert.equal(await reader.read('Map1'), first);
  writeFileSync(join(dir, 'Map1.sdf'), world(model(visual('v', '0.2 0.1 0.001', BLACK))));
  utimesSync(join(dir, 'Map1.sdf'), new Date(), new Date(Date.now() + 5000));
  const next = await reader.read('Map1');
  assert.notEqual(next, first);
  assert.equal(next.lines.length, 1);
  assert.equal(next.goals.length, 0);
  writeFileSync(join(dir, 'Map1.sdf'), FIXTURE);
});
