-- Redesign (Settings -> Notifications). DRAFT for review; not applied
-- anywhere. Additive only: four new columns on users, all with safe
-- defaults. No existing column or row changes. Once applied, this file is
-- never edited again (Netlify migration guard).
--
-- Emails a person can turn off. Everyone starts with all of them ON, so
-- nothing changes for anyone until they choose. Security, password,
-- verification, billing and ownership emails are not listed here: they
-- always go out.
--
--   email_decision_responses  "Someone answered your decision"
--                             (netlify/functions/decision-public.mts)
--   email_invite_accepted     "Someone accepted your invitation"
--                             (netlify/lib/workspaces.ts)
--   email_founder_news        check-ins and news from Tasketra to founding members
--                             (founding-member-pulse.mts, lib/broadcast.ts)
--   email_news_token          random value in the one-click "stop these
--                             emails" link at the bottom of check-ins and
--                             news. Made the first time one is sent. It can
--                             only ever turn email_founder_news off for that
--                             one person.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_decision_responses BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_invite_accepted    BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_founder_news       BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_news_token         TEXT UNIQUE;
