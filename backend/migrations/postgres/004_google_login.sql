-- Google sign-in (2026-12-12): accounts without a password, a unique Google subject,
-- and open registration replacing the retired invite-only mode. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique ON users (google_sub);
UPDATE site_settings SET value = '"open"' WHERE key = 'registration' AND value = '"invite"';
COMMIT;
