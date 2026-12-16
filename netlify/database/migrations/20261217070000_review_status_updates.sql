CREATE TABLE review_project_status_updates (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id text NOT NULL REFERENCES review_project_closure(project_id),
  body text NOT NULL,
  health text CHECK (health IN ('on_track', 'at_risk', 'off_track')),
  kind text NOT NULL CHECK (kind IN ('checkin', 'report')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX review_project_status_updates_project_order
  ON review_project_status_updates (project_id, created_at DESC, id DESC);
