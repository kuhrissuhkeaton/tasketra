CREATE TABLE quality_exceptions (
  id UUID PRIMARY KEY,
  quality_item_id UUID NOT NULL REFERENCES quality_items(id) ON DELETE CASCADE,
  check_updated_at TIMESTAMPTZ NOT NULL,
  reason TEXT NOT NULL,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  decision_note TEXT,
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX quality_exceptions_one_active_idx ON quality_exceptions (quality_item_id, check_updated_at)
  WHERE status IN ('pending', 'approved');
CREATE INDEX quality_exceptions_check_idx ON quality_exceptions (quality_item_id, check_updated_at, requested_at DESC);
