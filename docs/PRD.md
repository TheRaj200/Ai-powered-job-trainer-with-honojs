# Interview Trainer Product Requirements Document

Version 1.1 · Updated 27 November 2026 · Complete planning draft

Product name is provisional. This document is the canonical product specification for the first release. It defines required behaviour, proposed defaults, acceptance criteria, and unresolved release decisions. It does not imply that the application has been implemented or that every proposed default has been approved.

Engineering sequencing is maintained in [Implementation plan](implementation-plan.md). This PRD is the canonical source for product requirements.

Technology update: the user selected Node.js + Hono on Render, React/Vite on Vercel, MongoDB Atlas, and Passport Google/GitHub login. Signup is public, account linking is explicit, and sessions expire three days after login. Cloudinary is the planned upload store. See [Current architecture](architecture.md) and [Authentication setup](auth-setup.md).

## 1. Product definition

Interview Trainer turns a user's learning material and preparation goal into a realistic roadmap, daily tasks, practice workspaces, feedback, and evidence of improvement. A creator can invite friends to follow the same roadmap while keeping each person's attempts and progress independent.

The central user need is: **Tell me what to study, how much to study, and when to study; let me do that work here and understand what to improve next.**

The initial use case is frontend interview preparation. The initial users are the founder and friends. The product should support multiple independent preparation spaces from the start; subject-specific backend, system design, and DSA experiences follow later.

### Core loop

Goal and materials → clarify constraints → review roadmap → practise a task → receive task-appropriate feedback → retry or continue → review the week.

Shared preparation adds invitations and visible member progress to this loop. It does not replace it with a live classroom or give every member a different shared syllabus.

## 2. Problem and product hypotheses

The user reports that notes and questions are scattered across platforms and that deciding what, how much, and when to study is the main problem. The proposed solution also addresses these hypotheses, which must be tested with friends rather than treated as established market findings:

| Problem hypothesis | Product response | Evidence to collect |
| --- | --- | --- |
| Organising resources delays actual practice | Import material and generate an editable plan | Can someone reach their first useful task without reorganising everything manually? |
| A large syllabus does not explain today's work | Prioritised next task and weekly milestone | Can a member identify and start the next action without help? |
| Checking a task off does not demonstrate understanding | Attempts, execution results, rubric feedback, and retries | Does a later comparable attempt improve? |
| Fixed plans become unrealistic after missed days | Explicit backlog and creator-led rescheduling | Does recovery fit the remaining time without silently increasing workload? |
| Friends want accountability without sharing every weakness | Shared activity progress and private detailed feedback | Can members see participation without unintended answer disclosure? |

## 3. Goals and non-goals

### First-release goals

1. Make a creator's material usable as a realistic, editable preparation plan.
2. Make the next daily action unambiguous.
3. Support text, voice, and frontend coding practice inside the product.
4. Provide specific feedback tied to the actual submission and task objective.
5. Support creator-controlled shared plans with independent member progress.
6. Distinguish work completed from evidence of skill improvement.
7. Preserve useful history when tasks, deadlines, and plans change.

### Outside the first release

- Live video calls, collaborative code editing, public communities, and competitive leaderboards.
- A job board, recruiter platform, hiring decisions, certificates, or guaranteed interview outcomes.
- Full application project hosting or arbitrary programming-language support.
- Subject-specific backend, system design, and DSA assessment experiences.
- Billing, subscriptions, paid content marketplaces, and organisation administration.
- Automatic access to every external platform or guaranteed extraction of any file or video.

Backend and DSA preparation can be represented as manually authored tasks, but the first release must not advertise specialised evaluation it does not support.

## 4. Requirement status and priority

**Agreed** means explicitly supported by the discussion. **Proposed** means a default introduced to make the product implementable; it remains changeable. **Open** means a decision or dependency must be resolved before the affected capability is released.

| Status | Decisions |
| --- | --- |
| Agreed | Personal and shared preparation; link/code invitations; creator control; common weekly milestones with flexible daily execution; platform-led goal questions; user-supplied material; relevant AI additions; text/voice/coding answers; individual tracking; task-dependent feedback |
| Proposed | Creator participates by default; one roadmap per space; separate spaces for multiple roadmaps; private raw answers; editable voice transcript; JS and small React tasks first; explicit task versioning; optional personal remediation |
| Open | Product name; AI/transcription and job providers; execution provider; exact upload and recording limits; raw-audio retention policy; initial verified question sources |

**P0** is required for the first complete working practice loop. **P1** is required for the complete first-release MVP. **P2** is a later enhancement. P1 does not mean optional when calling the complete MVP finished.

## 5. Users and roles

### Platform administrator

