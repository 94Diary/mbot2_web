import { badRequest } from '../http.js';

// The only ROS service the backend may call. Fixed name and type, empty request,
// nothing from the user ever reaches ROS (CLAUDE.md "ความปลอดภัยของหุ่น").
export const RESET_SERVICE = '/maze_sim/reset';
export const RESET_SERVICE_TYPE = 'std_srvs/srv/Trigger';

/** Slot that ros.js plugs the real rclnodejs client into; tests plug a fake. */
export class SimResetClient {
  attach(impl) { this.impl = impl; }

  detach() { this.impl = null; }

  available() {
    try {
      return Boolean(this.impl?.available());
    } catch {
      return false;
    }
  }

  /** Resolves { success, message }; rejects when ROS is not connected or the call times out. */
  call(timeoutMs) {
    if (!this.impl) return Promise.reject(new Error('ROS ยังไม่เชื่อม'));
    return this.impl.call(timeoutMs);
  }
}

export function rosResetImpl(client) {
  return {
    available: () => client.isServiceServerAvailable(),
    call: (ms) => client.sendRequestAsync({}, { timeout: ms }).then((r) => ({
      success: r?.success === true,
      message: String(r?.message ?? '').slice(0, 200),
    })),
  };
}

/** body → { save, mapName }; map_name only matters when saving. */
export function validateReset(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('รูปแบบไม่ถูกต้อง');
  if (typeof body.save !== 'boolean') throw badRequest('เลือกว่าจะบันทึกหรือไม่', { save: 'ต้องเป็น true หรือ false' });
  if (!body.save) return { save: false, mapName: null };
  const name = body.map_name;
  if (name !== undefined && name !== null && (typeof name !== 'string' || name.trim().length > 60)) {
    throw badRequest('ชื่อแผนที่ยาวได้ไม่เกิน 60 ตัว', { map_name: 'ยาวไม่เกิน 60 ตัว' });
  }
  return { save: true, mapName: name?.trim() || null };
}
