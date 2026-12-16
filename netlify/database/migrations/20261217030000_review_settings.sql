CREATE TABLE review_account_preferences (
  person_id text PRIMARY KEY REFERENCES review_workspace_members(id),
  display_name varchar(100) NOT NULL,
  job_title varchar(100) NOT NULL DEFAULT '',
  timezone varchar(100) NOT NULL,
  email_prefs jsonb NOT NULL DEFAULT '{"decisionResponses":true,"inviteAccepted":true,"founderNews":false}'
);
INSERT INTO review_account_preferences (person_id,display_name,job_title,timezone)
VALUES ('sample-alex','Alex Morgan','Program manager','America/New_York');
