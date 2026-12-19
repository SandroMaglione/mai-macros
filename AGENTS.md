## General coding rules

- Use `pnpm run verify` to verify implementation work.
- Prefer strict domain types over broad primitives when the domain shape is known.
- Prefer safe `effect` patterns over functions with `unsafe` in the name.
- When validation is needed, use Effect Schema decoding or encoding APIs and handle failures explicitly.
- Treat released local-first migrations as immutable distributed history. Put schema changes in a new/current migration instead of editing old migrations, unless the migration has not shipped yet.

## Project structure

This repository is a pnpm monorepo.

- Apps belong in `apps/*`: `apps/mobile` (the Expo app) and `apps/server` (the Cloudflare server).
- Reusable packages belong in `packages/*`.
- `packages/api` is the shared client and server contract, in Effect schemas: RPC groups that mirror the domain services, the HTTP API for auth, sync and owner settings, and client layers that implement the domain service tags.
- `packages/sqlite` keeps driver-specific entry points apart: `layers/sqlite-data` takes any `SqlClient`, `layers/react-native-sqlite` is the phone's driver.
- Custom oxlint rules live in `packages/oxc`.
- TypeScript-aware lint rules live in `packages/typed-lint`.

## State machines

State machines use `@typeonce/effect-machine`.

- Shared machines live in `packages/machines/src`. Mobile machines live in `apps/mobile/src/machines`, one module per screen or component, without React or React Native imports.
- Machines reach the app through Effect services: domain services, plus `Navigation`, `Dialogs` and `AppActivity` in `apps/mobile/src/machines/services`. Their mobile layers are combined in `MobileMachineLayer`.
- Components own a machine with `useMachine` from `apps/mobile/src/hooks/use-machine.ts`, read child machines with `useChildMachine`, and read projections such as `AtomMachine.can` with `useMachineValue`.
- Test machines with `MachineTest` from `@typeonce/effect-machine/testing` in `packages/machines/test` and `apps/mobile/test/machines`. `pnpm run machines:check` builds the devtools machine documents and fails on an invalid machine.

## Mobile client

The app is an online client of the server. It keeps no copy of the domain data and has no sync, merge or offline queue.

- Every domain service in the app is the remote client layer from `packages/api` (`RemoteServicesLayer`). `apps/mobile/src/lib/runtime-client.ts` wires it over a batched HTTP RPC protocol wrapped by the read cache. Never read or write domain data in the on-device database.
- The owner signs in with the owner code (`POST /auth/owner-code`). The session lasts until it is revoked. Sign-in, the stored session and the time zone report live in the `Session` service (`machines/services/session.ts`, layer in `lib/session-layer.ts`), driven by `SessionMachine`. The root layout owns that machine through the module-level `SessionMachineAtom`. Other components read it with `useSharedMachine`. The session token lives only in `expo-secure-store` and in memory as a `Redacted` value, and the typed owner code only in machine state as a `Redacted` value. Never log either.
- Live updates: `LiveConnection` (`lib/live-connection-layer.ts`) keeps `/sync/socket` open while the app is in the foreground, with reconnect backoff, and feeds each revision to the read cache. Screen machines reload through `reloadOnDataChange` from `machines/services/data-changes.ts`. A reload replaces loaded data only, never typed input such as a quantity or a name.
- Reads go through the read cache in `packages/api/src/client/read-cache.ts`. A cached answer for the current revision costs no request, an older one is shown at once and refreshed, and a write clears it. Add a screen's read as one combined, `read`-scoped RPC (see `NutritionViews`) or as concurrent calls, never as a chain of sequential calls.
- Show remote failures with `remoteFailureMessage` or `describeRemoteFailure` from `packages/api/src/client/failure.ts`. A failed write keeps what the user typed.
- `lib/legacy-device-database.ts` (`OnDeviceDatabase`) is the only code that opens the old on-device database, for the one-time "Upload this phone's data" flow. Keep it isolated so it can be removed.
- Development-only hooks for simulator runs, which need no taps: `EXPO_PUBLIC_DEV_AUTO_SIGN_IN=1` signs in for development at launch when no session is stored, and `EXPO_PUBLIC_DEV_UPLOAD_DEVICE_DATA=1` then opens the upload with it confirmed (`mai://device-data?confirm=1` does the same, but iOS asks before opening a link from `simctl openurl`). `EXPO_PUBLIC_DEV_OPEN_SCREEN` opens a screen after the session is restored or the development sign-in finishes, for screenshots without taps: `activity`, `account`, `settings`, `plans`, `new-plan`, `foods`, `new-food`, `events`, `week`, `month`, `weight`, `intake`, `maintenance`, `week:YYYY-MM-DD`, `day:YYYY-MM-DD`, `day-details:YYYY-MM-DD`, `meal:YYYY-MM-DD:<meal id>`, `meal-details:YYYY-MM-DD:<meal id>`, `food:<food id>`, `plan:<plan id>` or `tracker:<tracker id>`. On iOS the same value can be passed as a launch argument without restarting Metro: `xcrun simctl launch <device> app.mai.mobile -devOpenScreen week`. All of them work only when `__DEV__` is true.