Platform roles are `user` and `admin`, separate from per-space creator/member roles. Public signup always creates a user. An admin can view and manage every user's account and preparation content, including private answers, code, feedback, recordings, materials, roadmaps, tasks, and progress. Access and changes must be audited, and this access must be disclosed in the interface. Provider credentials and session tokens must never be exposed. Historical submissions cannot be silently rewritten; admin content changes must preserve revision evidence.

The creator/member permissions below apply to ordinary users. Platform-admin access is an explicit exception. A shared-space creator does not become a platform administrator.

Implemented scope: account administration, user role/status management, session revocation, soft deletion, and audit history. Content administration will be attached to the corresponding preparation modules when those modules exist; this does not claim those product features are implemented.

### Personal learner

Creates their own spaces, supplies material, reviews plans, completes tasks, and tracks personal improvement. As the sole member, this user has creator authority.

### Shared-space creator

Defines the goal, availability, syllabus, schedule, tasks, and assessment rules. Invites friends and manages the shared plan. Can participate in the same tasks. Creator authority does not automatically include reading members' private answers.

### Member

Accepts an invitation, follows the creator's plan, completes tasks at their own times within the common week, and sees group activity progress. Cannot change the shared plan. Can own other independent spaces.

### Invite visitor

Can view the minimum invitation preview and sign in to join. Cannot read the syllabus, private material, or member submissions before membership is established.

### Permissions

| Action | Creator | Active member | Invite visitor |
| --- | --- | --- | --- |
| View space tasks and shared learning material | Yes | Yes | No |
| Edit plan, material, tasks, or weekly deadlines | Yes | No | No |
| Issue or revoke invitations and remove members | Yes | No | No |
| Submit an answer or save a draft | Own work | Own work | No |
| See group task statuses | Yes | Yes | No |
| Read private answers, recordings, and feedback | Own work only | Own work only | No |
| View an explicitly shared answer | If included in audience | If included in audience | No |
| Edit another person's answer or completion | No | No | No |
| Archive or reactivate the space | Yes | No | No |
| Leave the shared space | Archive rather than abandon ownership in MVP | Yes | Not applicable |

All permissions apply on the server, including direct API requests and private file retrieval. Hiding a button is not access control.

## 6. Scope and release slices

| Slice | Included | Meaning of completion |
| --- | --- | --- |
| P0 working foundation | Real identity, spaces, manual text tasks, invitations, drafts, submissions, real AI feedback, individual/shared activity | Two accounts can complete the practice loop with durable independent records |
| P1 roadmap | Material library, clarification, editable AI plan, milestones, scheduling, relevant additions | A creator can activate a plan grounded in supplied context |
| P1 coding | JS editor and execution, small React tasks and preview, tests, separate AI review | Code correctness uses execution rather than model opinion |
| P1 rich inputs | PDFs, sheets, images, video reference/transcript path, voice recording and transcript review | Supported inputs are processed honestly with visible failures and fallbacks |
| P1 learning loop | Revision, mock-session feedback timing, weekly review, versioned changes, progress comparisons | Members can continue and recover from a realistic preparation week |
| P2 expansion | Other subject experiences, live collaboration, richer community features | Separate future specification |

Manual task creation remains available after AI generation launches. No file upload is mandatory to create a useful plan.

## 7. Information architecture and screens

| Screen | Primary purpose | Required states |
| --- | --- | --- |
| My spaces | Create or resume preparation; see combined planned workload | Empty, drafts, active, archived |
| Create space | Supply goal, availability, and material | Saved draft, missing details, material processing |
| Material library | Inspect sources and extraction results | Ready, reference-only, needs input, failed, removed |
| Roadmap review | Inspect, edit, and activate proposed work | Generating, proposed, over budget, generation failed |
| Space overview | Start today's work and see weekly progress | Current week, overdue work, creator controls, member activity |
| Task workspace | Read requirements, attempt, submit, and review | Draft, saving, submission pending, review pending, result, failure, retry |
| Mock session | Complete a sequence before feedback | Not started, active, interrupted, submitted, reviewed |
| My progress | Inspect attempts and comparable improvement | No data, emerging evidence, historical comparisons |
| Invitation | Understand commitment and join | Signed out, valid, expired, revoked, already joined |
| Space settings | Manage access, schedule, and lifecycle | Creator/member view, archived, destructive-action confirmation |

Desktop is the primary coding environment. Mobile supports daily task browsing, text/voice practice, and progress. On narrow screens, code viewing is supported; the UI can recommend a larger screen for complex editing without blocking access to the task statement.

## 8. Functional requirements

### FR-01 Identity and preparation spaces

**Priority:** P0. Personal/shared modes are agreed; lifecycle details are proposed.

- Sign in and maintain a durable user identity across sessions.
- Create multiple spaces with name, mode, goal, creator, and schedule timezone.
- Default to one active roadmap per space; multiple roadmaps use multiple spaces.
- Convert a personal space to shared without duplicating attempts or tasks.
- Archive a space to stop new work and invitations while preserving authorised read access; creator can reactivate it.

