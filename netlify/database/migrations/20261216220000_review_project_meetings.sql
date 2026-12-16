CREATE TABLE review_project_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL REFERENCES review_project_closure(project_id),
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  removed boolean NOT NULL DEFAULT false
);
CREATE INDEX ON review_project_meetings (project_id);

ALTER TABLE review_home_tasks ADD COLUMN deleted_at timestamptz;

INSERT INTO review_project_meetings (project_id, details) VALUES
 ('sample', '{"title":"Clinic handoff walkthrough","meeting_type":"status","meeting_date":"2026-12-16","attendees":"Alex Morgan, Jordan Lee","notes":"We reviewed the clinic handoff and the remaining documents.\nAction: Send the updated operations checklist.\nDecision: Keep the operating instructions in the shared handoff folder.","action_items":[]}'),
 ('customer-portal', '{"title":"Portal launch check-in","meeting_type":"status","meeting_date":"2026-12-16","attendees":"Alex Morgan","notes":"Action: Confirm who will verify accessibility fixes before launch.","action_items":[]}');
