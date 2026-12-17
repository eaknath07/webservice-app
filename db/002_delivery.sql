CREATE TABLE projects (
 org_id uuid NOT NULL REFERENCES organizations, id uuid DEFAULT gen_random_uuid(), name text NOT NULL,
 description text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'Planning' CHECK(status IN ('Planning','Active','On Hold','Completed','Cancelled')),
 priority text NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low','Medium','High','Urgent')),
 start_date date, due_date date, CHECK(due_date>=start_date),
 manager_id uuid NOT NULL, team_id uuid, client_id uuid,
 budget_cents bigint NOT NULL DEFAULT 0 CHECK(budget_cents>=0), estimated_minutes int NOT NULL DEFAULT 0 CHECK(estimated_minutes>=0),
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, deleted_at timestamptz,
 PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,manager_id) REFERENCES memberships,
 FOREIGN KEY(org_id,client_id) REFERENCES memberships, FOREIGN KEY(org_id,team_id) REFERENCES teams
);
CREATE TABLE tasks (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
 title text NOT NULL, description text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'Todo' CHECK(status IN ('Todo','In Progress','In Review','Done')),
 priority text NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low','Medium','High','Urgent')),
 start_date date, due_date date, CHECK(due_date>=start_date),
 assignee_id uuid, estimated_minutes int NOT NULL DEFAULT 0 CHECK(estimated_minutes>=0),
 parent_id uuid, labels text[] NOT NULL DEFAULT '{}', custom_fields jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
 PRIMARY KEY(org_id,id), UNIQUE(org_id,project_id,id), FOREIGN KEY(org_id,project_id) REFERENCES projects,
 FOREIGN KEY(org_id,assignee_id) REFERENCES memberships, FOREIGN KEY(org_id,project_id,parent_id) REFERENCES tasks(org_id,project_id,id)
);
CREATE INDEX tasks_project ON tasks(org_id,project_id) WHERE deleted_at IS NULL;
CREATE INDEX tasks_deadline ON tasks(due_date) WHERE deleted_at IS NULL AND status<>'Done';
CREATE TABLE dependencies (
 org_id uuid NOT NULL, project_id uuid NOT NULL, task_id uuid NOT NULL, prerequisite uuid NOT NULL,
 PRIMARY KEY(org_id,task_id,prerequisite), CHECK(task_id<>prerequisite),
 FOREIGN KEY(org_id,project_id,task_id) REFERENCES tasks(org_id,project_id,id),
 FOREIGN KEY(org_id,project_id,prerequisite) REFERENCES tasks(org_id,project_id,id)
);
CREATE TABLE collaborators (
 org_id uuid NOT NULL, task_id uuid NOT NULL, user_id uuid NOT NULL,
 PRIMARY KEY(org_id,task_id,user_id), FOREIGN KEY(org_id,task_id) REFERENCES tasks, FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE TABLE milestones (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
 name text NOT NULL, due_date date, completed_at timestamptz, PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,project_id) REFERENCES projects
);
CREATE TABLE comments (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), task_id uuid NOT NULL, author_id uuid NOT NULL,
 body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,id),
 FOREIGN KEY(org_id,task_id) REFERENCES tasks, FOREIGN KEY(org_id,author_id) REFERENCES memberships
);
CREATE TABLE attachments (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), project_id uuid NOT NULL, task_id uuid,
 name text NOT NULL, content bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(org_id,id), FOREIGN KEY(org_id,project_id) REFERENCES projects,
 FOREIGN KEY(org_id,project_id,task_id) REFERENCES tasks(org_id,project_id,id)
);
CREATE TABLE notifications (
 org_id uuid NOT NULL, id uuid DEFAULT gen_random_uuid(), user_id uuid NOT NULL, kind text NOT NULL,
 message text NOT NULL, event_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 PRIMARY KEY(org_id,id), UNIQUE(org_id,user_id,event_key), FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
CREATE TABLE notification_preferences (
 org_id uuid NOT NULL, user_id uuid NOT NULL, deadlines boolean NOT NULL DEFAULT true,
 PRIMARY KEY(org_id,user_id), FOREIGN KEY(org_id,user_id) REFERENCES memberships
);
