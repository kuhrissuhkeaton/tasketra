-- v228.1 (delete charter): the charter is a JSONB object on the project
-- with no row of its own, so sending it to the Trash means holding it on
-- the project itself. trashed_charter keeps an envelope — the charter
-- object, the id of its original file (the copy of record, soft-deleted
-- alongside it), and the id of its sponsor decision when that decision
-- was already answered — and charter_deleted_at is both the Trash
-- timestamp and the flag that a charter is waiting there. Additive only:
-- two new nullable columns; nothing renamed, dropped, or backfilled.
ALTER TABLE projects ADD COLUMN trashed_charter JSONB;
ALTER TABLE projects ADD COLUMN charter_deleted_at TIMESTAMPTZ;
