import { describe, expect, it } from "@effect/vitest";
import {
  ActivityEntry,
  ActivityId,
  ActivityNotFound,
  ActivityPage,
  UndidActivity,
  UndoRefused,
} from "@mai/api/activity";
import type { UndoRefusalReason } from "@mai/api/activity";
import { Caller, CredentialId } from "@mai/api/caller";
import { ServerFailure } from "@mai/api/errors";
import { ConnectionId } from "@mai/api/http/oauth";
import { ActivityLog } from "@mai/api/services/activity-log";
import { Domain } from "@mai/nutrition";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, HashSet, Layer, Option, Queue, Stream } from "effect";

import { UndoRefusalMessage, actorLabel } from "@/lib/activity-labels";
import {
  ActivityEvents,
  ActivityMachine,
  ActivityPageSize,
  ActivityStates,
} from "@/machines/activity-machine";
import {
  Account,
  ConnectionSummary,
  CredentialSummary,
  OwnerProfile,
} from "@/machines/services/account";
import { DataChanges } from "@/machines/services/data-changes";

const _phoneId = CredentialId.make("phone0001");
const _scriptId = CredentialId.make("script001");
const _assistantId = CredentialId.make("a1b2c3d4e5f6a7b8c9d0");

const _baseTime = new Date(2026, 11, 13, 8, 0).getTime();

const _entry = (id: number) =>
  new ActivityEntry({
    id: ActivityId.make(id),
    at: _baseTime + id * 60_000,
    actor:
      id % 3 === 0
        ? {
            _tag: "Token",
            credentialId: _assistantId,
            name: "Pocket Assistant",
            scope: "agent",
          }
        : id % 3 === 1
          ? { _tag: "Session", credentialId: _phoneId, name: "Test Phone" }
          : {
              _tag: "Token",
              credentialId: _scriptId,
              name: "Kitchen script",
              scope: "log",
            },
    operation: "MealEntries.create",
    summary: {
      _tag: "MealLogged",
      dateKey: Domain.DateKey.make("2026-12-13"),
      mealId: Domain.MealId.make("lunch"),
      mealName: "Lunch",
      itemCount: 3,
      energyKcal: 600 + id,
      estimatedCount: 1,
      unknownEnergyCount: 0,
      repeatedFromDateKey: null,
    },
    undo: { _tag: "UndoAvailable" },
  });

interface FakeLog {
  entries: ActivityEntry[];
  failList: boolean;
  refusal: UndoRefusalReason | "missing" | null;
  readonly undone: number[];
}

const _fakeLog = (count: number): FakeLog => ({
  entries: Array.from({ length: count }, (_, index) => _entry(count - index)),
  failList: false,
  refusal: null,
  undone: [],
});

const _undoInLog = ({
  log,
  activityId,
}: {
  readonly log: FakeLog;
  readonly activityId: ActivityId;
}) => {
  const target = log.entries.find((entry) => entry.id === activityId);
  const newest = log.entries[0];
  if (
    target === undefined ||
    newest === undefined ||
    target.summary._tag === "Undone"
  ) {
    return Option.none<UndidActivity>();
  }
  const undoId = ActivityId.make(newest.id + 1);
  const undone = new ActivityEntry({
    ...target,
    undo: { _tag: "Undone", undoneBy: undoId },
  });
  log.entries = [
    new ActivityEntry({
      id: undoId,
      at: newest.at + 60_000,
      actor: { _tag: "Session", credentialId: _phoneId, name: "Test Phone" },
      operation: "ActivityLog.undo",
      summary: {
        _tag: "Undone",
        undoneActivityId: target.id,
        undoneOperation: target.operation,
        undoneSummary: target.summary,
      },
      undo: { _tag: "UndoAvailable" },
    }),
    ...log.entries.map((entry) => (entry.id === target.id ? undone : entry)),
  ];
  return Option.some(new UndidActivity({ undone, undoActivityId: undoId }));
};

const _connection = ({
  id,
  name,
}: {
  readonly id: CredentialId;
  readonly name: string;
}) =>
  new ConnectionSummary({
    id: ConnectionId.make(id),
    clientId: `client-${id}`,
    clientName: name,
    redirectHost: "assistant.example.com",
    scope: "agent",
    createdAt: 1_000,
    lastUsedAt: null,
  });

