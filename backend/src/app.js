import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { createAdminRouter } from './admin/routes.js';
import { activeAnnouncements } from './admin/announcements.js';
import { attachUser, sessionToken } from './auth/middleware.js';
import { createTrialStore } from './auth/trials.js';
import { can } from './auth/permissions.js';
import { createAuthRouter } from './auth/routes.js';
import { createContactRouter } from './contact/routes.js';
import { createContentRouter } from './content/routes.js';
import { userForToken } from './auth/sessions.js';
import { DEFAULT_ORIGINS, TELEMETRY_PROTOCOL } from './config/security.js';
import { ConsoleService } from './console/service.js';
import { PUBLIC_SETTINGS, getSettings } from './db/settings.js';
import { errorHandler, sendError } from './http.js';
import { maintenanceGate } from './middleware/maintenance.js';
import { createOriginPolicy } from './middleware/origin.js';
import { MissionRecorder } from './missions/recorder.js';
import { createMissionSaver } from './missions/saver.js';
import { createMissionRouter } from './missions/routes.js';
import { createTelemetryRouter } from './modules/telemetry/routes.js';
import { TelemetryStore } from './modules/telemetry/store.js';
import { SimResetClient } from './sim/reset.js';
import { createSimRouter } from './sim/routes.js';
import { createWorldLayoutReader } from './sim/worldLayout.js';
import { worldDirs } from './sim/worlds.js';
import { createSystemRouter } from './system/routes.js';
import { SimRunner } from './sim/runner.js';

const TICK_MS = 500;
const RECHECK_SESSION_MS = 5000;

/**
 * Composition root: builds the HTTP API and the telemetry WebSocket from injected parts
 * so tests can swap the DB, sim runner and world list.
 */
