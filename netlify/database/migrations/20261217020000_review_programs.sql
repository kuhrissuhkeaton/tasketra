CREATE TABLE review_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(120) NOT NULL,
  description varchar(1000),
  lead_id text REFERENCES review_workspace_members(id),
  project_ids text[] NOT NULL DEFAULT '{}'
    CHECK (project_ids <@ ARRAY['sample','customer-portal','leadership-summit']::text[]),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed boolean NOT NULL DEFAULT false
);
INSERT INTO review_programs (name,description,lead_id,project_ids)
VALUES ('Clinic and digital services','Coordinate the clinic opening and the customer portal launch.',
        'sample-alex',ARRAY['sample','customer-portal']);