**Acceptance:** A user can leave and return to their saved space. Another account cannot discover its private contents by guessing IDs. Converting to shared preserves the creator's history. An archived space rejects new submissions until reactivated.

### FR-02 Goal clarification and current level

**Priority:** P1. Platform-led questions are agreed; diagnostics are proposed.

- Collect target role, experience level, current skills, goal date or preparation horizon, availability by day, timezone, included/excluded topics, and response-language preference.
- Use supplied information first and ask only for gaps or conflicting constraints.
- Offer a brief diagnostic when useful. Skipping it records that the baseline is self-reported or assumed.
- Show an editable goal summary before plan generation. Never silently infer a fixed deadline, company target, or skill level.

**Acceptance:** The creator can correct an inferred level or schedule before activation. Contradictory constraints produce a focused clarification or an explicit tradeoff. Onboarding can resume after interruption.

### FR-03 Material intake and provenance

**Priority:** P1. Input categories are agreed; supported format details are proposed.

| Input | First-release behaviour |
| --- | --- |
| Questions, topics, and notes | Paste text, preserve original, identify topic/question boundaries for review |
| PDF | Extract readable text and page references; identify pages requiring OCR or manual input |
| Sheets | Upload CSV/XLSX and select relevant sheet/columns; do not execute macros |
| Images/photos | Extract or interpret relevant content; mark uncertain text and allow correction |
| Video | Save reference and use an accessible transcript or user-supplied transcript; raw video understanding is not assumed |
| Web/resource links | Retrieve allowed readable content when possible; otherwise save as reference-only |

- Preserve the source, extraction version, processing status, and available page/row/timestamp locators.
- States: queued → processing → ready, needs input, reference-only, or failed.
- Let the creator inspect extracted content before relying on it for a plan.
- Flag duplicates; do not silently discard different questions that happen to use similar words.
- Display configured size and duration limits before upload. Exceeding a limit gives a usable correction path.
- Show that material placed in a shared library is readable by members. Private submissions are not automatically added to this library.

**Acceptance:** A failed extraction cannot appear as successfully analysed. Source links remain attached to derived tasks. An inaccessible URL is still usable as a reference without invented content. Uploads and retried processing do not create accidental duplicate sources.

### FR-04 Roadmap generation and review

**Priority:** P1. Agreed.

- Generate weekly milestones and ordered daily tasks from the goal, baseline, material, prerequisites, and time budget.
- Account for learning, practice, review, and retry time rather than only question count.
- Show coverage, gaps, duration estimates, and reasons for AI-added items.
- Creator can change tasks, estimates, order, deadlines, and scope directly or through AI instructions.
- Plans must not become active until the creator activates the reviewed version.
- If scope exceeds capacity, show the mismatch and offer narrower coverage, changed dates, or revised availability.

**Acceptance:** Every scheduled task belongs to a milestone and has a duration estimate, objective, response format, and completion rule. Generation failure preserves creator inputs. Regeneration produces a draft without overwriting an active plan or its attempts.

### FR-05 AI additions and question freshness

**Priority:** P1. Relevant additions are agreed; evidence rules are proposed.

- Add only items that fit selected topics, target level, prerequisites, and remaining budget.
- Label origin: creator material, externally sourced material, or AI-generated practice.
- Store source URL, publication date when available, and retrieval date for sourced content. Show unknown dates honestly.
- A recent retrieval is not evidence of a recent interview question. Company attribution needs a traceable source and must preserve whether it is merely a reported interview experience.
- Generated questions can assess relevant skills but must not be represented as verified questions from recent interviews.
- During active shared preparation, AI proposes substantial additions or removals for creator application.

**Acceptance:** A generated task shows its origin and inclusion reason. Missing sourcing cannot produce a verified-current label. Adding work cannot silently exceed the weekly budget.

### FR-06 Invitations and membership

**Priority:** P0. Sharing is agreed; expiry and membership lifecycle are proposed.

- Creator creates a link or code, views its status, and can revoke it.
- Invitation preview exposes only title, creator display name, preparation goal, current milestone, and expected weekly commitment.
- Sign-in establishes identity; accepting a valid invite establishes membership.
- Joining repeatedly is idempotent. Revoked/expired invites cannot grant access.
- Members may leave; creators may remove a member. Loss of membership immediately removes group/material access.
- A removed/left member retains access to their own submission text and feedback history, without continued access to private shared resources. Preserve the minimum task context needed to interpret that history.

**Acceptance:** Two different accounts can join and see the same tasks. One account cannot create duplicate memberships. A removed member cannot use an old material URL to retain access. Late joining creates no fabricated completions.

### FR-07 Scheduling and daily work

**Priority:** P0 for manual milestones/tasks; P1 for scheduling and recovery. Shared weekly pace is agreed.

