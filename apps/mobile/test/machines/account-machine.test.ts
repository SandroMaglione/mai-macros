import { describe, expect, it } from "@effect/vitest";
import { Caller, CredentialId } from "@mai/api/caller";
import { ConnectionId } from "@mai/api/http/oauth";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Option, Queue, Stream } from "effect";

import {
  AccountEvents,
  AccountMachine,
  AccountStates,
} from "@/machines/account-machine";
import {
  Account,
  AccountFailure,
  ConnectionSummary,
  CredentialSummary,
  IssuedCredential,
  OwnerProfile,
} from "@/machines/services/account";
import type { ApiScope, ConnectionStatus } from "@/machines/services/account";
import { AppActivity } from "@/machines/services/app-activity";

const _phoneId = CredentialId.make("phone0001");
const _agentId = CredentialId.make("agent0001");

const _assistantId = ConnectionId.make("a1b2c3d4e5f6a7b8c9d0");
const _notebookId = ConnectionId.make("0f1e2d3c4b5a69788796");

const _app = (options: {
  readonly id: ConnectionId;
  readonly clientName: string;
  readonly scope: "agent" | "read";
}) =>
  new ConnectionSummary({
    ...options,
    clientId: `client-${options.id}`,
    redirectHost: "assistant.example.com",
    createdAt: 1_000,
    lastUsedAt: null,
  });

const _credential = (options: {
  readonly id: CredentialId;
  readonly name: string;
  readonly scope: ApiScope;
  readonly kind: "session" | "token";
}) =>
  new CredentialSummary({
    ...options,
    createdAt: 100,
    lastUsedAt: null,
    expiresAt: null,
  });

const _profile = new OwnerProfile({
  caller: new Caller({
    id: _phoneId,
    kind: "session",
    name: "iPhone",
    scope: "admin",
  }),
  timeZone: null,
});

interface AccountLog {
  credentials: CredentialSummary[];
  readonly created: { readonly name: string; readonly scope: ApiScope }[];
  readonly revoked: string[];
  failNextWrite: boolean;
  apps: ConnectionSummary[];
  readonly disconnected: string[];
  failNextDisconnect: boolean;
}

const _accountLayer = ({
  activations = Stream.never,
  log,
  connection,
}: {
  readonly activations?: Stream.Stream<void>;
  readonly log: AccountLog;
  readonly connection: Stream.Stream<ConnectionStatus>;
}) =>
  Layer.mergeAll(
    Layer.succeed(AppActivity, { activations }),
    Layer.succeed(Account, {
      serverUrl: Effect.succeed("https://mai.example.com"),
      profile: Effect.succeed(_profile),
      credentials: Effect.sync(() => [...log.credentials]),
      createToken: (input) =>
        Effect.suspend(() => {
          if (log.failNextWrite) {
            log.failNextWrite = false;
            return Effect.fail(
              new AccountFailure({ message: "No connection. Try again." })
            );
          }
          log.created.push(input);
          const credential = _credential({
            id: CredentialId.make("token0001"),
            kind: "token",
            name: input.name,
            scope: input.scope,
          });
          log.credentials = [...log.credentials, credential];
          return Effect.succeed(
            new IssuedCredential({ token: "mai_token0001_secret", credential })
          );
        }),
      revoke: (id) =>
        Effect.sync(() => {
          log.revoked.push(id);
          log.credentials = log.credentials.filter(
            (credential) => credential.id !== id
          );
        }),
      connectedApps: Effect.sync(() => [...log.apps]),
      disconnectApp: (id) =>
        Effect.suspend(() => {
          if (log.failNextDisconnect) {
            log.failNextDisconnect = false;
            return Effect.fail(
              new AccountFailure({
                message: "No connection. Mai cannot reach the server.",
              })
            );
          }
          log.disconnected.push(id);
          log.apps = log.apps.filter((app) => app.id !== id);
          return Effect.void;
        }),
      connection,
    })
  );

