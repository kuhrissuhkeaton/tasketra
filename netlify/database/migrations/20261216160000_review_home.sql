-- Only for the separate staging site. No application accounts or integrations.
CREATE TABLE review_home_tasks (
  id smallint PRIMARY KEY CHECK (id BETWEEN 1 AND 6),
  title text NOT NULL,
  project_name text NOT NULL,
  day_offset smallint NOT NULL,
  completed boolean NOT NULL DEFAULT false
);
INSERT INTO review_home_tasks (id,title,project_name,day_offset) VALUES
 (1,'Confirm the clinic floor plan','Clinic construction',-2),
 (2,'Review the launch checklist','Customer portal',0),
 (3,'Send the weekly sponsor update','Clinic construction',0),
 (4,'Confirm workshop facilitators','Leadership summit',1),
 (5,'Review the accessibility audit','Customer portal',3),
 (6,'Approve the signage proof','Clinic construction',5);
