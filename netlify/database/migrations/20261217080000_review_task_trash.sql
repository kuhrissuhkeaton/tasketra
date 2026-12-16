ALTER TABLE review_home_tasks ADD COLUMN in_project_trash boolean NOT NULL DEFAULT false;

INSERT INTO review_home_tasks (project_id, project_name, title, day_offset, details, deleted_at, in_project_trash)
SELECT project_id, project_name, 'Sample task for restore practice', 0,
       '{"due_date":null,"owner_name":null,"owner_user_id":null}'::jsonb, now(), true
FROM review_project_closure
WHERE project_id='3d92af22-4cbc-4c22-aa49-f7feb518a75d';
