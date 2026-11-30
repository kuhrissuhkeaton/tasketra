-- R5 (Step 1 Foundation Plan §1.4, D1–D5 + Wren flag F-3 amendment):
-- workspaces schema. Additive only: two new tables, three new columns
-- (two nullable, one boolean with a false default), and indexes. No
-- existing column changes, no existing row is rewritten, and NO
-- application code reads or writes any of this in R5 — the backfill is a
-- separate data-only job (scripts/backfill-workspaces.mjs) and access
-- re-pointing is R6. This file, once applied, is never edited again
-- (Netlify migration guard).
--
--   D1 workspaces          -- the team container; exactly one per account
--                             at backfill time, created_by = the account's
--                             user. name is NULL at migration (naming is
--                             an R6 UI decision).
--   D2 workspace_members   -- role (admin|member) governs team
--                             administration only; project access stays
--                             with project_members through Step 1.
--                             The two partial unique indexes are the
--                             backfill's dedupe targets: active rows key
--                             by (workspace_id, user_id), invited rows by
--                             (workspace_id, invited_email).
--   D5 invite_token_hash   -- lands empty; written only by R6 invites.
--   D3 projects.workspace_id -- nullable FK, stamped by the backfill
--                             from projects.owner_id; nothing reads it
--                             in R5.
--   D4 tasks.owner_user_id -- nullable FK, ON DELETE SET NULL; stays
--                             NULL on every row in R5 (values are R6's
--                             §1.5 owner mapping).
--   F-3 projects.is_example -- boolean marker for seeded example
--                             projects, backfilled by the same job using
--                             the example-data title-manifest match.

CREATE TABLE workspaces (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE workspace_members (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id           UUID NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_email     TEXT NULL,
  role              TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status            TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active')),
  invite_token_hash TEXT NULL,
  invited_at        TIMESTAMPTZ DEFAULT now(),
  joined_at         TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX workspace_members_workspace_user_key
  ON workspace_members (workspace_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX workspace_members_workspace_email_key
  ON workspace_members (workspace_id, invited_email) WHERE invited_email IS NOT NULL;
CREATE INDEX workspace_members_user_id_idx ON workspace_members (user_id);

ALTER TABLE projects ADD COLUMN workspace_id UUID NULL REFERENCES workspaces(id);
CREATE INDEX projects_workspace_id_idx ON projects (workspace_id);

ALTER TABLE tasks ADD COLUMN owner_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX tasks_owner_user_id_idx ON tasks (owner_user_id);

ALTER TABLE projects ADD COLUMN is_example BOOLEAN NOT NULL DEFAULT false;
