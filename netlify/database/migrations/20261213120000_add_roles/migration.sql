-- Five roles (Admin, Project manager, Team member, Stakeholder, Guest),
-- step 2 of the plan Karissa approved on Dec 8, 2026. DRAFT for review.
--
-- Additive only: three new nullable columns and one new switch row. No
-- existing column changes and no existing row is rewritten. Empty means
-- "today's behaviour": a workspace Admin stays Admin, a Member is treated
-- as a Project manager, and a person invited to one project keeps full
-- edit rights there. Nothing reads these until roles_mode is turned on,
-- and it is seeded 'off'. This file, once applied, is never edited again.

ALTER TABLE workspace_members
  ADD COLUMN IF NOT EXISTS access_role TEXT NULL
  CHECK (access_role IN ('admin', 'project_manager', 'team_member', 'stakeholder', 'guest'));

ALTER TABLE project_members
  ADD COLUMN IF NOT EXISTS access_role TEXT NULL
  CHECK (access_role IN ('admin', 'project_manager', 'team_member', 'stakeholder', 'guest'));

-- When a guest's access to that one project ends. Empty: no end date.
ALTER TABLE project_members
  ADD COLUMN IF NOT EXISTS access_expires_at TIMESTAMPTZ NULL;

INSERT INTO feature_flags (key, value) VALUES ('roles_mode', 'off')
  ON CONFLICT (key) DO NOTHING;
