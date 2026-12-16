CREATE TABLE review_task_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL REFERENCES review_project_closure(project_id),
  task_id integer NOT NULL REFERENCES review_home_tasks(id) ON DELETE CASCADE,
  depends_on_task_id integer NOT NULL REFERENCES review_home_tasks(id) ON DELETE CASCADE,
  CONSTRAINT review_task_dependency_unique UNIQUE (project_id, task_id, depends_on_task_id),
  CHECK (task_id <> depends_on_task_id)
);

CREATE FUNCTION add_review_task_dependency(project_key text, waiting_id integer, prerequisite_id integer)
RETURNS TABLE (id text, task_id text, depends_on_task_id text, task_title text, depends_on_title text)
LANGUAGE plpgsql
AS $$
BEGIN
  -- Serialize additions for this project before reading the graph.
  PERFORM 1 FROM review_project_closure
  WHERE project_id = project_key AND closed_at IS NULL
  FOR UPDATE;
  IF NOT FOUND OR waiting_id = prerequisite_id THEN
    RETURN;
  END IF;

  IF EXISTS (
    WITH RECURSIVE ancestors(task_key) AS (
      SELECT prerequisite_id
      UNION
      SELECT link.depends_on_task_id FROM review_task_dependencies link
      JOIN ancestors ON link.task_id = ancestors.task_key
      WHERE link.project_id = project_key
    )
    SELECT 1 FROM ancestors WHERE task_key = waiting_id
  ) THEN
    RETURN;
  END IF;

  INSERT INTO review_task_dependencies (project_id, task_id, depends_on_task_id)
  SELECT project_key, waiting.id, prerequisite.id
  FROM review_home_tasks waiting
  JOIN review_home_tasks prerequisite ON prerequisite.project_id = waiting.project_id
  WHERE waiting.project_id = project_key AND waiting.id = waiting_id
    AND prerequisite.id = prerequisite_id
    AND waiting.deleted_at IS NULL AND prerequisite.deleted_at IS NULL
  ON CONFLICT ON CONSTRAINT review_task_dependency_unique
  DO NOTHING;

  RETURN QUERY
  SELECT link.id::text, waiting.id::text, prerequisite.id::text, waiting.title, prerequisite.title
  FROM review_task_dependencies link
  JOIN review_home_tasks waiting ON waiting.id = link.task_id AND waiting.deleted_at IS NULL
  JOIN review_home_tasks prerequisite ON prerequisite.id = link.depends_on_task_id AND prerequisite.deleted_at IS NULL
  WHERE link.project_id = project_key AND link.task_id = waiting_id AND link.depends_on_task_id = prerequisite_id;
END;
$$;
