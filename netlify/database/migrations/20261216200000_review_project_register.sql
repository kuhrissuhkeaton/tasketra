CREATE TABLE review_project_register (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL REFERENCES review_project_closure(project_id),
  kind text NOT NULL CHECK (kind IN ('risks','issues','assumptions','dependencies','decisions')),
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  removed boolean NOT NULL DEFAULT false
);
CREATE INDEX ON review_project_register (project_id, kind);

INSERT INTO review_project_register (project_id, kind, details) VALUES
 ('sample', 'risks', '{"title":"If final inspection is delayed, then clinic opening may move","probability":"medium","impact":"high","owner_name":"Alex Morgan","mitigation":"Confirm the inspection date with Facilities."}'),
 ('sample', 'issues', '{"title":"One handoff document is missing","severity":"medium","owner_name":"Alex Morgan"}'),
 ('sample', 'assumptions', '{"statement":"Facilities will own maintenance after handoff","owner_name":"Alex Morgan"}'),
 ('sample', 'dependencies', '{"title":"Receive inspection sign-off","direction":"external","owner_name":"Alex Morgan"}'),
 ('sample', 'decisions', '{"title":"Choose the clinic handoff format","context":"The clinic team needs a single place to find operating instructions.","options":["Shared handoff folder","Printed handoff packet"]}'),
 ('customer-portal', 'risks', '{"title":"If accessibility fixes run late, then launch may move","probability":"medium","impact":"medium","owner_name":"Alex Morgan","mitigation":"Review the findings with the delivery team."}');
