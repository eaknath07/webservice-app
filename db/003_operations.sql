CREATE TABLE allocations (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), project_id uuid NOT NULL, user_id uuid NOT NULL,
 start_date date NOT NULL, end_date date NOT NULL CHECK(end_date>=start_date), percent int NOT NULL CHECK(percent BETWEEN 1 AND 100),
 PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,project_id) REFERENCES projects, FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE INDEX allocations_person ON allocations(org_id,user_id,start_date,end_date);
CREATE TABLE timesheets (
 org_id uuid NOT NULL, user_id uuid NOT NULL, week date NOT NULL CHECK(extract(isodow FROM week)=1),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','submitted','approved','rejected')),
 PRIMARY KEY(org_id,user_id,week), FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE TABLE work_logs (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), user_id uuid NOT NULL, week date NOT NULL,
 task_id uuid NOT NULL, work_date date NOT NULL CHECK(work_date>=week AND work_date<week+7),
 minutes int NOT NULL CHECK(minutes BETWEEN 1 AND 1440), billable boolean NOT NULL DEFAULT true,
 note text NOT NULL DEFAULT '', rate_cents int CHECK(rate_cents>=0),
 PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,task_id) REFERENCES tasks,
 FOREIGN KEY(org_id,user_id,week) REFERENCES timesheets(org_id,user_id,week)
);
CREATE INDEX work_logs_week ON work_logs(org_id,user_id,week);
CREATE INDEX work_logs_task ON work_logs(org_id,task_id,work_date);
CREATE TABLE timesheet_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id uuid NOT NULL, user_id uuid NOT NULL, week date NOT NULL,
 actor uuid NOT NULL, decision text NOT NULL CHECK(decision IN ('submitted','approved','rejected')),
 note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(org_id,user_id,week) REFERENCES timesheets(org_id,user_id,week), FOREIGN KEY(org_id,actor) REFERENCES memberships
);
