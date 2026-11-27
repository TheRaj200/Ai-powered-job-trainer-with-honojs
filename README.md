# Interview Trainer

A preparation platform that turns a learner's materials and goals into weekly milestones, daily practice, actionable feedback, and individual progress. A creator can invite friends to follow the same plan.

Current stage: the authentication milestone is implemented locally. Google/GitHub sign-in, explicit account linking, three-day sessions, onboarding, and logout are implemented; live provider credentials and hosted verification are still required. Preparation spaces, text practice, AI review adapters and the first material-to-roadmap flow are implemented. Cloud deployment and live-provider validation remain pending.

- [Complete PRD](docs/PRD.md): canonical product requirements, permissions, detailed flows, priorities, acceptance criteria, metrics, and open decisions.
- [Current architecture](docs/architecture.md): Node.js + Hono on Render, MongoDB Atlas, and the planned Cloudinary upload flow.
- [Implementation plan](docs/implementation-plan.md): architecture proposal, first milestone, data model, delivery order, and verification.
- [Authentication setup](docs/auth-setup.md): local startup, provider registration, deployment settings, session rules, and verification limits.
- [Admin and route access](docs/admin-access.md): five-layer boundaries, public/private routes, administrator setup, actions, and audit rules.

## Getting started

Use Node.js 24. From the repository root, run `npm ci`, copy `backend/.env.example` to `backend/.env`, and configure your MongoDB connection. Add Google/GitHub credentials using the [setup guide](docs/auth-setup.md), then run `npm run dev` and open `http://localhost:5173`.

- `npm run check`: TypeScript checks, backend tests, and production builds.
- `npm run test:e2e`: desktop/mobile UI checks with test fixtures.
- `npm run format:check`: formatting checks.

Production signup is open to everyone with the `user` role. Each account can explicitly link Google and GitHub; matching emails are never merged automatically. Platform administrators use `/admin`; the first admin is assigned through the controlled setup command in the [admin guide](docs/admin-access.md).

## Folder structure

```text
interview-trainer/
  frontend/                   React + Vite application
    src/
      app/                    Routing, providers, global styles
      components/             UI components reused across features
      features/               Screens, hooks, and UI grouped by product feature
      lib/                    API client and browser utilities
  backend/                    Node.js + Hono application on Render
    src/
      config/                 Validated server environment and settings
      db/                     MongoDB connection, indexes, versioned data changes
      middleware/             Authentication, request IDs, request/error handling
      modules/                Business features and their persistence queries
      integrations/           Cloudinary, AI, identity, and runner adapters
      jobs/                   Durable job dispatch, retries, recovery
      lib/                    Shared server errors, logging, small utilities
    tests/
      integration/            API and database integration checks
  packages/
    contracts/
      src/                    Shared API validation schemas and public types
  docs/
    PRD.md                    Product requirements
    architecture.md           Technology and system decisions
    implementation-plan.md    Milestones and acceptance checks
    auth-setup.md             Provider setup and deployment instructions
  tests/
    e2e/                      Browser tests across frontend and backend
  .editorconfig
  .gitignore
  README.md
```

The three npm workspaces share one root lockfile. Auth code is implemented; folders reserved for later work retain `.gitkeep` placeholders. Root `vercel.json` and `render.yaml` provide deployment configuration; the Render URL placeholder must be replaced before deployment.

## Code organization

