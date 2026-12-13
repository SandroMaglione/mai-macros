import { describe, expect, it } from "@effect/vitest";
import { Caller, CredentialId } from "@mai/api/caller";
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
  CredentialSummary,
  IssuedCredential,
  OwnerProfile,
} from "@/machines/services/account";
import type { ApiScope, ConnectionStatus } from "@/machines/services/account";

const _phoneId = CredentialId.make("phone0001");
const _agentId = CredentialId.make("agent0001");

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
}

const _accountLayer = ({
  log,
  connection,
}: {
  readonly log: AccountLog;
  readonly connection: Stream.Stream<ConnectionStatus>;
}) =>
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
    connection,
  });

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
});

describe("AccountMachine", () => {
  it.effect("explores the account protocol", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(AccountMachine, {
        events: [
          AccountEvents.Retry(),
          AccountEvents.ChangeTokenName({ name: "Laptop" }),
          AccountEvents.CreateToken(),
          AccountEvents.DismissToken(),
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
    }).pipe(
      Effect.provide(_accountLayer({ log, connection: Stream.never })),
      Effect.scoped
    );
  });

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
});
