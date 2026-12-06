-- Saved Weekly Sync section arrangements ("templates"), one set per audience
-- (team / executive / sponsor), private to the owner: every query filters on
-- owner_id. The arrangement itself (section order + which sections are off)
-- lives in one JSON document and is validated again whenever it is read.
-- Additive only (v217).
CREATE TABLE IF NOT EXISTS sync_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  audience TEXT NOT NULL,
  name TEXT NOT NULL,
  sections JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_templates_owner ON sync_templates (owner_id, audience, created_at DESC);