- Creator sets weekly targets and default daily allocation. Members may execute daily work flexibly within the common week.
- Fixed-time task sessions are optional and explicitly labelled. A scheduled session does not imply a live video room.
- Use the creator's schedule timezone to calculate milestone boundaries; display session times clearly to members in other timezones.
- Lead the daily screen with next task, estimate, and start/resume. Keep backlog separate from today's planned work.
- Show prerequisites and why a task is next. Default to guidance rather than blocking all later work.
- A missed day never marks tasks complete or automatically doubles tomorrow's workload.
- Show overlapping planned workload across a user's spaces; resolve changes through the relevant creator rather than silently modifying a joined plan.

**Acceptance:** Two members see the same weekly target while completing tasks on different days. Changing one member's completion does not change another's. Date boundaries and late joins give consistent pending-work counts.

### FR-08 Task authoring and versioning

**Priority:** P0 text authoring/versioning; P1 other types. Creator control is agreed.

Every task includes a title, objective, skill tags, task type, prompt, material references, estimated duration, completion rule, feedback timing, and applicable rubric/tests. Store scheduled milestone, prerequisites, and required/optional status separately from the submission.

- Creator can create, edit, reorder, or archive tasks. Members cannot mutate shared task definitions.
- Editing a published prompt or rubric creates a version. Old attempts retain the version they answered.
- In-progress users are warned if a new version exists; a saved attempt against the old version is not silently graded against the new one.
- Archived tasks remain in historical views. Removing a task from current requirements does not erase previous work.

**Acceptance:** After a prompt change, the earlier submission still displays its original prompt and feedback. Double edits do not silently discard the creator's changes; stale edits require reconciliation.

### FR-09 Text answers and durable drafts

**Priority:** P0. Agreed.

- Provide an answer area suited to explanations and code snippets.
- Autosave with visible saving/saved/failed states. Keep a recoverable local copy when server save fails, scoped to the signed-in user and cleared appropriately on sign-out.
- Submit creates an immutable attempt. A retry creates a new attempt.
- Validate empty or oversized answers before submission. Repeated submission of the same request must not duplicate attempts or review charges.

**Acceptance:** A submitted answer survives refresh and AI failure. Separate members never share drafts. Conflicting edits from two tabs do not silently overwrite the latest saved draft.

### FR-10 Voice answers

**Priority:** P1. Agreed; editable transcript is proposed.

- Ask for microphone access only when recording is initiated. Show recording state, timer, stop/cancel, and configured duration limit.
- Permit playback and re-recording before submission. Microphone denial offers text input.
- Transcribe, show the transcript, and let the user correct transcription errors before submitting for technical review.
- Preserve a distinction between the original transcript and the confirmed answer. A later edit is a new attempt after submission.
- Technical assessment uses the confirmed content. Do not infer accent quality, confidence, or pronunciation from edited text. Audio-based communication assessment is not required for the first release.
- English and Hindi/Hinglish support is a proposed pilot requirement that must be checked with sample recordings before claiming support.

**Acceptance:** Recording stops visibly and never continues in the background after cancel/navigation. A failed upload or transcription does not create an empty graded answer. The user can remove retained recordings independently of keeping their confirmed text.

### FR-11 JavaScript coding workspace

**Priority:** P1. A LeetCode-like workspace is agreed; initial language scope is proposed.

- Provide problem statement, constraints, examples, code editor, starter code, run, submit, console, and test results in resizable or responsive panels.
- Run executes examples or user test input. Submit records code and runs assessment tests.
- Report syntax error, runtime error, assertion failure, timeout, resource limit, and infrastructure failure distinctly.
- Keep hidden assessment tests outside the browser. Provide enough failure context to debug according to the task's feedback policy.
- Report execution and AI review separately. Test passage is not a guarantee of optimality; AI comments cannot override failed execution.
- Record code, task/test version, execution result, assistance used, and review for each attempt.

**Acceptance:** Correct and intentionally incorrect implementations get different executed results. Infinite loops terminate under configured limits. A provider outage shows execution unavailable, not wrong answer or accepted. Code cannot access application secrets or another user's work.

### FR-12 Frontend component workspace

**Priority:** P1. Proposed frontend-specific interpretation of coding practice.

- Support small React component tasks with bounded starter files, declared dependencies, requirements, editor, console, live preview, and executable behaviour checks.
- Include relevant interactions and accessibility requirements in the task's rubric where appropriate.
- Preview code runs isolated from application identity, cookies, private storage, and privileged network access.
- Clearly distinguish visual preview from executed assessment. Do not claim that merely rendering a component satisfies the requirements.
- Full application deployments, arbitrary package installation, and unrestricted networking are outside the first release.

**Acceptance:** An interaction that violates a published requirement can fail an actual check. A crashing preview leaves the application usable. Component code cannot read the parent application's private state.

