# Mai server

The owner's data on Cloudflare: one Worker in front of one SQLite Durable Object, written with Effect and declared with Alchemy in [`alchemy.run.ts`](./alchemy.run.ts). The phone app, AI agents (over RPC, or over MCP at `/mcp`, with Claude connecting through OAuth) and scheduled reminders share the data through it.

## Layout

| Path                           | What it does                                                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker.ts`                | The Worker: `GET /health`, body size limits, token format check, the per-address limit on unauthenticated requests, then forwards to the Durable Object named `owner`. |
| `src/data-object.ts`           | `MaiData`, the Durable Object. It serves one Effect `HttpRouter` built from `src/app.ts`, and owns the hibernating WebSockets.                                         |
| `src/admission.ts`             | What the Durable Object checks before routing: the failed-authentication block and the real body byte cap.                                                             |
| `src/limits.ts`                | Body limits, the router configuration and the bounded stream reader shared by the Worker, the Durable Object and the import.                                           |
| `src/app.ts`                   | Every layer: DO SQLite, the domain stores and migrations from `@mai/sqlite`, the domain services, auth, sync.                                                          |
| `src/rpc.ts`                   | `POST /rpc`: the `MaiRpcs` groups from `@mai/api`, with the authentication and write-seam middleware.                                                                  |
| `src/http.ts`                  | The `MaiHttpApi` handlers: auth, owner settings, tokens, sync.                                                                                                         |
| `src/services/writes.ts`       | The write seam and its hooks.                                                                                                                                          |
| `src/services/row-capture.ts`  | The capture triggers and the row changes undo restores from.                                                                                                           |
| `src/services/activity.ts`     | The activity log hook and `ActivityLog` (list, get, undo).                                                                                                             |
| `src/services/agent-policy.ts` | What an `agent` token may change, checked on the rows a write changed.                                                                                                 |
| `src/services/push.ts`         | Expo push: devices, sending, receipts, and the write-confirmation hook.                                                                                                |
| `src/services/reminders.ts`    | Reminder settings, the alarm schedule, evaluation and quick actions.                                                                                                   |
| `src/activity/`                | Activity summaries and the text of write confirmations.                                                                                                                |
| `src/mcp/`                     | `/mcp`: the MCP server (Effect `McpServer`), its tools, the owner's day and meal resolution, idempotent tool writes, and the session restore.                          |
| `src/oauth/`                   | The OAuth authorization server for MCP clients: registration, authorize, consent page, tokens, connections.                                                            |
| `src/github-login.ts`          | GitHub sign-in helpers shared by the app sign-in and the OAuth authorize step.                                                                                         |
| `src/migrations.ts`            | Server-only tables (`mai_server_*`).                                                                                                                                   |
| `test/`                        | Tests that run the bundled Worker in workerd through Miniflare.                                                                                                        |

## Endpoints

All of them except `/health`, `/auth/*`, `/.well-known/*` and `/oauth/*` need `Authorization: Bearer <token>`.

| Endpoint                                                  | Scope         |                                                                                                                                            |
| --------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /rpc`                                               | per operation | Every domain service operation (`Foods.create`, `MealEntries.listForDay`, ...), and the server features below. Effect RPC over HTTP, JSON. |
| `GET /auth/github/start`                                  | none          | Starts the GitHub sign-in in the system browser. See [GitHub sign-in](#github-sign-in).                                                    |
| `GET /auth/github/callback`                               | none          | GitHub returns here. Needs the cookie set by `start`. Redirects to `mai://auth?code=...`, or `?error=access_denied`.                       |
| `POST /auth/token`                                        | none          | `{ code, codeVerifier, deviceName }`. Exchanges the one-time code (two minutes, single use) for a session token.                           |
| `POST /auth/dev-login`                                    | none          | `{ deviceName }`. Local development only, see below.                                                                                       |
| `POST /auth/logout`                                       | session       | Revokes the calling session.                                                                                                               |
| `GET /owner/me`                                           | read          | The caller and the stored time zone.                                                                                                       |
| `PUT /owner/time-zone`                                    | log           | `{ timeZone }`, an IANA zone such as `Pacific/Auckland`.                                                                                   |
| `GET`, `POST /owner/tokens`, `DELETE /owner/tokens/:id`   | session       | List, create (`{ name, scope }`) and revoke credentials.                                                                                   |
| `GET /sync/revision`                                      | read          | `{ revision }`.                                                                                                                            |
| `GET /sync/snapshot`                                      | read          | The full data in the backup format, gzip, with the revision in the `mai-revision` header.                                                  |
| `POST /sync/import`                                       | admin         | Replaces all data with a backup file (plain or gzip).                                                                                      |
| `POST /mcp`                                               | read, agent   | The MCP server for AI agents: Streamable HTTP, JSON responses. See [MCP](#mcp).                                                            |
| `GET /.well-known/oauth-protected-resource`, `.../mcp`    | none          | Protected resource metadata (RFC 9728) for `/mcp`.                                                                                         |
| `GET /.well-known/oauth-authorization-server`             | none          | Authorization server metadata (RFC 8414).                                                                                                  |
| `POST /oauth/register`                                    | none          | Dynamic client registration (RFC 7591). See [OAuth for Claude](#oauth-for-claude).                                                         |
| `GET /oauth/authorize`                                    | none          | Starts an authorization: checks the client, redirect URI, PKCE and resource, then signs the owner in with GitHub.                          |
| `GET`, `POST /oauth/consent`                              | none          | The consent page and the owner's decision (cookie-bound, CSRF-protected).                                                                  |
| `POST /oauth/token`                                       | none          | `authorization_code` and `refresh_token` grants, form-encoded.                                                                             |
| `GET /owner/connections`, `DELETE /owner/connections/:id` | session       | List the OAuth connections (client name, scope, created, last used) and revoke one.                                                        |
| `GET /sync/socket`                                        | read          | A WebSocket. Sends `{"_tag":"Revision","revision":n}` on connect and after every write.                                                    |

### Server features over RPC

| Operation                               | Scope     | What it does                                                                                                       |
| --------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------ |
| `ActivityLog.list`                      | read      | `{ before?, limit? }`: activity entries, newest first, and `nextBefore` for the next page.                         |
| `ActivityLog.get`                       | read      | `{ activityId }`: one entry.                                                                                       |
| `ActivityLog.undo`                      | agent     | `{ activityId }`: undoes the write; an `agent` token only its own. Fails with `UndoRefused` and a reason.          |
| `PushDevices.register`, `.unregister`   | read      | `{ expoPushToken, platform, deviceName }` / `{ expoPushToken }`. Sessions only; the device belongs to the session. |
| `PushDevices.list`                      | read      | The registered devices.                                                                                            |
| `Reminders.getSettings`, `.setSettings` | read, log | The `ReminderSettings` of `@mai/nutrition/reminders`. Saving re-evaluates and reschedules.                         |
| `Reminders.snooze`                      | log       | `{ reminderId }`: the "Later" button.                                                                              |
| `Reminders.runAction`                   | log       | `{ reminderId, action }`: "Same as yesterday" or "Fasting" from a notification, logged as the reminder's action.   |
| `Reminders.status`                      | read      | The time zone, the next alarm, the device count and the reminders sent in the last two days.                       |

## Activity, undo, agents, push and reminders

- **Activity log.** A write hook records every committed write in `mai_server_activity`: the time, the caller (session, token, or a reminder action from the phone), the operation and a structured `ActivitySummary` (`MealLogged`, `WeightSaved`, `FoodCreated`, ... and `Changed` for anything else) that the client renders. Its id is the revision the write produced.
- **Undo: captured row images.** Server-only triggers `mai_server_capture_*` on every domain table record each row's JSON before and after a change in `mai_server_row_changes`, only while a write runs. They are dropped before the migrations and recreated from the current columns at every start, so the phone schema and its migrations do not change, and new tables and columns are captured without server work. Undo takes each row's state before the write, checks that the row is still exactly as the write left it, and restores it in one write that is itself logged. Undoing an undo redoes the write. It is generic, so creates, edits, deletes and multi-row writes such as `MealEntries.copyToMeal` are undone the same way.
- **Undo refusals** (`UndoRefused.reason`): `changed-since` (a later write changed one of the rows; `conflicts` names it and the later entry), `would-break-references` (later data refers to a row the undo would remove), `would-collide` (a restored row collides with a unique value written later), `already-undone`, `not-undoable` (nothing to restore, an import, or older than the retention), `not-own-write` (an `agent` token undoing someone else's write).
- **Undo limits.** Row images are kept 30 days; older entries become `UndoUnavailable { reason: "expired" }`. Imports (`/sync/import`) are logged but not undoable. A change of a primary key is not supported by the restore. An undo never merges: it refuses instead of overwriting a later change.
- **The `agent` scope**, between `read` and `log`, for AI agents and scripts. It may call the operations that add (`MealEntries.create`, `createOneOff`, `copyToMeal`, `BodyWeights.save`, `DailyLogs.setWaterServings`, `RecordedEvents.record*`, `RecordableEvents.create`, `Foods.create`, `copy`, `addFoodPortion`, ...) and the edits and deletes of those rows, and `ActivityLog.undo`. In the write seam every row the write updated or deleted must have been inserted by the same credential and changed only by it since; raising a day's water servings is the one allowed change to someone else's row. Anything else fails with `Forbidden { requiredScope: "log" }` and rolls back. It cannot call `Foods.editFoodDetails`, `setFoodMassVolumeConversion`, `editFoodPortionEverywhere`, the price operations, `DailyLogs.setMode`, `remove`, `changePlan`, the imports, or anything `admin`.
- **Push.** The phone registers its Expo push token with `PushDevices.register`. The server sends through `https://exp.host/--/api/v2/push/send` with Effect `HttpClient`, retrying 429 and 5xx, with `EXPO_ACCESS_TOKEN` as the bearer when it is set. A ticket or receipt with `DeviceNotRegistered` removes the device; receipts are checked 15 minutes after sending, from the alarm. Devices of a revoked or expired session are dropped, so signing out stops pushes. After a write by anything but a session, the phone gets a write confirmation ("Lunch logged by Claude", "1 item · 86 kcal · 1 estimated") with the activity id for Undo. The phone's own writes do not notify it.
- **Reminders.** The settings are stored on the server. The Durable Object alarm wakes at the next moment something could be due: the next reminder time in the owner's zone, the end of a snooze, or a receipt check. It never polls. At the alarm the server builds the `dueReminders` input from the data, records each due reminder in `mai_server_reminders_sent` and pushes it with its kind, day, meal and quick actions. A reminder is sent at most once; "Later" sends it again after the snooze if it is still due. Changing the time zone or the settings re-evaluates at once and reschedules. Reminders stay off until the phone reports a time zone and registers a device.
- **Notification payloads** are defined once in `@mai/api/notifications`: data schemas, category and action ids, Android channels and the phone's setup steps.

## MCP

`POST /mcp` serves the [Model Context Protocol](https://modelcontextprotocol.io) with Effect `McpServer` over Streamable HTTP. Answers are plain JSON responses, not SSE streams. It speaks the protocol versions 2026-07-28, 2025-11-25, 2025-06-18 and 2025-03-26. It accepts an API token of scope `read` or higher, or an OAuth connection token (see [OAuth for Claude](#oauth-for-claude)). Without a valid token the answer is `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp", scope="agent"`, which is how an MCP client discovers the authorization server. Requests that carry an `Origin` header (browser pages) are refused.

### Tools

| Tool                    | Scope | What it does                                                                                                                                                                         |
| ----------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `search_foods`          | read  | Catalog foods by name or brand, diacritic-insensitive, recently used first, with nutrients per 100 g or ml and portions.                                                             |
| `get_day`               | read  | A day by meal: entries (with whether this connection recorded them), totals, targets and what remains, weight, water, events.                                                        |
| `get_period_summary`    | read  | This or last week or month, the last 7 or 30 days, or a range up to 366 days: averages, days on target, weight trend, maintenance estimate or the reasons there is none.             |
| `list_repeatable_meals` | read  | For each meal, the previous day's and the usual entries, ready for `repeat_meal`.                                                                                                    |
| `recent_activity`       | read  | This connection's recent writes with their activity ids and whether each can be undone.                                                                                              |
| `log_meal`              | agent | Logs 1 to 20 entries to one meal of one day in one write. Each is a catalog food (grams or ml, or a named portion and count) or a one-off (name and nutrients for the whole amount). |
| `repeat_meal`           | agent | Copies a meal of an earlier day to a meal of today or another past day.                                                                                                              |
| `log_weight`            | agent | Records a weight (20 to 400 kg) for a day that has none from someone else.                                                                                                           |
| `add_water`             | agent | Adds 0.25 to 5 litres of water, in steps of 0.25 litres (250 ml); it only ever raises the day's water.                                                                               |
| `record_event`          | agent | Records one of the owner's tracked events, such as a walk.                                                                                                                           |
| `create_food`           | agent | Creates a catalog food from a nutrition label or reliable nutrition data, per 100 g or ml. Refused, naming the existing food, when a food with the same name and brand exists.       |
| `edit_entry`            | agent | Changes an entry this connection recorded: its amount, portion and accuracy, or a one-off's name and nutrients.                                                                      |
| `delete_entry`          | agent | Deletes an entry this connection recorded.                                                                                                                                           |
| `undo`                  | agent | Reverses a named one of this connection's writes, or steps back over its latest one. Reversing an undo redoes the write.                                                             |

A `read` credential sees only the read tools (`tools/list` omits the others, and calling one fails as an unknown tool). There is one prompt, `daily_review`, which asks the model to review a day without changing anything.

Never offered, under any scope: imports and resets, meal plans and targets, food details, conversions and prices, deleting or rewriting catalog foods, day modes, tokens and connections, and any change to data the connection did not record. `/mcp` holds every caller to the `agent` rules: a `log` or `admin` token used at `/mcp` acts with `agent` rights, so the write seam's [agent policy](./src/services/agent-policy.ts) refuses any change to a row someone else wrote.

### Behaviour

- **One write path.** Every tool write goes through `Writes` (`src/services/writes.ts`) as the operation `Mcp.<tool>` (or `ActivityLog.undo`). It runs in one transaction with the agent policy, the activity log, the undo capture, the revision bump, the socket notification and the write-confirmation push. The activity log names the token or the connection's client as the caller.
- **Dates and meals.** `today`, `yesterday` and `YYYY-MM-DD` resolve in the owner's stored time zone (UTC until the phone reports one). A future date is refused. Without a meal, `log_meal` picks the meal by the time of day: the given `time`, or now when the date is today. It takes the first meal whose reminder time has not passed, or the last meal. Every result returns the date it resolved, and `log_meal` says whether the meal was named or chosen by the time of day.
- **Measured or estimated.** A catalog entry takes `amountAccuracy`: `measured` only when the owner stated, weighed or read the amount, `estimated` otherwise. It is stored as the entry's quantity accuracy. A one-off takes `nutrientAccuracy`, and its nutrients are stored as Recorded or Estimated values. A one-off's amount is free text and stays unspecified. The tool descriptions and the server instructions tell the model never to record a guess as measured, and to ask for an amount rather than invent one.
- **Results.** A write returns what was recorded, the meal and day totals, what remains against the targets, a one-line summary, and the `activityId` to undo it.
- **Answers.** Every tool answer goes through `toolAnswer` (`src/mcp/answers.ts`). It rounds every number to the precision the app shows: kcal to whole numbers, grams and kilograms to one decimal, litres and shares to two, counts and ids to whole numbers. A defect is logged and answered with a plain `server-busy` refusal, so no stack, SQL error, table, column or operation name reaches the agent. A refusal never repeats the message of an internal error: the write seam's `Forbidden` becomes a refusal written for the tool, and undo refusals are rewritten from the reason (see below). Activity texts in `recent_activity` and `undo` come from `src/mcp/activity-text.ts`, not from the push texts. Answers carry no `_tag` discriminators either: `get_period_summary` gives `maintenance` as an `estimate` (null when there is none yet) and the `missing` reasons, each with a sentence.
- **Water** is in litres in every tool, as on the phone's Today screen. The day stores 250 ml steps, so `add_water` takes multiples of 0.25 litres.
- **Targets.** `get_day` and the write results give each target with its band, as the app judges it with `evaluateNutrientTarget`: `onTargetFrom` and `onTargetUpTo` (a minimum target is on target from the target up to 10% above it, a maximum target up to the target), `status` against that band, `outsideBy` (the number the app shows next to a nutrient that is off target), `remaining` against the bare target, and a sentence. `get_period_summary` adds the same band for each nutrient's average target.
- **Undo without an id** steps back: it reverses the connection's latest write that is not an undo and that it has not undone yet, so calling it twice reverses two writes. It never redoes; redo is `undo` with the undo's own `activityId`, which every undo answer names. When that latest write was undone by the owner, or can no longer be undone, it refuses instead of reaching past it to an earlier write.
- **Idempotency.** Every write tool takes an `idempotencyKey` (8 to 128 characters). The key, the request hash and the result are stored for 24 hours in `mai_server_mcp_idempotency`, per caller. The same call with the same key returns the stored result with `replayed: true` and writes nothing. The same key with different arguments is refused.
- **Limits.** Amounts must be more than 0 and at most 5000 g or ml, or 50 portions. One-off energy is at most 10 000 kcal, and other one-off nutrients at most 1000 g. A label in `create_food` is at most 950 kcal and 100 g per macro per 100, and at most 105 g of protein, carbohydrate and fat together.
- **Refusals.** Refusals are MCP tool errors (`isError: true`) with a reason and a message that says what to do. Examples: an unknown food lists the closest matches with their ids; a future date names today and the time zone; an amount out of range gives the limit; an entry not recorded by this connection is refused with a pointer to the app; an undo is refused with the reason. A refusal only suggests what the calling connection may do: an undo of a write the owner changed or undid since says so and points the owner to the app, and only a conflict with the connection's own later writes asks it to undo those first.
- **Sessions.** The MCP session id carries no authority, because every request is authenticated by its bearer token. The server keeps sessions in memory, at most 256. When the Durable Object restarts, or evicts a session, a request with an unknown session id is answered as before: the handler initializes a new session with the same credentials and the protocol version from `mcp-protocol-version`, maps the old id to it, and retries. The client keeps using its own id.

## OAuth for Claude

Claude's apps connect to a remote MCP server as a custom connector and authorize with OAuth 2.1. The server is its own authorization server, built with Effect `HttpApi` (`OAuthApi` and `ConnectionsApi` in `@mai/api/http/oauth`, handlers in `src/oauth/`). It follows the MCP authorization specification (2025-11-25 and 2026-07-28).

1. **Discovery.** The `401` from `/mcp` points to `/.well-known/oauth-protected-resource/mcp`. That document names this origin as the authorization server, and `/.well-known/oauth-authorization-server` lists the endpoints, S256 as the only PKCE method, public clients only, and the `iss` response parameter.
2. **Registration** (`POST /oauth/register`, RFC 7591). Every client is public (`token_endpoint_auth_method: none`). It may register at most 5 redirect URIs, and each must be on the allow-list: `OAUTH_REDIRECT_URIS` (default `https://claude.ai/api/mcp/auth_callback`), or a loopback `http://localhost`, `127.0.0.1` or `[::1]` URI on any port (for Claude Code and local tools). At most 20 clients wait for approval at a time: a new registration replaces the oldest waiting one, except a client whose request the owner has already signed in for. An unapproved client expires after 24 hours. A registration gives no access by itself.
3. **Authorize** (`GET /oauth/authorize`). The client id and the redirect URI must match a registration exactly (loopback ignores the port), or the server shows an error page and does not redirect. The rest is checked next:
   - `response_type=code`;
   - PKCE with `code_challenge_method=S256`;
   - a `resource`, if given, equal to `<origin>/mcp`.

   Failures redirect back with `error` and the client's `state`. The request is stored for 10 minutes and bound to the browser with the `__Host-mai-oauth` cookie. Then the owner signs in with the same GitHub flow as the app; under `alchemy dev` without a GitHub app, the development login stands in.

4. **Consent** (`/oauth/consent`). The page names the client (its own claim), its client id, the address it returns to, and what each choice allows. The owner chooses `agent` (the default) or `read`; `log` and `admin` are never offered. The form carries a CSRF token, and its hash is stored. A decision needs the cookie, the token, a same-origin `Origin` if one is sent, and the GitHub sign-in. The page is sent with:
   - a `Content-Security-Policy` that has `frame-ancestors 'none'` and limits `form-action` to this origin and the redirect target;
   - `X-Frame-Options: DENY`, `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

   Nothing is issued without approval. A denial redirects with `error=access_denied`.

5. **Code.** The code lasts 2 minutes and works once. It is bound to the client, the redirect URI, the PKCE challenge and the resource, and only its hash is stored. The redirect carries `code`, `state` and `iss`. Replaying a used code revokes the connection it created.
6. **Tokens** (`POST /oauth/token`). The access token is an ordinary `mai_…` credential of the kind `connection`, valid for 1 hour. It works only at `/mcp`; RPC and the HTTP API refuse it. The refresh token, `mai_refresh_…`, lasts 90 days and rotates on every use. Reusing a rotated refresh token revokes the whole connection. Every token is stored as a SHA-256 hash, the responses carry `Cache-Control: no-store`, and no token is logged.
7. **Connections.** `GET /owner/connections` lists each connection: client name, client id, redirect host, scope, created and last used. `DELETE /owner/connections/:id` revokes one. Its access tokens stop working at once, its refresh tokens are deleted, and its sockets are closed. Both endpoints need a session.

The client metadata document (CIMD) flow is not implemented, and the metadata says `client_id_metadata_document_supported: false`; clients use dynamic registration.

### Connecting Claude

These steps were not tried against the real Claude apps; the tests drive the same flow with their own client.

- **Claude on the web or desktop.** In Settings → Connectors, choose _Add custom connector_, name it Mai, and enter `https://<worker host>/mcp`. Leave the OAuth client id and secret empty: Claude registers itself. Choose _Connect_, sign in with GitHub as the owner, check the client and the return address on the consent page, keep `agent` (or choose `read`), and approve. Revoke it later from the app or with `DELETE /owner/connections/:id`.
- **Claude Code with a token.** Create an `agent` token from a session (`POST /owner/tokens` with `{ "name": "Claude Code", "scope": "agent" }`), then:

  ```sh
  claude mcp add --transport http mai https://<worker host>/mcp \
    --header "Authorization: Bearer mai_..."
  ```

  Claude Code can also use OAuth: add the server without the header and authenticate from `/mcp`. It returns to a loopback address, which the allow-list accepts.

## Decisions

- **One Durable Object for everything.** One owner, one SQLite database, one writer at a time: the Durable Object serializes writes, so transactions and the revision need no locks. The Worker stays thin so it can later route `/mcp` or an OAuth authorization server.
- **The phone's stores and migrations, unchanged.** `@mai/sqlite` runs on `@effect/sql-sqlite-do`. All migrations pass in workerd, and `test/storage.test.ts` checks that the server schema equals the fully migrated phone schema. Only `PRAGMA integrity_check` and `PRAGMA journal_mode` are refused by DO SQLite; the phone's analysis export uses them, and the server does not.
- **The contract is `@mai/api`.** RPC groups mirror the domain services with the same inputs, outputs and typed errors. Its client layers implement the same service tags (`Foods`, `MealEntries`, ...) over any RPC protocol, so the app can switch a layer, not its screens. Transport, authentication and authorization failures reach a client as the service's store error, with the original as `cause`.
- **No predefined foods.** A new database has no foods: every food was added by the owner in the app or by an agent over MCP. Migration `012-ordinary-foods` and the backup import both remove the old predefined foods (`origin: "app-default"`) that no meal entry uses, keep the used ones as ordinary foods, and fold their nutrition corrections into their values, so every day's totals stay the same. The import does it whatever client sends the file, because a phone database or backup from before brings the predefined foods back.
- **Scopes.** `read` < `agent` < `log` < `admin`. Each RPC is annotated with the scope it needs; an operation without one needs `admin`.
- **One write seam.** `Writes.run` wraps every write in one transaction, compares `total_changes()` before and after, and when rows changed bumps the revision in that transaction and runs the `WriteHooks`: `inTransaction` (the activity log) and `afterCommit` (notify sockets, write-confirmation push). The RPC middleware `RpcWriteSeam` sends every non-read operation through it, and so does the import.
- **Credentials.** Tokens are `mai_<id>_<secret>`. The server keeps the SHA-256 of the secret, compares it in constant time, and never logs it. Sessions last 180 days; API tokens last until revoked; OAuth connection access tokens last 1 hour. Revoking a credential closes its sockets.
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
- **Unauthenticated requests.** Every request without a well-formed bearer token counts against a per-address limit (`cf-connecting-ip`); over it, `429`. The machine-to-machine OAuth calls that Claude makes from its shared addresses count against `OAUTH_THROTTLE`, 60 a minute per address and per class: discovery (the three well-known paths), registration, token, and unauthenticated `/mcp`. A registration storm therefore cannot use up the token budget. Everything else, including the browser steps `/oauth/authorize`, `/oauth/consent` and the sign-in, counts against `AUTH_THROTTLE`: 20 a minute. `/mcp` without a well-formed token gets the `401` OAuth challenge from the Worker.
- **OAuth registration.** Redirect URIs come only from the allow-list. At most 20 unapproved clients exist at a time, each for 24 hours; a new one replaces the oldest. The Worker limits `/auth/*`, `/oauth/*` and `/.well-known/*` per address whatever `Authorization` header a request carries, and every free-text tool input has a length limit.
- **Failed authentication.** The Durable Object counts failed authentications per client address, which the Worker passes in `mai-client-address`. After 20 in a minute, every request from that address gets `429` until the minute ends, before its body is read. Addresses behind the same NAT share the count. Claude's requests come from Anthropic's shared egress addresses, so 20 failed authentications in a minute from them (an expired token retried by many clients, or someone else's attempts) would block the owner's Claude connection on that address until the minute ends. This is a known limit.
- **Body size.** 1 MiB, and 32 MiB for `/sync/import`. The Worker refuses a larger `content-length` and a body sent without one with `transfer-encoding`; the Durable Object counts the bytes it reads and stops at the same limits with `413`, whatever the headers say. A gzip import is decompressed up to 32 MiB, then refused with `400 ImportRejected`.
- **Sockets.** At most 4 open sockets per credential; opening a fifth closes the oldest with code `4002`. A socket whose credential has expired or been revoked is closed with code `4001` instead of receiving the next revision.

## Local development

Local development needs no Cloudflare account and no secrets.

```sh
cp apps/server/.env.example apps/server/.env   # set OWNER_GITHUB_ACCOUNT_ID
pnpm --filter @mai/server dev:local             # http://localhost:8787
```

`dev:local` runs `alchemy dev` (if port 8787 is taken, Alchemy serves on the next free port and prints it): the Worker and the Durable Object run in workerd on this machine, and Alchemy keeps its state in `apps/server/.alchemy` (git-ignored). In dev mode `DEV_LOGIN` is on, so:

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

Tests run the same Worker in workerd through Miniflare, with GitHub and Expo replaced by stubs (`gitHubAs`, `ExpoFake`). The test Durable Object `InspectableMaiData` takes its time from the test and records its alarm instead of scheduling it, so reminder tests set the clock and fire the alarm:

```sh
pnpm --filter @mai/server test
```

## Configuration and secrets

Set them in `apps/server/.env` (see [`.env.example`](./.env.example)) or in the environment of the deploy.

| Name                      | Where            | Required | Meaning                                                                                                                                             |
| ------------------------- | ---------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OWNER_GITHUB_ACCOUNT_ID` | binding          | always   | Numeric id of the only GitHub account that may sign in.                                                                                             |
| `GITHUB_CLIENT_ID`        | binding          | deploy   | The GitHub OAuth app. Its callback URL is `https://<worker host>/auth/github/callback`.                                                             |
| `GITHUB_CLIENT_SECRET`    | secret           | deploy   | The OAuth app's secret, stored as a Worker secret.                                                                                                  |
| `APP_REDIRECT_URI`        | binding          | no       | Where sign-in returns in the app. Default `mai://auth`.                                                                                             |
| `EXPO_ACCESS_TOKEN`       | secret           | no       | Expo push access token, needed when "Enhanced Security for Push Notifications" is on.                                                               |
| `MAI_STAGE`               | set by the stack |          | `prod`, `preview`, or `dev` under `alchemy dev`.                                                                                                    |
| `DEV_LOGIN`               | set by the stack |          | `true` only under `alchemy dev`.                                                                                                                    |
| `DATA`                    | set by the stack |          | The `MaiData` Durable Object namespace (SQLite).                                                                                                    |
| `AUTH_THROTTLE`           | set by the stack |          | Rate limit for requests without a well-formed bearer token: 20 a minute per IP address.                                                             |
| `OAUTH_THROTTLE`          | set by the stack |          | Rate limit for OAuth discovery, registration, token and unauthenticated `/mcp`: 60 a minute per IP address and class.                               |
| `OAUTH_REDIRECT_URIS`     | binding          | no       | Comma-separated `https` redirect URIs that MCP clients may register. Default `https://claude.ai/api/mcp/auth_callback`. Loopback is always allowed. |

Request bodies are limited to 1 MiB, and 32 MiB for `/sync/import`; see [Abuse limits](#abuse-limits).

## Deploying

Nothing has been deployed yet. The stack follows the other Typeonce stacks: Alchemy v2, `Cloudflare.providers()`, the `admin` profile, and deploy state in the Cloudflare account (`Cloudflare.state()`).

```sh
pnpm --filter @mai/server plan            # what would change in prod
pnpm --filter @mai/server deploy:preview  # a workers.dev preview
pnpm --filter @mai/server deploy          # prod
```

Only the `prod` and `preview` stages deploy; any other stage fails before touching the account. The first deploy creates the Worker, the `MaiData` SQLite class and the rate limit. Then sign in once from the app (or create an API token from a session) and import a backup from the phone.