const _layer = ({
  log,
  changes,
  connections = [_connection({ id: _assistantId, name: "Pocket Assistant" })],
}: {
  readonly log: FakeLog;
  readonly changes: Stream.Stream<void>;
  readonly connections?: ConnectionSummary[];
}) =>
  Layer.mergeAll(
    Layer.mock(ActivityLog, {
      list: ({ input }) =>
        Effect.suspend(() => {
          if (log.failList) {
            return Effect.fail(
              new ServerFailure({ message: "The server could not be reached." })
            );
          }
          const older = log.entries.filter(
            (entry) =>
              input.before === undefined ||
              input.before === null ||
              entry.id < input.before
          );
          const page = older.slice(0, input.limit ?? 50);
          const last = page.at(-1);
          return Effect.succeed(
            new ActivityPage({
              entries: page,
              nextBefore:
                last === undefined || older.length === page.length
                  ? null
                  : last.id,
            })
          );
        }),
      undo: ({ input }) =>
        Effect.suspend(
          (): Effect.Effect<UndidActivity, ActivityNotFound | UndoRefused> => {
            const refusal = log.refusal;
            if (refusal === "missing") {
              return Effect.fail(
                new ActivityNotFound({ activityId: input.activityId })
              );
            }
            if (refusal !== null) {
              return Effect.fail(
                new UndoRefused({
                  activityId: input.activityId,
                  reason: refusal,
                  message: "Refused by the server.",
                  conflicts: [],
                })
              );
            }
            log.undone.push(input.activityId);
            return Option.match(
              _undoInLog({ log, activityId: input.activityId }),
              {
                onNone: () =>
                  Effect.fail(
                    new ActivityNotFound({ activityId: input.activityId })
                  ),
                onSome: Effect.succeed,
              }
            );
          }
        ),
    }),
    Layer.mock(Account, {
      profile: Effect.succeed(
        new OwnerProfile({
          caller: new Caller({
            id: _phoneId,
            kind: "session",
            name: "Test Phone",
            scope: "admin",
          }),
          timeZone: null,
        })
      ),
      credentials: Effect.succeed([
        new CredentialSummary({
          id: _scriptId,
          kind: "token",
          name: "Kitchen script",
          scope: "log",
          createdAt: 1_000,
          lastUsedAt: null,
          expiresAt: null,
        }),
      ]),
      connectedApps: Effect.sync(() => [...connections]),
    }),
    Layer.succeed(DataChanges, { changes })
  );

const _ready = (state: Parameters<typeof ActivityStates.get>[0]) =>
  ActivityStates.get(state, "Ready").pipe(Option.getOrThrow);

const _ids = (state: Parameters<typeof ActivityStates.get>[0]) =>
  _ready(state).entries.map((entry) => entry.id);

