# Code execution design and flow audit

## Existing flow

OAuth/session guards, creator-owned versioned tasks, conflict-checked drafts and immutable submissions already exist. Coding tasks currently reuse that flow and receive static AI review. Run must remain independent of Save draft and Submit answer; neither successful sample execution nor an AI review proves interview readiness. Old task versions and results must not be silently relabelled as current.

## Architecture

Use a separate executions module: routes → controller → service → repository → model. Shared Zod schemas define requests and public results. The API writes an immutable source/task/sample snapshot to MongoDB and returns 202. A worker claims one queued job, calls a configured HTTPS Judge0-compatible isolated runner, polls bounded results and stores the outcome. Frontend polls its latest run without invalidating unrelated workspace queries or remounting the editor.

Enforce active session, space access, non-archived task/space and current task version at enqueue. Results are private to their author, with audited administrator inspection. Recheck access before dispatch; retain history but deny access after membership removal. Idempotency keys prevent duplicate enqueue; one outstanding run per user and daily user/global quotas limit costs. Transactions serialize enqueue with existing space mutations. A two-minute lease fences late worker writes; interrupted runs fail rather than automatically submitting code again and potentially charging twice.

Request at most five samples, 8,000 source characters, 2s CPU/5s wall time per sample, no network, 128MB memory and 64KB files/output at the runner. Application responses and displayed output are bounded too. Runner host and language ID are server configuration, never client input. Never run eval, node child processes, or a VM in the API. Configure a patched, isolated runner whose supported runtime and limits have been verified by the operator.

## UI contract

Run samples sends code and public sample inputs to the configured runner; disclose this beside the button. No automatic run while typing. Show queued/running/failed or per-sample passed/wrong-output/runtime-error/timeout. Preserve editor on any failure. Display which code and task version was run; mark stale output after edits. Samples only, no hidden-test or readiness score. Run does not save a draft or submit an attempt. Existing AI review remains static and cannot claim it executed code.

## Configuration and verification boundary

Disabled by default. Set CODE_RUNNER=judge0, JUDGE0_URL, JUDGE0_JAVASCRIPT_ID and optionally JUDGE0_AUTH_TOKEN (X-Auth-Token) or JUDGE0_RAPIDAPI_KEY. Use the runner's /languages endpoint to choose its Node.js JavaScript ID. There is no assumed public free endpoint or deployment-capacity promise. Restart backend after changes. Verify live runtime limits, network isolation and billing before enabling publicly. Automated tests use mocked remote responses and a temporary MongoDB; they do not prove a deployed sandbox is secure.

Reference: https://ce.judge0.com/docs — asynchronous submission creation and token polling.
