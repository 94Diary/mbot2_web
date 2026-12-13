import { can } from '../auth/permissions.js';
import { auditFor } from '../db/audit.js';
import { conflict, forbidden } from '../http.js';
import { saveMission } from './repo.js';

/** Stores the ended mission; shared by /mission/save and /sim/reset. One save at a time. */
export function createMissionSaver({ db, recorder }) {
  let saving = false;

  const assertOwner = (user, message) => {
    if (recorder.meta.startedBy !== user.id && !can(user, 'data.view')) throw forbidden(message);
  };
  const assertCanSave = (user) => assertOwner(user, 'บันทึกได้เฉพาะคนที่เริ่มภารกิจนี้');

  return {
    isSaving: () => saving,
    assertCanSave,
    assertCanDiscard: (user) => assertOwner(user, 'ทิ้งผลได้เฉพาะคนที่เริ่มภารกิจนี้'),
    /** Caller validates mapName. Returns the new mission id. */
    async save(req, { mapName }) {
      if (saving) throw conflict('SAVING', 'กำลังบันทึกภารกิจ');
      if (!recorder.canClose()) throw conflict('NOT_ENDED', 'จบภารกิจก่อนจึงจะบันทึกได้');
      assertCanSave(req.user);
      const meta = recorder.meta;
      saving = true;
      try {
        recorder.closeIfFinished();
        const id = await saveMission(db, meta.startedBy, recorder.summary(), { mapName });
        // A new run may have begun while the previous mission was being stored.
        if (recorder.meta === meta) recorder.discard();
        await auditFor(db, req)({ action: 'mission.save', targetType: 'mission', targetId: id, summary: `บันทึกภารกิจ #${id}` });
        return id;
      } finally {
        saving = false;
      }
    },
  };
}
