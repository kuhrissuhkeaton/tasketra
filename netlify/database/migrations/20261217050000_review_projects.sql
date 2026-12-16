ALTER TABLE review_project_closure
  ADD COLUMN project_name text,
  ADD COLUMN project_description text,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN start_stage text NOT NULL DEFAULT 'execute' CHECK (start_stage IN ('initiate','plan','execute','close')),
  ADD COLUMN roster_notes jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN roadmap jsonb NOT NULL DEFAULT '[]';
UPDATE review_project_closure SET
  project_name=CASE project_id WHEN 'sample' THEN 'Clinic construction' WHEN 'customer-portal' THEN 'Customer portal' ELSE 'Leadership summit' END,
  project_description=CASE project_id WHEN 'sample' THEN 'Prepare the clinic for opening day.' WHEN 'customer-portal' THEN 'Prepare the self-service portal for launch.' ELSE 'Get the summit program and facilitators ready.' END;
ALTER TABLE review_project_closure ALTER COLUMN project_name SET NOT NULL;
ALTER TABLE review_home_tasks ADD COLUMN project_id text REFERENCES review_project_closure(project_id);
UPDATE review_home_tasks AS task SET project_id=project.project_id FROM review_project_closure AS project WHERE task.project_name=project.project_name;

ALTER TABLE review_people_invites DROP CONSTRAINT review_people_invites_scope_id_check;
ALTER TABLE review_people_invites ADD CHECK (
  scope_id IN ('sample-workspace','sample','customer-portal','leadership-summit')
  OR scope_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
);
ALTER TABLE review_programs DROP CONSTRAINT review_programs_project_ids_check;
