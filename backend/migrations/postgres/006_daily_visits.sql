-- Owner dashboard (2026-12-13): per-day visit counters (Thai calendar day, totals only:
-- no IP, user id or token) and an index for dashboard audit lookups. Safe to run again.
BEGIN;
SET LOCAL search_path = mbot2, pg_catalog;
CREATE TABLE IF NOT EXISTS daily_visits (
  day TEXT PRIMARY KEY CHECK (length(day) = 10),
  members INTEGER NOT NULL DEFAULT 0 CHECK (members >= 0),
  trials INTEGER NOT NULL DEFAULT 0 CHECK (trials >= 0),
  trial_signups INTEGER NOT NULL DEFAULT 0 CHECK (trial_signups >= 0)
);
CREATE INDEX IF NOT EXISTS audit_action_at ON audit_log (action, at);
ALTER TABLE daily_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON daily_visits FROM PUBLIC;
COMMIT;
