import {
  OneOffFormValues,
  OneOffNutrientField,
  applyOneOffEntryQuickInput,
  decodeOneOffEntryForm,
  oneOffEntryErrorMessage,
  oneOffEntryFormValues,
  oneOffEntryQuickInputFromValues,
  setAllOneOffNutrientSources,
} from "@mai/machines/one-off-entry-form";
import { DailyLogs, Domain, MealEntries, Reporting } from "@mai/nutrition";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Array, Effect, Schema } from "effect";

import {
  InvalidEatenTime,
  InvalidEatenTimeMessage,
  eatenTimeInput,
  parseEatenTime,
} from "../lib/eaten-time.ts";
import { Navigation } from "./services/navigation.ts";

export const OneOffRoute = Schema.Struct({
  dateKey: Domain.DateKey,
  meal: Domain.MealId,
  mealEntryId: Schema.NullOr(Domain.MealEntryId),
});

export type OneOffRoute = typeof OneOffRoute.Type;

const OneOffHistory = Schema.Array(Domain.OneOffMealEntry);

type OneOffHistory = typeof OneOffHistory.Type;

const _matchingHistory = ({
  history,
  query,
}: {
  readonly history: OneOffHistory | null;
  readonly query: string;
}) => {
  const tokens = query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((token) => token !== "");
  return history === null || !Array.isReadonlyArrayNonEmpty(tokens)
    ? (history ?? [])
    : history.filter((entry) => {
        const searchable =
          `${entry.name} ${entry.amountDescription}`.toLocaleLowerCase();
        return tokens.every((token) => searchable.includes(token));
      });
};

const _historyEntry = ({
  history,
  mealEntryId,
}: {
  readonly history: OneOffHistory | null;
  readonly mealEntryId: Domain.MealEntryId;
}) => history?.find((entry) => entry.id === mealEntryId);

export const OneOffEntryStates = Machine.state({
  fields: {
    history: Schema.NullOr(OneOffHistory),
    historyQuery: Schema.String,
    matchingHistory: OneOffHistory,
    notice: Schema.NullOr(Schema.String),
    quickInput: Schema.String,
    quickInputIssues: Schema.Array(Schema.String),
    route: OneOffRoute,
    savedTimeInput: Schema.String,
    timeInput: Schema.String,
    values: OneOffFormValues,
  },
  states: {
    Loading: {},
    Failure: {},
    Ready: {},
    History: {
      states: { Ready: {}, Loading: {}, Failure: {} },
    },
    Saving: {},
    Deleting: { fields: { mealEntryId: Domain.MealEntryId } },
    Done: {},
  },
});

const NutrientName = Schema.Literals(Reporting.NutrientNames);

export const OneOffEntryEvents = Machine.events({
  AllSources: { source: OneOffNutrientField.fields.source },
  ChangeQuickInput: { input: Schema.String },
  ChangeTime: { time: Schema.String },
  Delete: {},
  Nutrient: { field: NutrientName, value: Schema.String },
  Retry: {},
  Reuse: { mealEntryId: Domain.MealEntryId },
  Save: {},
  SearchHistory: { query: Schema.String },
  ShowForm: {},
  ShowHistory: {},
  Source: { field: NutrientName, source: OneOffNutrientField.fields.source },
  Text: {
    field: Schema.Literals(["name", "amountDescription", "note"]),
    value: Schema.String,
  },
});

