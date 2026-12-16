CREATE TABLE review_workload_capacity (
  person text PRIMARY KEY,
  hours numeric(5,2) CHECK (hours >= 0 AND hours <= 168)
);
CREATE UNIQUE INDEX ON review_workload_capacity (lower(person));
CREATE TABLE review_workload_time_off (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person text REFERENCES review_workload_capacity(person),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date AND end_date <= start_date + 366),
  note varchar(200),
  removed boolean NOT NULL DEFAULT false
);
INSERT INTO review_workload_capacity (person,hours) VALUES ('Alex Morgan',12), ('Jordan Lee',24);
INSERT INTO review_home_tasks (title,project_name,day_offset,details) VALUES
 ('Prepare the portal support walkthrough','Customer portal',1,'{"owner_name":"Alex Morgan","owner_user_id":"sample-alex","effort_hours":16}'),
 ('Draft the portal launch day checklist','Customer portal',1,'{"owner_name":"Jordan Lee","owner_user_id":"sample-jordan","effort_hours":5}');
