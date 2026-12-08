-- Five roles, step 5: turn the roles switch on (Karissa's go-ahead, Dec 8,
-- 2026). A data step shipped as a reviewed migration, the runbook's safe
-- route for production data changes. It changes one value in one row and
-- nothing else. People with no chosen role keep today's rights, so the
-- first effect is small: new limits apply only to roles someone chooses.
--
-- To turn it back off, deploy the standby migration that sets the same row
-- to 'off' (never edit or remove this file once applied).

UPDATE feature_flags SET value = 'on' WHERE key = 'roles_mode';
