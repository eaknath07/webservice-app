# WorkSphere database design

| Area | Records and relationships |
|---|---|
| Identity | Global users (unique normalized email); expiring sessions referencing users |
| Workspace | Organizations; memberships keyed by organization and user; team membership and invitations; tenant audit events |
| Delivery | Tenant projects with manager, team and client; tasks, prerequisites, milestones, comments and file metadata scoped to projects |
| Staffing | Allocations keyed by employee, project and inclusive interval; weekly capacity comes from membership |
| Finance | Work logs grouped by employee and UTC week; timesheets and append-only decisions; approval snapshots of hourly rates |
| Productivity | Tenant preferences, notifications, saved views, templates and recurrence occurrence identifiers |

Tenant-owned rows require tenant scoping; relations should use composite same-tenant keys when possible. Index project and member selectors, task deadlines, and work-log dates. Use integer minutes and cents and explicit date/enum validation. Migrations are ordered and applied independently of the server. Demo seeds must refuse production and must not overwrite changed records.

| Migration | Tables or changes |
|---|---|
| `db/001_workspace.sql` | Accounts, hashed sessions, workspace memberships, teams, private invitations and audit |
| `db/002_delivery.sql` | Delivery records, graph edges, private file bytes, notifications and preferences |
| `db/003_operations.sql` | Allocations, work logs, timesheets and decision history |
| `db/004_productivity.sql` | Saved views, project templates and recurrence cursors |
| `db/005_contracts.sql` | Nullable project contract value for revenue-less-labor reporting |

The migration runner records applied filenames transactionally and never synchronizes schema from application models. There are no down migrations: roll back application code only while schema-compatible, use a new corrective migration for a schema error, or restore a verified backup when data recovery is necessary.
