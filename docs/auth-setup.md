# Authentication setup

Implemented: Hono/Passport Google and GitHub sign-in, public signup, explicit provider linking, MongoDB sessions with a fixed three-day lifetime, first-login name onboarding, and logout. Preparation features are not implemented yet.

Live Google/GitHub consent and hosted Vercel-to-Render cookie behavior require real credentials and deployed URLs. Automated tests use a temporary MongoDB replica set and mocked provider responses; they do not prove the live provider configuration.

## Local development

Use Node.js 24 and run commands from the repository root.

```powershell
npm ci
Copy-Item backend/.env.example backend/.env
npm run dev
```

Edit `backend/.env` before starting the backend. Set `MONGODB_URI` to your Atlas connection string or a local MongoDB replica set. A standalone local MongoDB server is insufficient because account creation/linking uses transactions. Database credentials remain in this ignored file; never put them in frontend variables.

Visit `http://localhost:5173`. Use this hostname consistently instead of mixing `localhost` and `127.0.0.1`. The Vite server proxies `/api` to the backend at port 3000. OAuth callbacks also use port 5173, so the browser binding and session cookies stay on the frontend origin.

Both client ID and secret must be supplied for each enabled provider. During development, an unconfigured provider is disabled on the login screen. Production startup requires both providers. There is no fake authentication fallback.

## Google OAuth app

1. Create/select a project in Google Cloud and configure the Google Auth Platform branding and audience for an external application.
2. Create an OAuth client of type **Web application**.
3. Add this exact authorized redirect URI for local development: `http://localhost:5173/api/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `backend/.env`.
5. Use the provider's testing configuration for local development. Before public signup, finish its publishing requirements so users outside your test accounts can sign in.

Only profile/email access is requested. Provider access/refresh tokens are not persisted. Follow [Google's official web-server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) for the console setup and exact redirect URI requirements.

## GitHub OAuth app

1. Open GitHub Settings → Developer settings → OAuth Apps → New OAuth App.
2. Set the homepage URL to `http://localhost:5173`.
3. Set the authorization callback URL to `http://localhost:5173/api/auth/github/callback`.
4. Generate a client secret and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `backend/.env`.

Keep development and production credentials separate. The app requests `user:email` so private verified emails can be read; it does not request repository access. A user's stable provider ID is the login identity, even if an email is missing. See [GitHub's OAuth app setup](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).

## Vercel frontend and Render backend

The repository includes deployment configuration, but no cloud resources have been created or deployed.

1. Create the Render service using `render.yaml` (repository root). Set Atlas credentials and both production OAuth credential pairs through Render's environment settings.
2. Set `APP_ORIGIN` to the exact frontend production origin, for example `https://your-app.vercel.app`, without a trailing slash.
3. Replace `https://REPLACE-WITH-YOUR-BACKEND.onrender.com` in the root `vercel.json` with the real Render service origin. This explicit placeholder must be replaced before deploying.
4. Import the repository into Vercel with the **repository root** as Root Directory. The config builds shared contracts and the frontend and serves `frontend/dist`.
5. Register production callbacks using the frontend origin: `https://your-app.vercel.app/api/auth/google/callback` and `https://your-app.vercel.app/api/auth/github/callback`.
6. Confirm `/api/auth/providers`, both complete OAuth round trips, cookies, logout, and linking in a real browser on the deployed origin.

The browser calls same-origin `/api`; Vercel forwards it to Render using an [external rewrite](https://vercel.com/docs/rewrites). Cookies have no `Domain` attribute and use `HttpOnly`, `Secure`, `SameSite=Lax`, and the `__Host-` prefix in HTTPS deployments. This avoids relying on cross-site third-party cookies between `vercel.app` and `onrender.com`. Do not point the frontend directly at Render or change callbacks to the Render origin without redesigning cookie handling.

Use one stable frontend origin for OAuth. Preview deployments are not automatically authorized. Provider secrets exist only on Render; Vercel does not need them. No caching should be enabled on `/api/auth/*`.

Render sleep can still interrupt the user experience. The cheap `/health` endpoint does not access MongoDB, but keep-alive pings are not an uptime guarantee.

## Auth implementation map

| Location                             | Responsibility                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| `backend/src/app.ts`                 | App composition, global error/404 handling, request IDs, safe logging, body limit and CORS |
| `backend/src/integrations/passport/` | Provider strategies, bounded provider requests, callback-to-Promise bridge                 |
| `backend/src/modules/auth/`          | OAuth transactions, identity linking, sessions, onboarding, persistence                    |
| `backend/src/middleware/security.ts` | Same-origin and custom-header checks for state-changing requests                           |
| `frontend/src/features/auth/`        | Login, onboarding, connected accounts, logout and recoverable errors                       |
| `packages/contracts/src/index.ts`    | Public response schemas/types and request validation schemas                               |

Hono's awaited async handlers feed the global `app.onError` handler. There is no redundant Express-style async wrapper. Passport callback failures reject a Promise consumed by Hono; provider request and adapter timeouts are bounded. Unexpected errors expose a generic message and request ID, while logs record safe error classifications without raw exception text, secrets, query strings, or provider profiles.

## Session and linking rules

- Session tokens are random 256-bit values; only SHA-256 hashes are stored in MongoDB. Expiry is checked on every authenticated request, independently of TTL cleanup.
- Three days is an absolute lifetime after login, not a sliding window. Account linking does not extend it. Logout deletes the current session immediately.
- OAuth state is random, browser-bound, provider-bound, valid for ten minutes, and consumed atomically once. Each transaction has its own HttpOnly binding cookie to support multiple tabs.
- Linking requires the same active session that started it, including a second check after provider authentication. Each user can link one Google account and one GitHub account.
- Matching email addresses do not merge accounts. If someone already registered separately with each provider, linking is rejected; account merging and unlinking are not implemented.
- Users/identities are created atomically using MongoDB transactions and unique indexes. Public responses do not expose database documents or provider tokens.
- OAuth starts have a database-backed global limit of 120/minute and an authenticated-user limit of 10/minute. The global limit is a starter abuse control, not per-client isolation or DDoS protection. Add trusted-ingress rate limiting before a broader public rollout; do not trust arbitrary forwarded IP headers.
- Shared-space membership authorization is a later feature; logging in alone does not implement those permissions.

## Verification

```powershell
npm run check
npm run test:e2e
npm run format:check
```

Backend tests use `mongodb-memory-server` with MongoDB 8.2.6 as a temporary replica set. Its binary downloads on the first test run and requires network access; production startup never creates this test database. Tests use a dedicated temporary database, not the URI in `backend/.env`.

Browser tests use installed Microsoft Edge on Windows and Playwright Chromium elsewhere (`npx playwright install chromium` if needed). Desktop and mobile layouts run against explicit API fixtures. They verify UI behavior, not live OAuth credentials. Login screenshots and failure traces are written under ignored `test-results/`.

Before public release, complete live provider/cookie verification, ingress rate controls, and the account deletion/recovery policy. Current scope is the authentication milestone, not a complete preparation platform.

## Roles and administrator access

Authentication now follows the five-layer architecture. See [Admin and route access](admin-access.md) for public/private/admin guards, first-admin setup, account management, and audit semantics. Existing users default to the user role without a destructive migration.
