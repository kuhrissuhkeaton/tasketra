ALTER TABLE issues
  ADD COLUMN source_risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
  ADD COLUMN source_risk_snapshot JSONB;

CREATE INDEX issues_source_risk_id_idx ON issues(source_risk_id) WHERE source_risk_id IS NOT NULL;