export function createApp({
  db,
  store = new TelemetryStore(),
  runner = new SimRunner({ wsPath: '/nonexistent' }),
  recorder = new MissionRecorder(),
  origins = DEFAULT_ORIGINS,
  listWorlds = () => [],
  envInfo = () => ({}),
  sessionDays = 7,
  cookieSecure = false,
  backupDir = '/nonexistent/backups',
  wsPath = '/nonexistent',
  contactRateLimit,
  googleClient = null,
  mailer = null,
  simReset = new SimResetClient(),
  resetTimeouts,
  trials = createTrialStore(),
  worldLayout = createWorldLayoutReader({ dir: worldDirs(wsPath).installed }),
}) {
  if (!db) throw new Error('createApp needs a database');
  const saver = createMissionSaver({ db, recorder });
  const service = new ConsoleService({ store, runner, recorder, envInfo, db, saver, simReset, resetTimeouts });
  const originPolicy = createOriginPolicy(origins);
  const app = express();
  app.disable('x-powered-by');
  // Do not trust caller-controlled X-Forwarded-For for authentication limits.
  app.set('trust proxy', false);

  const api = express.Router();
  api.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin' });
    next();
  });
  api.use(originPolicy.middleware);
  api.use(express.json({ limit: '100kb' }));
  api.use(attachUser(db, trials));

  api.get('/site', async (_req, res) => {
    const settings = await getSettings(db);
    const site = Object.fromEntries(PUBLIC_SETTINGS.map((key) => [key, settings[key]]));
    // Only open/closed are public modes; a stale 'invite' value behaves as closed.
    site.registration = settings.registration === 'open' ? 'open' : 'closed';
    site.google_login = Boolean(googleClient);
    site.email_signup = Boolean(mailer);
    res.json(site);
  });
  // สถานะสั้นๆ ให้หน้าแรกแสดง “ROS เชื่อมต่อแล้ว · หุ่นออนไลน์ N ตัว” (ไม่มีข้อมูลส่วนตัว)
  api.get('/site/status', (_req, res) => {
    const health = store.health();
    const sim = runner.state();
    res.json({
      ros_connected: health.ros_node_running,
      sim_state: sim.state,
      robots_online: sim.state === 'running' && health.team_state_fresh ? Object.keys(store.teamData.robots ?? {}).length : 0,
    });
  });
  api.get('/announcements/active', async (req, res) => res.json({ items: await activeAnnouncements(db, req.user) }));
  api.use(createAuthRouter(db, { sessionDays, cookieSecure, googleClient, mailer, trials }));
  api.use(maintenanceGate(db));
  api.use(createContentRouter({ db }));
  api.use(createContactRouter({ db, ...(contactRateLimit ? { rateLimit: contactRateLimit } : {}) }));
  api.use(createSystemRouter({ db, store, runner, backupDir, wsPath, listWorlds, envInfo }));
  api.use(createSimRouter({ db, service, listWorlds, worldLayout }));
  api.use(createMissionRouter({ db, recorder, saver }));
  api.use('/telemetry', createTelemetryRouter(store));
  api.use('/admin', createAdminRouter({ db, runner, store, backupDir }));
  api.use((_req, res) => sendError(res, 404, 'NOT_FOUND', 'ไม่พบ API นี้'));
  api.use(errorHandler);
  app.use('/api/v1', api);

  const server = createServer(app);
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    handleProtocols: (protocols) => (protocols.has(TELEMETRY_PROTOCOL) ? TELEMETRY_PROTOCOL : false),
  });

  const rejectUpgrade = (socket, status, text) => {
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };

  async function upgrade(request, socket, head) {
    if (request.url !== '/ws/telemetry' || !request.headers.origin || !originPolicy.allows(request.headers.origin)) {
      socket.destroy();
      return;
    }
    const token = sessionToken(request);
    const user = await userForToken(db, token);
    if (token && !user) return rejectUpgrade(socket, 401, 'Unauthorized'); // session หมดอายุ/ถูกระงับ
    if (!can(user, 'console.view')) return rejectUpgrade(socket, user ? 403 : 401, user ? 'Forbidden' : 'Unauthorized');
    if ((await getSettings(db)).maintenance && !can(user, 'admin.access')) return rejectUpgrade(socket, 503, 'Service Unavailable');
    return sockets.handleUpgrade(request, socket, head, (client) => {
      client.sessionToken = user ? token : null;
      client.checkedAt = Date.now();
      client.send(JSON.stringify({ type: 'hello', logs: store.logs(200), lines: runner.recentLines(200) }));
      client.send(JSON.stringify(service.snapshot()));
    });
  }
  server.on('upgrade', (request, socket, head) => {
    upgrade(request, socket, head).catch((error) => {
      console.error('WebSocket authentication failed:', error.code || error.name);
      socket.destroy();
    });
  });

  // ส่งเป็นชุดทุก tick: log ใหม่, บรรทัด Terminal ใหม่, และ snapshot
  let pendingLogs = [];
  let pendingLines = [];
  store.on('log', (item) => pendingLogs.push(item));
  runner.on('line', (line) => pendingLines.push(line));

  let broadcasting = false;
  const broadcast = async () => {
    if (broadcasting) return;
    broadcasting = true;
    try {
      const now = Date.now();
      const messages = [];
      if (pendingLogs.length) messages.push(JSON.stringify({ type: 'log', items: pendingLogs }));
      if (pendingLines.length) messages.push(JSON.stringify({ type: 'simlog', lines: pendingLines }));
      messages.push(JSON.stringify(service.snapshot()));
      pendingLogs = [];
      pendingLines = [];
      for (const client of sockets.clients) {
        if (client.readyState !== 1) continue;
        if (now - client.checkedAt > RECHECK_SESSION_MS) {
          client.checkedAt = now;
          if (client.sessionToken && !(await userForToken(db, client.sessionToken))) {
            client.close(4401, 'session ended');
            continue;
          }
        }
        for (const message of messages) client.send(message);
      }
    } finally {
      broadcasting = false;
    }
  };
  const tick = () => broadcast().catch((error) => {
    console.error('WebSocket session check failed:', error.code || error.name);
    for (const client of sockets.clients) if (client.sessionToken) client.close(1011, 'session check failed');
  });
  const timer = setInterval(tick, TICK_MS);
  timer.unref();

  return {
    server,
    store,
    runner,
    recorder,
    saver,
    simReset,
    trials,
    service,
    broadcast,
    async close() {
      clearInterval(timer);
      for (const client of sockets.clients) client.terminate();
      sockets.close();
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    },
  };
}
