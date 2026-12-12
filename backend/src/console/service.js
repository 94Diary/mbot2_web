import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { can } from '../auth/permissions.js';
import { HttpError, conflict, forbidden } from '../http.js';
import { buildMap } from '../missions/mapModel.js';
import { lastSimSession } from '../missions/repo.js';

/** Reads the robot code version so every mission records which commit it ran. */
export function gitInfo(wsPath) {
  const git = (...args) => {
    try {
      return execFileSync('git', ['-C', join(wsPath, 'src'), ...args], { encoding: 'utf8', timeout: 2000 }).trim();
    } catch {
      return null;
    }
  };
  return { code_commit: git('rev-parse', '--short', 'HEAD'), code_branch: git('rev-parse', '--abbrev-ref', 'HEAD') };
}

/**
 * Wires the sim runner, live telemetry and mission recorder together:
 * start → clear old run → launch → first team state = linked/running → record → stop = mission ended.
 */
export class ConsoleService {
  constructor({ store, runner, recorder, envInfo = () => ({}), db, saver, simReset, resetTimeouts = { callMs: 10000, linkMs: 10000 } }) {
    this.store = store;
    this.runner = runner;
    this.recorder = recorder;
    this.envInfo = envInfo;
    this.db = db;
    this.saver = saver;
    this.simReset = simReset;
    this.resetTimeouts = resetTimeouts;
    this.lastSession = new Map(); // userId → latest sim_session started in this process
    this.pendingReset = null; // { oldRunId, callOk, sawNewRun, timer }

    store.on('team', (team) => {
      runner.markLinked();
      this.recorder.observe(team, store.paths.read());
      const pending = this.pendingReset;
      if (pending) {
        pending.sawNewRun = true; // the store already drops states of the old run
        if (pending.callOk) this.#settle(pending, null);
      }
    });
    store.on('log', (entry) => this.recorder.addLog({ ns: entry.ns, level: entry.level, kind: entry.kind, msg: entry.msg }));
    runner.on('running', () => {
      const opts = runner.options;
      this.recorder.begin({
        world: opts.world, robotCount: opts.count, headless: opts.headless, startedBy: opts.startedBy,
        simSession: opts.simSession, attempt: runner.attempt, env: this.envInfo(),
      });
      this.recorder.observe(store.teamData, store.paths.read());
    });
    runner.on('ended', ({ reason }) => this.recorder.end(reason));
    // Left `resetting` some other way (stop, crash): the pending robot answer no longer matters.
    runner.on('state', (state) => {
      if (this.pendingReset && state.state !== 'resetting') this.#dropPending();
    });
  }

  simState() {
    return { ...this.runner.state(), reset_available: this.simReset.available() };
  }

  async start(options, userId) {
    if (this.runner.state().state !== 'idle') return this.runner.start(options); // throws BUSY
    const simSession = Math.max(this.lastSession.get(userId) ?? 0, await lastSimSession(this.db, userId)) + 1;
    if (this.runner.state().state !== 'idle') return this.runner.start(options); // started meanwhile → BUSY
    this.lastSession.set(userId, simSession);
    this.store.resetRun();
    this.recorder.discard();
    return this.runner.start({ ...options, startedBy: userId, simSession });
  }

  stop() {
    return this.runner.stop();
  }

  /**
   * End the current attempt (save or discard) and ask the robots to restart.
   * Returns right after the request is accepted; the robot answer settles in the background.
   */
  async reset(req, { save, mapName }) {
    const { runner, recorder, store, saver, simReset } = this;
    if (runner.status === 'resetting') throw conflict('BUSY', 'กำลังรีเซ็ตอยู่');
    if (runner.status !== 'running') throw conflict('NOT_RUNNING', 'ซิมยังไม่พร้อม รอให้หุ่นวิ่งก่อน');
    if (saver.isSaving()) throw conflict('SAVING', 'กำลังบันทึกภารกิจ');
    if (save && recorder.phase === 'idle') throw conflict('NOTHING_TO_SAVE', 'ไม่มีรอบให้บันทึก');
    if (save) {
      if (!can(req.user, 'console.use')) throw forbidden();
      saver.assertCanSave(req.user);
    }
    if (!simReset.available()) {
      throw new HttpError(503, 'RESET_UNAVAILABLE', 'โค้ดหุ่นยังไม่มีบริการรีเซ็ต (/maze_sim/reset) · อัปเดตโค้ดหุ่นแล้ว build ใหม่');
    }
    const oldRunId = store.teamData?.run_id;
    if (typeof oldRunId !== 'string' || oldRunId === '') {
      throw new HttpError(503, 'RESET_UNAVAILABLE', 'โค้ดหุ่นไม่ส่ง run_id จึงรีเซ็ตไม่ได้');
    }
    const simSession = runner.options?.simSession ?? null;
    const attemptEnded = runner.attempt;
    runner.enterResetting();
    recorder.end('reset');
    let savedMissionId = null;
    if (save) {
      try {
        savedMissionId = await saver.save(req, { mapName });
      } catch (error) {
        if (runner.status === 'resetting') runner.cancelReset();
        throw error;
      }
    } else {
      recorder.discard();
    }
    // Stopped while saving: nothing left to reset.
    if (runner.status !== 'resetting') return { sim: this.simState(), savedMissionId, simSession, attemptEnded };

    store.beginReset(oldRunId);
    const pending = { oldRunId, callOk: false, sawNewRun: false, timer: null };
    this.pendingReset = pending;
    (async () => simReset.call(this.resetTimeouts.callMs))().then(
      (answer) => {
        if (this.pendingReset !== pending) return;
        if (answer?.success !== true) return this.#settle(pending, answer?.message || 'หุ่นปฏิเสธการรีเซ็ต');
        pending.callOk = true;
        if (pending.sawNewRun) return this.#settle(pending, null);
        pending.timer = setTimeout(
          () => this.#settle(pending, 'หุ่นไม่ส่งสถานะรอบใหม่ภายใน 10 วินาที'), this.resetTimeouts.linkMs,
        );
      },
      (error) => {
        if (this.pendingReset !== pending) return;
        this.#settle(pending, error?.name === 'TimeoutError' ? 'หุ่นไม่ตอบภายใน 10 วินาที' : String(error?.message ?? 'รีเซ็ตไม่สำเร็จ').slice(0, 200));
      },
    );
    return { sim: this.simState(), savedMissionId, simSession, attemptEnded };
  }

  #dropPending() {
    clearTimeout(this.pendingReset?.timer);
    this.pendingReset = null;
    this.store.endReset();
  }

  /** failure = message, success = null; ignored when this reset is no longer the pending one. */
  #settle(pending, failure) {
    if (this.pendingReset !== pending) return;
    this.#dropPending();
    if (failure === null) this.runner.finishReset();
    else this.runner.failReset(failure);
  }

  /** Everything the console needs, sent over the WebSocket every tick. */
  snapshot() {
    return {
      type: 'snapshot',
      health: this.store.health(),
      sim: this.simState(),
      mission: this.recorder.status(),
      map: buildMap(this.store.teamData, this.store.paths.read()),
    };
  }
}
