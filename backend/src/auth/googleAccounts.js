// Account rules for Google sign-in (docs/api.md "กฎของบัญชี"). Lookups include deleted rows
// because emails stay unique across them; a deleted account is never revived.
import { nowIso, transaction } from '../db/index.js';
import { revokeUserSessions } from './sessions.js';
import {
  createUser, emailLocalPart, toDisplayName, findUserByEmailAnyStatus, findUserByGoogleSub, findUserById, linkGoogleSub, refreshStatus,
} from './users.js';

export function googleDisplayName(claims) {
  return (typeof claims.name === 'string' ? toDisplayName(claims.name) : '') || emailLocalPart(claims.email);
}

/** Claims must already pass verifyGoogleClaims. */
export async function resolveGoogleAccount(db, claims, { registration }) {
  const bySub = await findUserByGoogleSub(db, claims.sub);
  if (bySub) {
    if (bySub.status === 'deleted') return { error: 'ACCOUNT_DELETED' };
    const user = await refreshStatus(db, bySub);
    if (user.status !== 'active') return { error: 'SUSPENDED' };
    return { user, created: false, linked: false, keptPassword: false };
  }

  const byEmail = await findUserByEmailAnyStatus(db, claims.email);
  if (byEmail) {
    if (byEmail.status === 'deleted') return { error: 'ACCOUNT_DELETED' };
    if (byEmail.google_sub != null) return { error: 'GOOGLE_ACCOUNT_MISMATCH' };
    const user = await refreshStatus(db, byEmail);
    if (user.status !== 'active') return { error: 'SUSPENDED' };
    if (user.email_verified_at != null) {
      // Rule b1: the email was proven by a sign-up code, so the password and sessions stay.
      if (!(await linkGoogleSub(db, user.id, claims.sub, { keepPassword: true }))) return { error: 'GOOGLE_ACCOUNT_MISMATCH' };
      return { user: await findUserById(db, user.id), created: false, linked: true, keptPassword: true };
    }
    // Rule b2: never verified; link, drop the old password and sign out every device in one step.
    const linked = await transaction(db, async () => {
      if (!(await linkGoogleSub(db, user.id, claims.sub, { keepPassword: false }))) return false;
      await revokeUserSessions(db, user.id);
      return true;
    });
    if (!linked) return { error: 'GOOGLE_ACCOUNT_MISMATCH' };
    return { user: await findUserById(db, user.id), created: false, linked: true, keptPassword: false };
  }

  if (registration !== 'open') return { error: 'REGISTRATION_CLOSED' };
  const user = await createUser(db, {
    email: claims.email.trim(), displayName: googleDisplayName(claims), password: null, googleSub: claims.sub,
    emailVerifiedAt: nowIso(), needsDisplayName: true,
  });
  return { user, created: true, linked: false, keptPassword: false };
}
