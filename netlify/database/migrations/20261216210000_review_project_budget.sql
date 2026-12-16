CREATE TABLE review_project_budget (
  project_id text PRIMARY KEY REFERENCES review_project_closure(project_id),
  total numeric(14,2) CHECK (total > 0),
  reserve numeric(14,2) CHECK (reserve IS NULL OR (reserve >= 0 AND total IS NOT NULL AND reserve <= total)),
  fiscal_month integer CHECK (fiscal_month BETWEEN 1 AND 12)
);
CREATE TABLE review_budget_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL REFERENCES review_project_budget(project_id),
  category varchar(120) NOT NULL,
  planned numeric(14,2) NOT NULL CHECK (planned >= 0),
  committed numeric(14,2) NOT NULL CHECK (committed >= 0),
  sort_order bigint GENERATED ALWAYS AS IDENTITY,
  deleted_at timestamptz,
  UNIQUE (project_id, id)
);
CREATE TABLE review_budget_spending (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id text NOT NULL REFERENCES review_project_budget(project_id),
  budget_line_id uuid,
  description varchar(300) NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  incurred_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  FOREIGN KEY (project_id, budget_line_id) REFERENCES review_budget_lines(project_id, id)
);
INSERT INTO review_project_budget (project_id,total,reserve,fiscal_month) VALUES
  ('sample', 85000, 7000, 7), ('customer-portal', 42000, 4000, NULL), ('leadership-summit', NULL, NULL, NULL);
INSERT INTO review_budget_lines (project_id,category,planned,committed) VALUES
  ('sample','Equipment',42000,30000), ('sample','Facilities',36000,24000),
  ('customer-portal','Accessibility',12000,8500), ('customer-portal','Implementation',26000,15000);
INSERT INTO review_budget_spending (project_id,budget_line_id,description,amount,incurred_date)
  SELECT project_id,id,'Clinic equipment deposit',12000,'2026-12-10'
  FROM review_budget_lines WHERE project_id='sample' AND category='Equipment';
INSERT INTO review_budget_spending (project_id,budget_line_id,description,amount,incurred_date)
  SELECT project_id,id,'Accessibility review',3200,'2026-12-11'
  FROM review_budget_lines WHERE project_id='customer-portal' AND category='Accessibility';
