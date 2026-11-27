# Interview Trainer implementation plan

Prepared on 26 November 2026; architecture updated on 27 November 2026. This is a plan for implementation, not a report of implemented features.

Implement against the [complete PRD](PRD.md). Its requirements and acceptance criteria take precedence over this earlier engineering proposal; in particular, assessment activity completion is separate from passing the assessment, and detailed group difficulty summaries are optional pending privacy design.

## Workspace status

- Workspace: `C:\project\interview-trainer`.
- Frontend, backend, and shared API contract folders are prepared under `frontend`, `backend`, and `packages/contracts`; see the [repository guide](../README.md#folder-structure).
- The npm workspaces, dependencies, backend auth, frontend auth screens, and auth tests are implemented. No Git repository or cloud deployment has been created.
- Google/GitHub app registration, real credentials, and deployed OAuth/cookie verification remain pending. See [authentication setup](auth-setup.md).

## Current architecture

The user selected Node.js with Hono for the backend and Render for backend hosting. Use MongoDB Atlas for structured application data and the planned Cloudinary integration for files. React with Vite and TypeScript remains the frontend proposal. See [Current architecture](architecture.md) for the authoritative implementation direction.

MongoDB is the source of truth for spaces, tasks, membership, attempts, and progress. Browser storage is limited to temporary draft recovery and device preferences. Cloudinary stores uploaded assets; Render's local filesystem is temporary processing space only.

Keep domain services separate from identity, storage, AI, and execution adapters. Authentication uses Passport Google/GitHub and three-day MongoDB sessions, with open signup and explicit account linking. AI/job/execution providers remain open.

Installed dependency versions are recorded in the root lockfile. Production provider provisioning remains pending.

## First working milestone

Deliver this chain with durable data and real authentication and AI feedback:

1. Creator signs in and creates a personal or shared space.
2. Creator creates a weekly milestone and one text question with objective, estimated minutes, and a review rubric.
3. Creator issues an invitation; a second account accepts it.
4. Each person opens the question, saves their own draft, and submits an answer.
5. Each submission receives its own AI review with strengths, evidence-backed issues, and next steps.
6. Each person views their review and optionally retries; their activity status updates independently.
7. Shared progress shows member task statuses without exposing private answers or feedback.
8. Refreshing and signing in on another session preserves membership, submissions, and progress.

Manual task creation is intentional for this milestone so the complete practice loop can be verified before adding generation and file ingestion. It is not a removal of AI roadmap creation from the MVP.

### First milestone build order

1. Bootstrap the Vite frontend and Hono backend, accessible layout, identity adapter, MongoDB connection, validation schemas, and indexes.
2. Add the domain schema, server-side authorization, and creator or member queries.
3. Implement create space, weekly milestone, task creation, and invite acceptance.
4. Implement task drafts, immutable submissions, idempotent submit, and review job persistence.
5. Connect the real AI review provider through a server-only adapter with validated structured output.
6. Build the task feedback view and separate individual or shared progress queries.
7. Complete automated authorization and lifecycle checks, then a two-account browser walkthrough.

Use test fixtures only in development or automated tests and label them as such. Missing provider configuration must show an unavailable review state; it must never display canned feedback as a real model result.

### First milestone acceptance checks

| Scenario                                                             | Required result                                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Creator adds a task                                                  | Task persists and is available to members of that space                         |
| Member changes the URL or sends a direct edit request                | Server rejects creator-only mutations                                           |
| Nonmember requests tasks or private files                            | Server rejects access without disclosing their contents                         |
| Invite is reused by the same account                                 | Exactly one membership exists                                                   |
| Invite is expired or revoked                                         | Joining fails with a clear message                                              |
| Two members submit the same task                                     | Separate attempts, reviews, drafts, and progress records exist                  |
| Creator requests a member's private answer                           | Access is denied unless that answer was explicitly shared                       |
| Submission is double-clicked or retried after a network interruption | One attempt and one review job for the idempotency key                          |
| AI review is slow or fails                                           | Submitted answer remains saved; retry is possible; completion is not fabricated |
| AI response fails schema validation                                  | Invalid output is not shown as a completed review                               |
| User makes a correction                                              | A new attempt is stored, retaining the original                                 |
| Task is edited after submission                                      | Old attempt still resolves to its original prompt and rubric                    |
| Browser refreshes or session changes                                 | Authorized persisted work remains available                                     |

## Initial data model

| Entity         | Purpose and important constraints                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| User           | Stable identity-provider subject, display name; identity comes from a trusted server adapter           |
| Space          | Creator, personal/shared mode, goal, schedule timezone, lifecycle state                                |
| Membership     | Unique `(spaceId, userId)`; active status; creator authority derived consistently from the space owner |
| Invitation     | Space, hashed random token or high-entropy code, expiry, revocation; rate-limit acceptance             |
| RoadmapVersion | Immutable activated plan context, goal and availability snapshot; draft revisions editable             |
| Milestone      | Space, roadmap version, title, order, weekly boundary                                                  |
| Task           | Stable task identity, space, active version, archived state                                            |
| TaskVersion    | Prompt, type, resources, duration estimate, rubric, prerequisites, feedback timing, completion rule    |
| Draft          | Member-owned answer draft tied to a task version; conflict detection for multiple tabs                 |
| Attempt        | Member, task version, immutable answer or code, submission time, assistance used, idempotency key      |
| ReviewJob      | Attempt, provider status, retry count and next retry time; durable and idempotent processing           |
| Review         | Attempt, rubric version, model metadata, validated findings, uncertainty, completion timestamp         |
| TaskProgress   | Per-member activity state with uniqueness by member and task; recomputable from recorded events        |

Add Material, MaterialExtraction, ExecutionRun, Transcript, AnswerShare, and PlanChange entities in later milestones when their workflows exist. Cross-space references must be checked on every write, not only by UI filtering.

## Application boundaries

- Identity establishes who is calling. Space membership authorizes reading shared tasks. Creator status authorizes plan or task changes. None is inferred from client-submitted role fields.
- Use separate server projections for group activity and personal answers. Never return private fields and rely on the browser to hide them.
- A submission commits before its AI request starts. Processing has durable job states, bounded retries, and an explicit retry path; browser polling or a request timeout must not destroy it.
- Validate AI output against a schema. Store rubric and task versions, feedback evidence, and provider metadata with the review.
- Limit answer and upload sizes, concurrent evaluations, and review retries. Record usage without logging raw private content or secrets unnecessarily.
- Keep provider credentials server-side. Document variable names in an environment example, never values. A real AI provider connection is a prerequisite for the milestone's real-feedback acceptance check.
- Provider credentials are configured on the backend only. No provider credentials have been discovered or provisioned during planning. Liveness pings do not replace durable job processing or upload storage.

## Coding execution feasibility check

Run this early during implementation, before committing to the coding architecture or promising judged results.

- Prove an execution adapter can run a JavaScript submission with deterministic test inputs and return stdout, assertion outcomes, syntax/runtime errors, and timeout separately.
- Verify an infinite loop is terminated and a submission cannot read server secrets, other users' files, or privileged network resources. Enforce CPU/time, memory, output, and concurrency limits.
- Never execute user code inside the application server process or assume `eval`, a worker thread, or Node `vm` alone is a secure sandbox.
- Keep hidden assessment tests server-side. Separate browser preview or sample runs from authoritative assessment.
- React preview runs on an isolated origin or equivalently isolated context without application cookies or secrets. Validate message origin/source and apply resource limits. Test that it cannot read the parent's app state.
- Add tests for correct, incorrect, nonterminating, excessive-output, and forbidden-access submissions before selecting an execution provider. Provider selection and its credentials remain implementation dependencies.

If only a client preview exists, label it as a preview rather than verified assessment. An unavailable runner must produce an execution-unavailable state, never a fabricated pass.

## Delivery sequence beyond the first milestone

| Milestone               | Deliverable                                                                                                          | Exit condition                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Material and roadmap    | Pasted questions, notes, reference links, intake questions, workload budgeting, generated plan review and activation | A creator can create an editable plan grounded in supplied material and identify every AI-added item                   |
| Frontend coding         | JavaScript editor and isolated execution, small React tasks and preview, test results plus AI review                 | Correctness is based on execution; wrong code, timeouts, and review failures have distinct results                     |
| Rich material and voice | PDF and sheet extraction, image understanding, video transcript path, recording and editable transcripts             | Each input type has verified extraction or an explicit needs-input state; speech errors can be corrected before review |
| Session and progress    | Mock-session delayed feedback, revision comparisons, weekly review, rescheduling, creator-applied changes            | Plan changes preserve attempts and personal evidence remains separate from shared activity                             |
| Friend pilot            | Real multi-user preparation for one week                                                                             | Findings on workload, next-action clarity, review usefulness, and privacy guide subsequent work                        |

Do not describe the complete MVP as finished while required material types, voice, coding, or shared progress are still placeholders. The first milestone can be demoed independently with its limited scope stated.

## Verification and release approach

Run type checks and a production build after the relevant implementation exists. Add focused tests for permissions, invitation lifecycle, submission idempotency, task version preservation, feedback failures, and progress derivation. Use browser checks for the two-account flow, keyboard interaction, mobile daily tasks, and coding panel usability.

For evaluation quality, prepare a small reviewed set of correct, incomplete, incorrect, and ambiguous frontend answers. Check that feedback points to real answer evidence and avoids invented mistakes. Re-run this set when the model, rubric, or review prompt changes.

Before a friend pilot, verify deletion or withdrawal paths for private recordings and submissions, invite revocation, provider configuration, execution limits, and actual multi-account access. Hosted app access and in-app invitations are separate checks.

## Next implementation action

Complete real Google/GitHub registration and deployed auth verification, then implement spaces, membership authorization, and the first text-task flow. Keep code execution feasibility early in the implementation sequence. No timeline estimate is committed before the AI provider and runner integration paths are established.

## Implemented preparation slice — 27 November 2026

The manual part of the first milestone is implemented. `/dashboard` now lists preparation spaces; `/spaces/:id` manages weekly milestones and versioned text tasks; `/spaces/:id/tasks/:taskId` saves drafts and immutable submissions. `/join` previews and accepts invitations, and `/history` retains a member's submitted answers after leaving or removal.

- Personal and shared spaces use the creator's target date, daily time budget, and timezone. Suggested task dates must fall within a one-to-seven-day milestone. Daily dates do not lock out late or early practice.
- Creator/admin controls: create milestones/tasks, edit tasks as new versions, archive/restore spaces/tasks, issue/revoke seven-day invitations, and remove members. A removed member needs an invitation issued after removal to rejoin.
- All permissions are enforced by the API. Ordinary members see task-based group activity, not others' draft or answer text. Platform admins can list all spaces and inspect answers; admin access/mutations write audit records in the same transaction.
- Draft saves are explicit and use revision checks. Failed writes retain the browser text. Question edits reject old-version writes. Submissions use idempotency keys and keep the original prompt/rubric snapshot. A submission does not erase a different draft from another tab.
- Submitted counts represent activity (including earlier versions), not a passing grade or interview readiness. Archived tasks are excluded from current totals.
- Initial limits: 100 spaces per creator, 100 weekly milestones and 500 tasks per space, 100 active members, 10 active invitations, 8,000 answer characters, and 120 preparation POST requests per user per minute. Lists/history use pagination. Daily minutes are planning context, not an enforced scheduling optimiser.
- Existing saved work is not migrated or deleted. Collections and indexes are created at backend startup. Existing auth/session and admin protection remain in place.

Still pending from the full PRD: AI roadmap generation and real review processing/retries, material upload/extraction, coding execution, voice transcription, and learning-quality/readiness metrics. Review jobs currently record `unavailable / provider_not_configured`; no model request or fabricated feedback is produced. No new provider secret is required for the manual flow.

Verification uses a temporary MongoDB replica set and mocked OAuth providers, plus desktop/mobile browser fixtures. These checks do not certify live Google/GitHub redirects, Atlas connectivity, or production hosting configuration.

## AI review slice — 27 November 2026

The provider adapter, background review queue, structured feedback UI, retry flow and bounded retrieval layer are now implemented. Inception Mercury 3, Gemini and OpenAI can be selected with `AI_PROVIDER`; keys stay on the backend. References can be pasted into a space, and lexical retrieval combines relevant reference chunks with only the current learner's earlier attempts/feedback from that space. Source snapshots and provider/model metadata are persisted with the review. See the [AI configuration and operational limits](../README.md#ai-providers-and-retrieval).

This supersedes the manual-slice note that all reviews are unavailable: they remain unavailable only while AI is disabled, and new submissions queue when enabled. The full milestone still needs a live-key quality/latency evaluation and a real two-account deployment walkthrough. Automated provider tests use fixtures, not real model results. Automatic roadmap generation, uploaded-material extraction, voice and coding execution remain future milestones.

## Material-based roadmap slice — 27 November 2026

Implemented the first bounded material-to-plan flow under **Materials & AI roadmap** in each space:

- Up to 20 pasted question/topic/note or HTTP(S) reference-link sources, 24,000 source-text characters total. URLs are reference-only and never fetched. Source text is also eligible for bounded review retrieval (in addition to existing review references).
- Persisted role, self-reported level/skills, topics/exclusions, language, creator-timezone planning dates and Monday–Sunday minutes. Planning windows are 1–28 days; generated drafts contain at most 20 text-answer tasks. These limits are explicit in the UI, not a claim of full rich-media roadmap support.
- Mongo-backed queued generation with one roadmap job per instance, a five-minute lease, no hidden automatic paid retry after interruption, and explicit creator retry. Generation budgets are five requests/user and 50 globally per UTC day, separate from review budgets. Claims are persisted before provider work. Account/space permissions are checked before generation and before saving results.
- Editable preview, material/AI origin and source reasons, coverage gaps, validated dates and daily workloads, revision-conflict handling, and creator/admin activation. Activation writes all milestones/tasks and the plan snapshot transactionally; duplicate activation retries are idempotent. Replacing an activated AI plan archives its old tasks, preserving previous attempts and manual tasks.
- Existing provider adapters now accept a validated output schema for both reviews and roadmap generation. Provider settings still come from the backend environment. No live billable provider calls were used for validation.
- API compression negotiates gzip/deflate for eligible JSON at least 1 KiB. Auth/invitation/Set-Cookie responses and streaming/media are excluded. Backend code and bootstrap scripts use Pino; roadmap logs include safe outcome metadata, never raw materials/prompts or keys.

Still pending: conversational adaptive clarification/diagnostic, arbitrary-length plans, richer task ordering/milestone editing, PDF/sheet/image/video ingestion, automatic link fetching, voice/code execution, real-provider quality evaluation and hosted multi-user/load validation. This slice does not mark the full PRD complete. See `AGENTS.md` for consolidated user decisions and implementation rules.

## PDF text import — 27 November 2026

**Materials & AI roadmap → Materials → Choose PDF** now accepts text-based PDFs in the browser. PDF.js is lazy-loaded and parses in a worker; the original binary is not uploaded, stored on Render, or sent to an AI provider. The user reviews/edits extracted text before explicitly saving it through the existing authorized material endpoint. Saved sources include filename, page count and page markers; text participates in roadmap generation and review retrieval.

Limits: 5 MB, 50 pages, 30-second parsing timeout, and 12,000 extracted characters per source within the existing 24,000-character library limit. A truncated extraction shows a warning before save. Pages without readable text are reported; OCR, original-file retention/download, layout/table fidelity and scanned-PDF recognition are not implemented. Cancel and failure paths do not save partial material automatically. Original PDF storage remains a future Cloudinary integration.

## Isolated JavaScript sample execution — 27 November 2026

Implemented a separate five-layer executions module, explicit shared contracts, durable MongoDB jobs, author-private results with audited administrator access, idempotent enqueue, daily global/user quotas and one outstanding run/user. The worker revalidates access, enforces a lease and fails interrupted jobs instead of automatically resubmitting. Judge0 adapter uses HTTPS, base64 payloads, async token polling, no redirects, execution limits, network-disabled requests and bounded response/output. It never executes learner code in Node/API.

UI now provides Run samples independently of Save draft/Submit answer, keeps code through failures, polls only pending work, displays sample output and marks stale results after edits. Runner is disabled until configured. Static AI review remains independent; no hidden tests, readiness score or live sandbox-security claim. Configuration and lifecycle are in code-execution.md. Existing PDF text import and text task flows remain supported.

Still pending: live configured-runner smoke test and isolation verification, hidden test authoring, voice practice, original-file Cloudinary storage/OCR, richer progress analytics, AI-generated coding specs, live provider quality evaluation and hosted load testing.
