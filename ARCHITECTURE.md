# WorkSphere architecture

## Decision

Use a same-origin modular monolith: browser workspace → Express JSON API → PostgreSQL. Node serves the built UI and the API. A PostgreSQL scheduler can coordinate periodic work without adding a dedicated cache/queue. Start with one service for a pilot (assumption: dozens of concurrent users per workspace); measure dispatch lag, dashboard latency and write lock contention before splitting infrastructure.

The starter already includes Express, TypeScript and PostgreSQL support. A separate frontend service would add build and session complexity; SQLite would simplify deployment but weaken the proposed concurrency checks. Initial deployment should have a private database, TLS ingress, verified backups, and a separate migration step.

## Security and consistency

Sessions use opaque tokens stored as hashes, with an HTTP-only cookie and same-origin mutation restrictions. Membership is loaded per request; role checks restrict actions and resource checks restrict projects. No automatic super-admin bypass for tenant data. Files must use the same authorization as their parent. Never put confidential fields on client responses. Audit records accompany mutations transactionally. Serialize related graph and capacity writes before validation to avoid check-then-write races.

## Operations

Monitor readiness, database pool saturation, rejected writes and job staleness. Make recurring processing retry-safe with stable keys. Do not treat a successful health check as proof of migration readiness or authorization. Hosted secrets and service provisioning are outside the repository.

## Implemented shape and deployment boundaries

The frontend is a React bundle served by Express; parameterized SQL runs through TypeORM's PostgreSQL connection. Membership and project predicates enforce access in the app; composite keys protect tenant-owned relationships. PostgreSQL row-level security is not enabled. The job runner uses a transaction advisory lock and persisted recurrence cursors. Deadline job deduplication keys include the task and due date. Browser views periodically refetch scoped data rather than using a persistent push connection. Attachment bytes stay in PostgreSQL. See the README for provider and deployment gaps.
