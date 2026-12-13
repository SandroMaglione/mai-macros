# Mai server

The owner's data on Cloudflare: one Worker in front of one SQLite Durable Object, written with Effect and declared with Alchemy in [`alchemy.run.ts`](./alchemy.run.ts). The phone app, AI agents and scheduled reminders share the data through it.

## Layout

| Path                     | What it does                                                                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker.ts`          | The Worker: `GET /health`, body size limits, token format check, the per-address limit on unauthenticated requests, then forwards to the Durable Object named `owner`. |
| `src/data-object.ts`     | `MaiData`, the Durable Object. It serves one Effect `HttpRouter` built from `src/app.ts`, and owns the hibernating WebSockets.                                         |
| `src/admission.ts`       | What the Durable Object checks before routing: the failed-authentication block and the real body byte cap.                                                             |
| `src/limits.ts`          | Body limits, the router configuration and the bounded stream reader shared by the Worker, the Durable Object and the import.                                           |
| `src/app.ts`             | Every layer: DO SQLite, the domain stores and migrations from `@mai/sqlite`, the domain services, auth, sync.                                                          |
| `src/rpc.ts`             | `POST /rpc`: the `MaiRpcs` groups from `@mai/api`, with the authentication and write-seam middleware.                                                                  |
| `src/http.ts`            | The `MaiHttpApi` handlers: auth, owner settings, tokens, sync.                                                                                                         |
| `src/services/writes.ts` | The write seam and its hooks.                                                                                                                                          |
| `src/migrations.ts`      | Server-only tables (`mai_server_*`).                                                                                                                                   |
| `test/`                  | Tests that run the bundled Worker in workerd through Miniflare.                                                                                                        |

## Endpoints

All of them except `/health` and `/auth/*` need `Authorization: Bearer <token>`.

| Endpoint                                                | Scope         |                                                                                                                      |
| ------------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `POST /rpc`                                             | per operation | Every domain service operation (`Foods.create`, `MealEntries.listForDay`, ...). Effect RPC over HTTP, JSON.          |
| `GET /auth/github/start`                                | none          | Starts the GitHub sign-in in the system browser. See [GitHub sign-in](#github-sign-in).                              |
| `GET /auth/github/callback`                             | none          | GitHub returns here. Needs the cookie set by `start`. Redirects to `mai://auth?code=...`, or `?error=access_denied`. |
| `POST /auth/token`                                      | none          | `{ code, codeVerifier, deviceName }`. Exchanges the one-time code (two minutes, single use) for a session token.     |
| `POST /auth/dev-login`                                  | none          | `{ deviceName }`. Local development only, see below.                                                                 |
| `POST /auth/logout`                                     | session       | Revokes the calling session.                                                                                         |
| `GET /owner/me`                                         | read          | The caller and the stored time zone.                                                                                 |
| `PUT /owner/time-zone`                                  | log           | `{ timeZone }`, an IANA zone such as `Pacific/Auckland`.                                                             |
| `GET`, `POST /owner/tokens`, `DELETE /owner/tokens/:id` | session       | List, create (`{ name, scope }`) and revoke credentials.                                                             |
| `GET /sync/revision`                                    | read          | `{ revision }`.                                                                                                      |
| `GET /sync/snapshot`                                    | read          | The full data in the backup format, gzip, with the revision in the `mai-revision` header.                            |
| `POST /sync/import`                                     | admin         | Replaces all data with a backup file (plain or gzip).                                                                |
| `GET /sync/socket`                                      | read          | A WebSocket. Sends `{"_tag":"Revision","revision":n}` on connect and after every write.                              |

## Decisions

- **One Durable Object for everything.** One owner, one SQLite database, one writer at a time: the Durable Object serializes writes, so transactions and the revision need no locks. The Worker stays thin so it can later route `/mcp` or an OAuth authorization server.
- **The phone's stores and migrations, unchanged.** `@mai/sqlite` runs on `@effect/sql-sqlite-do`. All migrations pass in workerd, and `test/storage.test.ts` checks that the server schema equals the fully migrated phone schema. Only `PRAGMA integrity_check` and `PRAGMA journal_mode` are refused by DO SQLite; the phone's analysis export uses them, and the server does not.
- **The contract is `@mai/api`.** RPC groups mirror the domain services with the same inputs, outputs and typed errors. Its client layers implement the same service tags (`Foods`, `MealEntries`, ...) over any RPC protocol, so the app can switch a layer, not its screens. Transport, authentication and authorization failures reach a client as the service's store error, with the original as `cause`.
- **Scopes.** `read` < `log` < `admin`. Each RPC is annotated with the scope it needs; an operation without one needs `admin`.
- **One write seam.** `Writes.run` wraps every write in one transaction, compares `total_changes()` before and after, and when rows changed bumps the revision in that transaction and runs the `WriteHooks`: `inTransaction` (later: activity log, undo) and `afterCommit` (now: notify sockets; later: push). The RPC middleware `RpcWriteSeam` sends every non-read operation through it, and so does the import.
- **Credentials.** Tokens are `mai_<id>_<secret>`. The server keeps the SHA-256 of the secret, compares it in constant time, and never logs it. Sessions last 180 days; API tokens last until revoked. Revoking a credential closes its sockets.
- **GitHub sign-in for a native app.** The app opens the system browser with a PKCE S256 challenge. GitHub's code is exchanged on the server, the account id is checked against `OWNER_GITHUB_ACCOUNT_ID`, and the app receives a one-time code on `mai://auth`, which only the matching verifier turns into a session. The sign-in is bound to the browser that started it with a `__Host-` cookie, so a sign-in link started by someone else cannot finish in the owner's browser.
- **Exact paths.** The Durable Object's router matches paths exactly: case-sensitive, no merging of duplicate slashes, no decoding of percent-escapes (only one trailing slash is ignored, as the RPC client posts to `/rpc/`). The Worker compares the same exact path, so `/Auth/token`, `//auth/token` and `/%61uth/token` are not the sign-in routes; they are 404s.
- **No CORS.** The app and agents are not browsers, so the server sends no CORS headers.
- **Time zone.** The app reports its IANA zone (`PUT /owner/time-zone`); `EventTrackingTimeZone` reads it, so "today" follows the owner between Italy, Japan and New Zealand. Until one is reported, the server uses UTC.

## GitHub sign-in

The app owns the PKCE pair and talks to the server only through the system browser and one JSON request.

1. The app generates a PKCE `code_verifier` (43 to 128 characters of `[A-Za-z0-9-._~]`) and its `code_challenge` = base64url(SHA-256(verifier)), without padding.
2. The app opens, in an in-app system browser session (`ASWebAuthenticationSession` on iOS, Custom Tabs on Android, `expo-web-browser`'s `openAuthSessionAsync` in Expo), as a top-level GET navigation:

   ```
   <server>/auth/github/start?code_challenge=<challenge>&code_challenge_method=S256&redirect_uri=mai%3A%2F%2Fauth
   ```

   `redirect_uri` must equal `APP_REDIRECT_URI` (default `mai://auth`), or the server answers 400. The server stores the login for 10 minutes, answers `302` to `https://github.com/login/oauth/authorize?client_id=...&redirect_uri=<server>/auth/github/callback&state=<state>&allow_signup=false`, and sets the cookie `__Host-mai-login` (`Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`).

3. GitHub sends the same browser to `<server>/auth/github/callback?code=...&state=...`. The browser sends the cookie back. The server finds the login only when the `state` and the cookie both match the ones `start` issued, then exchanges GitHub's code, checks the account id, clears the cookie and answers `302` to:
   - `mai://auth?code=<one-time code>` for the owner;
   - `mai://auth?error=access_denied` for any other GitHub account, or when the GitHub exchange fails.

   Without the cookie (a link opened in another browser, or a login older than 10 minutes), the callback answers `400` with a plain-text page and does not redirect to the app.

4. The browser session returns the `mai://auth?...` URL to the app. The app sends `POST <server>/auth/token` with `{ "code": "<one-time code>", "codeVerifier": "<verifier>", "deviceName": "<name>" }` and receives `{ "token": "mai_...", "credential": { ... } }`. The code lasts two minutes, works once, and only with the verifier whose challenge started the login; otherwise the answer is `401` with `{ "_tag": "Unauthenticated" }`.

The start and the callback must run in the same browser session, because the cookie is what ties them together. Opening `start` with a plain HTTP client and then handing the GitHub URL to a browser does not work.

## Abuse limits

- **Token format.** A request whose `Authorization` header is not `Bearer mai_<20 hex>_<43 base64url>` gets `401 Unauthenticated` from the Worker and never reaches the Durable Object. On `POST /rpc` the answer is an RPC exit failing with `Unauthenticated`, as the Durable Object would send it.
- **Unauthenticated requests.** Every request without a well-formed bearer token, on any path (sign-in included), counts against `AUTH_THROTTLE`: 20 a minute per client address (`cf-connecting-ip`). Over it, `429`.
- **Failed authentication.** The Durable Object counts failed authentications per client address, which the Worker passes in `mai-client-address`. After 20 in a minute, every request from that address gets `429` until the minute ends, before its body is read. Addresses behind the same NAT share the count.
- **Body size.** 1 MiB, and 32 MiB for `/sync/import`. The Worker refuses a larger `content-length` and a body sent without one with `transfer-encoding`; the Durable Object counts the bytes it reads and stops at the same limits with `413`, whatever the headers say. A gzip import is decompressed up to 32 MiB, then refused with `400 ImportRejected`.
- **Sockets.** At most 4 open sockets per credential; opening a fifth closes the oldest with code `4002`. A socket whose credential has expired or been revoked is closed with code `4001` instead of receiving the next revision.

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

returns a session token. The development login works only when `DEV_LOGIN` is set and `MAI_STAGE` is `dev` or `test`; it is refused in `prod`, `preview` and any other stage, and the stack never sets `DEV_LOGIN` outside `alchemy dev`.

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
| `AUTH_THROTTLE`           | set by the stack |          | Rate limit for requests without a well-formed bearer token: 20 a minute per IP address. |

Request bodies are limited to 1 MiB, and 32 MiB for `/sync/import`; see [Abuse limits](#abuse-limits).

## Deploying

Nothing has been deployed yet. The stack follows the other Typeonce stacks: Alchemy v2, `Cloudflare.providers()`, the `admin` profile, and deploy state in the Cloudflare account (`Cloudflare.state()`).

```sh
pnpm --filter @mai/server plan            # what would change in prod
pnpm --filter @mai/server deploy:preview  # a workers.dev preview
pnpm --filter @mai/server deploy          # prod
```

Only the `prod` and `preview` stages deploy; any other stage fails before touching the account. The first deploy creates the Worker, the `MaiData` SQLite class and the rate limit. Then sign in once from the app (or create an API token from a session) and import a backup from the phone.
