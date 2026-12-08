-- Redesign (Programs, mockup R28). DRAFT for review; not applied anywhere.
-- Additive only: two new tables. No existing table, column or row changes.
-- Once applied, this file is never edited again (Netlify migration guard).
--
--   programs          -- a named group of projects, shared with everyone in
--                        one workspace. Only workspace Admins create, rename
--                        or delete one (checked in netlify/functions/
--                        programs.mts). deleted_at is a soft delete, so the
--                        screen's Undo can bring a program back.
--   program_projects  -- which projects are in which program. project_id is
--                        the primary key, so a project sits in at most one
--                        program. Removing a project or program removes the
--                        link, never the project. Viewers only ever see the
--                        projects they could already open (the server
--                        filters with the same access rule as /api/projects).

CREATE TABLE IF NOT EXISTS programs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description  TEXT CHECK (description IS NULL OR length(description) <= 1000),
  lead_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS programs_workspace_idx ON programs (workspace_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS program_projects (
  project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  program_id UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  added_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS program_projects_program_idx ON program_projects (program_id);
