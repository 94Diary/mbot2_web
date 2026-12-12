-- Email sign-up with a one-time code (2026-12-12): verified emails, first-login display name,
-- and short-lived pending sign-ups. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS needs_display_name INTEGER NOT NULL DEFAULT 0
  CHECK (needs_display_name IN (0, 1));
CREATE TABLE IF NOT EXISTS email_signups (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  verified_at TEXT,
  token_hash TEXT UNIQUE,
  token_expires_at TEXT
);
CREATE INDEX IF NOT EXISTS email_signups_sent_at ON email_signups (sent_at);
ALTER TABLE email_signups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON email_signups FROM PUBLIC;
COMMIT;
