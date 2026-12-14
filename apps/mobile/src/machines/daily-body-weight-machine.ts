import * as Domain from "@mai/nutrition/domain";
import * as BodyWeights from "@mai/nutrition/services/body-weights";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Array, Effect, Option, Order, pipe, Schema } from "effect";

import { shiftDateKey } from "../lib/date-keys.ts";
import { formatNumber } from "../lib/format.ts";
import { reloadOnDataChange } from "./services/data-changes.ts";

export const previousWeightLookbackDays = 60;

function _entryInput({
  entry,
}: {
  readonly entry: Domain.BodyWeightEntry | null;
}) {
  return entry === null
    ? ""
    : formatNumber({
        maximumFractionDigits: 2,
        minimumFractionDigits: 2,
        value: entry.weightKilograms,
      });
}

export const loadDayWeight = (dateKey: Domain.DateKey) =>
  Effect.gen(function* () {
    const bodyWeights = yield* BodyWeights.BodyWeights;
    const { entry, earlierEntries } = yield* Effect.all(
      {
        entry: bodyWeights.findByDate({ input: { dateKey } }),
        earlierEntries: bodyWeights.listRange({
          input: {
            endDateKey: shiftDateKey({ dateKey, days: -1 }),
            startDateKey: shiftDateKey({
              dateKey,
              days: -previousWeightLookbackDays,
            }),
          },
        }),
      },
      { concurrency: "unbounded" }
    );

    return {
      entry,
      previousEntry: pipe(
        earlierEntries,
        Array.sortBy(
          Order.mapInput(
            Order.String,
            (candidate: Domain.BodyWeightEntry) => candidate.dateKey
          )
        ),
        Array.last,
        Option.getOrNull
      ),
    };
  });

export const DailyBodyWeightStates = Machine.state({
  fields: {
    dateKey: Domain.DateKey,
    entry: Schema.NullOr(Domain.BodyWeightEntry),
    message: Schema.NullOr(Schema.String),
    previousEntry: Schema.NullOr(Domain.BodyWeightEntry),
    weightInput: Schema.String,
  },
  states: {
    Deleting: {},
    Editing: {},
    Empty: {},
    Failed: {},
    Loading: {},
    Logged: {},
    Saving: {},
  },
});

export const DailyBodyWeightEvents = Machine.events({
  CancelEdit: {},
  ChangeWeight: { value: Schema.String },
  DeleteWeight: {},
  Edit: {},
  Retry: {},
  Save: {},
});

