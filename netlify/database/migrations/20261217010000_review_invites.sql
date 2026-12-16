CREATE TABLE review_people_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id text NOT NULL CHECK (scope_id IN ('sample-workspace','sample','customer-portal','leadership-summit')),
  email varchar(160) NOT NULL CHECK (email ~ '^[a-z0-9._+%-]+@example\.invalid$'),
  access_role text NOT NULL CHECK (access_role IN ('admin','project_manager','team_member','stakeholder','guest')),
  access_expires_at timestamptz,
  invited_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX ON review_people_invites (scope_id, email) WHERE revoked_at IS NULL;