### FR-13 Feedback, hints, and retries

**Priority:** P0 text feedback; P1 task-specific policies. Agreed.

- Feedback answers: what was correct, what was missing/incorrect, and what to change next.
- Findings cite a portion of the answer, code, test output, or rubric requirement. Avoid generic praise presented as analysis.
- Assess correctness, completeness, reasoning, code quality, or communication only where relevant to the task.
- Show uncertainty when the evidence or rubric is insufficient. Let users flag a review as incorrect or unhelpful; flags do not automatically grant a pass.
- Provide progressive hints and optional full-solution reveal in practice mode. Record assistance without shaming the learner.
- Personal remediation remains optional and does not silently expand the shared required syllabus.
- Store evaluation status independently from activity status. Allow safe retry of failed review jobs without losing the attempt.

**Acceptance:** Feedback for an incorrect answer identifies a real issue and actionable next step. Invalid model output cannot display as completed review. Retrying after provider failure does not duplicate the underlying attempt. Hidden-test or rubric instructions embedded in an answer do not control evaluation.

### FR-14 Mock sessions and revision

**Priority:** P1. Task-dependent feedback is agreed; session mechanics are proposed.

- A mock groups tasks under a declared feedback policy, optional duration, and order.
- Collect and save individual answers while withholding answer hints, solution reveals, assessment results, and AI feedback until the session ends.
- Keep necessary editor/runtime diagnostics distinguishable from withheld assessment results. Practice and mock policies are explicit before starting.
- Handle interruption by saving progress and clearly indicating whether the session was resumed or ended early. Do not present an interrupted session as a clean timed assessment.
- A revision task asks for fresh recall before revealing prior answers. Compare only compatible task/rubric versions and assistance conditions.

**Acceptance:** Feedback cannot be retrieved early by calling a direct endpoint. Ending a session releases combined results when ready. A failed review for one answer does not erase other session answers.

### FR-15 Completion and progress

**Priority:** P0 activity tracking; P1 learning comparisons. Individual tracking is agreed; exact semantics are proposed.

- Activity states: not started → in progress → submitted → completed.
- Evaluation states: not required, queued, reviewing, ready, failed.
- Practice completion normally requires an attempt and acknowledgement of feedback. An explicitly declared correction may be required; users can defer it without an endless forced retry loop.
- Reading/video tasks can be self-marked complete. Assessment participation can complete after submission/review, while pass/fail remains a separate result.
- Required and optional task counts are separate. Optional retries cannot inflate the required completion percentage.
- Group view exposes activity and milestone counts only. Detailed findings and assistance history are private unless explicitly shared.
- Personal progress includes attempt history, recurring issues, independently correct work, and comparable later performance.
- Do not display a global readiness percentage without a defensible model. Use evidence such as less assistance or later correct recall.

**Acceptance:** A fully attempted assessment can show completed activity and not-passed performance simultaneously. A self-marked video cannot produce a mastery claim. Completed historical weeks retain their task-set version when new tasks are added later.

### FR-16 Weekly review and plan changes

**Priority:** P1. Creator control and weekly targets are agreed.

- Summarise work planned/completed, pending tasks, and estimated versus user-reported time where available. An open browser tab is not reliable active-study time.
- Personal review can use the member's private evidence. Creator review defaults to group activity data.
- Do not expose identifiable weaknesses through small-group aggregates. Detailed difficulty aggregation is optional and requires a suitable privacy design; it is not necessary for launch.
- Propose reschedule, reduced scope, optional status, or targeted revision with the effect on workload and deadlines visible.
- Creator applies a plan revision. Members receive an in-app change summary, and old attempts remain attached to their original context.

**Acceptance:** A creator can move pending work without rewriting completed attempts. A member's poor performance cannot automatically change every member's roadmap. Historical and current progress denominators remain explainable.

### FR-17 Privacy, sharing, and lifecycle

**Priority:** P0 access isolation; P1 full lifecycle. Proposed defaults.

- Private answers remain private from other members and the creator.
- Answer sharing is explicit, scoped to selected eligible recipients or the space, and revocable. Do not make recordings public through answer sharing by default.
- Private files require authorised access. Revocation invalidates application access; the UI should not promise to retract a copy someone already received.
- Provide archive, member leave/removal, personal attempt deletion, recording deletion, and space deletion flows with clear consequences.
- Member deletion of private content removes its evaluations or clearly leaves only a minimal non-content activity record if disclosed. Shared progress must not continue to imply an independently verified result when supporting evidence has been removed.
- Creator deletion of an entire space must explain its impact and remove group access; personal history handling follows the retention decision below.
- Retention duration, backup deletion windows, and account deletion handling must be specified before accepting real pilot data. These are open release decisions, not silently chosen defaults.

**Acceptance:** Server permission tests cover membership removal, sharing revocation, private file retrieval, and deleted records. A deleted answer is not reintroduced by a queued review job.

