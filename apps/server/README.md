# Mai server

The owner's data on Cloudflare: one Worker in front of one SQLite Durable Object, written with Effect and declared with Alchemy in [`alchemy.run.ts`](./alchemy.run.ts). The phone app, AI agents (over RPC, or over MCP at `/mcp`, with MCP clients such as Claude or ChatGPT connecting through OAuth) and scheduled reminders share the data through it.

## Layout

| Path                          | What it does                                                                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker.ts`               | The Worker: `GET /health`, body size limits, token format check, the per-address limit on unauthenticated requests, then forwards to the Durable Object named `owner`. |
| `src/data-object.ts`          | `MaiData`, the Durable Object. It serves one Effect `HttpRouter` built from `src/app.ts`, and owns the hibernating WebSockets.                                         |
| `src/admission.ts`            | What the Durable Object checks before routing: the failed-authentication block and the real body byte cap.                                                             |
| `src/limits.ts`               | Body limits, the router configuration and the bounded stream reader shared by the Worker, the Durable Object and the import.                                           |
| `src/app.ts`                  | Every layer: DO SQLite, the domain stores and migrations from `@mai/sqlite`, the domain services, auth, sync.                                                          |
| `src/rpc.ts`                  | `POST /rpc`: the `MaiRpcs` groups from `@mai/api`, with the authentication and write-seam middleware.                                                                  |
| `src/http.ts`                 | The `MaiHttpApi` handlers: auth, owner settings, tokens, sync.                                                                                                         |
| `src/services/writes.ts`      | The write seam and its hooks.                                                                                                                                          |
| `src/services/row-capture.ts` | The capture triggers and the row changes undo restores from.                                                                                                           |
| `src/services/activity.ts`    | The activity log hook and `ActivityLog` (list, get, undo).                                                                                                             |
| `src/services/push.ts`        | Expo push: devices, sending, receipts, and the write-confirmation hook.                                                                                                |
| `src/services/reminders.ts`   | Reminder settings, the alarm schedule, evaluation and quick actions.                                                                                                   |
| `src/activity/`               | Activity summaries and the text of write confirmations.                                                                                                                |
| `src/mcp/`                    | `/mcp`: the MCP server (Effect `McpServer`), its tools, the owner's day and meal resolution, idempotent tool writes, and the session restore.                          |
| `src/oauth/`                  | The OAuth authorization server for MCP clients: registration, authorize, consent page, tokens, connections.                                                            |
| `src/services/owner-code.ts`  | Checks the owner code against `OWNER_CODE_HASH` for the app sign-in and the OAuth consent.                                                                             |
| `scripts/owner-code.ts`       | `pnpm --filter @mai/server owner-code`: makes the owner code once and writes its hash to `.env`.                                                                       |
| `src/migrations.ts`           | Server-only tables (`mai_server_*`).                                                                                                                                   |
| `test/`                       | Tests that run the bundled Worker in workerd through Miniflare.                                                                                                        |

## Endpoints

All of them except `/health`, `/auth/*`, `/.well-known/*` and `/oauth/*` need `Authorization: Bearer <token>`.

| Endpoint                                                  | Scope         |                                                                                                                                            |
| --------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /rpc`                                               | per operation | Every domain service operation (`Foods.create`, `MealEntries.listForDay`, ...), and the server features below. Effect RPC over HTTP, JSON. |
| `POST /auth/owner-code`                                   | none          | `{ code, deviceName }`. Signs the owner in with the owner code and returns a session token. See [Sign-in](#sign-in).                       |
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
| `GET /.well-known/oauth-authorization-server`, `.../mcp`  | none          | Authorization server metadata (RFC 8414).                                                                                                  |
| `POST /oauth/register`                                    | none          | Dynamic client registration (RFC 7591). See [OAuth for MCP clients](#oauth-for-mcp-clients).                                               |
| `GET /oauth/authorize`                                    | none          | Starts an authorization: checks the client, redirect URI, PKCE and resource, then shows the consent page.                                  |
| `GET`, `POST /oauth/consent`                              | none          | The consent page and the owner's decision (cookie-bound, CSRF-protected, approved with the owner code).                                    |
| `POST /oauth/token`                                       | none          | `authorization_code` and `refresh_token` grants, form-encoded.                                                                             |
| `GET /owner/connections`, `DELETE /owner/connections/:id` | session       | List the OAuth connections (client name, scope, created, last used) and revoke one.                                                        |
| `GET /sync/socket`                                        | read          | A WebSocket. Sends `{"_tag":"Revision","revision":n}` on connect and after every write.                                                    |

### Server features over RPC

| Operation                               | Scope     | What it does                                                                                                       |
| --------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------ |
| `ActivityLog.list`                      | read      | `{ before?, limit? }`: activity entries, newest first, and `nextBefore` for the next page.                         |
| `ActivityLog.get`                       | read      | `{ activityId }`: one entry.                                                                                       |
| `ActivityLog.undo`                      | agent     | `{ activityId }`: undoes the write, whoever made it. Fails with `UndoRefused` and a reason.                        |
| `PushDevices.register`, `.unregister`   | read      | `{ expoPushToken, platform, deviceName }` / `{ expoPushToken }`. Sessions only; the device belongs to the session. |
| `PushDevices.list`                      | read      | The registered devices.                                                                                            |
| `Reminders.getSettings`, `.setSettings` | read, log | The `ReminderSettings` of `@mai/nutrition/reminders`. Saving re-evaluates and reschedules.                         |
| `Reminders.snooze`                      | log       | `{ reminderId }`: the "Later" button.                                                                              |
| `Reminders.runAction`                   | log       | `{ reminderId, action }`: "Same as yesterday" or "Fasting" from a notification, logged as the reminder's action.   |
| `Reminders.status`                      | read      | The time zone, the next alarm, the device count and the reminders sent in the last two days.                       |

## Activity, undo, agents, push and reminders

- **Activity log.** A write hook records every committed write in `mai_server_activity`: the time, the caller (session, token, or a reminder action from the phone), the operation and a structured `ActivitySummary` (`MealLogged`, `WeightSaved`, `FoodCreated`, ... and `Changed` for anything else) that the client renders. Its id is the revision the write produced.
- **Undo: captured row images.** Server-only triggers `mai_server_capture_*` on every domain table record each row's JSON before and after a change in `mai_server_row_changes`, only while a write runs. They are dropped before the migrations and recreated from the current columns at every start, so the phone schema and its migrations do not change, and new tables and columns are captured without server work. Undo takes each row's state before the write, checks that the row is still exactly as the write left it, and restores it in one write that is itself logged. Undoing an undo redoes the write. It is generic, so creates, edits, deletes and multi-row writes such as `MealEntries.copyToMeal` are undone the same way.
- **Undo refusals** (`UndoRefused.reason`): `changed-since` (a later write changed one of the rows; `conflicts` names it and the later entry), `would-break-references` (later data refers to a row the undo would remove), `would-collide` (a restored row collides with a unique value written later), `already-undone`, `not-undoable` (nothing to restore, an import, or older than the retention).
- **Undo limits.** Row images are kept 30 days; older entries become `UndoUnavailable { reason: "expired" }`. Imports (`/sync/import`) are logged but not undoable. A change of a primary key is not supported by the restore. An undo never merges: it refuses instead of overwriting a later change.
- **The `agent` scope**, between `read` and `log`, for AI agents and scripts. It may do what the owner does in the diary, on any row: entries, days, weights, trackers, foods, portions, prices, plans, and undo. `log` adds batch weight imports and reminder settings; `admin` adds restoring a backup. The activity log and undo are the safety net, not the scope.
- **Push.** The phone registers its Expo push token with `PushDevices.register`. The server sends through `https://exp.host/--/api/v2/push/send` with Effect `HttpClient`, retrying 429 and 5xx, with `EXPO_ACCESS_TOKEN` as the bearer when it is set. A ticket or receipt with `DeviceNotRegistered` removes the device; receipts are checked 15 minutes after sending, from the alarm. Devices of a revoked or expired session are dropped, so signing out stops pushes. After a write by anything but a session, the phone gets a write confirmation ("Lunch logged by Claude", "1 item · 86 kcal · 1 estimated") with the activity id for Undo. The phone's own writes do not notify it.
- **Reminders.** The settings are stored on the server. The Durable Object alarm wakes at the next moment something could be due: the next reminder time in the owner's zone, the end of a snooze, or a receipt check. It never polls. At the alarm the server builds the `dueReminders` input from the data, records each due reminder in `mai_server_reminders_sent` and pushes it with its kind, day, meal and quick actions. A reminder is sent at most once; "Later" sends it again after the snooze if it is still due. Changing the time zone or the settings re-evaluates at once and reschedules. Reminders stay off until the phone reports a time zone and registers a device.
- **Notification payloads** are defined once in `@mai/api/notifications`: data schemas, category and action ids, Android channels and the phone's setup steps.

## MCP

`POST /mcp` serves the [Model Context Protocol](https://modelcontextprotocol.io) with Effect `McpServer` over Streamable HTTP. Answers are plain JSON responses, not SSE streams. It speaks the protocol versions 2026-07-28, 2025-11-25, 2025-06-18 and 2025-03-26. It accepts an API token of scope `read` or higher, or an OAuth connection token (see [OAuth for MCP clients](#oauth-for-mcp-clients)). Without a valid token the answer is `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp", scope="agent"`, which is how an MCP client discovers the authorization server. Requests that carry an `Origin` header (browser pages) are refused.

### Tools

| Tool                       | Scope | What it does                                                                                                                                                                                                          |
| -------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_foods`             | read  | Catalog foods by name or brand, diacritic-insensitive, recently used first, with nutrients per 100 g or ml and portions.                                                                                              |
| `get_food`                 | read  | One food in full: values, portions and prices with their ids, and how many entries use it.                                                                                                                            |
| `get_day`                  | read  | A day by meal: its status, entries with when each was eaten, totals, targets and what remains, weight and tracker entries.                                                                                            |
| `get_period_summary`       | read  | This or last week or month, the last 7 or 30 days, or a range up to 366 days: averages, days on target, weight trend, the maintenance estimate or the reasons there is none, and the tracker periods that overlap it. |
| `get_timeline`             | read  | What happened, in order, day by day: food, tracker entries, weight and day status, each tracker summed up over the range, and the periods that overlap it. Up to 62 days with food, 366 without.                      |
| `list_repeatable_meals`    | read  | For each meal, the previous day's and the usual entries, ready for `repeat_meal`.                                                                                                                                     |
| `recent_activity`          | read  | The latest changes by the owner and by agents, with their activity ids and whether each can be undone.                                                                                                                |
| `list_plans`               | read  | The meal plans: meals in order, daily targets, whether each is the active plan and whether days use it.                                                                                                               |
| `list_trackers`            | read  | The owner's trackers: name, emoji, kind, unit, attributes with their valid values, last entry and ongoing periods.                                                                                                    |
| `log_meal`                 | agent | Logs 1 to 20 entries to one meal of one day in one write. Each is a catalog food or a one-off. An optional `time` is saved as when they were eaten.                                                                   |
| `repeat_meal`              | agent | Copies a meal of today or an earlier day to a meal of another day, up to a year ahead. The time eaten is not copied; `time` sets a new one.                                                                           |
| `edit_entry`               | agent | Changes a food entry: its amount, portion and accuracy, a one-off's name and nutrients, or when it was eaten.                                                                                                         |
| `delete_entry`             | agent | Deletes a food entry.                                                                                                                                                                                                 |
| `set_day_status`           | agent | Marks a day `eating`, `fasting` or `not-recorded`. A fasting day takes no food and counts as 0 kcal in the maintenance estimate.                                                                                      |
| `remove_day`               | agent | Removes a day without food entries.                                                                                                                                                                                   |
| `set_day_plan`             | agent | Puts a plan on a day. The day's entries move unchanged to the meals named in `mealMoves`; a meal with entries and no move is refused. On today, the plan also becomes the active one.                                 |
| `log_weight`               | agent | Records a weight (20 to 400 kg) for a day, replacing the one it has.                                                                                                                                                  |
| `delete_weight`            | agent | Deletes the weight of a named day.                                                                                                                                                                                    |
| `create_tracker`           | agent | Creates a tracker: a count, a score from 1 to 5, or a note. The agent asks the owner first. A name that exists is refused.                                                                                            |
| `edit_tracker`             | agent | Changes a tracker's name, emoji, unit, tap amount or place, or archives it. Its kind never changes.                                                                                                                   |
| `set_tracker_attribute`    | agent | Adds an attribute to a tracker (a choice, a yes or no, or a number), or changes one it has.                                                                                                                           |
| `remove_tracker_attribute` | agent | Removes an attribute. Entries that have a value keep it.                                                                                                                                                              |
| `log_tracker`              | agent | Records an entry on any day up to a year ahead: an amount, a score or a note, with optional attributes and time. A note can cover days up to `endDate`, or stay `ongoing`.                                            |
| `end_tracker_period`       | agent | Ends an ongoing note, such as being sick, on today or a given day.                                                                                                                                                    |
| `edit_tracker_entry`       | agent | Changes a tracker entry: its amount, score, note, time, attributes or end day.                                                                                                                                        |
| `delete_tracker_entry`     | agent | Deletes a tracker entry.                                                                                                                                                                                              |
| `create_food`              | agent | Creates a catalog food from a nutrition label or reliable nutrition data, per 100 g or ml. Refused, naming the existing food, when a food with the same name and brand exists.                                        |
| `edit_food`                | agent | Corrects a food's name, brand, values or volume weight, also for its past entries.                                                                                                                                    |
| `delete_food`              | agent | Deletes a food no entry uses.                                                                                                                                                                                         |
| `set_food_portion`         | agent | Adds or changes a named portion. A new size also changes its past entries.                                                                                                                                            |
| `remove_food_portion`      | agent | Removes a portion no entry uses.                                                                                                                                                                                      |
| `set_food_price`           | agent | Adds or changes a price of a food.                                                                                                                                                                                    |
| `remove_food_price`        | agent | Removes a price.                                                                                                                                                                                                      |
| `create_plan`              | agent | Creates a meal plan with its meals and targets. It changes no day and not the active plan.                                                                                                                            |
| `edit_plan`                | agent | Changes a plan's name, meals or targets. A plan that days use is saved as a new version under a new name, and those days keep the old one.                                                                            |
| `undo`                     | agent | Reverses a named change, the owner's too, or steps back over this connection's latest one. Reversing an undo redoes the write.                                                                                        |

A `read` credential sees only the read tools (`tools/list` omits the others, and calling one fails as an unknown tool). There is one prompt, `daily_review`, which asks the model to review a day without changing anything.

Never offered, under any scope: restoring a backup, resets, tokens and connections. `/mcp` holds every caller to the `agent` scope: a `log` or `admin` token used at `/mcp` acts with `agent` rights.

### Behaviour

- **One write path.** Every tool write goes through `Writes` (`src/services/writes.ts`) as the operation `Mcp.<tool>` (or `ActivityLog.undo`). It runs in one transaction with the activity log, the undo capture, the revision bump, the socket notification and the write-confirmation push. The activity log names the token or the connection's client as the caller.
- **Dates and meals.** `today`, `yesterday` and `YYYY-MM-DD` resolve in the owner's stored time zone (UTC until the phone reports one). Meals (`log_meal`, the target day of `repeat_meal`), tracker entries and their ends, `get_day` and `get_timeline` take a future date up to 366 days ahead, so an agent can plan ahead; `log_weight` and the source day of `repeat_meal` take only today or an earlier day. Without a meal, `log_meal` picks the meal by the time of day: the given `time`, or now when the date is today. It takes the first meal whose reminder time has not passed, or the last meal. Every result returns the date it resolved, and `log_meal` says whether the meal was named or chosen by the time of day.
- **Measured or estimated.** A catalog entry takes `amountAccuracy`: `measured` only when the owner stated, weighed or read the amount, `estimated` otherwise. It is stored as the entry's quantity accuracy. A one-off takes `nutrientAccuracy`, and its nutrients are stored as Recorded or Estimated values. A one-off's amount is free text and stays unspecified. The tool descriptions and the server instructions tell the model never to record a guess as measured, and to ask for an amount rather than invent one.
- **Results.** A write returns what was recorded, the meal and day totals, what remains against the targets, a one-line summary, and the `activityId` to undo it.
- **Answers.** Every tool answer goes through `toolAnswer` (`src/mcp/answers.ts`). It rounds every number to the precision the app shows: kcal to whole numbers, grams and kilograms to one decimal, litres and shares to two, counts and ids to whole numbers. A defect is logged and answered with a plain `server-busy` refusal, so no stack, SQL error, table, column or operation name reaches the agent. A refusal never repeats the message of an internal error: the write seam's `Forbidden` becomes a refusal written for the tool, and undo refusals are rewritten from the reason (see below). Activity texts in `recent_activity` and `undo` come from `src/mcp/activity-text.ts`, not from the push texts. Answers carry no `_tag` discriminators either: `get_period_summary` gives `maintenance` as an `estimate` (null when there is none yet) and the `missing` reasons, each with a sentence.
- **Times.** Food and tracker entries have an optional time. Agents send `time` as `now` (today only), `HH:MM`, `~HH:MM` for an approximate time, or `morning`, `afternoon`, `evening` or `night`, on the entry's day; `unknown` removes it when editing. Without `time` the entry has no time, which is normal, and the server never fills in the current one: `RecordedEvents.recordNow` stores none either. A clock time is stored as the moment, the UTC offset the owner had then, and whether it is approximate; read tools show it as it was where the owner was. Entries without a time come last in a day.
- **Attributes.** A tracker's attributes are defined with `set_tracker_attribute` or in the app. An agent sends an entry's values by name (`[{ "name": "Type", "value": "Espresso" }]`; a boolean for a yes or no, a number for a number, null to remove one). An unknown name or a value the attribute does not take is refused with the valid ones, so nothing is stored as loose text. Removed attributes and options that entries use are archived, so past entries keep their values.
- **Contexts.** Travel, Sick and Holiday are note trackers with periods. They can overlap each other, but two periods of the same tracker cannot.
- **Water** is the Water tracker: a count in litres (`L`) whose tap on the Today screen adds 0.25 (its `tapAmount`). Agents log it with `log_tracker`, in litres. Migration 14 (`water-tracker`) moved every day's old `daily_logs.water_servings` into one Water entry per day (servings × 0.25 L) and leaves the old column in place, unread, as a copy; backups before version 15 are converted the same way on import.
- **Targets.** `get_day` and the write results give each target with its band, as the app judges it with `evaluateNutrientTarget`: `onTargetFrom` and `onTargetUpTo` (a minimum target is on target from the target up to 10% above it, a maximum target up to the target), `status` against that band, `outsideBy` (the number the app shows next to a nutrient that is off target), `remaining` against the bare target, and a sentence. `get_period_summary` adds the same band for each nutrient's average target.
- **Undo without an id** steps back: it reverses the connection's latest write that is not an undo and that it has not undone yet, so calling it twice reverses two writes. It never redoes; redo is `undo` with the undo's own `activityId`, which every undo answer names. When that latest write was undone by the owner, or can no longer be undone, it refuses instead of reaching past it to an earlier write.
- **Idempotency.** Every write tool takes an `idempotencyKey` (8 to 128 characters). The key, the request hash and the result are stored for 24 hours in `mai_server_mcp_idempotency`, per caller. The same call with the same key returns the stored result with `replayed: true` and writes nothing. The same key with different arguments is refused.
- **Limits.** Amounts must be more than 0 and at most 5000 g or ml, or 50 portions. One-off energy is at most 10 000 kcal, and other one-off nutrients at most 1000 g. A label in `create_food` is at most 950 kcal and 100 g per macro per 100, and at most 105 g of protein, carbohydrate and fat together.
- **Refusals.** Refusals are MCP tool errors (`isError: true`) with a reason and a message that says what to do. Examples: an unknown food lists the closest matches with their ids; a date the tool does not take (a future weight, or more than a year ahead) names today and the time zone; an amount out of range gives the limit; an undo is refused with the reason. A refusal only suggests what the calling connection may do: an undo of a write the owner changed or undid since says so and points the owner to the app, and only a conflict with the connection's own later writes asks it to undo those first.
- **Sessions.** The MCP session id carries no authority, because every request is authenticated by its bearer token. The server keeps sessions in memory, at most 256. When the Durable Object restarts, or evicts a session, a request with an unknown session id is answered as before: the handler initializes a new session with the same credentials and the protocol version from `mcp-protocol-version`, maps the old id to it, and retries. The client keeps using its own id.

## OAuth for MCP clients

Any MCP client that supports the MCP authorization specification (Claude, ChatGPT, Cursor, VS Code, Codex and others) can connect to `/mcp` and authorize with OAuth 2.1. Clients that let you set an `Authorization` header can use an API token instead. The server is its own authorization server, built with Effect `HttpApi` (`OAuthApi` and `ConnectionsApi` in `@mai/api/http/oauth`, handlers in `src/oauth/`). It follows the MCP authorization specification (2025-11-25 and 2026-07-28).

1. **Discovery.** The `401` from `/mcp` points to `/.well-known/oauth-protected-resource/mcp`. That document names this origin as the authorization server, and `/.well-known/oauth-authorization-server` lists the endpoints, S256 as the only PKCE method, public clients only, the `agent` and `read` scopes, and the `iss` response parameter (`authorization_response_iss_parameter_supported`, RFC 9207). Both documents are also served at the root path and the `/mcp`-suffixed path, for clients that probe either; the issuer is always the bare origin.
2. **Registration** (`POST /oauth/register`, RFC 7591). Every client is public (`token_endpoint_auth_method: none`). It may register at most 5 redirect URIs (`src/oauth/redirect-uris.ts`), each at most 2048 printable ASCII characters, with no fragment and no user info, and one of:
   - an `https` URI on any host, such as Claude's `https://claude.ai/api/mcp/auth_callback` or ChatGPT's `https://chatgpt.com/connector/oauth/<callback id>`;
   - a loopback `http://localhost`, `127.0.0.1` or `[::1]` URI on any port, for desktop and command-line clients (RFC 8252);
   - an app's own scheme, such as `cursor://…`, `vscode://…` or `com.example.app:/callback` (RFC 8252 private-use schemes). Any well-formed scheme is accepted except `http` on another host and the schemes a browser handles itself: `javascript`, `vbscript`, `data`, `file`, `blob`, `about`, `filesystem`, `view-source`, `ftp`, `ws`, `wss`, `mailto`, `tel`, `sms` and `intent`.

   There is no allow-list of clients. The server has one owner, and nothing is issued until the owner approves on the consent page with the owner code, which shows where the code will go. A registration cannot widen that: the redirect URI at authorize must match one the client registered, PKCE binds the code to the client that started the request, and the code is bound to that redirect URI. A redirect URI that a browser would run as script or a local document is refused, because the consent page would send the code into it.

   At most 20 clients wait for approval at a time: a new registration replaces the oldest waiting one, and a client whose consent page is open is replaced last. An unapproved client expires after 24 hours. A registration gives no access by itself.

3. **Authorize** (`GET /oauth/authorize`). The client id and the redirect URI must match a registration exactly (loopback ignores the port), or the server shows an error page and does not redirect. The rest is checked next:
   - `response_type=code`;
   - PKCE with `code_challenge_method=S256`;
   - a `resource`, if given, equal to `<origin>/mcp`.

   Failures redirect back with `error` and the client's `state`. The request is stored for 10 minutes and bound to the browser with the `__Host-mai-oauth` cookie, and the browser goes on to the consent page. Without `OWNER_CODE_HASH` the server shows an error page instead, except under `alchemy dev` with the development login, where approving needs no code.

4. **Consent** (`/oauth/consent`). The page shows first, in large type, where the grant goes: the host of an `https` redirect URI ("the website chatgpt.com"), the host and port of a loopback one ("a program on this computer"), or the scheme of an app's own one ("the app on this device that opens links starting with `cursor:`"), with the full redirect URI below. Then it names the client as its own claim, its client id, and what each choice allows. The owner chooses `agent` (the default) or `read`; `log` and `admin` are never offered. Next to the choice is the owner code field (a password input, `autocomplete="off"`). The form carries a CSRF token, and its hash is stored. An approval needs the cookie, the token, a same-origin `Origin` if one is sent, and the owner code; a denial needs no code. The code is checked like the app sign-in: hashed, compared in constant time, and a wrong or missing code counts as a failed authentication. A wrong code shows the page again with a new CSRF token and issues nothing; the request stays open until it expires. The page is sent with:
   - a `Content-Security-Policy` that has `frame-ancestors 'none'` and limits `form-action` to this origin and the redirect target: its origin for `https` and loopback, its scheme (such as `cursor:`) for an app's own scheme;
   - `X-Frame-Options: DENY`, `Cache-Control: no-store` and `Referrer-Policy: same-origin`. With `no-referrer`, browsers send `Origin: null` when the form is submitted, and the decision would be refused.

   Nothing is issued without approval. A denial redirects with `error=access_denied`.

5. **Code.** The code lasts 2 minutes and works once. It is bound to the client, the redirect URI, the PKCE challenge and the resource, and only its hash is stored. The redirect carries `code`, `state` and `iss`. Replaying a used code revokes the connection it created.
6. **Tokens** (`POST /oauth/token`). The access token is an ordinary `mai_…` credential of the kind `connection`, valid for 1 hour. It works only at `/mcp`; RPC and the HTTP API refuse it. The refresh token, `mai_refresh_…`, lasts 90 days and rotates on every use. Reusing a rotated refresh token revokes the whole connection. Every token is stored as a SHA-256 hash, the responses carry `Cache-Control: no-store`, and no token is logged.
7. **Connections.** `GET /owner/connections` lists each connection: client name, client id, redirect host, scope, created and last used. `DELETE /owner/connections/:id` revokes one. Its access tokens stop working at once, its refresh tokens are deleted, and its sockets are closed. Both endpoints need a session.

The client ID metadata document (CIMD) flow is not implemented, and the metadata says `client_id_metadata_document_supported: false`; clients use dynamic registration (RFC 7591). A client that supports only CIMD or only pre-registered client ids cannot connect with OAuth; give it an API token if it accepts a header.

### Connecting a client

These steps were not tried against the real apps; the tests drive the same flow with their own client, with Claude, ChatGPT, Cursor and VS Code style redirect URIs.

- **Any OAuth client.** Give it `https://<worker host>/mcp`. Leave any OAuth client id and secret empty: the client registers itself. On the consent page check where the grant goes, keep `agent` (or choose `read`), enter the owner code, and approve.

- **Claude on the web or desktop.** In Settings → Connectors, choose _Add custom connector_, name it Mai, and enter `https://<worker host>/mcp`. Choose _Connect_; the consent page shows `claude.ai`. Revoke it later from the app or with `DELETE /owner/connections/:id`.
- **ChatGPT.** In developer mode, create a connector with `https://<worker host>/mcp` and OAuth authentication. The consent page shows `chatgpt.com`. ChatGPT needs the `iss` parameter on the redirect, which the server sends.
- **Cursor, VS Code, Codex and other desktop clients.** Add `https://<worker host>/mcp` as a remote (HTTP) server. They return to a loopback address or to their own scheme, and the consent page shows `a program on this computer` or the scheme.
- **Claude Code with a token.** Create an `agent` token from a session (`POST /owner/tokens` with `{ "name": "Claude Code", "scope": "agent" }`), then:

  ```sh
  claude mcp add --transport http mai https://<worker host>/mcp \
    --header "Authorization: Bearer mai_..."
  ```

  Claude Code can also use OAuth: add the server without the header and authenticate from `/mcp`. It returns to a loopback address.

## Decisions

- **One Durable Object for everything.** One owner, one SQLite database, one writer at a time: the Durable Object serializes writes, so transactions and the revision need no locks. The Worker stays thin so it can later route `/mcp` or an OAuth authorization server.
- **The phone's stores and migrations, unchanged.** `@mai/sqlite` runs on `@effect/sql-sqlite-do`. All migrations pass in workerd, and `test/storage.test.ts` checks that the server schema equals the fully migrated phone schema. Only `PRAGMA integrity_check` and `PRAGMA journal_mode` are refused by DO SQLite; the phone's analysis export uses them, and the server does not.
- **The contract is `@mai/api`.** RPC groups mirror the domain services with the same inputs, outputs and typed errors. Its client layers implement the same service tags (`Foods`, `MealEntries`, ...) over any RPC protocol, so the app can switch a layer, not its screens. Transport, authentication and authorization failures reach a client as the service's store error, with the original as `cause`.
- **No predefined foods.** A new database has no foods: every food was added by the owner in the app or by an agent over MCP. Migration `012-ordinary-foods` and the backup import both remove the old predefined foods (`origin: "app-default"`) that no meal entry uses, keep the used ones as ordinary foods, and fold their nutrition corrections into their values, so every day's totals stay the same. The import does it whatever client sends the file, because a phone database or backup from before brings the predefined foods back.
- **Scopes.** `read` < `agent` < `log` < `admin`. Each RPC is annotated with the scope it needs; an operation without one needs `admin`.
- **One write seam.** `Writes.run` wraps every write in one transaction, compares `total_changes()` before and after, and when rows changed bumps the revision in that transaction and runs the `WriteHooks`: `inTransaction` (the activity log) and `afterCommit` (notify sockets, write-confirmation push). The RPC middleware `RpcWriteSeam` sends every non-read operation through it, and so does the import.
- **Credentials.** Tokens are `mai_<id>_<secret>`. The server keeps the SHA-256 of the secret, compares it in constant time, and never logs it. Sessions and API tokens last until revoked (a phone's session ends when it signs out or is signed out in Settings → Account); OAuth connection access tokens last 1 hour. Revoking a credential closes its sockets.
- **An owner code, not an identity provider.** There is one owner, who does everything from the phone. A random code of 140 bits made once at setup signs the phone in and approves MCP connections, with no browser redirect and no third-party account. The server keeps only its SHA-256 as a Worker secret, so neither the repository, the deploy state nor the database holds the code. The code does not change with deploys; rotating it is deliberate (`owner-code --rotate`) and does not end existing sessions or connections.
- **Exact paths.** The Durable Object's router matches paths exactly: case-sensitive, no merging of duplicate slashes, no decoding of percent-escapes (only one trailing slash is ignored, as the RPC client posts to `/rpc/`). The Worker compares the same exact path, so `/Auth/owner-code`, `//auth/owner-code` and `/%61uth/owner-code` are not the sign-in routes; they are 404s.
- **No CORS.** The app and agents are not browsers, so the server sends no CORS headers.
- **Time zone.** The app reports its IANA zone (`PUT /owner/time-zone`); `EventTrackingTimeZone` reads it, so "today" follows the owner between Italy, Japan and New Zealand. Until one is reported, the server uses UTC.

## Sign-in

The app asks for the server address and the owner code, and sends one request:

```
POST <server>/auth/owner-code
{ "code": "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX", "deviceName": "<name>" }
```

The answer is `{ "token": "mai_...", "credential": { ... } }`: a `session` credential with the `admin` scope and `expiresAt: null`. It lasts until it is revoked: signing out on the phone (`POST /auth/logout`), or signing the device out in Settings → Account (`DELETE /owner/tokens/:id`). Revoking it closes its sockets and drops its push devices.

- **The code.** 28 characters of Crockford base32 in groups of four, 140 bits from a secure random source. The server ignores case, spaces and dashes, and reads `O` as `0` and `I` or `L` as `1`, so it can be typed on a phone or pasted from a password manager.
- **The check.** The server normalizes the code, hashes it with SHA-256 and compares the hash with `OWNER_CODE_HASH` in constant time. A wrong code, an empty one, or any code when no hash is set, answers `401` with `{ "_tag": "Unauthenticated" }` and counts as a failed authentication, so 20 in a minute block the address (see [Abuse limits](#abuse-limits)). `/auth/*` is also under the Worker's per-address `AUTH_THROTTLE`.
- **Rotation.** `pnpm --filter @mai/server owner-code --rotate` and a deploy replace the code. Sessions, API tokens and connections made with the old code keep working until they are revoked.

## Abuse limits

- **Token format.** A request whose `Authorization` header is not `Bearer mai_<20 hex>_<43 base64url>` gets `401 Unauthenticated` from the Worker and never reaches the Durable Object. On `POST /rpc` the answer is an RPC exit failing with `Unauthenticated`, as the Durable Object would send it.
- **Unauthenticated requests.** Every request without a well-formed bearer token counts against a per-address limit (`cf-connecting-ip`); over it, `429`. The machine-to-machine OAuth calls that MCP clients make, often from shared addresses, count against `OAUTH_THROTTLE`, 60 a minute per address and per class: discovery (the four well-known paths), registration, token, and unauthenticated `/mcp`. A registration storm therefore cannot use up the token budget. Everything else, including the browser steps `/oauth/authorize`, `/oauth/consent` and the sign-in, counts against `AUTH_THROTTLE`: 20 a minute. `/mcp` without a well-formed token gets the `401` OAuth challenge from the Worker.
- **OAuth registration.** Redirect URIs must be `https`, loopback `http`, or an app's own scheme; browser schemes such as `javascript:` and `data:` are refused (see [OAuth for MCP clients](#oauth-for-mcp-clients)). At most 20 unapproved clients exist at a time, each for 24 hours; a new one replaces the oldest. The Worker limits `/auth/*`, `/oauth/*` and `/.well-known/*` per address whatever `Authorization` header a request carries, and every free-text tool input has a length limit.
- **Failed authentication.** The Durable Object counts failed authentications per client address, which the Worker passes in `mai-client-address`. After 20 in a minute, every request from that address gets `429` until the minute ends, before its body is read. Addresses behind the same NAT share the count. Claude's requests come from Anthropic's shared egress addresses, so 20 failed authentications in a minute from them (an expired token retried by many clients, or someone else's attempts) would block the owner's Claude connection on that address until the minute ends. This is a known limit.
- **Body size.** 1 MiB, and 32 MiB for `/sync/import`. The Worker refuses a larger `content-length` and a body sent without one with `transfer-encoding`; the Durable Object counts the bytes it reads and stops at the same limits with `413`, whatever the headers say. A gzip import is decompressed up to 32 MiB, then refused with `400 ImportRejected`.
- **Sockets.** At most 4 open sockets per credential; opening a fifth closes the oldest with code `4002`. A socket whose credential has expired or been revoked is closed with code `4001` instead of receiving the next revision.

## Local development

Local development needs no Cloudflare account and no secrets.

```sh
cp apps/server/.env.example apps/server/.env
pnpm --filter @mai/server dev:local             # http://localhost:8787
```

`dev:local` runs `alchemy dev` (if port 8787 is taken, Alchemy serves on the next free port and prints it): the Worker and the Durable Object run in workerd on this machine, and Alchemy keeps its state in `apps/server/.alchemy` (git-ignored). In dev mode `DEV_LOGIN` is on, so:

```sh
curl -X POST localhost:8787/auth/dev-login \
  -H 'content-type: application/json' -d '{"deviceName":"Laptop"}'
```

returns a session token. The development login works only when `DEV_LOGIN` is set and `MAI_STAGE` is `dev` or `test`; it is refused in `prod`, `preview` and any other stage, and the stack never sets `DEV_LOGIN` outside `alchemy dev`. When `apps/server/.env` has an `OWNER_CODE_HASH`, `alchemy dev` passes it too, and the owner code signs in locally as well.

To load sample data, generate a backup and import it:

```sh
pnpm seed:nutrition -- --output /tmp/seed.json
curl -X POST localhost:8787/sync/import -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/octet-stream' --data-binary @/tmp/seed.json
```

Tests run the same Worker in workerd through Miniflare, with a fixed test owner code (`TestOwnerCode` in `test/harness.ts`) and Expo replaced by a stub (`ExpoFake`). `test/owner-code.test.ts` runs the owner-code script against files in a temporary directory. The test Durable Object `InspectableMaiData` takes its time from the test and records its alarm instead of scheduling it, so reminder tests set the clock and fire the alarm:

```sh
pnpm --filter @mai/server test
```

## Configuration and secrets

Set them in `apps/server/.env` (see [`.env.example`](./.env.example)) or in the environment of the deploy. The owner code itself is never stored anywhere but your password manager.

| Name                | Where            | Required | Meaning                                                                                                                                       |
| ------------------- | ---------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `OWNER_CODE_HASH`   | secret           | deploy   | SHA-256 (64 hex characters) of the owner code. Written by `pnpm --filter @mai/server owner-code`; never by hand. The deploy fails without it. |
| `EXPO_ACCESS_TOKEN` | secret           | no       | Expo push access token, needed when "Enhanced Security for Push Notifications" is on.                                                         |
| `MAI_STAGE`         | set by the stack |          | `prod`, `preview`, or `dev` under `alchemy dev`.                                                                                              |
| `DEV_LOGIN`         | set by the stack |          | `true` only under `alchemy dev`.                                                                                                              |
| `DATA`              | set by the stack |          | The `MaiData` Durable Object namespace (SQLite).                                                                                              |
| `AUTH_THROTTLE`     | set by the stack |          | Rate limit for requests without a well-formed bearer token: 20 a minute per IP address.                                                       |
| `OAUTH_THROTTLE`    | set by the stack |          | Rate limit for OAuth discovery, registration, token and unauthenticated `/mcp`: 60 a minute per IP address and class.                         |

Request bodies are limited to 1 MiB, and 32 MiB for `/sync/import`; see [Abuse limits](#abuse-limits).

## First setup

Once, before the first deploy:

```sh
cp apps/server/.env.example apps/server/.env    # if there is no .env yet
pnpm --filter @mai/server owner-code             # prints the owner code once
```

1. **Keep the code.** The script prints the owner code once and writes only its hash to `apps/server/.env` as `OWNER_CODE_HASH`. Save the code in a password manager right away; it cannot be shown again. Running the script again refuses to replace an existing hash; `--rotate` replaces it on purpose.
2. **Deploy** (below). Alchemy reads `OWNER_CODE_HASH` from `.env` and stores it as a Worker secret. Later deploys keep the same hash, so the code stays the same.
3. **Sign in on the phone.** Open Mai, enter the server address (`https://<worker host>`) and the owner code, and choose _Sign in_. The phone stays signed in until you sign it out.
4. **Upload the phone's data.** After the first sign-in the app offers to upload the data recorded on the phone before the server existed. Accept it once.
5. **Connect the Claude app.** In Claude, Settings → Connectors → _Add custom connector_, enter `https://<worker host>/mcp`, choose _Connect_, and approve on the consent page with the same owner code (see [Connecting a client](#connecting-a-client)).

Keep `apps/server/.env` on the machine you deploy from. If it is lost, run `owner-code --rotate`, save the new code and deploy again; existing sessions and connections keep working.

## Deploying

The stack follows the other Typeonce stacks: Alchemy v2, `Cloudflare.providers()`, the `admin` profile, and deploy state in the Cloudflare account (`Cloudflare.state()`).

```sh
pnpm --filter @mai/server plan            # what would change in prod
pnpm --filter @mai/server deploy:preview  # a workers.dev preview
pnpm --filter @mai/server deploy          # prod
```

Only the `prod` and `preview` stages deploy; any other stage fails before touching the account. A deploy without `OWNER_CODE_HASH` fails before touching the account; see [First setup](#first-setup). The first deploy creates the Worker, the `MaiData` SQLite class, the rate limits and the `OWNER_CODE_HASH` secret. Then sign in from the app with the owner code and upload the phone's data.
