ALTER TABLE meetings ADD COLUMN agenda_items JSONB NOT NULL DEFAULT '[]'::jsonb;