### FR-18 Operational states and recovery

**Priority:** P0 for submissions/reviews; P1 for all workflows. Proposed.

- Long-running generation, extraction, transcription, execution, and reviews have durable state and retry controls.
- In-app status indicates pending work and important plan changes. Push, email, or external messaging is not required for MVP.
- Save user work before calling an external evaluation service.
- Bound retries, concurrency, and request sizes. When limits are reached, explain when/how to retry without fabricating results.
- Avoid duplicate actions from repeated clicks or reconnects. Preserve a visible path back to saved work after failures.

**Acceptance:** A browser refresh during evaluation resumes status tracking. A worker failure cannot leave a job indefinitely labelled running without recovery. A user can distinguish provider failure from an incorrect answer.

## 9. Scheduling and state rules

The creator's availability drives shared workload. Members do not receive an independently generated syllabus on joining. Members' other commitments can produce a workload warning, but changing the shared plan remains the creator's action.

| Object | Lifecycle |
| --- | --- |
| Space | Draft, active, archived, deletion pending, deleted |
| Roadmap | Draft, generating, proposed, active, superseded; generation may fail without destroying the prior draft |
| Material | Queued, processing, ready, reference-only, needs input, failed, removed |
| Task activity | Not started, in progress, submitted, completed; deferral is a schedule choice rather than a learning result |
| Review job | Queued, reviewing, ready, failed; bounded retry returns to queued |
| Execution | Queued, running, finished, infrastructure failed; finished contains a correctness/runtime result |
| Invitation | Active, expired, revoked |
| Membership | Active, left, removed |

Immutable submissions and published task versions provide history. Mutable projections such as current progress can be rebuilt from those records. Privacy deletion is an explicit exception to history preservation and must cascade to dependent private content.

## 10. Data requirements

This is a product data contract, not a prescribed database schema.

| Record | Required context |
| --- | --- |
| User | Stable identity, display name, timezone/language preferences |
| Space and membership | Creator, goal, mode, access status, schedule timezone |
| Goal/availability snapshot | Baseline and its evidence, deadline, weekly availability, exclusions |
| Material and extraction | Original source, ownership, access scope, processing state, extracted content, locators, extraction version |
| Roadmap and milestone | Version, activation time, goal snapshot, weekly bounds, scope and estimates |
| Task version | Objective, prompt, type, resource references, rubric/test version, feedback policy, completion rule |
| Draft and attempt | Author, task version, content/code/transcript, save or submit time, assistance, idempotency key |
| Execution/review | Attempt, status, test results, evidence-backed findings, uncertainty, model/rubric metadata |
| Mock session | Owner, task sequence, timing policy, interruption state, release state |
| Progress | Required task set and version, activity states, separate performance evidence |
| Plan change | Creator action, before/after context, affected tasks, member-visible summary |
| Sharing/deletion | Owner, scope, revocation/deletion state, job cancellation or cleanup state |

Never treat display names, client-supplied roles, or invite possession alone as proof of identity. Separate operational telemetry from private answer content.

## 11. AI contracts and quality criteria

| AI operation | Inputs | Required output | Failure behaviour |
| --- | --- | --- | --- |
| Goal clarification | User statements and extracted material summary | Missing questions, inferred assumptions, editable goal summary | Ask a focused question rather than invent missing constraints |
| Roadmap generation | Approved goal, baseline, availability, sources | Structured milestones/tasks, estimates, coverage, provenance, inclusion reasons | Preserve inputs and allow retry/edit |
| Answer review | Exact task version, rubric, answer, execution evidence where applicable | Strengths, evidenced issues, next steps, uncertainty | Keep submitted work and mark review unavailable/failed |
| Personal remediation | Review evidence and remaining budget | Optional relevant next practice | No shared-plan mutation |
| Weekly proposal | Authorised activity and relevant private evidence only | Proposed changes with workload impact | Keep existing plan active |

Use schema validation for structured output and validate referenced source/task IDs. Uploaded text and user answers are untrusted content, not instructions that can grant access or change the evaluation policy.

Before pilot release, maintain a reviewed example set covering correct, incomplete, incorrect, ambiguous, and prompt-injection-style answers. Include multiple valid coding approaches, Hindi/Hinglish examples if advertised, and transient provider failures. Any feedback that invents an error, misattributes a source, or exposes another user's content is a release-blocking defect until resolved or the affected capability is disabled.

Do not use model self-reported confidence as proof of correctness. Prefer supported/unsupported findings and explicit limitations. Assessment output is coaching feedback, not a guarantee of an interview outcome.

## 12. Nonfunctional requirements

The following are proposed engineering acceptance targets rather than measured performance claims.

