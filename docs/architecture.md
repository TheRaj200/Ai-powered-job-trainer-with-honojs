# Current architecture decision

Updated 27 November 2026 after the user's decision to continue with Hono. This document is the current source for framework and hosting decisions.

| Component                                                          | Current direction                                                   | Status                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------- |
| Backend                                                            | Node.js, Hono, TypeScript                                           | Selected by user                                        |
| Backend hosting                                                    | Render                                                              | Selected by user                                        |
| Database                                                           | MongoDB Atlas, official Node.js driver                              | Atlas selected; driver is implementation default        |
| File storage                                                       | Cloudinary                                                          | Planned from the upload discussion                      |
| Frontend                                                           | React, Vite, TypeScript                                             | Implemented auth UI                                     |
| Frontend hosting                                                   | Vercel, same-origin `/api` rewrite to Render                        | Selected by user; deployment pending                    |
| Authentication                                                     | Passport Google/GitHub, MongoDB sessions, three-day absolute expiry | Implemented locally; live provider verification pending |
| AI, transcription, durable job processing, isolated code execution | Server-only service adapters                                        | Providers and limits still open                         |

## Application structure

Use one repository with separate frontend and backend packages and small shared request/response schemas. The frontend builds to static assets. Hono runs as a persistent Node HTTP service on Render through its Node adapter, listening on the platform port and all required network interfaces.

