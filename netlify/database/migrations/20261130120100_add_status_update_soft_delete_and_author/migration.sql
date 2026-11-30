-- Correction paths, wave 1 (H2): status check-ins become correctable.
-- Additive only: two nullable columns, no existing row's values change.
--
--   deleted_at     -- soft delete, the same pattern as every register:
--                     NULL on every existing check-in, set on delete,
--                     cleared on restore from Trash. Every reader of
--                     status_updates excludes rows whose deleted_at is set.
--   author_user_id -- who posted the check-in, recorded from this release
--                     on. NULL on every existing check-in, which is
--                     meaningful, not missing: a pre-hotfix check-in has no
--                     recorded author, so only the project owner may edit
--                     or delete it. New posts (app and MCP) stamp it.
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE status_updates ADD COLUMN IF NOT EXISTS author_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
