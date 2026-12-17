# WorkSphere

WorkSphere is a project and resource workspace. Organizations can invite people, track projects and task dependencies, allocate capacity, review weekly timesheets, and report on approved labor cost.

## Local development

Prerequisites: Node 22 and PostgreSQL 14+ (or Docker Compose). Use a database created for WorkSphere, not a shared database.

```sh
npm ci
npm run build
export DATABASE_URL='<your private PostgreSQL connection URL>'
npm run db:migrate
# Optional: set DEMO_PASSWORD to a new password (12+ characters) before seeding.
npm run db:seed
npm start
```

Open `http://localhost:8080`. Register to create a workspace, or sign in with a seeded role: `admin`, `manager`, `lead`, `employee`, `client`, or `platform` at `worksphere.example`, using the password supplied to the seed command. Seeded tenants are Northstar Studio and Harbor Research. Seeding refuses production and does not modify existing accounts. The demo admin can switch between the two workspaces.

With Docker Compose, set a URL-safe `WORKSPHERE_DB_PASSWORD` in the shell, then run:

```sh
docker compose up -d db
docker compose build app
docker compose run --rm app npm run db:migrate
# Optional: export DEMO_PASSWORD and pass it through to the one-off seed container.
docker compose run --rm -e DEMO_PASSWORD app npm run db:seed
docker compose up app
```

Compose does not publish a database port. The app binds to loopback on the host. For PostgreSQL over a local Unix socket, set `PG_SOCKET` to the socket directory and use the database name and user in `DATABASE_URL`.

## Checks

```sh
npm run typecheck
npm run build
TEST_DATABASE_URL='<disposable PostgreSQL connection URL>' npm test
npm audit --audit-level=high
```

API tests migrate and write invented data to `TEST_DATABASE_URL`. Without it, the integration test skips rather than touching the application database. Tests check role and tenant denial, invitations, task dependency cycles and unlocking, concurrent capacity races, timesheet approval history, report totals, exports and scheduled replay. There is no automated browser E2E, lint or formatter command in this implementation.

## Deployment

Build using the Dockerfile or `npm ci && npm run build`. Inject `DATABASE_URL` and apply `npm run db:migrate` as a separate release step before starting `npm start` (`node build/app.js`). Use HTTPS, `NODE_ENV=production`, and the exact public scheme and host in `PUBLIC_ORIGIN` so secure cookies and same-origin checks work behind TLS termination. `PORT` defaults to `8080`; `HOST` defaults to `0.0.0.0`. `/health` is liveness and `/ready` checks database connectivity and the foundation schema. One running application process can handle recurring jobs; set `WORKSPHERE_JOBS=off` on replicas that should not schedule them. Do not seed production. Set up private network access and verified backups before deployment.

## Design and limitations

- [Product](PRD.md) · [Architecture](ARCHITECTURE.md) · [Database](DATABASE_SCHEMA.md) · [API](API_SPEC.md) · [Plan](IMPLEMENTATION_PLAN.md)
- Invitations require a private, expiring, single-use code as well as a signed-in account with the intended email address. The admin sends the code out of band. This build does not send email or verify email ownership at registration. Use controlled signup or verified email identity before exposing registration publicly.
- Billing settings are workspace metadata, not payment processing. Financial reports track approved labor, budget and an optional contract value; margin excludes non-labor expenses. Date and employee filters narrow work, not the contract value or project budget.
- Files are private, stored in PostgreSQL, and limited to 60 KB per file. Clients see shared project summaries and milestones, not private task or attachment records. Object storage, malware scanning, and externally shared deliverable files are not included.
- Visible screens refresh every 15 seconds while the tab is active; there is no push transport. Scheduled work is handled in transactions with a database lock, not a separate queue. Recurrence copies task basics, not prerequisites, children or attachments. Allocations keep reserving capacity until their interval ends or a manager releases them, even when a project closes.
- Existing dependency advisories remain. The container image and Compose require a Docker-capable environment to verify. Review access controls, upgrade affected dependencies, and add browser E2E checks before production use.