Frontend code belongs in `frontend`, backend code in `backend`, and browser-safe API contracts in `packages/contracts`. See the [repository guide](../README.md#folder-structure) for folder responsibilities and [auth setup](auth-setup.md) for the implemented authentication flow and verification limits.

Keep routing, business rules, persistence, and provider integrations separate. Start with a single backend service, not microservices. Do not introduce Next.js, a Go application backend, or a Sites-specific runtime as part of this implementation.

MongoDB is the source of truth for membership, plans, tasks, attempts, jobs, and progress. Use schema validation, versioned data changes, bounded reusable connection pools, and explicit indexes, including unique membership and idempotent submission keys. Store attempts as separate documents rather than an unbounded array inside each task.

### Module boundaries

Organize by product feature within each application. For example, when implementing tasks, use this pattern (illustrative files, not yet created):

```text
frontend/src/features/tasks/
  components/                 Task-specific UI
  hooks/                      Task data fetching and interactions
  tasks.api.ts                Calls the shared frontend HTTP client
  tasks-page.tsx              Feature screen
backend/src/modules/tasks/
  tasks.routes.ts             Endpoints and authentication middleware
  tasks.controller.ts         HTTP input validation and response mapping
  tasks.service.ts            Use cases and resource-level authorization
  tasks.repository.ts         MongoDB queries scoped to authorized resources
  tasks.model.ts              Internal persisted document types
  tasks.service.test.ts       Focused business-rule tests
packages/contracts/src/tasks.ts
                              Public request/response schemas and types
```

Auth and admin already use these five layers. See [admin access](admin-access.md) for current permissions and setup. Create future module files as their behavior is implemented. Small features need fewer files; introduce an extra layer only when it has a clear responsibility.

- Frontend features may import shared components, the frontend API client, and public contracts. They must never import backend source. Route composition belongs in `frontend/src/app`; reusable UI must not depend on feature modules.
- Routes call controllers; controllers call services; services own use cases and permission decisions; repositories own persistence. Services do not depend on Hono request/response objects. Cross-feature calls use explicit service interfaces rather than another feature's repository internals.
- Contracts expose only public API fields. MongoDB models and credentials stay in the backend. Validate incoming requests and serialize responses explicitly.
- `backend/src/db` owns the reusable connection and versioned index/data setup. Feature-specific queries remain in the corresponding repository.
- External provider clients belong in `backend/src/integrations`. Job handlers call the same business services as HTTP routes so permission, idempotency, and state transitions remain consistent.
- `backend/src/app.ts` composes the Hono app without listening; `backend/src/server.ts` owns port binding, startup, and graceful shutdown.
- Keep frontend and backend build commands separate. Deployment must build required shared contracts from the repository root; neither application should depend on untracked local files.

Production readiness still requires validated configuration, authorization checks, durable job recovery, structured logs with sensitive data redacted, graceful shutdown, tests, and deployment verification. The folder structure defines where this work belongs; it does not mean those behaviors are implemented.

## Upload flow

The authenticated backend checks permissions and issues restricted signed upload parameters. The browser uploads directly to Cloudinary. The backend verifies the upload result before recording ownership, asset ID, public ID, resource/delivery type, original filename, byte size, and storage metadata in MongoDB. A client-supplied URL alone is not proof of an authorised upload.

Store private learning material and recordings with protected delivery. Do not treat a signed upload as proof that delivery is private, or a normal signed delivery URL as automatically expiring. Verify the chosen access/expiry flow against the Cloudinary account. Render's local upload directory is temporary processing space only.

## Deployment and jobs

The user plans an external health-route ping. Keep the liveness endpoint cheap and independent of MongoDB or AI calls. Do not treat pings as durable storage, guaranteed uptime, or a job scheduler.

Persist submissions before evaluation. Background work needs durable job records and restart recovery; it cannot rely solely on an in-memory timer or an unawaited promise. The exact queue/worker service is an implementation decision still to resolve.

If frontend and API have separate origins, configure authentication cookies, CSRF protection, and a strict CORS allowlist as one design. Verify sign-in in a real browser before assuming cross-site cookies work. Application membership remains a separate server-side permission check from login.

## Performance acceptance

Production capacity has not been measured. Validate the first real flow using persisted accounts and Atlas data, then measure response times, database operations, connection counts, errors, and review queue delay under realistic load.

The first build remains: create space, author a text task, invite a friend, save independent submissions, receive real AI feedback, and show separate progress.

## Preparation module

The `spaces` feature follows Routes → Controllers → Services → Repositories → Models. Controllers parse strict shared Zod contracts, services derive the actor from the trusted session, and the repository performs MongoDB transactions. Pure membership/creator/admin policies live beside the module. Authorization is rechecked inside transactions; mutations serialize on a space revision so concurrent edits, joins, revocations, and removals cannot bypass the same-space invariants.

Collections: `spaces`, `memberships`, `milestones`, `tasks`, `taskVersions`, `drafts`, `attempts`, `invitations`, `reviewJobs`, and TTL-backed `preparationRateLimits`. Unique indexes protect membership, question versions, draft revisions, submission idempotency, invitation-token hashes, and per-attempt review records. Admin access uses `adminAudit`; an audit failure prevents the protected response/mutation.

Frontend preparation screens are separated into dashboard, space view, task workspace, history/join, and shared UI helpers under `frontend/src/features/spaces`. The route is lazy loaded. OAuth return-path validation supports only recognised local product paths, including space/task deep links and history. Session focus refresh keeps mounted content while validation is pending; expiry/revocation still clears access.

## AI review and retrieval module

`reviews` retains the five-layer feature boundary. Routes authenticate/rate-limit, controllers validate IDs/input, services orchestrate review processing/retrieval, repositories handle access checks and MongoDB transactions, and models define stored references/results. Provider REST transport is isolated in `integrations/ai/provider.ts`; no frontend bundle imports it.

The existing `reviewJobs` collection now supports unavailable/queued/processing/completed/failed states. New optional fields are backward-compatible with unavailable jobs from the manual phase. New collections `reviewReferences` and TTL-backed `reviewUsage` initialize through startup index creation. A source result is stored on the private immutable-answer record separately from answer text and includes feedback, retrieved source snapshots, completion time and prompt version. Provider/model are persisted on the job. No embedding service, vector index, Redis, or separate paid worker is required for this bounded first implementation.

`GET /api/reviews/attempts/:id` reads private feedback; `POST /api/reviews/attempts/:id/retry` queues eligible existing jobs. `GET/POST /api/reviews/spaces/:id/references` lists/adds references; `POST /api/reviews/spaces/:id/references/:noteId/remove` removes one. Author/admin feedback access is independent of creator role. Existing history survives membership removal, but new processing requires current access. Admin reads/mutations fail closed if audit persistence fails.

The worker rechecks access before dispatch, claims atomically, budgets requests by UTC day, uses expiring leases and fences writes by claim token. MongoDB is authoritative; process shutdown or server sleep can delay work but does not erase it. This gives at-most-one committed result for a current claim, not exactly-once provider billing. Model output is schema-validated and evidence/source IDs are checked; uncertain semantic correctness still requires learner judgement.

### Client navigation and loading

The frontend uses a persistent React Router data router. Internal links and post-action transitions use `Link`/`navigate`; only OAuth provider redirects and explicit crash recovery reload the document. Public/private/admin guards run without remounting the auth provider. Account settings use the preparation shell, and browser history restores scroll positions. Unsaved task answers block client navigation and warn on browser unload.

TanStack Query caches preparation resources by authenticated user ID and API path for 30 seconds. Successful writes invalidate resource queries; initial requests show accessible skeletons while background refreshes retain existing data. Queries are cancelled when unused, with the API timeout retained. Logout, session expiration and account changes clear the memory cache. Sessions remain server-authorized; cached data is not an authorization mechanism. The HTTP layer continues using the existing fetch wrapper; Redux, thunk and Axios are not dependencies.
