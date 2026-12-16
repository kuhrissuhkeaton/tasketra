CREATE TABLE review_project_closure (
  project_id text PRIMARY KEY,
  closed_at timestamptz,
  checklist jsonb NOT NULL DEFAULT '{}',
  notes text NOT NULL DEFAULT '',
  lessons jsonb NOT NULL DEFAULT '[]'
);

INSERT INTO review_project_closure (project_id) VALUES
  ('sample'), ('customer-portal'), ('leadership-summit');
