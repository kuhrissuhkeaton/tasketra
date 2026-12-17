CREATE TABLE inbox_replies (
  id UUID PRIMARY KEY,
  activity_id UUID NOT NULL REFERENCES activity_log(id) ON DELETE CASCADE,
  author_id UUID REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX inbox_replies_activity_idx ON inbox_replies (activity_id, created_at DESC, id DESC);
