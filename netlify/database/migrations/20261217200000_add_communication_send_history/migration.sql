CREATE TABLE comm_plan_sends (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  plan_item_id UUID REFERENCES comm_plan_items(id) ON DELETE SET NULL,
  sent_on DATE NOT NULL,
  audience TEXT NOT NULL,
  topic TEXT NOT NULL,
  channel TEXT NOT NULL,
  owner_name TEXT,
  notes TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX comm_plan_sends_project_sent_idx ON comm_plan_sends (project_id, sent_on DESC, recorded_at DESC);
CREATE INDEX comm_plan_sends_plan_item_idx ON comm_plan_sends (plan_item_id) WHERE plan_item_id IS NOT NULL;
