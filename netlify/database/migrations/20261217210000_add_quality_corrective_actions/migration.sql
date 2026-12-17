ALTER TABLE quality_items
  ADD COLUMN corrective_action TEXT,
  ADD COLUMN corrective_owner TEXT;

CREATE TABLE quality_retests (
  id UUID PRIMARY KEY,
  quality_item_id UUID NOT NULL REFERENCES quality_items(id) ON DELETE CASCADE,
  result TEXT NOT NULL CHECK (result IN ('passed', 'failed')),
  notes TEXT NOT NULL,
  corrective_action TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX quality_retests_item_recorded_idx ON quality_retests (quality_item_id, recorded_at DESC);
