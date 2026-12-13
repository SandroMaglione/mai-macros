import {
  ActivityEntry,
  ActivityId,
  ActivityNotFound,
  UndoRefused,
} from "@mai/api/activity";
import type { ActivityPage } from "@mai/api/activity";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { ServerFailure } from "@mai/api/errors";
import { ActivityLog } from "@mai/api/services/activity-log";
import { Machine } from "@typeonce/effect-machine";
import { Array, Effect, Option, Schema } from "effect";

import { UndoRefusalMessage } from "../lib/activity-labels.ts";
import { Account } from "./services/account.ts";
import { reloadOnDataChange } from "./services/data-changes.ts";

export const ActivityPageSize = 30;

export const ActivityIdentity = Schema.Struct({
  ownCredentialId: Schema.NullOr(Schema.String),
  tokenIds: Schema.Array(Schema.String),
  connectionIds: Schema.Array(Schema.String),
});
export type ActivityIdentity = typeof ActivityIdentity.Type;

const UndoNotice = Schema.Struct({
  activityId: ActivityId,
  message: Schema.String,
});

export const ActivityStates = Machine.state({
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: {
      fields: {
        entries: Schema.Array(ActivityEntry),
        nextBefore: Schema.NullOr(ActivityId),
        identity: ActivityIdentity,
        undoNotice: Schema.NullOr(UndoNotice),
        moreFailed: Schema.NullOr(Schema.String),
      },
      states: {
        Idle: {},
        LoadingMore: { fields: { before: ActivityId } },
        Undoing: { fields: { activityId: ActivityId } },
      },
    },
  },
});

export const ActivityEvents = Machine.events({
  Retry: {},
  LoadMore: {},
  Undo: { activityId: ActivityId },
});

const _failureMessage = ({
  error,
  fallback,
}: {
  readonly error: unknown;
  readonly fallback: string;
}) =>
  remoteFailureMessage({
    error,
    fallback:
      error instanceof ServerFailure ? `${error.message} Try again.` : fallback,
  });

const _newestPage = Effect.gen(function* () {
  const log = yield* ActivityLog;
  return yield* log.list({ input: { limit: ActivityPageSize } });
});

const _identity = Effect.gen(function* () {
  const account = yield* Account;
  return yield* Effect.all(
    {
      ownCredentialId: account.profile.pipe(
        Effect.map((profile): string | null => profile.caller.id)
      ),
      tokenIds: account.credentials.pipe(
        Effect.map((credentials) =>
          credentials
            .filter((credential) => credential.kind === "token")
            .map((credential): string => credential.id)
        )
      ),
      connectionIds: account.connectedApps.pipe(
        Effect.map((apps) => apps.map((app): string => app.id))
      ),
    },
    { concurrency: "unbounded" }
  );
}).pipe(
  Effect.map((identity): Option.Option<ActivityIdentity> =>
    Option.some(identity)
  ),
  Effect.catch((error) =>
    Effect.logWarning(
      "Who wrote each change could not be read; activity names stay generic",
      error
    ).pipe(Effect.as(Option.none<ActivityIdentity>()))
  )
);

export const mergeNewest = (input: {
  readonly entries: readonly ActivityEntry[];
  readonly nextBefore: ActivityId | null;
  readonly page: ActivityPage;
}): {
  readonly entries: readonly ActivityEntry[];
  readonly nextBefore: ActivityId | null;
} => {
  const oldestFresh = input.page.entries.at(-1);
  if (oldestFresh === undefined) {
    return { entries: [], nextBefore: null };
  }
  const reachesLoaded =
    input.page.nextBefore === null ||
    input.entries.some((entry) => entry.id >= oldestFresh.id);
  if (!reachesLoaded) {
    return { entries: input.page.entries, nextBefore: input.page.nextBefore };
  }
  const undone = input.page.entries.flatMap((entry) =>
    entry.summary._tag === "Undone"
      ? [{ target: entry.summary.undoneActivityId, undoneBy: entry.id }]
      : []
  );
  const older = input.entries
    .filter((entry) => entry.id < oldestFresh.id)
    .map((entry) => {
      const undo = undone.find((candidate) => candidate.target === entry.id);
      return undo === undefined
        ? entry
        : new ActivityEntry({
            ...entry,
            undo: { _tag: "Undone", undoneBy: undo.undoneBy },
          });
    });
  return {
    entries: [...input.page.entries, ...older],
    nextBefore: Array.isReadonlyArrayNonEmpty(older)
      ? input.nextBefore
      : input.page.nextBefore,
  };
};

