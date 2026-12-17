ALTER TABLE change_requests ADD COLUMN supporting_document_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
