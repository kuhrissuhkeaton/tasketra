CREATE TABLE review_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id text NOT NULL REFERENCES review_workspace_members(id),
  page_path varchar(240) NOT NULL,
  message varchar(4000) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
