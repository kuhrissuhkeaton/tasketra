-- v228 (charter three doors): when a charter arrives through the upload
-- door, the original file is a normal row in documents (the copy of
-- record) and the project points at it, so the charter document can show
-- it attached at its foot. The charter's new text fields (PM authority,
-- high-level risks, exit criteria) live in the existing charter JSONB and
-- need no columns. Additive only: one new nullable column; the reference
-- clears itself if the document row is ever hard-deleted.
ALTER TABLE projects ADD COLUMN charter_original_document_id UUID REFERENCES documents(id) ON DELETE SET NULL;
