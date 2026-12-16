CREATE TABLE review_workspace_members (
  id text PRIMARY KEY,
  display_name text NOT NULL,
  email text UNIQUE NOT NULL,
  access_role text NOT NULL CHECK (access_role IN ('admin','project_manager','team_member','stakeholder','guest')),
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE review_project_members (
  project_id text NOT NULL REFERENCES review_project_closure(project_id),
  member_id text NOT NULL REFERENCES review_workspace_members(id),
  access_role text NOT NULL CHECK (access_role IN ('project_manager','team_member','stakeholder','guest')),
  expires_at timestamptz,
  CHECK ((access_role='guest' AND expires_at IS NOT NULL) OR (access_role<>'guest' AND expires_at IS NULL)),
  PRIMARY KEY (project_id, member_id)
);
INSERT INTO review_workspace_members (id,display_name,email,access_role) VALUES
  ('sample-alex','Alex Morgan','alex@example.invalid','admin'),
  ('sample-jordan','Jordan Lee','jordan@example.invalid','team_member'),
  ('sample-casey','Casey Rivera','casey@example.invalid','guest');
INSERT INTO review_project_members (project_id,member_id,access_role,expires_at) VALUES
  ('sample','sample-jordan','project_manager',NULL),
  ('customer-portal','sample-jordan','team_member',NULL),
  ('leadership-summit','sample-jordan','team_member',NULL),
  ('sample','sample-casey','guest',now() + interval '30 days');
