ALTER TABLE quality_items ADD COLUMN required_for_close BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX quality_items_closure_blockers_idx ON quality_items (project_id)
  WHERE required_for_close AND deleted_at IS NULL AND status <> 'passed';
