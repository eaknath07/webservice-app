CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text UNIQUE NOT NULL,
 password_hash text NOT NULL, platform_admin boolean NOT NULL DEFAULT false
);
CREATE TABLE sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);
CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 currency text NOT NULL DEFAULT 'USD', billing_email text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE teams (
 org_id uuid NOT NULL REFERENCES organizations, id uuid DEFAULT gen_random_uuid(), name text NOT NULL,
 PRIMARY KEY(org_id,id), UNIQUE(org_id,name)
);
CREATE TABLE memberships (
 org_id uuid NOT NULL REFERENCES organizations, user_id uuid NOT NULL REFERENCES users,
 role text NOT NULL CHECK(role IN ('admin','manager','lead','employee','client')),
 team_id uuid, weekly_minutes integer NOT NULL DEFAULT 2400 CHECK(weekly_minutes BETWEEN 60 AND 10080),
 rate_cents integer NOT NULL DEFAULT 0 CHECK(rate_cents >= 0),
 PRIMARY KEY(org_id,user_id), FOREIGN KEY(org_id,team_id) REFERENCES teams(org_id,id)
);
CREATE TABLE invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations,
 email text NOT NULL, role text NOT NULL CHECK(role IN ('admin','manager','lead','employee','client')),
 team_id uuid, FOREIGN KEY(org_id,team_id) REFERENCES teams(org_id,id),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','rejected')),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days'
);
CREATE INDEX invitations_recipient ON invitations(email,state);
CREATE TABLE audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, org_id uuid NOT NULL REFERENCES organizations,
 actor uuid REFERENCES users, action text NOT NULL, entity text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_workspace ON audit(org_id,id DESC);
