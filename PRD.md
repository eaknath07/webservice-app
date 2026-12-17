# WorkSphere product requirements

WorkSphere gives organizations one place to plan delivery, staff projects, record time and understand spend. A person can belong to multiple workspaces; an organization switch never grants access by itself.

| Actor | Primary workflow |
|---|---|
| Super Admin | Inspect platform organizations without implicit access to their project data |
| Organization Admin | Configure workspace and billing metadata, invite people, manage teams and inspect audit history |
| Project Manager | Own projects, milestones, tasks, staffing and financial review |
| Team Lead | Coordinate tasks for their team and review time within their scope |
| Employee | Find assigned work, update status and submit weekly work logs |
| Client | Read designated delivery summaries without internal staffing, time or financial data |

## Release acceptance

| # | Outcome | Evidence required |
|---|---|---|
| 1 | Register, sign in, switch permitted organizations | Session and membership API checks |
| 2 | Admin invites and manages workspace members | Invitation decision and role checks |
| 3 | Manager creates and maintains projects | Project API and workspace interaction |
| 4 | Create, assign, move and complete tasks | Task API and board/table/calendar interaction |
| 5 | Block unfinished prerequisites and reject cycles | Transaction and graph tests |
| 6 | Detect conflicting allocations | Overlapping and boundary allocation tests |
| 7 | Submit employee time | Weekly state-transition tests |
| 8 | Review, approve or reject with history | Reviewer and state-transition tests |
| 9 | Budgets account for approved work | Approved cost reconciliation |
| 10 | Relevant events trigger notices | Event and scheduled replay tests |
| 11 | Reports use real data | Scoped report reconciliation |
| 12 | Reports export CSV and PDF | Response and content checks |
| 13 | Unauthorized requests cannot cross boundaries | Two-tenant and role isolation tests |
| 14 | Critical browser workflows pass automated E2E | Separate release gate; not covered by the approved implementation plan |

Defaults: UTC Monday weeks, one currency per organization, approved entries recognize actual labor cost, and resource conflicts are rejected rather than silently overridden. Billing means configuration, not collection. Advanced workflows include search, saved views, bulk edits, recurring tasks, templates, private files, recovery and live invalidation.
