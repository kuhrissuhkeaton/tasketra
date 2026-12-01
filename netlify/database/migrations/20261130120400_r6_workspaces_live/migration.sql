-- R6 (Step 1 Foundation Plan §1.6 step 4–6; R6-PACKAGE §2.1/§2.7/§3):
-- workspaces go live. Additive only: two new tables, two new columns on
-- workspace_members, and the rebuild of that table's two partial unique
-- indexes so soft-removed rows stop occupying their (workspace, user) /
-- (workspace, email) slots — a re-invite after a removal must create a
-- fresh row with its own lifecycle (R6-PACKAGE §2.4.6, Choice 5). No
-- existing column changes, no existing row is rewritten. This file, once
-- applied, is never edited again (Netlify migration guard).
--
--   feature_flags          -- the release's two switches, seeded at
--                             'legacy'/'legacy'. Read per request, never
--                             cached; a missing row or unrecognised value
--                             resolves to 'legacy' in code, so this
--                             migration landing (or not) can never widen
--                             access by itself (R6-PACKAGE §2.1).
--   workspace_members.invited_by -- who sent the invitation (Marshall
--                             SR-1.6: a departed inviter's pending
--                             invites are suspended and surfaced; that
--                             rule is unimplementable without knowing
--                             the inviter). ON DELETE SET NULL: the
--                             invite record outlives the inviter's
--                             account as history, with the inviter
--                             simply gone.
--   workspace_members.deleted_at -- soft removal from birth (Choice 5).
--                             Every reader filters it out; the row stays
--                             as the audit record.
--   task_owner_mappings    -- the §1.5 owner-mapping decision record
--                             (R6-PACKAGE §2.7): one row per project
--                             touched by a confirmed decision, carrying
--                             the verbatim string, the decision, who
--                             decided, and the exact task ids — the
--                             undo and audit record. batch_id groups the
--                             rows one confirmation wrote.

CREATE TABLE feature_flags (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO feature_flags (key, value) VALUES
  ('access_mode', 'legacy'),
  ('owner_resolution', 'legacy');

ALTER TABLE workspace_members
  ADD COLUMN invited_by UUID NULL REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE workspace_members
  ADD COLUMN deleted_at TIMESTAMPTZ NULL;

DROP INDEX workspace_members_workspace_user_key;
CREATE UNIQUE INDEX workspace_members_workspace_user_key
  ON workspace_members (workspace_id, user_id)
  WHERE user_id IS NOT NULL AND deleted_at IS NULL;

DROP INDEX workspace_members_workspace_email_key;
CREATE UNIQUE INDEX workspace_members_workspace_email_key
  ON workspace_members (workspace_id, invited_email)
  WHERE invited_email IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE task_owner_mappings (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id      UUID NOT NULL,
  workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  owner_text    TEXT NOT NULL,
  decision      TEXT NOT NULL CHECK (decision IN ('member', 'stakeholder', 'text', 'auto_self_match')),
  member_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  task_ids      JSONB NOT NULL DEFAULT '[]'::jsonb,
  decided_by    UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  reverted_at   TIMESTAMPTZ NULL
);

CREATE INDEX task_owner_mappings_workspace_idx ON task_owner_mappings (workspace_id);
CREATE INDEX task_owner_mappings_batch_idx ON task_owner_mappings (batch_id);
