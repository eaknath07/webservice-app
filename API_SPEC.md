# WorkSphere API contract

JSON endpoints use `/api/v1`. Session cookie authenticates requests; organization routes use `/orgs/:orgId` as a selector, never a credential. Missing session is `401`, disallowed action `403`, unavailable/scoped object `404`, invalid input `400`, and conflicting business state `409`. Errors return `{ "error": "message" }`.

| Surface | Intended operations |
|---|---|
| `/register`, `/login`, `/logout`, `/session` | Create account/session, revoke it and load memberships |
| `/orgs`, `/invitations/:id` | Create/switch workspace and decide private single-use invitations; decision body uses `accepted` or `rejected` |
| `/orgs/:orgId/{members,teams,invites,audit}` | Workspace administration |
| `/orgs/:orgId/{projects,tasks}` | Projects, milestones and task lifecycle |
| `/orgs/:orgId/{allocations,logs,timesheets}` | Capacity and time approvals |
| `/orgs/:orgId/{notifications,reports,search}` | Current-user notices, scoped analytics/exports and search |
| `/orgs/:orgId/{templates,views,trash}` | Organization templates, private task views, and recoverable project/task deletion |

Example: `POST /api/v1/register` accepts `name`, `email`, `password`; the server sets a session cookie and returns a minimal user representation. Tenant resource lookups always include the path's organization. Reports must use the same scope for the page and each export format.

`GET /orgs/:orgId/reports` accepts `project`, `team`, `employee`, `from`, `to` and `format` (`csv` or `pdf`; omit for JSON). Date bounds are inclusive. Date and employee filters narrow work and task counts, not the project's full budget or contract value. `GET /orgs/:orgId/allocations?start=YYYY-MM-DD&end=YYYY-MM-DD` returns a capacity window of up to 94 days. Over-capacity writes return `409` and a notification to the actor. `POST /orgs/:orgId/timesheets/:week/:person/review` accepts `decision` (`approved` or `rejected`) and `note` (required for rejection).
