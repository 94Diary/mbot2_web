-- Console tour (2026-12-13): remember when a member finished or skipped the tour. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_done_at TEXT;
COMMIT;