const _log = (): AccountLog => ({
  credentials: [
    _credential({
      id: _phoneId,
      kind: "session",
      name: "iPhone",
      scope: "admin",
    }),
    _credential({ id: _agentId, kind: "token", name: "Agent", scope: "read" }),
  ],
  created: [],
  revoked: [],
  failNextWrite: false,
  apps: [
    _app({ id: _assistantId, clientName: "Pocket Assistant", scope: "agent" }),
    _app({ id: _notebookId, clientName: "Meal Notebook", scope: "read" }),
  ],
  disconnected: [],
  failNextDisconnect: false,
});

const _readyApps = (state: Parameters<typeof AccountStates.get>[0]) =>
  Option.map(AccountStates.get(state, "Open.Ready"), (value) => ({
    apps: value.apps.map(({ clientName }) => clientName),
    appsNotice: value.appsNotice,
  }));

describe("AccountMachine", () => {
  it.effect("explores the account protocol", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(AccountMachine, {
        events: [
          AccountEvents.Retry(),
          AccountEvents.StartToken(),
          AccountEvents.CancelToken(),
          AccountEvents.StartToken(),
          AccountEvents.ChangeTokenName({ name: "Laptop" }),
          AccountEvents.CreateToken(),
          AccountEvents.DismissToken(),
          AccountEvents.RevokeToken({ credentialId: _agentId }),
          AccountEvents.CancelRevoke(),
          AccountEvents.RevokeToken({ credentialId: _agentId }),
          AccountEvents.ConfirmRevoke(),
          AccountEvents.AskDisconnect({ connectionId: _assistantId }),
          AccountEvents.CancelDisconnect(),
          AccountEvents.AskDisconnect({ connectionId: _assistantId }),
          AccountEvents.ConfirmDisconnect(),
        ],
      });

      yield* MachineTest.verify(AccountMachine, trace);
    })
  );

  it.live(
    "shows the account, follows the connection and creates a token once",
    () => {
      const log = _log();
      return Effect.gen(function* () {
        const connection = yield* Queue.unbounded<ConnectionStatus>();

        yield* Effect.gen(function* () {
          const account = yield* LocalMachine.start(AccountMachine);
          const ready = yield* Machine.waitFor(account, ({ state }) =>
            AccountStates.matches(state, "Open.Ready.Idle")
          );

          expect(
            Option.map(
              AccountStates.get(ready.state, "Open.Ready"),
              (value) => ({
                serverUrl: value.serverUrl,
                credentials: value.credentials.map(({ name }) => name),
              })
            )
          ).toEqual(
            Option.some({
              serverUrl: "https://mai.example.com",
              credentials: ["iPhone", "Agent"],
            })
          );

          yield* Queue.offer(connection, "Live");
          yield* Machine.waitFor(account, ({ state }) =>
            Option.exists(
              AccountStates.get(state, "Open"),
              (open) => open.connection === "Live"
            )
          );

          const blank = yield* Machine.can(
            AccountMachine,
            ready.state,
            AccountEvents.CreateToken()
          );
          expect(blank).toBe(false);

          yield* account.send(AccountEvents.StartToken());
          yield* account.send(
            AccountEvents.ChangeTokenName({ name: " Laptop " })
          );
          yield* account.send(AccountEvents.ChangeTokenScope({ scope: "log" }));
          yield* account.send(AccountEvents.CreateToken());
          const created = yield* Machine.waitFor(account, ({ state }) =>
            AccountStates.matches(state, "Open.Ready.Created")
          );

          expect(log.created).toEqual([{ name: "Laptop", scope: "log" }]);
          expect(
            Option.map(
              AccountStates.get(created.state, "Open.Ready.Created"),
              (value) => value.token
            )
          ).toEqual(Option.some("mai_token0001_secret"));

          yield* account.send(AccountEvents.DismissToken());
          const dismissed = yield* Machine.waitFor(account, ({ state }) =>
            AccountStates.matches(state, "Open.Ready.Idle")
          );
          expect(
            Option.isNone(
              AccountStates.get(dismissed.state, "Open.Ready.Created")
            )
          ).toBe(true);
          expect(
            Option.map(
              AccountStates.get(dismissed.state, "Open.Ready"),
              (value) => value.credentials.map(({ name }) => name)
            )
          ).toEqual(Option.some(["iPhone", "Agent", "Laptop"]));
        }).pipe(
          Effect.provide(
            _accountLayer({ log, connection: Stream.fromQueue(connection) })
          )
        );
      }).pipe(Effect.scoped);
    }
  );

  it.live("keeps the typed name when creating a token fails", () => {
    const log = _log();
    log.failNextWrite = true;
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );
      yield* account.send(AccountEvents.StartToken());
      yield* account.send(AccountEvents.ChangeTokenName({ name: "Laptop" }));
      yield* account.send(AccountEvents.CreateToken());
      const failed = yield* Machine.waitFor(account, ({ state }) =>
        Option.exists(
          AccountStates.get(state, "Open.Ready"),
          (value) => value.notice !== null
        )
      );

      expect(
        Option.map(AccountStates.get(failed.state, "Open.Ready"), (value) => ({
          notice: value.notice,
          tokenName: value.tokenName,
        }))
      ).toEqual(
        Option.some({
          notice: "No connection. Try again.",
          tokenName: "Laptop",
        })
      );
      expect(AccountStates.matches(failed.state, "Open.Ready.Composing")).toBe(
        true
      );
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live("revokes a credential only after it is confirmed", () => {
    const log = _log();
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      yield* account.send(
        AccountEvents.RevokeToken({ credentialId: _agentId })
      );
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.ConfirmingRevoke")
      );
      yield* account.send(AccountEvents.CancelRevoke());
      const kept = yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      expect(log.revoked).toEqual([]);
      expect(
        Option.map(AccountStates.get(kept.state, "Open.Ready"), (value) =>
          value.credentials.map(({ name }) => name)
        )
      ).toEqual(Option.some(["iPhone", "Agent"]));
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live(
    "shows an app connected while away when the app becomes active, keeping the typed name",
    () => {
      const log = _log();
      return Effect.gen(function* () {
        const activations = yield* Queue.unbounded<void>();

        yield* Effect.gen(function* () {
          const account = yield* LocalMachine.start(AccountMachine);
          yield* Machine.waitFor(account, ({ state }) =>
            AccountStates.matches(state, "Open.Ready.Idle")
          );
          yield* account.send(AccountEvents.StartToken());
          yield* account.send(
            AccountEvents.ChangeTokenName({ name: "Laptop" })
          );

          log.apps = [
            ...log.apps,
            _app({
              id: ConnectionId.make("99887766554433221100"),
              clientName: "Kitchen Helper",
              scope: "agent",
            }),
          ];
          yield* Queue.offer(activations, undefined);
          const refreshed = yield* Machine.waitFor(account, ({ state }) =>
            Option.exists(
              AccountStates.get(state, "Open.Ready"),
              (value) => value.apps.length === 3
            )
          );

          expect(
            Option.map(
              AccountStates.get(refreshed.state, "Open.Ready"),
              (value) => ({
                apps: value.apps.map(({ clientName }) => clientName),
                tokenName: value.tokenName,
              })
            )
          ).toEqual(
            Option.some({
              apps: ["Pocket Assistant", "Meal Notebook", "Kitchen Helper"],
              tokenName: "Laptop",
            })
          );
          expect(
            AccountStates.matches(refreshed.state, "Open.Ready.Composing")
          ).toBe(true);
        }).pipe(
          Effect.provide(
            _accountLayer({
              activations: Stream.fromQueue(activations),
              log,
              connection: Stream.never,
            })
          )
        );
      }).pipe(Effect.scoped);
    }
  );

  it.live("revokes another credential but never this phone's own", () => {
    const log = _log();
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      const ready = yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      expect(
        yield* Machine.can(
          AccountMachine,
          ready.state,
          AccountEvents.RevokeToken({ credentialId: _phoneId })
        )
      ).toBe(false);

      yield* account.send(
        AccountEvents.RevokeToken({ credentialId: _agentId })
      );
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.ConfirmingRevoke")
      );
      yield* account.send(AccountEvents.ConfirmRevoke());
      const revoked = yield* Machine.waitFor(
        account,
        ({ state }) =>
          AccountStates.matches(state, "Open.Ready.Idle") &&
          log.revoked.length === 1
      );

      expect(log.revoked).toEqual([_agentId]);
      expect(
        Option.map(AccountStates.get(revoked.state, "Open.Ready"), (value) =>
          value.credentials.map(({ name }) => name)
        )
      ).toEqual(Option.some(["iPhone"]));
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live("lists the connected apps next to the tokens", () => {
    const log = _log();
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      const ready = yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      expect(_readyApps(ready.state)).toEqual(
        Option.some({
          apps: ["Pocket Assistant", "Meal Notebook"],
          appsNotice: null,
        })
      );
      expect(
        Option.map(AccountStates.get(ready.state, "Open.Ready"), (value) =>
          value.credentials.map(({ name }) => name)
        )
      ).toEqual(Option.some(["iPhone", "Agent"]));
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live("shows no apps when none are connected", () => {
    const log = _log();
    log.apps = [];
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      const ready = yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      expect(_readyApps(ready.state)).toEqual(
        Option.some({ apps: [], appsNotice: null })
      );
      expect(
        yield* Machine.can(
          AccountMachine,
          ready.state,
          AccountEvents.AskDisconnect({ connectionId: _assistantId })
        )
      ).toBe(false);
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live("disconnects an app only after the confirmation", () => {
    const log = _log();
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      yield* account.send(
        AccountEvents.AskDisconnect({ connectionId: _assistantId })
      );
      const confirming = yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.ConfirmingDisconnect")
      );
      expect(
        Option.map(
          AccountStates.get(
            confirming.state,
            "Open.Ready.ConfirmingDisconnect"
          ),
          (value) => value.connectionId
        )
      ).toEqual(Option.some(_assistantId));
      expect(log.disconnected).toEqual([]);

      yield* account.send(AccountEvents.ConfirmDisconnect());
      const done = yield* Machine.waitFor(
        account,
        ({ state }) =>
          AccountStates.matches(state, "Open.Ready.Idle") &&
          log.disconnected.length === 1
      );

      expect(log.disconnected).toEqual([_assistantId]);
      expect(_readyApps(done.state)).toEqual(
        Option.some({ apps: ["Meal Notebook"], appsNotice: null })
      );
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live("keeps the app connected when the confirmation is cancelled", () => {
    const log = _log();
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      yield* account.send(
        AccountEvents.AskDisconnect({ connectionId: _notebookId })
      );
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.ConfirmingDisconnect")
      );
      yield* account.send(AccountEvents.CancelDisconnect());
      const cancelled = yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      expect(log.disconnected).toEqual([]);
      expect(_readyApps(cancelled.state)).toEqual(
        Option.some({
          apps: ["Pocket Assistant", "Meal Notebook"],
          appsNotice: null,
        })
      );
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

  it.live("explains a failed disconnect and keeps the app listed", () => {
    const log = _log();
    log.failNextDisconnect = true;
    return Effect.gen(function* () {
      const account = yield* LocalMachine.start(AccountMachine);
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.Idle")
      );

      yield* account.send(
        AccountEvents.AskDisconnect({ connectionId: _assistantId })
      );
      yield* Machine.waitFor(account, ({ state }) =>
        AccountStates.matches(state, "Open.Ready.ConfirmingDisconnect")
      );
      yield* account.send(AccountEvents.ConfirmDisconnect());
      const failed = yield* Machine.waitFor(account, ({ state }) =>
        Option.exists(
          AccountStates.get(state, "Open.Ready"),
          (value) => value.appsNotice !== null
        )
      );

      expect(AccountStates.matches(failed.state, "Open.Ready.Idle")).toBe(true);
      expect(log.disconnected).toEqual([]);
      expect(_readyApps(failed.state)).toEqual(
        Option.some({
          apps: ["Pocket Assistant", "Meal Notebook"],
          appsNotice: "No connection. Mai cannot reach the server.",
        })
      );
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });
});
