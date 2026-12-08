-- Redesign (new app, Workload and Budget screens): the numbers the new
-- screens need that the app does not record yet. DRAFT for review; not
-- applied anywhere. Additive only: new nullable columns, two new tables,
-- one widened CHECK. Nothing is renamed, dropped, or backfilled, and no
-- existing row's values change.
--
-- 1. Effort per task, in hours. NULL means "not estimated" (every existing
--    task), which the Workload screen counts as a task without hours,
--    never as zero.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS effort_hours NUMERIC(6,2)
  CHECK (effort_hours IS NULL OR (effort_hours >= 0 AND effort_hours <= 1000));

-- 2. Weekly capacity per person. Task owners are often typed names, not
--    accounts, so capacity is keyed by the name as the Workload screen
--    shows it, compared without case or outer spaces. Each account keeps
--    its own list (account_user_id): one person's capacity setting never
--    changes what a teammate sees. A person with no row is shown with no
--    capacity set, not with a default.
CREATE TABLE IF NOT EXISTS workload_capacity (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_name     TEXT NOT NULL CHECK (btrim(person_name) <> ''),
  hours_per_week  NUMERIC(5,2) NOT NULL CHECK (hours_per_week >= 0 AND hours_per_week <= 168),
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workload_capacity_account_person_key
  ON workload_capacity (account_user_id, lower(btrim(person_name)));

-- 3. Budget lines: the budget split into categories, each with a planned
--    amount and an amount committed (promised, e.g. a signed order, but
--    not yet spent). Soft delete like every other register.
CREATE TABLE IF NOT EXISTS budget_lines (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category    TEXT NOT NULL CHECK (btrim(category) <> ''),
  planned     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (planned >= 0),
  committed   NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (committed >= 0),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS budget_lines_project_idx ON budget_lines (project_id) WHERE deleted_at IS NULL;

-- 4. A spending entry may name its budget line. NULL (every existing
--    entry) means "not sorted into a line". If a line is ever removed for
--    good, its entries stay and simply lose the link.
ALTER TABLE cost_entries ADD COLUMN IF NOT EXISTS budget_line_id UUID
  REFERENCES budget_lines(id) ON DELETE SET NULL;

-- 5. The month a project's fiscal year starts (1 = January). NULL means
--    calendar years.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS fiscal_year_start_month SMALLINT
  CHECK (fiscal_year_start_month IS NULL OR (fiscal_year_start_month BETWEEN 1 AND 12));

-- 6. Budget lines join the activity log: the entity_type CHECK widens by
--    one value, the same drop-and-re-add pattern every earlier entity
--    type used.
ALTER TABLE activity_log DROP CONSTRAINT IF EXISTS activity_log_entity_type_check;
ALTER TABLE activity_log ADD CONSTRAINT activity_log_entity_type_check
  CHECK (entity_type IN ('task', 'issue', 'risk', 'stakeholder', 'decision', 'member', 'assumption', 'dependency', 'change_request', 'lesson', 'meeting', 'project', 'document', 'roadmap_item', 'quality_item', 'procurement_item', 'comm_plan_item', 'compliance_item', 'objective', 'key_result', 'status_update', 'cost_entry', 'budget_line'));
