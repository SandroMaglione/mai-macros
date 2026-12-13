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
- Add a domain operation as an `Rpc` in the matching `packages/api/src/rpc` group, annotated with its `RequiredScope` (`read`, `log` or `admin`; unannotated means `admin`). Then add its client method and server handler. The RPC and client types fail until all three agree.
- Each domain RPC group mirrors exactly one service: an `Rpc` named `<Service>.<operation>` for every public operation, and nothing else. `packages/api/src/rpc/mirrors.ts` fails to compile when a service gains an operation the group lacks, or the group has one the service lacks. Client layers (`Service.of`) and handler layers (`RpcGroup.of`) must list every operation too, so a new service operation fails typecheck until the contract, client and handler all have it. List a new mirrored service there.
- Every write to domain data goes through the `Writes` service (`apps/server/src/services/writes.ts`), which runs the write in one transaction, bumps the revision when rows changed, and runs the `WriteHooks`. RPCs reach it through the `RpcWriteSeam` middleware. Add activity logs, undo or push as hooks there, not in handlers.
- Handlers read the caller from `CurrentCaller`. Credentials are opaque bearer tokens stored as SHA-256 hashes; never log a token or a request's `authorization` header.
- Server tests bundle the Worker with rolldown and run it in workerd through Miniflare, without Cloudflare credentials. Never run `alchemy deploy`, `plan` or `destroy` from an agent session.

## Reference repos

Use `.repos/effect` to inspect Effect APIs.

Use `node_modules/@typeonce/effect-machine` (`AGENTS.md`, `ai-docs/`, `src/`) to inspect the installed effect-machine APIs when state machine implementation details are unclear. Its `AGENTS.md` is generated for the installed version; prefer it to the JSDoc examples in the `.d.ts` files.
