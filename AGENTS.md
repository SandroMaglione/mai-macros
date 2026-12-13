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

## Server

`apps/server` is one Cloudflare Worker and one SQLite Durable Object (`MaiData`), declared in `apps/server/alchemy.run.ts`. See `apps/server/README.md` for local development, secrets and deploys.

- The Worker only checks request sizes, rate limits `/auth/*` and forwards to the Durable Object named `owner`. Everything else runs in the Durable Object as one Effect `HttpRouter`: RPC at `/rpc`, and the `MaiHttpApi` groups from `packages/api`.
- The server runs the same `packages/sqlite` stores and migrations as the phone, on `@effect/sql-sqlite-do`. Server-only tables start with `mai_server_` and have their own migrations in `apps/server/src/migrations.ts`. Never change a domain migration for the server.
- Add a domain operation as an `Rpc` in the matching `packages/api/src/rpc` group, annotated with its `RequiredScope` (`read`, `agent`, `log` or `admin`; unannotated means `admin`). Then add its client method and server handler. The RPC and client types fail until all three agree.
- Scopes rank `read` < `agent` < `log` < `admin`. Annotate an operation `agent` only when it adds data (entries, weights, water, events, foods) or edits rows a caller may own. Operations that rewrite history or change other data (food details, conversions, corrections, `Foods.editFoodPortionEverywhere`, prices, day mode, day plan, removing a day, imports) need `log` or higher. For `agent` callers the write seam also checks every changed row: see `apps/server/src/services/agent-policy.ts`.
- Each domain RPC group mirrors exactly one service: an `Rpc` named `<Service>.<operation>` for every public operation, and nothing else. `packages/api/src/rpc/mirrors.ts` fails to compile when a service gains an operation the group lacks, or the group has one the service lacks. Client layers (`Service.of`) and handler layers (`RpcGroup.of`) must list every operation too, so a new service operation fails typecheck until the contract, client and handler all have it. List a new mirrored service there.
- Every write to domain data goes through the `Writes` service (`apps/server/src/services/writes.ts`), which runs the write in one transaction, bumps the revision when rows changed, and runs the `WriteHooks`. RPCs reach it through the `RpcWriteSeam` middleware. The activity log and write-confirmation pushes are hooks there; add new side effects of writes as hooks, not in handlers.
- Undo depends on the server-only triggers `mai_server_capture_*`, which record every domain row change of a write in `mai_server_row_changes`. They are dropped before the migrations and recreated from the current columns at every start, so a new domain table or column is captured without server changes. `test/storage.test.ts` checks that these triggers are the only server objects on domain tables.
- The server features `ActivityLog`, `PushDevices` and `Reminders` (`packages/api/src/services`) are mirrored like the domain services, in `ServerRpcs`. An RPC that changes only server state (push devices, reminder settings, snoozes) is annotated `ServerStateOnly` and skips the write seam, so it creates no revision and no activity entry.
- The push notification payloads, category ids, action ids and the phone's setup steps are defined once in `packages/api/src/notifications.ts`. Change them there, and keep their `description` annotations complete: the phone is implemented from that file.
- Handlers read the caller from `CurrentCaller`. Server service implementations whose interface cannot require it read the `ActiveCaller` reference, which the RPC authentication sets. Credentials are opaque bearer tokens stored as SHA-256 hashes; never log a token or a request's `authorization` header.
- Server time comes from Effect's `Clock`; never read `Date.now()` in services. Reminders and push receipt checks run in the Durable Object alarm through the `Alarms` service. Tests use `InspectableMaiData` (`test/fixtures/inspectable-worker.ts`) to set the time and fire the alarm, and the `ExpoFake` in `test/harness.ts` stands in for Expo: no real push is sent in tests.
- `/mcp` is the MCP server for AI agents (`apps/server/src/mcp`), built with Effect `McpServer`, `Tool` and `Toolkit`. Tool schemas live in `packages/api/src/mcp`. Tools never get their own path to the stores: a write tool runs through `runToolWrite` (`src/mcp/tool-writes.ts`), which uses the `Writes` seam and stores the idempotent result. `/mcp` caps every caller at the `agent` scope, so the agent policy applies to all tool writes. A tool must never offer imports, resets, plans or targets, rewriting catalog foods, tokens, or changes to rows the caller did not write. Read tools go in `ReadTools`, write tools in `WriteTools`; a `read` caller only sees `ReadTools`. Dates and meals resolve through `OwnerDay` in the owner's time zone.
- The OAuth authorization server for MCP clients is `OAuthApi` and `ConnectionsApi` in `packages/api/src/http/oauth.ts`, with handlers in `apps/server/src/oauth`. Its tables are `mai_server_oauth_*`. Connection access tokens are credentials of the kind `connection`, valid only at `/mcp`; `authorize.ts` refuses them elsewhere. Keep every secret (codes, CSRF tokens, refresh tokens) stored as a hash. Keep redirect URIs to the allow-list in `src/oauth/config.ts`. Never offer `log` or `admin` on the consent page.
- Server tests bundle the Worker with rolldown and run it in workerd through Miniflare, without Cloudflare credentials. Never run `alchemy deploy`, `plan` or `destroy` from an agent session.

## Reference repos

Use `.repos/effect` to inspect Effect APIs.

Use `node_modules/@typeonce/effect-machine` (`AGENTS.md`, `ai-docs/`, `src/`) to inspect the installed effect-machine APIs when state machine implementation details are unclear. Its `AGENTS.md` is generated for the installed version; prefer it to the JSDoc examples in the `.d.ts` files.
