import { HttpError, parseCookies } from '../http.js';
import { can } from './permissions.js';
import { SESSION_COOKIE, userForToken } from './sessions.js';
import { trialToken } from './trials.js';

const trialDenied = () => new HttpError(403, 'TRIAL_NOT_ALLOWED', 'โหมด guest ทำสิ่งนี้ไม่ได้ สมัครสมาชิกเพื่อใช้งานจริง');

export function sessionToken(req) {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE];
}

export function attachUser(db, trials) {
  return async (req, _res, next) => {
    req.user = (await userForToken(db, sessionToken(req)));
    // A guest has no user: every requirePerm/requireLogin refuses it by default.
    req.trial = req.user ? null : trials.find(trialToken(req));
    next();
  };
}

export function requireLogin(req, _res, next) {
  if (!req.user) return next(req.trial ? trialDenied() : new HttpError(401, 'UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อน'));
  return next();
}

export function requirePerm(key) {
  return (req, _res, next) => {
    if (can(req.user, key)) return next();
    if (!req.user) return next(req.trial ? trialDenied() : new HttpError(401, 'UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อน'));
    return next(new HttpError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ทำสิ่งนี้'));
  };
}
