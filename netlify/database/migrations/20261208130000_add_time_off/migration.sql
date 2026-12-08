-- Redesign (Workload): time off and holidays, so each person's weekly
-- capacity can drop for the days they are away. DRAFT for review; not
-- applied anywhere. Additive only: one new table. Nothing renamed,
-- dropped, or backfilled, and no existing row changes.
--
-- Kept per account, like workload_capacity (20261208120000): what one
-- account records never changes what a teammate sees. person_name is the
-- name as Workload shows it, compared without case or outer spaces; NULL
-- means everyone (a holiday). Whole days only, from start_date to
-- end_date inclusive; weekends inside a range are ignored by the screen.
-- A range is at most a year long so one typo cannot blank out a decade.
CREATE TABLE IF NOT EXISTS time_off (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_name     TEXT CHECK (person_name IS NULL OR btrim(person_name) <> ''),
  start_date      DATE NOT NULL,
  end_date        DATE NOT NULL,
  note            TEXT,
  created_at      TIMESTAMPTZ DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (end_date - start_date <= 366)
);
CREATE INDEX IF NOT EXISTS time_off_account_end_idx ON time_off (account_user_id, end_date);