- Keep each feature together. Backend modules will contain their own routes, validation, services, and database queries as needed. Frontend features will contain their own screens, hooks, and feature-specific components. See [module boundaries](docs/architecture.md#module-boundaries) for the implementation conventions.
- Shared contracts contain only browser-safe request/response schemas and types. Database models, provider clients, and server secrets stay in the API.
- Put unit and component tests beside the code they verify. Backend integration checks belong in `backend/tests/integration`; full browser flows belong in `tests/e2e`.
- Add feature folders when implementing a feature; avoid empty folders for every future PRD item.
- Keep credentials in ignored environment files or hosting settings. Add environment examples with names and safe placeholders during setup.
- Upload user files to Cloudinary and store their metadata in MongoDB; do not keep permanent uploads in this repository.

## First milestone

First working milestone: a creator adds a text question, a friend joins, both submit independent answers, each receives real AI feedback, and their individual progress persists.

The first milestone is a foundation, not the complete MVP. Material-based AI roadmaps, coding execution, React previews, voice answers, and weekly review remain in the MVP plan.

## Preparation spaces

After signing in, open `/dashboard` and create a personal or shared space. Add a weekly milestone, then a text task. Open the task to save a draft or submit an answer. Shared-space creators can generate a seven-day join link; members follow the same plan with individual progress. `/history` retains your submissions after leaving a group. Platform admins can select **Show all users' spaces** and inspect answers through audited APIs.

Draft saving is explicit. Task edits create a new question version, and submissions preserve the original question and rubric. Activity counts are not readiness scores. AI review configuration is described below. Voice/code tasks and uploaded-file extraction remain pending; bounded pasted-material roadmap generation is described below.

No additional environment variables are needed for this phase. Restart the backend if it was not running in watch mode so the preparation collections/indexes initialize. See [implementation status](docs/implementation-plan.md#implemented-preparation-slice--27-november-2026) for limits and pending work.

## AI providers and retrieval

AI feedback is integrated with three server-only REST adapters:

| `AI_PROVIDER` | Model variable    | Default                 | Transport                                                  |
| ------------- | ----------------- | ----------------------- | ---------------------------------------------------------- |
| `inception`   | `INCEPTION_MODEL` | `mercury-3`             | Inception Chat Completions with JSON Schema                |
| `gemini`      | `GEMINI_MODEL`    | `gemini-3.5-flash-lite` | Gemini `generateContent` with JSON Schema                  |
| `openai`      | `OPENAI_MODEL`    | `gpt-5-mini`            | OpenAI Responses with structured output and `store: false` |
| `disabled`    | —                 | —                       | No external AI requests                                    |

Add this to **backend/.env**, replacing the placeholder locally:

```dotenv
AI_PROVIDER=inception
INCEPTION_MODEL=mercury-3
INCEPTION_API_KEY=your_key_here
```

To switch, set `AI_PROVIDER=gemini` and `GEMINI_API_KEY`, or `AI_PROVIDER=openai` and `OPENAI_API_KEY`. Each model can be overridden independently. Unused keys should be omitted or commented out, not set to empty strings. Restart the backend after changing environment values; the config is intentionally read once at startup. Never put these keys in frontend/Vite variables. The selected provider must have a key; startup fails clearly if it does not. No silent fallback sends your data to another vendor. The shipped default remains `disabled` until a provider is configured. Your existing `.env` was not overwritten.

New submissions queue automatically when enabled. Earlier unavailable/failed submissions can use **Request AI review** in submission history. Completed feedback preserves its original provider/model and source snapshots across provider switches.

Use **Reference notes for AI reviews** inside a space to paste trusted text. Creator/admin can add or remove references; members can read them. Retrieval uses BM25 text ranking over at most 50 reference notes (12,000 characters each) and the learner's 30 most recent earlier attempts in that same space. Up to six relevant excerpts and 9,000 source characters reach the model. Previous feedback is learning history, not authoritative evidence. This is bounded lexical RAG, not vector/semantic search, external web search, or a guarantee of factual correctness. Roadmap-library pasted text is additionally included (up to 20 sources / 24,000 characters). PDFs, images, videos and audio are not ingested yet. A removed note is excluded from future retrieval; existing reviews retain the context used at generation.

The Mongo-backed worker processes one job at a time per server instance. Jobs survive restarts and Render sleep; processing resumes after the server wakes. Leases and fencing prevent stale workers from overwriting a newer result. Transient failures have exponential backoff, up to three automatic attempts; explicit retries allow at most six processing claims per submission. Provider requests themselves may be repeated after a process crash, so external billing is **not** exactly-once. Output/HTTP failures cannot delete the saved answer.

Defaults: 60-second provider timeout, 6,000 output tokens, 30 processing claims/user/UTC day and 300 globally/UTC day. Claims include retries and can include rejected/crashed work; these are conservative request limits, not currency budgets. Change `AI_TIMEOUT_MS`, `AI_MAX_OUTPUT_TOKENS`, `AI_DAILY_REVIEWS_PER_USER`, and `AI_DAILY_REVIEWS_GLOBAL` deliberately. Provider billing/account limits still apply. See `backend/.env.example`.

Validation rejects malformed/refused/incomplete output, quotations absent from the current answer, and citations to sources outside the retrieved context. It does not prove each feedback claim is correct. User-supplied content is treated as untrusted data, and no tools or arbitrary URL fetches are exposed to the reviewer. Read/retry endpoints require the author or a platform admin; admin accesses are audited. A creator does not gain access to a member's private feedback. Before processing, the worker checks current account/membership access. Own historical feedback remains readable after leaving a space.

Official references checked during implementation: [Inception quick start](https://docs.inceptionlabs.ai/get-started), [Inception structured output](https://docs.inceptionlabs.ai/capabilities/structured-outputs), [Gemini generateContent](https://aistudio.google.com/api-reference/generate-content), [Gemini model](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [OpenAI structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [OpenAI model](https://developers.openai.com/api/docs/models/gpt-5-mini). Inception's current quick-start documentation says the Mercury API remains available through **28 December 2026**, then winds down. Keep an alternate provider configured and recheck the notice before deployment.

Verification uses mocked provider HTTP responses and a temporary MongoDB replica set. Live credentials, provider model access, billing, latency and review quality still require a real-account smoke test after adding keys.

## Materials and AI roadmap

Open a preparation space → **Materials & AI roadmap**. Add pasted questions/topics/notes or reference links, save **Goal & time**, then choose **Generate roadmap**. Review/edit the draft, save changes and **Activate plan** to populate the weekly task list. Generation uses the same backend `AI_PROVIDER` configuration as reviews; keys remain server-only. Inputs survive generation failures and page reloads. A disabled provider shows an explicit unavailable state.

The current slice supports up to four weeks, 20 text tasks, 20 materials and 24,000 source-text characters. Reference links are not downloaded; paste their contents to use them as evidence. Members can read shared sources; only creators/admins can change them or activate plans. Plan regeneration never replaces active work until activation, and old attempts remain available. Roadmap generation has separate five/user and 50/global daily request limits. These are request budgets, not billing guarantees. Live-provider quality and hosting capacity remain unverified.

Project decisions are consolidated in [AGENTS.md](AGENTS.md). API JSON responses use negotiated compression above 1 KiB, with auth/token responses excluded. Pino handles server and CLI logs with secret redaction; no production console logging is used.

PDF text import is available under **Materials & AI roadmap → Materials → Choose PDF**. Review the extracted text, then **Save PDF material**. Text-based PDFs up to 5 MB / 50 pages are supported; extraction is limited to 12,000 characters and reports truncation or pages with no text. Parsing runs in a lazy-loaded browser worker. Only reviewed text, filename and page count are saved; original-PDF cloud storage and OCR remain pending.

## JavaScript practice and isolated sample execution

Creators can choose **JavaScript coding** when creating or editing a task, provide starter code, and add one to five input/output samples. The task workspace loads CodeMirror only for coding tasks. Learners can insert starter code explicitly, save drafts, and submit source code through the existing versioned answer/AI review flow. Editing a task preserves the coding specification in previous attempt snapshots. Existing text tasks continue unchanged.

**Run samples** is available when an external Judge0-compatible runner is configured. It queues an immutable code/sample snapshot in MongoDB, then polls the isolated service and displays sample output/verdicts without changing drafts or submissions. Code runs never execute in the API process. AI review remains static and cannot claim to have executed code. There are no hidden tests or interview-readiness scores.

Backend configuration: `CODE_RUNNER=judge0`, `JUDGE0_URL=https://your-runner.example`, and `JUDGE0_JAVASCRIPT_ID` from that host's `/languages` response. Optional authentication: `JUDGE0_AUTH_TOKEN` for X-Auth-Token or `JUDGE0_RAPIDAPI_KEY` for a RapidAPI host. Restart backend after changes. Defaults are disabled, 20 runs/user and 200 globally per UTC day; one pending run/user. Each run can execute up to five samples, so provider submission usage can be up to five times the run count. No live provider or billing verification has been performed.

Solutions are complete Node.js programs reading stdin and writing stdout. Output comparison normalizes CRLF and one final newline; other whitespace matters. Runtime limits requested from the runner: 2s CPU/5s wall time per sample, 128MB memory, no network and 64KB file size. API output is bounded separately; queue wait expires after five minutes. Results remain private to their author with audited admin access and expire after seven days. Edited code/task versions show a stale-result notice. See [execution architecture](docs/code-execution.md) for worker recovery and verification boundaries.

Limits: 8,000 characters per solution/starter; 1–5 samples, 2,000 characters per sample input/output. Samples are creator-provided examples and are not proof of correctness. AI roadmap generation still creates text tasks; creators can change a task to coding after activation.
