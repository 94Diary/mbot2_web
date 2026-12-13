import { Router } from 'express';
import { requirePerm } from '../auth/middleware.js';
import { auditFor } from '../db/audit.js';
import { previewCommands, validateStart } from './commands.js';
import { notFound } from '../http.js';
import { validateReset } from './reset.js';

export function createSimRouter({ db, service, listWorlds, worldLayout }) {
  const router = Router();
  const { runner } = service;

  router.get('/sim/worlds', requirePerm('console.use'), (_req, res) => {
    res.json({ items: listWorlds() });
  });

  router.get('/sim/worlds/:world/layout', requirePerm('console.use'), async (req, res) => {
    if (!listWorlds().includes(req.params.world)) throw notFound('ไม่พบสนามนี้');
    res.json(await worldLayout.read(req.params.world));
  });

  router.get('/sim/state', requirePerm('console.view'), (_req, res) => {
    res.json({ ...service.simState(), lines: runner.recentLines(200) });
  });

  router.post('/sim/preview', requirePerm('console.use'), (req, res) => {
    res.json({ commands: previewCommands(validateStart(req.body, listWorlds())) });
  });

  router.post('/sim/build', requirePerm('console.use'), async (req, res) => {
    runner.build();
    await auditFor(db, req)({ action: 'sim.build', targetType: 'sim', summary: 'Build โค้ดหุ่น (colcon build)' });
    res.status(202).json(service.simState());
  });

  router.post('/sim/start', requirePerm('console.use'), async (req, res) => {
    const options = validateStart(req.body, listWorlds());
    await service.start(options, req.user.id);
    await auditFor(db, req)({ action: 'sim.start', targetType: 'sim', targetId: options.world,
      summary: `รันซิม ${options.count} ตัว สนาม ${options.world}`, after: options });
    res.status(202).json(service.simState());
  });

  router.post('/sim/reset', requirePerm('console.stop'), async (req, res) => {
    const input = validateReset(req.body);
    const { sim, savedMissionId, simSession, attemptEnded } = await service.reset(req, input);
    await auditFor(db, req)({ action: 'sim.reset', targetType: 'sim', targetId: sim.world ?? runner.options?.world ?? null,
      summary: `รีเซ็ตซิม ทดลองครั้งที่ ${simSession} จบรอบที่ ${attemptEnded} (${savedMissionId ? `บันทึก #${savedMissionId}` : 'ไม่บันทึก'})`,
      after: { save: input.save, sim_session: simSession, attempt_ended: attemptEnded, saved_mission_id: savedMissionId } });
    res.status(202).json({ ...sim, saved_mission_id: savedMissionId });
  });

  router.post('/sim/stop', requirePerm('console.stop'), async (req, res) => {
    const wasActive = runner.state().state !== 'idle';
    const stopping = service.stop();
    // A non-waiting request still owns the eventual async save/stop failure.
    stopping.catch((error) => console.error('Simulator stop failed:', error));
    if (wasActive) await auditFor(db, req)({ action: 'sim.stop', targetType: 'sim', summary: 'หยุดซิมทุกตัว' });
    if (req.query.wait === '1') await stopping;
    res.status(202).json(service.simState());
  });

  return router;
}