export const ActivityMachine = Machine.make({
  id: "Activity",
  root: ActivityStates,
  events: ActivityEvents,
  effects: {
    load: Effect.all(
      {
        page: _newestPage,
        identity: _identity.pipe(
          Effect.map(
            Option.getOrElse((): ActivityIdentity => ({
              ownCredentialId: null,
              tokenIds: [],
              connectionIds: [],
            }))
          )
        ),
      },
      { concurrency: "unbounded" }
    ).pipe(
      Effect.mapError((error) =>
        _failureMessage({
          error,
          fallback: "The activity could not be loaded. Try again.",
        })
      )
    ),
    loadMore: (before: ActivityId) =>
      Effect.gen(function* () {
        const log = yield* ActivityLog;
        return yield* log.list({ input: { before, limit: ActivityPageSize } });
      }).pipe(
        Effect.mapError((error) =>
          _failureMessage({
            error,
            fallback: "Older activity could not be loaded. Try again.",
          })
        )
      ),
    undo: (activityId: ActivityId) =>
      Effect.gen(function* () {
        const log = yield* ActivityLog;
        const undid = yield* log.undo({ input: { activityId } });
        const page = yield* _newestPage.pipe(
          Effect.catch((error) =>
            Effect.logWarning(
              "The activity could not be read again after an undo",
              error
            ).pipe(Effect.as(null))
          )
        );
        return { undone: undid.undone, page };
      }).pipe(
        Effect.mapError((error) =>
          error instanceof UndoRefused
            ? UndoRefusalMessage[error.reason]
            : error instanceof ActivityNotFound
              ? "That change is no longer on the server."
              : _failureMessage({
                  error,
                  fallback: "The undo did not go through. Try again.",
                })
        )
      ),
  },
  streams: {
    live: reloadOnDataChange(
      Effect.all(
        { page: _newestPage, identity: _identity },
        { concurrency: "unbounded" }
      )
    ),
  },
}).handle({
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "load",
        onDone: {
          target: "Ready",
          data: ({ output }) => ({
            entries: output.page.entries,
            nextBefore: output.page.nextBefore,
            identity: output.identity,
            undoNotice: null,
            moreFailed: null,
          }),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({ message: error }),
        },
      },
    },
    Failed: {
      on: { Retry: { target: "Loading" } },
    },
    Ready: {
      initial: { target: "Ready.Idle" },
      invoke: {
        src: "live",
        onElement: {
          update: {
            Ready: ({ element, state }) => ({
              ...state,
              ...mergeNewest({
                entries: state.entries,
                nextBefore: state.nextBefore,
                page: element.page,
              }),
              identity: Option.getOrElse(
                element.identity,
                () => state.identity
              ),
            }),
          },
        },
        onDone: { stay: true },
      },
      states: {
        Idle: {
          on: {
            LoadMore: {
              branches: [{ target: "Ready.LoadingMore" }, { decline: true }],
              resolve: ({ ancestors, select }) =>
                ancestors.Ready.nextBefore === null
                  ? select.decline()
                  : select.target("Ready.LoadingMore", {
                      data: { before: ancestors.Ready.nextBefore },
                    }),
            },
            Undo: {
              target: "Ready.Undoing",
              guard: ({ ancestors, event }) =>
                ancestors.Ready.entries.some(
                  (entry) =>
                    entry.id === event.activityId &&
                    entry.undo._tag === "UndoAvailable"
                ),
              data: ({ event }) => ({ activityId: event.activityId }),
              update: {
                Ready: ({ ancestors }) => ({
                  ...ancestors.Ready,
                  undoNotice: null,
                }),
              },
            },
          },
        },
        LoadingMore: {
          invoke: {
            src: "loadMore",
            input: ({ state }) => state.before,
            onDone: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, output, state }) =>
                  ancestors.Ready.nextBefore === state.before
                    ? {
                        ...ancestors.Ready,
                        entries: [
                          ...ancestors.Ready.entries,
                          ...output.entries.filter(
                            (entry) => entry.id < state.before
                          ),
                        ],
                        nextBefore: output.nextBefore,
                        moreFailed: null,
                      }
                    : { ...ancestors.Ready, moreFailed: null },
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, error }) => ({
                  ...ancestors.Ready,
                  moreFailed: error,
                }),
              },
            },
          },
        },
        Undoing: {
          invoke: {
            src: "undo",
            input: ({ state }) => state.activityId,
            onDone: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, output }) => {
                  const merged =
                    output.page === null
                      ? {
                          entries: ancestors.Ready.entries,
                          nextBefore: ancestors.Ready.nextBefore,
                        }
                      : mergeNewest({
                          entries: ancestors.Ready.entries,
                          nextBefore: ancestors.Ready.nextBefore,
                          page: output.page,
                        });
                  return {
                    ...ancestors.Ready,
                    nextBefore: merged.nextBefore,
                    entries: merged.entries.map((entry) =>
                      entry.id === output.undone.id ? output.undone : entry
                    ),
                  };
                },
              },
            },
            onFailure: {
              target: "Ready.Idle",
              update: {
                Ready: ({ ancestors, error, state }) => ({
                  ...ancestors.Ready,
                  undoNotice: { activityId: state.activityId, message: error },
                }),
              },
            },
          },
        },
      },
    },
  },
});