## Server

`apps/server` is one Cloudflare Worker and one SQLite Durable Object (`MaiData`), declared in `apps/server/alchemy.run.ts`. See `apps/server/README.md` for local development, secrets and deploys.

- The Worker only checks request sizes, rate limits `/auth/*` and forwards to the Durable Object named `owner`. Everything else runs in the Durable Object as one Effect `HttpRouter`: RPC at `/rpc`, and the `MaiHttpApi` groups from `packages/api`.
- The server runs the same `packages/sqlite` stores and migrations as the phone, on `@effect/sql-sqlite-do`. Server-only tables start with `mai_server_` and have their own migrations in `apps/server/src/migrations.ts`. Never change a domain migration for the server.
- Add a domain operation as an `Rpc` in the matching `packages/api/src/rpc` group, annotated with its `RequiredScope` (`read`, `agent`, `log` or `admin`; unannotated means `admin`). Then add its client method and server handler. The RPC and client types fail until all three agree.
- Scopes rank `read` < `agent` < `log` < `admin`. Annotate an operation `agent` only when it adds data (entries, weights, tracker entries, foods) or edits rows a caller may own. Operations that rewrite history or change other data (food details, conversions, `Foods.editFoodPortionEverywhere`, prices, day mode, day plan, removing a day, imports) need `log` or higher. For `agent` callers the write seam also checks every changed row: see `apps/server/src/services/agent-policy.ts`.
- Each domain RPC group mirrors exactly one service: an `Rpc` named `<Service>.<operation>` for every public operation, and nothing else. `packages/api/src/rpc/mirrors.ts` fails to compile when a service gains an operation the group lacks, or the group has one the service lacks. Client layers (`Service.of`) and handler layers (`RpcGroup.of`) must list every operation too, so a new service operation fails typecheck until the contract, client and handler all have it. List a new mirrored service there.
- Every write to domain data goes through the `Writes` service (`apps/server/src/services/writes.ts`), which runs the write in one transaction, bumps the revision when rows changed, and runs the `WriteHooks`. RPCs reach it through the `RpcWriteSeam` middleware. The activity log and write-confirmation pushes are hooks there; add new side effects of writes as hooks, not in handlers.
- Undo depends on the server-only triggers `mai_server_capture_*`, which record every domain row change of a write in `mai_server_row_changes`. They are dropped before the migrations and recreated from the current columns at every start, so a new domain table or column is captured without server changes. `test/storage.test.ts` checks that these triggers are the only server objects on domain tables.
- The server features `ActivityLog`, `PushDevices` and `Reminders` (`packages/api/src/services`) are mirrored like the domain services, in `ServerRpcs`. An RPC that changes only server state (push devices, reminder settings, snoozes) is annotated `ServerStateOnly` and skips the write seam, so it creates no revision and no activity entry.
- The push notification payloads, category ids, action ids and the phone's setup steps are defined once in `packages/api/src/notifications.ts`. Change them there, and keep their `description` annotations complete: the phone is implemented from that file.
- Handlers read the caller from `CurrentCaller`. Server service implementations whose interface cannot require it read the `ActiveCaller` reference, which the RPC authentication sets. Credentials are opaque bearer tokens stored as SHA-256 hashes; never log a token, an owner code or a request's `authorization` header.
- The owner code is the only sign-in. The server holds only its SHA-256 hash, the secret binding `OWNER_CODE_HASH`, which `pnpm --filter @mai/server owner-code` creates once (see the server README's "First setup"). `OwnerCode.verify` (`src/services/owner-code.ts`) checks a code in constant time and counts a wrong one as a failed authentication. It signs the phone in (`POST /auth/owner-code`) and approves MCP connections on the OAuth consent page.
- Server time comes from Effect's `Clock`; never read `Date.now()` in services. Reminders and push receipt checks run in the Durable Object alarm through the `Alarms` service. Tests use `InspectableMaiData` (`test/fixtures/inspectable-worker.ts`) to set the time and fire the alarm, and the `ExpoFake` in `test/harness.ts` stands in for Expo: no real push is sent in tests.
- `/mcp` is the MCP server for AI agents (`apps/server/src/mcp`), built with Effect `McpServer`, `Tool` and `Toolkit`. Tool schemas live in `packages/api/src/mcp`. Tools never get their own path to the stores: a write tool runs through `runToolWrite` (`src/mcp/tool-writes.ts`), which uses the `Writes` seam and stores the idempotent result. `/mcp` caps every caller at the `agent` scope, so the agent policy applies to all tool writes. A tool must never offer imports, resets, rewriting catalog foods, tokens, or changes to rows the caller did not write, with one exception: the plan tools (`list_plans`, `create_plan`, `edit_plan`, `set_day_plan` in `src/mcp/plans.ts`) may create and edit plans and targets, change the active plan, and put a plan on a day, moving the day's entries to the new plan's meals. `end_tracker_period` (`src/mcp/trackers.ts`) may also end an ongoing tracker period the owner recorded; `endsPeriod` in `agent-policy.ts` lets it change only `ongoing` and `end_date_key`. `planToolAllows` in `src/services/agent-policy.ts` lets those operations change only the plan rows, the plan of a day and the meal of an entry; every other column stays the owner's. Read tools go in `ReadTools`, write tools in `WriteTools`; a `read` caller only sees `ReadTools`. Dates and meals resolve through `OwnerDay` in the owner's time zone.
- The OAuth authorization server for MCP clients is `OAuthApi` and `ConnectionsApi` in `packages/api/src/http/oauth.ts`, with handlers in `apps/server/src/oauth`. Its tables are `mai_server_oauth_*`. Connection access tokens are credentials of the kind `connection`, valid only at `/mcp`; `authorize.ts` refuses them elsewhere. Keep every secret (codes, CSRF tokens, refresh tokens) stored as a hash. Redirect URIs follow the rule in `src/oauth/redirect-uris.ts` (`https`, loopback `http`, or an app's own scheme, never a scheme the browser runs itself); there is no allow-list of clients, so the consent page must keep showing where the grant goes. Never offer `log` or `admin` on the consent page, and never approve without the owner code (only a `dev`/`test` server with the development login and no hash skips it).
- Server tests bundle the Worker with rolldown and run it in workerd through Miniflare, without Cloudflare credentials. Run `alchemy deploy` only when the owner asked for that deploy, and never run `destroy`. Unset `CI` for Alchemy, since with it Alchemy ignores the `admin` profile. Alchemy stays pinned to `2.0.0-beta.87`, because the account's shared Cloudflare state store is at v8 and other stacks use it. Never upgrade that store with `alchemy state bootstrap`.

## Reference repos

Use `.repos/effect` to inspect Effect APIs.

Use `node_modules/@typeonce/effect-machine` (`AGENTS.md`, `ai-docs/`, `src/`) to inspect the installed effect-machine APIs when state machine implementation details are unclear. Its `AGENTS.md` is generated for the installed version; prefer it to the JSDoc examples in the `.d.ts` files.