describe("ActivityMachine", () => {
  it.effect("explores the activity protocol", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(ActivityMachine, {
        events: [
          ActivityEvents.Retry(),
          ActivityEvents.LoadMore(),
          ActivityEvents.Undo({ activityId: ActivityId.make(1) }),
        ],
      });

      yield* MachineTest.verify(ActivityMachine, trace);
    })
  );

  it.live("shows the newest page with who wrote each entry", () => {
    const log = _fakeLog(45);
    return Effect.gen(function* () {
      const activity = yield* LocalMachine.start(ActivityMachine);
      const ready = yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Ready.Idle")
      );
      const value = _ready(ready.state);

      expect(value.entries).toHaveLength(ActivityPageSize);
      expect(_ids(ready.state)[0]).toBe(45);
      expect(value.nextBefore).toBe(16);
      expect(
        value.entries
          .slice(0, 3)
          .map((entry) =>
            actorLabel({ actor: entry.actor, identity: value.identity })
          )
      ).toEqual([
        { name: "Pocket Assistant", kind: "connected app" },
        { name: "Kitchen script", kind: "API token" },
        { name: "This phone", kind: null },
      ]);
    }).pipe(
      Effect.provide(_layer({ log, changes: Stream.never })),
      Effect.scoped
    );
  });

  it.live("loads older pages until the end of the log", () => {
    const log = _fakeLog(45);
    return Effect.gen(function* () {
      const activity = yield* LocalMachine.start(ActivityMachine);
      yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Ready.Idle")
      );

      yield* activity.send(ActivityEvents.LoadMore());
      const all = yield* Machine.waitFor(
        activity,
        ({ state }) =>
          ActivityStates.matches(state, "Ready.Idle") &&
          _ready(state).entries.length === 45
      );

      expect(_ids(all.state)).toEqual(
        Array.from({ length: 45 }, (_, index) => 45 - index)
      );
      expect(_ready(all.state).nextBefore).toBeNull();
      expect(
        yield* Machine.can(
          ActivityMachine,
          all.state,
          ActivityEvents.LoadMore()
        )
      ).toBe(false);
    }).pipe(
      Effect.provide(_layer({ log, changes: Stream.never })),
      Effect.scoped
    );
  });

  it.live("keeps the loaded entries when an older page fails", () => {
    const log = _fakeLog(45);
    return Effect.gen(function* () {
      const activity = yield* LocalMachine.start(ActivityMachine);
      yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Ready.Idle")
      );

      log.failList = true;
      yield* activity.send(ActivityEvents.LoadMore());
      const failed = yield* Machine.waitFor(
        activity,
        ({ state }) =>
          ActivityStates.matches(state, "Ready.Idle") &&
          _ready(state).moreFailed !== null
      );

      expect(_ready(failed.state).moreFailed).toBe(
        "The server could not be reached. Try again."
      );
      expect(_ready(failed.state).entries).toHaveLength(ActivityPageSize);
      expect(_ready(failed.state).nextBefore).toBe(16);
    }).pipe(
      Effect.provide(_layer({ log, changes: Stream.never })),
      Effect.scoped
    );
  });

  it.live("reloads on a data change and keeps the older pages", () => {
    const log = _fakeLog(45);
    return Effect.gen(function* () {
      const changes = yield* Queue.unbounded<void>();
      yield* Effect.gen(function* () {
        const activity = yield* LocalMachine.start(ActivityMachine);
        yield* Machine.waitFor(activity, ({ state }) =>
          ActivityStates.matches(state, "Ready.Idle")
        );
        yield* activity.send(ActivityEvents.LoadMore());
        yield* Machine.waitFor(
          activity,
          ({ state }) =>
            ActivityStates.matches(state, "Ready.Idle") &&
            _ready(state).entries.length === 45
        );

        log.entries = [_entry(46), ...log.entries];
        yield* Queue.offer(changes, undefined);
        const reloaded = yield* Machine.waitFor(
          activity,
          ({ state }) => _ids(state)[0] === 46
        );

        expect(_ids(reloaded.state)).toHaveLength(46);
        expect(_ready(reloaded.state).nextBefore).toBeNull();

        yield* Effect.fromOption(
          _undoInLog({ log, activityId: ActivityId.make(3) })
        );
        yield* Queue.offer(changes, undefined);
        const remoteUndo = yield* Machine.waitFor(
          activity,
          ({ state }) => _ids(state)[0] === 47
        );
        const older = _ready(remoteUndo.state).entries.find(
          (entry) => entry.id === 3
        );

        expect(older?.undo).toEqual({ _tag: "Undone", undoneBy: 47 });
        expect(_ids(remoteUndo.state)).toHaveLength(47);
      }).pipe(
        Effect.provide(_layer({ log, changes: Stream.fromQueue(changes) }))
      );
    }).pipe(Effect.scoped);
  });

  it.live("names an app connected after the screen opened", () => {
    const log = _fakeLog(3);
    const connections = [
      _connection({ id: _assistantId, name: "Pocket Assistant" }),
    ];
    const deskId = CredentialId.make("f0e1d2c3b4a5f6e7d8c9");
    return Effect.gen(function* () {
      const changes = yield* Queue.unbounded<void>();
      yield* Effect.gen(function* () {
        const activity = yield* LocalMachine.start(ActivityMachine);
        yield* Machine.waitFor(activity, ({ state }) =>
          ActivityStates.matches(state, "Ready.Idle")
        );

        connections.push(_connection({ id: deskId, name: "Desk Assistant" }));
        log.entries = [
          new ActivityEntry({
            ..._entry(4),
            actor: {
              _tag: "Token",
              credentialId: deskId,
              name: "Desk Assistant",
              scope: "agent",
            },
          }),
          ...log.entries,
        ];
        yield* Queue.offer(changes, undefined);
        const reloaded = yield* Machine.waitFor(
          activity,
          ({ state }) =>
            ActivityStates.matches(state, "Ready") &&
            _ids(state)[0] === 4 &&
            _ready(state).identity.connectionIds.includes(deskId)
        );
        const value = _ready(reloaded.state);
        const newest = value.entries[0];

        expect(
          newest === undefined
            ? null
            : actorLabel({ actor: newest.actor, identity: value.identity })
        ).toEqual({ name: "Desk Assistant", kind: "connected app" });
      }).pipe(
        Effect.provide(
          _layer({ log, changes: Stream.fromQueue(changes), connections })
        )
      );
    }).pipe(Effect.scoped);
  });

  it.live("undoes an entry and keeps it visible as undone", () => {
    const log = _fakeLog(5);
    return Effect.gen(function* () {
      const activity = yield* LocalMachine.start(ActivityMachine);
      yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Ready.Idle")
      );

      yield* activity.send(
        ActivityEvents.Undo({ activityId: ActivityId.make(5) })
      );
      const undone = yield* Machine.waitFor(
        activity,
        ({ state }) =>
          ActivityStates.matches(state, "Ready.Idle") && _ids(state)[0] === 6
      );
      const value = _ready(undone.state);

      expect(log.undone).toEqual([5]);
      expect(_ids(undone.state)).toEqual([6, 5, 4, 3, 2, 1]);
      expect(value.entries[0]?.summary._tag).toBe("Undone");
      expect(value.entries[1]?.undo).toEqual({ _tag: "Undone", undoneBy: 6 });
      expect(value.undoNotice).toBeNull();
      expect(
        yield* Machine.can(
          ActivityMachine,
          undone.state,
          ActivityEvents.Undo({ activityId: ActivityId.make(5) })
        )
      ).toBe(false);
    }).pipe(
      Effect.provide(_layer({ log, changes: Stream.never })),
      Effect.scoped
    );
  });

  it.live("explains each refused undo in plain words", () => {
    const log = _fakeLog(5);
    const reasons: readonly UndoRefusalReason[] = [
      "already-undone",
      "not-undoable",
      "changed-since",
      "would-break-references",
      "would-collide",
      "not-own-write",
    ];
    return Effect.gen(function* () {
      const activity = yield* LocalMachine.start(ActivityMachine);
      yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Ready.Idle")
      );

      const shown = yield* Effect.forEach(reasons, (reason) =>
        Effect.gen(function* () {
          log.refusal = reason;
          yield* activity.send(
            ActivityEvents.Undo({ activityId: ActivityId.make(4) })
          );
          const refused = yield* Machine.waitFor(
            activity,
            ({ state }) =>
              ActivityStates.matches(state, "Ready.Idle") &&
              _ready(state).undoNotice?.message === UndoRefusalMessage[reason]
          );
          return _ready(refused.state).undoNotice;
        })
      );

      expect(shown).toEqual(
        reasons.map((reason) => ({
          activityId: 4,
          message: UndoRefusalMessage[reason],
        }))
      );
      expect(
        HashSet.size(
          HashSet.fromIterable(shown.map((notice) => notice?.message))
        )
      ).toBe(reasons.length);

      log.refusal = "missing";
      yield* activity.send(
        ActivityEvents.Undo({ activityId: ActivityId.make(4) })
      );
      const missing = yield* Machine.waitFor(
        activity,
        ({ state }) =>
          _ready(state).undoNotice?.message ===
          "That change is no longer on the server."
      );

      expect(log.undone).toEqual([]);
      expect(_ids(missing.state)).toEqual([5, 4, 3, 2, 1]);
      expect(_ready(missing.state).entries[1]?.undo._tag).toBe("UndoAvailable");
    }).pipe(
      Effect.provide(_layer({ log, changes: Stream.never })),
      Effect.scoped
    );
  });

  it.live("shows a failed load and loads again on retry", () => {
    const log = _fakeLog(3);
    log.failList = true;
    return Effect.gen(function* () {
      const activity = yield* LocalMachine.start(ActivityMachine);
      const failed = yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Failed")
      );

      expect(
        Option.map(
          ActivityStates.get(failed.state, "Failed"),
          (value) => value.message
        )
      ).toEqual(Option.some("The server could not be reached. Try again."));

      log.failList = false;
      yield* activity.send(ActivityEvents.Retry());
      const ready = yield* Machine.waitFor(activity, ({ state }) =>
        ActivityStates.matches(state, "Ready.Idle")
      );

      expect(_ids(ready.state)).toEqual([3, 2, 1]);
    }).pipe(
      Effect.provide(_layer({ log, changes: Stream.never })),
      Effect.scoped
    );
  });
});