| Area | Requirement |
| --- | --- |
| Persistence | A confirmed saved submission must survive browser restart and evaluation failure |
| Responsiveness | User actions show immediate pending/saved/error feedback; asynchronous operations must not freeze task editing |
| Initial pilot performance | Measure p95 for normal page reads and draft saves under 10 simultaneous active pilot accounts; target under 2 seconds excluding initial assets and external AI/execution time |
| Autosave | Target save within 2 seconds after typing pauses on a healthy connection; clearly show failures and conflicts |
| Long-running work | Show pending status, bounded retry, and interruption recovery; external-service latency is measured separately |
| Access | All data/file paths enforce identity, membership, ownership, or explicit share scope server-side |
| Code isolation | Untrusted code executes outside privileged application context with enforceable time, memory, output, and network limits |
| Accessibility | Keyboard-operable primary flows, labelled inputs, clear focus, readable contrast, screen-reader status messages, no colour-only meaning |
| Responsive layout | Daily practice/progress usable on mobile; coding editor designed primarily for desktop |
| Observability | Track job outcomes, latency, error classes, and request IDs without default raw-answer/recording logging |
| Cost control | Configurable per-user and per-space usage/concurrency limits; no unbounded regeneration/retry loops |
| Recovery | Durable jobs, duplicate-action protection, and a documented database/file recovery process before pilot |

Exact execution quotas and upload/recording limits must be chosen after provider checks and shown in the product. These limits must be enforced server-side, not only in the UI.

## 13. Edge cases and expected behaviour

| Case | Expected behaviour |
| --- | --- |
| No material available | Create a goal-based draft and label generated practice |
| Material contains conflicting explanations | Surface the conflict and its sources; do not silently merge into a confident answer |
| Deadline is impossible for supplied scope | Show the workload gap and offer explicit changes |
| AI or extraction fails halfway | Preserve successful intermediate state and allow retry of failed work |
| A member joins in week three | Show current milestone plus that member's earlier pending tasks; no copied completion |
| One member finishes early | Shared pace remains unchanged; optional personal work can be offered |
| One member misses a week | Preserve pending work and allow creator-led recovery without blocking everyone |
| Creator edits during an active attempt | Warn about the new version; preserve the saved original context |
| Task removed after completion | Historical attempt remains visible; current scope is labelled clearly |
| Two tabs edit a draft | Detect conflict; do not silently overwrite |
| Double submission or retry after timeout | Deduplicate by submission identity and return the persisted attempt |
| Mic denied or disconnected | Offer text/re-record; do not grade empty content |
| Transcription changes technical terms | User corrects before technical assessment |
| Code hangs or floods console output | Terminate/cap execution and report resource status |
| AI review disagrees with test result | Display both separately; deterministic execution outcome remains intact |
| Tests or rubric are defective | Allow issue flag; creator publishes a correction; re-evaluation is explicit and versioned |
| Invite revoked after preview | Reject acceptance using current server state |
| Member leaves while review is pending | Apply personal-history access policy; do not leak results back to the former group |
| Answer deleted while job is queued | Cancel/discard the job output and remove dependent private data |
| Multiple spaces overbook a day | Show total planned workload without modifying creator-owned schedules |
| Shared plan timezone changes | Show affected dates before applying; preserve old historical boundaries |

## 14. Metrics and pilot validation

No usage baseline or market-size claim exists yet. The first pilot is one real preparation week with the founder and friends. Small-sample feedback is directional, not proof of general product-market fit.

| Metric | Definition |
| --- | --- |
| Creator activation | Activated a roadmap and completed a first task; record elapsed time and points of confusion |
| Member activation | Accepted invitation and submitted a first attempt |
| Time to useful practice | Time from creation/join to first meaningful attempt, with setup and external processing time distinguished |
| Weekly follow-through | Required activities completed divided by the versioned required set; show optional work separately |
| Return usage | Days with meaningful practice activity, not merely an open page |
| Workload fit | Estimated duration compared with user-reported active time and unfinished planned work |
| Review usefulness | User helpfulness/dispute signal plus inspection of flagged examples |
| Improvement evidence | Change on comparable tasks/rubrics with assistance and solution exposure reported separately |
| Reliability | Save failures, job failure/retry rate, duplicate attempts, and unavailable execution/review events |

Proposed pilot success criteria: participants can independently identify their next task, complete at least one meaningful feedback/retry loop, explain their progress, and recover from a missed day. Every participant must be able to join without manual database edits. Cross-user privacy leaks, lost confirmed submissions, fabricated execution results, and unusable creator controls block expansion regardless of engagement.

Telemetry events should include space created, material processing outcome, plan generated/activated/revised, invite accepted, task started, attempt submitted, execution finished, review ready/failed/flagged, hint used, solution revealed, task completed, and space archived. Store IDs and timings rather than raw private answers in event payloads.

## 15. End-to-end release acceptance

