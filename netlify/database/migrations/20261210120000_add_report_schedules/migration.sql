-- Redesign (Reports, mockup R6: "How often? Once / Every Friday / Monthly").
-- DRAFT for review; not applied anywhere. Additive only: two new tables.
-- No existing table, column or row changes. Once applied, this file is
-- never edited again (Netlify migration guard).
--
--   report_schedules   -- a project report someone asked to be emailed on a
--                         schedule. It is sent at 8am in the creator's time
--                         zone (users.timezone) on the chosen weekday, or on
--                         the chosen day of the month, built from what the
--                         creator can see at that moment. last_sent_on is the
--                         creator's local day it last went out, so an hourly
--                         job can never send it twice in one day. paused_at
--                         stops sending without losing the setup;
--                         deleted_at is a soft delete so the screen's Undo
--                         can bring it back.
--   report_recipients  -- who gets it: any email address, at most 10 per
--                         report (checked in netlify/functions/
--                         report-schedules.mts). unsubscribe_token is a
--                         random value in each email's one-click
--                         unsubscribe link; it only ever lets that one
--                         address stop that one report. unsubscribed_at is
--                         kept so the address is never re-added silently.

CREATE TABLE IF NOT EXISTS report_schedules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_by   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  audience     TEXT NOT NULL CHECK (audience IN ('sponsor', 'team', 'client', 'me')),
  sections     TEXT[] NOT NULL DEFAULT '{}',
  frequency    TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly')),
  weekday      SMALLINT CHECK (weekday BETWEEN 0 AND 6),
  month_day    SMALLINT CHECK (month_day BETWEEN 1 AND 28),
  note         TEXT CHECK (note IS NULL OR length(note) <= 500),
  last_sent_on DATE,
  last_result  TEXT,
  paused_at    TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ,
  CHECK ((frequency = 'weekly' AND weekday IS NOT NULL) OR (frequency = 'monthly' AND month_day IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS report_schedules_project_idx ON report_schedules (project_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS report_schedules_due_idx ON report_schedules (frequency) WHERE deleted_at IS NULL AND paused_at IS NULL;

CREATE TABLE IF NOT EXISTS report_recipients (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id       UUID NOT NULL REFERENCES report_schedules(id) ON DELETE CASCADE,
  email             TEXT NOT NULL CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  unsubscribe_token TEXT NOT NULL UNIQUE,
  unsubscribed_at   TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, email)
);
