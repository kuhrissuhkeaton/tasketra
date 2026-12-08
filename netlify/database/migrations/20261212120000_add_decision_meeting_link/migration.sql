-- Redesign (Meetings, mockup R30: "Decision recorded ... It is added to
-- Decisions and linked to this meeting."). DRAFT for review; not applied
-- anywhere. Additive only: one nullable column and one index. No existing
-- row changes: every decision today has no meeting. Once applied, this file
-- is never edited again (Netlify migration guard).
--
--   decision_requests.meeting_id -- the meeting where the decision was made,
--     either recorded there in one sentence or settled there from a decision
--     that was waiting. NULL for every other decision. ON DELETE SET NULL:
--     meetings are soft-deleted in practice, so a hard delete is rare, and
--     if one happens the decision itself stays. Reopening a decision clears
--     the link, because it is no longer decided at that meeting.

ALTER TABLE decision_requests
  ADD COLUMN IF NOT EXISTS meeting_id UUID REFERENCES meetings(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_decision_requests_meeting
  ON decision_requests(meeting_id) WHERE meeting_id IS NOT NULL;