export const DailyBodyWeightMachine = Machine.make({
  id: "DailyBodyWeight",
  root: DailyBodyWeightStates,
  events: DailyBodyWeightEvents,
  input: Schema.Struct({ dateKey: Domain.DateKey }),
  streams: {
    reloadWeight: (dateKey: Domain.DateKey) =>
      reloadOnDataChange(loadDayWeight(dateKey)),
  },
  effects: {
    deleteWeight: (dateKey: Domain.DateKey) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;

        yield* bodyWeights.delete({ input: { dateKey } });
      }),
    loadWeight: loadDayWeight,
    saveWeight: (input: {
      readonly dateKey: Domain.DateKey;
      readonly weightInput: string;
    }) =>
      Effect.gen(function* () {
        const bodyWeights = yield* BodyWeights.BodyWeights;
        const saved = yield* bodyWeights.save({
          input: {
            dateKey: input.dateKey,
            weightKilograms: input.weightInput.trim().replace(",", "."),
          },
        });

        return { _tag: "Saved" as const, entry: saved.bodyWeightEntry };
      }).pipe(
        Effect.catchTag("SchemaError", () =>
          Effect.succeed({ _tag: "ValidationFailure" as const })
        )
      ),
  },
}).handle({
  root: ({ input }) => ({
    dateKey: input.dateKey,
    entry: null,
    message: null,
    previousEntry: null,
    weightInput: "",
  }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadWeight",
        input: ({ root }) => root.dateKey,
        onDone: {
          branches: [
            { target: "Empty", update: "root" },
            { target: "Logged", update: "root" },
          ],
          resolve: ({ output, root, select }) => {
            const data = {
              dateKey: root.dateKey,
              entry: output.entry,
              message: null,
              previousEntry: output.previousEntry,
              weightInput: _entryInput({ entry: output.entry }),
            };

            return output.entry === null
              ? select.target("Empty", { update: { root: data } })
              : select.target("Logged", { update: { root: data } });
          },
        },
        onFailure: {
          target: "Failed",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not load the weight for this day.",
              }),
            }),
          },
        },
      },
    },
    Empty: {
      invoke: {
        src: "reloadWeight",
        input: ({ root }) => root.dateKey,
        onElement: {
          branches: [{ target: "Logged", update: "root" }, { update: "root" }],
          resolve: ({ element, root, select }) => {
            const data = {
              ...root,
              entry: element.entry,
              previousEntry: element.previousEntry,
              weightInput: _entryInput({ entry: element.entry }),
            };

            return element.entry === null
              ? select.update({ root: data })
              : select.target("Logged", { update: { root: data } });
          },
        },
        onDone: { stay: true },
      },
      on: {
        Edit: {
          target: "Editing",
          update: {
            root: ({ root }) => ({ ...root, message: null, weightInput: "" }),
          },
        },
      },
    },
    Logged: {
      invoke: {
        src: "reloadWeight",
        input: ({ root }) => root.dateKey,
        onElement: {
          branches: [{ target: "Empty", update: "root" }, { update: "root" }],
          resolve: ({ element, root, select }) => {
            const data = {
              ...root,
              entry: element.entry,
              previousEntry: element.previousEntry,
              weightInput: _entryInput({ entry: element.entry }),
            };

            return element.entry === null
              ? select.target("Empty", { update: { root: data } })
              : select.update({ root: data });
          },
        },
        onDone: { stay: true },
      },
      on: {
        Edit: {
          target: "Editing",
          update: {
            root: ({ root }) => ({
              ...root,
              message: null,
              weightInput: _entryInput({ entry: root.entry }),
            }),
          },
        },
      },
    },
    Editing: {
      invoke: {
        src: "reloadWeight",
        input: ({ root }) => root.dateKey,
        onElement: {
          update: {
            root: ({ element, root }) => ({
              ...root,
              entry: element.entry,
              previousEntry: element.previousEntry,
            }),
          },
        },
        onDone: { stay: true },
      },
      on: {
        CancelEdit: {
          branches: [
            { target: "Empty", update: "root" },
            { target: "Logged", update: "root" },
          ],
          resolve: ({ root, select }) => {
            const data = {
              ...root,
              message: null,
              weightInput: _entryInput({ entry: root.entry }),
            };

            return root.entry === null
              ? select.target("Empty", { update: { root: data } })
              : select.target("Logged", { update: { root: data } });
          },
        },
        ChangeWeight: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              message: null,
              weightInput: event.value,
            }),
          },
        },
        DeleteWeight: {
          target: "Deleting",
          guard: ({ root }) => root.entry !== null,
        },
        Save: {
          target: "Saving",
          guard: ({ root }) => root.weightInput.trim() !== "",
        },
      },
    },
    Saving: {
      invoke: {
        src: "saveWeight",
        input: ({ root }) => ({
          dateKey: root.dateKey,
          weightInput: root.weightInput,
        }),
        onDone: {
          branches: [
            { target: "Editing", update: "root" },
            { target: "Logged", update: "root" },
          ],
          resolve: ({ output, root, select }) =>
            output._tag === "Saved"
              ? select.target("Logged", {
                  update: {
                    root: {
                      ...root,
                      entry: output.entry,
                      message: null,
                      weightInput: _entryInput({ entry: output.entry }),
                    },
                  },
                })
              : select.target("Editing", {
                  update: {
                    root: {
                      ...root,
                      message: "Enter a positive weight in kilograms.",
                    },
                  },
                }),
        },
        onFailure: {
          target: "Editing",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not save this weight.",
              }),
            }),
          },
        },
      },
    },
    Deleting: {
      invoke: {
        src: "deleteWeight",
        input: ({ root }) => root.dateKey,
        onDone: {
          target: "Empty",
          update: {
            root: ({ root }) => ({
              ...root,
              entry: null,
              message: null,
              weightInput: "",
            }),
          },
        },
        onFailure: {
          target: "Editing",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not delete this weight.",
              }),
            }),
          },
        },
      },
    },
    Failed: {
      on: {
        Retry: {
          target: "Loading",
          update: { root: ({ root }) => ({ ...root, message: null }) },
        },
      },
    },
  },
});