export const OneOffEntryMachine = Machine.make({
  id: "OneOffEntry",
  root: OneOffEntryStates,
  events: OneOffEntryEvents,
  input: OneOffRoute,
  effects: {
    load: (route: OneOffRoute) =>
      Effect.gen(function* () {
        const logs = yield* DailyLogs.DailyLogs;
        const day = yield* logs.open({ input: { dateKey: route.dateKey } });
        if (!day.selectedPlan.meals.some((meal) => meal.id === route.meal))
          return yield* Effect.fail("Meal unavailable");
        const service = yield* MealEntries.MealEntries;
        if (route.mealEntryId === null)
          return {
            entry: null,
            history: yield* service
              .listOneOffHistory()
              .pipe(Effect.orElseSucceed(() => null)),
          };
        const entry = (yield* service.listForDay({
          input: { dateKey: route.dateKey },
        })).find(
          (candidate) =>
            candidate.id === route.mealEntryId &&
            candidate.mealId === route.meal
        );
        if (entry?.kind !== "one-off")
          return yield* Effect.fail("Entry unavailable");
        return { entry, history: null };
      }),
    loadHistory: Effect.gen(function* () {
      const service = yield* MealEntries.MealEntries;
      return yield* service.listOneOffHistory();
    }),
    save: ({
      route,
      savedTimeInput,
      timeInput,
      values,
    }: {
      readonly route: OneOffRoute;
      readonly savedTimeInput: string;
      readonly timeInput: string;
      readonly values: typeof OneOffFormValues.Type;
    }) =>
      Effect.gen(function* () {
        const details = yield* decodeOneOffEntryForm(values);
        const time = yield* parseEatenTime({
          dateKey: route.dateKey,
          text: timeInput,
        });
        const service = yield* MealEntries.MealEntries;
        if (route.mealEntryId === null)
          yield* service.createOneOff({
            input: {
              ...details,
              dateKey: route.dateKey,
              mealId: route.meal,
            },
          });
        else {
          yield* service.reviseOneOff({
            input: { ...details, mealEntryId: route.mealEntryId },
          });
          if (timeInput.trim() !== savedTimeInput) {
            yield* service.setEatenAt({
              input: { mealEntryId: route.mealEntryId, ...time },
            });
          }
        }
      }),
    delete: (mealEntryId: Domain.MealEntryId) =>
      Effect.gen(function* () {
        const service = yield* MealEntries.MealEntries;
        yield* service.delete({ input: { mealEntryId } });
      }),
    returnToMeal: (input: {
      readonly dateKey: Domain.DateKey;
      readonly meal: Domain.MealId;
    }) =>
      Effect.gen(function* () {
        const navigation = yield* Navigation;

        if (yield* navigation.canGoBack) {
          yield* navigation.back;
          return;
        }

        yield* navigation.replace({
          pathname: "/days/[dateKey]/meals/[meal]",
          params: { dateKey: input.dateKey, meal: input.meal },
        });
      }),
  },
}).handle({
  root: ({ input }) => ({
    route: input,
    ...oneOffEntryQuickInputFromValues({ values: oneOffEntryFormValues(null) }),
    notice: null,
    history: null,
    historyQuery: "",
    matchingHistory: [],
    savedTimeInput: "",
    timeInput: "",
  }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "load",
        input: ({ root }) => root.route,
        onDone: {
          target: "Ready",
          update: {
            root: ({ root, output }) => ({
              ...root,
              ...oneOffEntryQuickInputFromValues({
                values: oneOffEntryFormValues(output.entry),
              }),
              history: output.history,
              matchingHistory: _matchingHistory({
                history: output.history,
                query: root.historyQuery,
              }),
              savedTimeInput:
                output.entry === null ? "" : eatenTimeInput(output.entry),
              timeInput:
                output.entry === null ? "" : eatenTimeInput(output.entry),
            }),
          },
        },
        onFailure: {
          target: "Failure",
          update: {
            root: ({ root, error }) => ({
              ...root,
              notice: remoteFailureMessage({
                error,
                fallback: oneOffEntryErrorMessage({ error, action: "open" }),
              }),
            }),
          },
        },
      },
    },
    Failure: { on: { Retry: { target: "Loading" } } },
    History: {
      initial: { target: "History.Ready" },
      on: {
        ShowForm: {
          target: "Ready",
          update: { root: ({ root }) => ({ ...root, notice: null }) },
        },
        SearchHistory: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              historyQuery: event.query,
              matchingHistory: _matchingHistory({
                history: root.history,
                query: event.query,
              }),
            }),
          },
        },
        Reuse: {
          target: "Ready",
          update: {
            root: ({ root, event }) => ({
              ...root,
              ...oneOffEntryQuickInputFromValues({
                values: oneOffEntryFormValues(
                  _historyEntry({
                    history: root.history,
                    mealEntryId: event.mealEntryId,
                  }) ?? null
                ),
              }),
              notice: null,
            }),
          },
          guard: ({ root, event }) =>
            root.route.mealEntryId === null &&
            _historyEntry({
              history: root.history,
              mealEntryId: event.mealEntryId,
            }) !== undefined,
        },
      },
      states: {
        Loading: {
          invoke: {
            src: "loadHistory",
            onDone: {
              target: "History.Ready",
              update: {
                root: ({ root, output }) => ({
                  ...root,
                  history: output,
                  matchingHistory: _matchingHistory({
                    history: output,
                    query: root.historyQuery,
                  }),
                }),
              },
            },
            onFailure: {
              target: "History.Failure",
              update: {
                root: ({ root }) => ({
                  ...root,
                  notice: "Unable to load past entries",
                }),
              },
            },
          },
        },
        Ready: {
          on: {
            Retry: {
              target: "History.Loading",
              update: { root: ({ root }) => ({ ...root, notice: null }) },
              guard: ({ root }) => root.history === null,
            },
          },
        },
        Failure: {
          on: {
            Retry: {
              target: "History.Loading",
              update: { root: ({ root }) => ({ ...root, notice: null }) },
            },
          },
        },
      },
    },
    Ready: {
      on: {
        ShowHistory: {
          target: "History",
          update: { root: ({ root }) => ({ ...root, notice: null }) },
          guard: ({ root }) => root.route.mealEntryId === null,
        },
        ChangeTime: {
          update: {
            root: ({ root, event }) => ({ ...root, timeInput: event.time }),
          },
        },
        ChangeQuickInput: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              ...Effect.runSync(
                applyOneOffEntryQuickInput({
                  input: event.input,
                  values: root.values,
                })
              ),
            }),
          },
        },
        Text: {
          update: {
            root: ({ root, event }) => {
              const values = { ...root.values, [event.field]: event.value };
              return event.field === "note"
                ? { ...root, values }
                : { ...root, ...oneOffEntryQuickInputFromValues({ values }) };
            },
          },
        },
        Nutrient: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              ...oneOffEntryQuickInputFromValues({
                values: {
                  ...root.values,
                  nutrients: {
                    ...root.values.nutrients,
                    [event.field]: {
                      ...root.values.nutrients[event.field],
                      value: event.value,
                    },
                  },
                },
              }),
            }),
          },
        },
        Source: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              values: {
                ...root.values,
                nutrients: {
                  ...root.values.nutrients,
                  [event.field]: {
                    ...root.values.nutrients[event.field],
                    source: event.source,
                  },
                },
              },
            }),
          },
        },
        AllSources: {
          update: {
            root: ({ root, event }) => ({
              ...root,
              values: setAllOneOffNutrientSources({
                values: root.values,
                source: event.source,
              }),
            }),
          },
        },
        Save: {
          target: "Saving",
          update: { root: ({ root }) => ({ ...root, notice: null }) },
          guard: ({ root }) =>
            !Array.isReadonlyArrayNonEmpty(root.quickInputIssues),
        },
        Delete: {
          branches: [{ target: "Deleting", update: "root" }, { decline: true }],
          resolve: ({ root, select }) =>
            root.route.mealEntryId === null
              ? select.decline()
              : select.target("Deleting", {
                  data: { mealEntryId: root.route.mealEntryId },
                  update: { root: { ...root, notice: null } },
                }),
        },
      },
    },
    Saving: {
      invoke: {
        src: "save",
        input: ({ root }) => ({
          route: root.route,
          savedTimeInput: root.savedTimeInput,
          timeInput: root.timeInput,
          values: root.values,
        }),
        onDone: { target: "Done" },
        onFailure: {
          target: "Ready",
          update: {
            root: ({ root, error }) => ({
              ...root,
              notice:
                error instanceof InvalidEatenTime
                  ? InvalidEatenTimeMessage
                  : remoteFailureMessage({
                      error,
                      fallback: oneOffEntryErrorMessage({
                        error,
                        action: "save",
                      }),
                    }),
            }),
          },
        },
      },
    },
    Deleting: {
      invoke: {
        src: "delete",
        input: ({ state }) => state.mealEntryId,
        onDone: { target: "Done" },
        onFailure: {
          target: "Ready",
          update: {
            root: ({ root, error }) => ({
              ...root,
              notice: remoteFailureMessage({
                error,
                fallback: oneOffEntryErrorMessage({ error, action: "delete" }),
              }),
            }),
          },
        },
      },
    },
    Done: {
      invoke: {
        src: "returnToMeal",
        input: ({ root }) => ({
          dateKey: root.route.dateKey,
          meal: root.route.meal,
        }),
        onDone: { stay: true },
      },
    },
  },
});