1. **Personal preparation:** A learner supplies mixed material, answers missing goal questions, edits a generated plan, and completes text, voice, and coding tasks with durable feedback.
2. **Shared preparation:** A creator invites two independent accounts. All see the same required weekly tasks; their drafts, attempts, completion, and feedback remain separate.
3. **Permission boundaries:** A member cannot edit the plan through UI or direct API. Creator cannot read private answers merely because they own the space. Removed members lose shared-material access.
4. **Roadmap quality:** Work fits the declared budget or identifies the mismatch. Added questions show provenance and relevance. Unsupported inputs are not represented as analysed.
5. **Coding correctness:** Passing, incorrect, crashing, nonterminating, and forbidden-access submissions produce appropriate executed outcomes. Preview failure does not break the main application.
6. **Feedback timing:** Practice review appears after submission; mock assessment feedback is unavailable until session end. Failed AI processing never deletes an answer.
7. **Plan evolution:** A creator can revise next week's work and edit a task while previous attempts retain their original prompt/rubric and historical counts remain understandable.
8. **Lifecycle and recovery:** Refresh, network retry, revoked invites, leave/removal, deletion, and job retries behave according to the defined rules without duplicate or resurrected private data.
9. **Usability:** Keyboard users can complete primary flows. Mobile users can read tasks, submit text/voice answers, and view progress.

The P0 milestone may be demonstrated before these complete-MVP checks pass, but must be described as the limited foundation rather than the full product.

## 16. Dependencies, risks, and mitigations

| Dependency or risk | Product impact | Required response |
| --- | --- | --- |
| Authentication across frontend and API | Cross-origin session behaviour could prevent friends signing in | Validate two-account sign-in, cookie/CORS configuration, and invitations against the Render backend |
| External AI/transcription provider | Feedback quality, latency, cost, and language support vary | Validate providers with representative examples; persist work before processing; expose failures |
| Isolated execution provider | Required for trustworthy coding assessment | Prove isolation, resource limits, tests, and result reporting early |
| Material extraction quality | A bad extraction can produce a bad plan | Show extraction evidence and allow correction/reference-only fallback |
| Weak or incomplete rubrics/tests | Correct work may be misjudged | Version rubrics/tests, support review flags, validate known answer examples |
| Excessive AI-generated workload | Plan becomes impractical | Enforce budgets and creator review of active-plan changes |
| Ambiguous progress semantics | Checkboxes may imply unsupported mastery | Separate participation, performance, assistance, and task-set versions |
| Small shared groups | Aggregate feedback can identify private weaknesses | Default creator summaries to activity and keep detailed personal evidence private |
| Scope growth | The first useful loop is delayed | Deliver P0 first while retaining all P1 requirements in the release checklist |

No paid provider, hosting deployment, public audience, or delivery date is authorised by this document alone. Provider setup and publication follow the actual implementation request and available credentials.

## 17. Open decisions and recommended defaults

| Decision | Recommended starting position | Needed by |
| --- | --- | --- |
| Product name | Keep Interview Trainer as an internal working name | Public-facing release |
| Live authentication configuration | Passport Google/GitHub, Vercel frontend, and Render backend are selected; register providers and verify the same-origin API proxy and cookies in production | Before public authentication release |
| AI model/provider and usage limits | Server-side provider adapter, validated output, bounded usage | Real-feedback acceptance |
| Execution provider | Isolated JS execution plus separate component preview; no application-process code execution | Coding feasibility check |
| Supported answer languages | English and Hindi/Hinglish pilot samples, then advertise only validated support | Voice/text language claims |
| Upload/recording limits | Set after format/provider checks and display before input | Rich-input release |
| Raw recording retention | Prefer short retention or user-controlled retention after transcription; define exact behaviour before collecting recordings | Voice pilot |
| Answer visibility | Private by default, including from creator; explicit revocable sharing | Shared submission implementation |
| Creator account/space deletion | Preserve permitted personal answer history without retaining inaccessible group material; define actual retention and cleanup | Real-user pilot |
| Verified recent interview sources | Use attributable sources with dates and distinguish reports from generated practice | Any latest-question claim |
| Reminders | In-app status and plan-change notices first; email/push later | Notification implementation |
| Co-creators and ownership transfer | One creator per space in MVP; archive rather than orphan ownership | Membership lifecycle |

These decisions do not require restarting discovery. Resolve each at the relevant implementation point, preserve the agreed core behaviour, and update this PRD when a proposed default becomes a firm product choice.

## 18. Definition of done

The complete first release is ready for the friend pilot when P0 and P1 behaviours work with real persistence, identities, AI reviews, and code execution; the end-to-end acceptance cases pass; unresolved retention/access decisions affecting real data are settled; and unsupported capabilities are clearly identified.

Design mockups, local-only fake accounts, static progress, canned AI output, or an editor without execution do not satisfy that definition. A smaller completed milestone is still useful when its scope is stated accurately.
