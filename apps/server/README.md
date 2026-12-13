# Mai server

The owner's data on Cloudflare: one Worker in front of one SQLite Durable Object, written with Effect and declared with Alchemy in [`alchemy.run.ts`](./alchemy.run.ts). The phone app, AI agents and scheduled reminders share the data through it.

## Layout

| Path                     | What it does                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/worker.ts`          | The Worker: `GET /health`, body size limits, the `/auth/*` rate limit, then forwards to the Durable Object named `owner`.      |
| `src/data-object.ts`     | `MaiData`, the Durable Object. It serves one Effect `HttpRouter` built from `src/app.ts`, and owns the hibernating WebSockets. |
| `src/app.ts`             | Every layer: DO SQLite, the domain stores and migrations from `@mai/sqlite`, the domain services, auth, sync.                  |
| `src/rpc.ts`             | `POST /rpc`: the `MaiRpcs` groups from `@mai/api`, with the authentication and write-seam middleware.                          |
| `src/http.ts`            | The `MaiHttpApi` handlers: auth, owner settings, tokens, sync.                                                                 |
| `src/services/writes.ts` | The write seam and its hooks.                                                                                                  |
| `src/migrations.ts`      | Server-only tables (`mai_server_*`).                                                                                           |
| `test/`                  | Tests that run the bundled Worker in workerd through Miniflare.                                                                |

## Endpoints

All of them except `/health` and `/auth/*` need `Authorization: Bearer <token>`.

| Endpoint                                                | Scope         |                                                                                                                                   |
| ------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `POST /rpc`                                             | per operation | Every domain service operation (`Foods.create`, `MealEntries.listForDay`, ...). Effect RPC over HTTP, JSON.                       |
| `GET /auth/github/start`                                | none          | Starts the GitHub sign-in. Query: `code_challenge`, `code_challenge_method=S256`, `redirect_uri` (must equal `APP_REDIRECT_URI`). |
| `GET /auth/github/callback`                             | none          | GitHub returns here. Redirects to `mai://auth?code=...`, or `?error=access_denied` for any other GitHub account.                  |
| `POST /auth/token`                                      | none          | `{ code, codeVerifier, deviceName }`. Exchanges the one-time code (two minutes, single use) for a session token.                  |
| `POST /auth/dev-login`                                  | none          | `{ deviceName }`. Local development only, see below.                                                                              |
| `POST /auth/logout`                                     | session       | Revokes the calling session.                                                                                                      |
| `GET /owner/me`                                         | read          | The caller and the stored time zone.                                                                                              |
| `PUT /owner/time-zone`                                  | log           | `{ timeZone }`, an IANA zone such as `Pacific/Auckland`.                                                                          |
| `GET`, `POST /owner/tokens`, `DELETE /owner/tokens/:id` | session       | List, create (`{ name, scope }`) and revoke credentials.                                                                          |
| `GET /sync/revision`                                    | read          | `{ revision }`.                                                                                                                   |
| `GET /sync/snapshot`                                    | read          | The full data in the backup format, gzip, with the revision in the `mai-revision` header.                                         |
| `POST /sync/import`                                     | admin         | Replaces all data with a backup file (plain or gzip).                                                                             |
| `GET /sync/socket`                                      | read          | A WebSocket. Sends `{"_tag":"Revision","revision":n}` on connect and after every write.                                           |

## Decisions

- **One Durable Object for everything.** One owner, one SQLite database, one writer at a time: the Durable Object serializes writes, so transactions and the revision need no locks. The Worker stays thin so it can later route `/mcp` or an OAuth authorization server.
- **The phone's stores and migrations, unchanged.** `@mai/sqlite` runs on `@effect/sql-sqlite-do`. All migrations pass in workerd, and `test/storage.test.ts` checks that the server schema equals the fully migrated phone schema. Only `PRAGMA integrity_check` and `PRAGMA journal_mode` are refused by DO SQLite; the phone's analysis export uses them, and the server does not.
- **The contract is `@mai/api`.** RPC groups mirror the domain services with the same inputs, outputs and typed errors. Its client layers implement the same service tags (`Foods`, `MealEntries`, ...) over any RPC protocol, so the app can switch a layer, not its screens. Transport, authentication and authorization failures reach a client as the service's store error, with the original as `cause`.
- **Scopes.** `read` < `log` < `admin`. Each RPC is annotated with the scope it needs; an operation without one needs `admin`.
- **One write seam.** `Writes.run` wraps every write in one transaction, compares `total_changes()` before and after, and when rows changed bumps the revision in that transaction and runs the `WriteHooks`: `inTransaction` (later: activity log, undo) and `afterCommit` (now: notify sockets; later: push). The RPC middleware `RpcWriteSeam` sends every non-read operation through it, and so does the import.
- **Credentials.** Tokens are `mai_<id>_<secret>`. The server keeps the SHA-256 of the secret, compares it in constant time, and never logs it. Sessions last 180 days; API tokens last until revoked. Revoking a credential closes its sockets.
- **GitHub sign-in for a native app.** The app opens the system browser with a PKCE S256 challenge. GitHub's code is exchanged on the server, the account id is checked against `OWNER_GITHUB_ACCOUNT_ID`, and the app receives a one-time code on `mai://auth`, which only the matching verifier turns into a session.
- **No CORS.** The app and agents are not browsers, so the server sends no CORS headers.
- **Time zone.** The app reports its IANA zone (`PUT /owner/time-zone`); `EventTrackingTimeZone` reads it, so "today" follows the owner between Italy, Japan and New Zealand. Until one is reported, the server uses UTC.

## Local development

Local development needs no Cloudflare account and no secrets.

```sh
cp apps/server/.env.example apps/server/.env   # set OWNER_GITHUB_ACCOUNT_ID
pnpm --filter @mai/server dev:local             # http://localhost:8787
```

`dev:local` runs `alchemy dev`: the Worker and the Durable Object run in workerd on this machine, and Alchemy keeps its state in `apps/server/.alchemy` (git-ignored). In dev mode `DEV_LOGIN` is on, so:

```sh
curl -X POST localhost:8787/auth/dev-login \
  -H 'content-type: application/json' -d '{"deviceName":"Laptop"}'
```

returns a session token. The development login is refused whenever `MAI_STAGE` is `prod`, even if `DEV_LOGIN` is set, and the stack never sets `DEV_LOGIN` outside `alchemy dev`.

To load sample data, generate a backup and import it:

```sh
pnpm seed:nutrition -- --output /tmp/seed.json
curl -X POST localhost:8787/sync/import -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/octet-stream' --data-binary @/tmp/seed.json
```

Tests run the same Worker in workerd through Miniflare, with GitHub replaced by a stub:

```sh
pnpm --filter @mai/server test
```

## Configuration and secrets

Set them in `apps/server/.env` (see [`.env.example`](./.env.example)) or in the environment of the deploy.

| Name                      | Where            | Required | Meaning                                                                                 |
| ------------------------- | ---------------- | -------- | --------------------------------------------------------------------------------------- |
| `OWNER_GITHUB_ACCOUNT_ID` | binding          | always   | Numeric id of the only GitHub account that may sign in.                                 |
| `GITHUB_CLIENT_ID`        | binding          | deploy   | The GitHub OAuth app. Its callback URL is `https://<worker host>/auth/github/callback`. |
| `GITHUB_CLIENT_SECRET`    | secret           | deploy   | The OAuth app's secret, stored as a Worker secret.                                      |
| `APP_REDIRECT_URI`        | binding          | no       | Where sign-in returns in the app. Default `mai://auth`.                                 |
| `MAI_STAGE`               | set by the stack |          | `prod`, `preview`, or `dev` under `alchemy dev`.                                        |
| `DEV_LOGIN`               | set by the stack |          | `true` only under `alchemy dev`.                                                        |
| `DATA`                    | set by the stack |          | The `MaiData` Durable Object namespace (SQLite).                                        |
| `AUTH_THROTTLE`           | set by the stack |          | Rate limit for `/auth/*`: 20 requests a minute per IP address.                          |

Request bodies are limited to 1 MiB, and 32 MiB for `/sync/import`.

## Deploying

Nothing has been deployed yet. The stack follows the other Typeonce stacks: Alchemy v2, `Cloudflare.providers()`, the `admin` profile, and deploy state in the Cloudflare account (`Cloudflare.state()`).

```sh
pnpm --filter @mai/server plan            # what would change in prod
pnpm --filter @mai/server deploy:preview  # a workers.dev preview
pnpm --filter @mai/server deploy          # prod
```

Only the `prod` and `preview` stages deploy; any other stage fails before touching the account. The first deploy creates the Worker, the `MaiData` SQLite class and the rate limit. Then sign in once from the app (or create an API token from a session) and import a backup from the phone.
