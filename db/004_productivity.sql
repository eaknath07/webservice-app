CREATE TABLE saved_views (
 org_id uuid NOT NULL, user_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), name text NOT NULL,
 search text NOT NULL DEFAULT '', layout text NOT NULL CHECK(layout IN ('Board','Table','Calendar')),
 PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,user_id) REFERENCES memberships, UNIQUE(org_id,user_id,name)
);
CREATE TABLE project_templates (
 org_id uuid NOT NULL REFERENCES organizations, id uuid DEFAULT gen_random_uuid(), name text NOT NULL,
 configuration jsonb NOT NULL, PRIMARY KEY(org_id,id), UNIQUE(org_id,name)
);
CREATE TABLE recurrence (
 org_id uuid NOT NULL, task_id uuid NOT NULL, next_date date NOT NULL, interval_days int NOT NULL CHECK(interval_days BETWEEN 1 AND 365),
 PRIMARY KEY(org_id,task_id), FOREIGN KEY(org_id,task_id) REFERENCES tasks
);
