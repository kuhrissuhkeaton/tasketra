-- Correction paths, wave 1 (H1): logged costs become correctable. Two
-- data-preserving changes; no existing row's values change anywhere.
--
-- 1. Soft delete for cost entries, the same nullable timestamp every other
--    register already uses: NULL on every existing entry (nothing is
--    deleted by this migration), set when a member deletes a cost, cleared
--    when they restore it from Trash. Every reader of cost_entries excludes
--    rows whose deleted_at is set.
ALTER TABLE cost_entries ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 2. Cost entries join the activity log (edits, deletes and restores are
--    recorded like every other register's): the entity_type CHECK widens
--    by one value, the same drop-and-re-add pattern every earlier entity
--    type used.
ALTER TABLE activity_log DROP CONSTRAINT IF EXISTS activity_log_entity_type_check;
ALTER TABLE activity_log ADD CONSTRAINT activity_log_entity_type_check
  CHECK (entity_type IN ('task', 'issue', 'risk', 'stakeholder', 'decision', 'member', 'assumption', 'dependency', 'change_request', 'lesson', 'meeting', 'project', 'document', 'roadmap_item', 'quality_item', 'procurement_item', 'comm_plan_item', 'compliance_item', 'objective', 'key_result', 'status_update', 'cost_entry'));
