// Repo for pending email sign-ups (docs/data-model.md "email_signups"). SQL only.
// Rows for emails that already have an account look exactly like the rest.

export async function findSignup(db, email) {
  return (await db.prepare('SELECT * FROM email_signups WHERE email = ?').get(email)) ?? null;
}

/**
 * Starts a fresh code for the email. The conflict branch only overwrites a row whose cooldown
 * has passed (`sent_at <= cooldownBefore`), so two parallel requests cannot both send a code.
 * Returns the number of rows written (0 = still cooling down).
 */
export async function upsertSignup(db, { email, codeHash, sentAt, expiresAt, cooldownBefore }) {
  const result = await db.prepare(`INSERT INTO email_signups (email, code_hash, sent_at, expires_at, attempts, verified_at, token_hash, token_expires_at)
    VALUES (?, ?, ?, ?, 0, NULL, NULL, NULL)
    ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, sent_at = excluded.sent_at,
      expires_at = excluded.expires_at, attempts = 0, verified_at = NULL, token_hash = NULL, token_expires_at = NULL
    WHERE email_signups.sent_at <= ?`).run(email, codeHash, sentAt, expiresAt, cooldownBefore);
  return Number(result.changes);
}

/** Reserves one comparison atomically; 0 = expired, missing or out of attempts. */
export async function reserveAttempt(db, email, now) {
  const result = await db.prepare('UPDATE email_signups SET attempts = attempts + 1 WHERE email = ? AND attempts < 5 AND expires_at > ?')
    .run(email, now);
  return Number(result.changes);
}

export async function markVerified(db, email, { tokenHash, verifiedAt, tokenExpiresAt }) {
  await db.prepare('UPDATE email_signups SET verified_at = ?, token_hash = ?, token_expires_at = ? WHERE email = ?')
    .run(verifiedAt, tokenHash, tokenExpiresAt, email);
}

export async function findSignupByToken(db, tokenHash) {
  return (await db.prepare('SELECT * FROM email_signups WHERE token_hash = ?').get(tokenHash)) ?? null;
}

/** Consumes a still-valid token; returns the number of rows deleted (1 = consumed). */
export async function deleteSignupByToken(db, tokenHash, now) {
  const result = await db.prepare('DELETE FROM email_signups WHERE token_hash = ? AND token_expires_at > ?').run(tokenHash, now);
  return Number(result.changes);
}

export async function deleteSignup(db, email, sentAt) {
  await db.prepare('DELETE FROM email_signups WHERE email = ? AND sent_at = ?').run(email, sentAt);
}

export async function deleteStaleSignups(db, beforeIso) {
  await db.prepare('DELETE FROM email_signups WHERE sent_at < ?').run(beforeIso);
}
