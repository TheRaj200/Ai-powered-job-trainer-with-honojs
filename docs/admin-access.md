# Five-layer architecture and admin access

Implemented on 27 November 2026. Existing OAuth, linking, three-day session expiry, onboarding, and logout URLs are preserved.

## Module boundaries

Each backend feature follows five layers:

1. **Routes** register endpoints and authentication/role middleware.
2. **Controllers** validate HTTP input, call services, and map results to JSON/cookies/redirects.
3. **Services** own use cases and permissions, independent of Hono request/response objects.
4. **Repositories** own MongoDB operations and atomic persistence invariants.
5. **Models** define persisted documents; they are not a fifth runtime hop.

Auth and admin both have `*.routes.ts`, `*.controller.ts`, `*.service.ts`, `*.repository.ts`, and `*.model.ts`. Controllers never call MongoDB or reach through a service to its repository. Global errors live in `backend/src/middleware/error-handler.ts`; Hono handles awaited async failures and the Passport bridge rejects callbacks into that same handler.

Repositories enforce transaction-sensitive checks (account linking uniqueness, active session checks, last-admin preservation) inside the transaction to avoid time-of-check/time-of-use gaps. Services perform the domain authorization decision before invoking these operations.

## Route access

| Route                                                              | Access                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `/`, `/login`, `/privacy`                                          | Public; authenticated login visitors normally return to their destination                  |
| `/dashboard`, `/account`, `/onboarding`, `/join`                   | Authenticated frontend; loading/error states never reveal protected content                |
| `/admin`                                                           | Active platform admin only; ordinary users see access denied                               |
| `/health`, `/api/auth/providers`                                   | Public                                                                                     |
| `POST /api/auth/google/start`, `POST /api/auth/github/start`       | Public, with same-origin write validation and rate limiting                                |
| `/api/auth/google/callback`, `/api/auth/github/callback`           | Public endpoint with provider-bound, browser-bound, one-use OAuth state                    |
| `/api/auth/me`, `/api/auth/onboarding`, `/api/auth/:provider/link` | Active session required                                                                    |
| `POST /api/auth/logout`                                            | Idempotent, including an already expired session; same-origin write validation required    |
| `/api/admin/*`                                                     | Active session and current database `admin` role; service/repository recheck authorization |

Missing/expired sessions return 401; insufficient permissions return 403; missing routes/resources return 404. Unknown frontend paths render a not-found page; unknown API paths return JSON, including behind Vite/Vercel. Unsupported provider names do not accidentally match auth routes. Restricted admin paths may return 401/403 before disclosing whether a resource exists.

Frontend auth state refreshes on focus/visibility return and expires at the server's session deadline. An API 401 clears it. The backend remains authoritative even if a browser has stale UI state.

## Initial administrator

No existing account is automatically promoted. Existing user records without a `role` field are treated as `user`, so old sessions still work. New signups explicitly receive `user`; submitted role fields are rejected by public request schemas.

1. Sign in normally and open `/account` to copy your **User ID**.
2. From the repository root, run:

```powershell
npm run admin:bootstrap -w backend -- "PASTE_EXISTING_USER_ID"
```

3. Sign in again, then open `/admin` or use the account page's admin link.

The command reads the ignored `backend/.env`, assigns an existing active user as the initial admin, revokes that user's old sessions, and records an audit event. It refuses to run if an active admin already exists. It has no public HTTP equivalent. Concurrent invocations are serialized; only one initial admin is created. Database credentials remain under the deployment operator's control.

## Admin capabilities currently implemented

- Paginated user list with current status, role, and recorded last login.
- User details with linked-provider emails/verification and active-session count. Provider tokens, session hashes, and OAuth transactions are never returned.
- Edit display name, promote/demote admins, disable/enable accounts.
- Revoke all sessions. Disabling or changing a role also revokes sessions and pending linking transactions.
- Delete accounts through a confirmation dialog. This is **soft deletion**, not a full data purge: sign-in is blocked, public profile/email details are removed, and provider-ID tombstones plus audit history remain to prevent accidental recreation. The UI states this explicitly; deleted accounts cannot be restored through the update endpoint.
- Read the audit log, including actor, target, time, request ID, reason, and before/after changes.

Mutating admin actions require a reason and UI confirmation. Backend authorization is independent of this confirmation. At least one active admin must remain; all admin role/status changes share a transaction lock so two concurrent demotions cannot remove both admins.

Administrative reads and mutations are audited. Mutations and audit insertion commit together. If auditing fails, the mutation rolls back and private data reads fail closed. There is no application endpoint to edit/delete audit records. This is not a tamper-proof archive against someone with direct database access.

## Private content policy and remaining scope

Platform admins are authorized to view/manage all preparation content. Ordinary creators/members retain the PRD's narrower per-space permissions. `/privacy` and the auth screen disclose platform-admin access.

Spaces, tasks, answers, recordings, AI feedback, and progress modules are not implemented yet. Their admin views, resource checks, revisions, and access-audit hooks must be added alongside each module. No generic unrestricted database/file browser or fake content dashboard has been added.

Full data-erasure workflows, audit retention/export, and additional production abuse controls remain separate work. None of these changes deploy the application or promote a real account automatically.
