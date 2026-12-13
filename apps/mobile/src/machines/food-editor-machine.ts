import { FoodFormMachine } from "@mai/machines";
import { Domain, Foods } from "@mai/nutrition";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema } from "effect";

const _foodDetailsFromDraft = ({
  draft,
}: {
  readonly draft: FoodFormMachine.FoodFormSubmitInput;
}) => {
  const {
    initialPrice: _initialPrice,
    portions: _portions,
    ...details
  } = draft;

  return details;
};

const _foodMutationErrorMessage = ({
  error,
}: {
  readonly error: { readonly _tag: string };
}) => {
  if (error._tag === "UsedFoodPortionMutationNotAllowed") {
    return "A used portion was changed or removed. Restore it before saving.";
  }
  if (error._tag === "IncompatibleFoodMeasurement") {
    return "The edited measurement settings cannot interpret every previous entry.";
  }
  if (error._tag === "AppDefaultFoodEditNotAllowed") {
    return "Pre-installed foods cannot be edited. Create a copy instead.";
  }
  return remoteFailureMessage({
    error,
    fallback:
      "Could not save this food. Please review the values and try again.",
  });
};

export const foodEditorLoadFailedMessage = "Could not load this food.";

export const FoodEditorStates = Machine.state({
  fields: {
    foodId: Domain.FoodId,
    message: Schema.NullOr(Schema.String),
  },
  states: {
    Editor: {
      states: {
        Loading: {},
        LoadFailed: {},
        Deleted: {},
        Completed: { fields: { food: Domain.Food } },
        Loaded: {
          fields: {
            food: Domain.Food,
            foods: Schema.Array(Domain.Food),
            usage: Foods.FoodEditUsage,
          },
          states: {
            ChoosingAction: {},
            Deleting: {},
            EditFormWarning: {},
            CopyForm: {},
            EditForm: {
              fields: {
                draft: Schema.NullOr(FoodFormMachine.FoodFormSubmitInput),
              },
            },
            PreviewingEdit: {
              fields: { draft: FoodFormMachine.FoodFormSubmitInput },
            },
            ReviewingEdit: {
              fields: { draft: FoodFormMachine.FoodFormSubmitInput },
            },
            Editing: {
              fields: { draft: FoodFormMachine.FoodFormSubmitInput },
            },
            ReviewingCopy: {
              fields: { draft: FoodFormMachine.FoodFormSubmitInput },
            },
            Copying: {
              fields: { draft: FoodFormMachine.FoodFormSubmitInput },
            },
          },
        },
      },
    },
  },
});

export const FoodEditorEvents = Machine.events({
  AcknowledgeEdit: {},
  Apply: {},
  BackToChoice: {},
  BackToForm: {},
  ChooseCopy: {},
  ChooseEdit: {},
  ConfirmEdit: {},
  DeleteFood: {},
  Refresh: {},
  Retry: {},
});

export const FoodEditorMachine = Machine.make({
  id: "FoodEditor",
  root: FoodEditorStates,
  events: Machine.eventsFromSchemas(
    FoodEditorEvents,
    FoodFormMachine.FoodFormParentEvents
  ),
  input: Schema.Struct({ foodId: Domain.FoodId }),
  children: { foodForm: FoodFormMachine.FoodFormChild },
  effects: {
    load: (foodId: Domain.FoodId) =>
      Effect.gen(function* () {
        const foods = yield* Foods.Foods;
        const food = yield* foods.get({ input: { foodId } });

        return {
          food,
          foods: yield* foods.list(),
          usage: yield* foods.inspectEdit({ input: { foodId } }),
        };
      }),
    deleteFood: (foodId: Domain.FoodId) =>
      Effect.gen(function* () {
        const foods = yield* Foods.Foods;

        yield* foods.deleteUnused({ input: { foodId } });
      }),
    previewEdit: ({
      draft,
      foodId,
    }: {
      readonly draft: FoodFormMachine.FoodFormSubmitInput;
      readonly foodId: Domain.FoodId;
    }) =>
      Effect.gen(function* () {
        const foods = yield* Foods.Foods;

        return yield* foods.previewFoodDetailsEdit({
          input: { ..._foodDetailsFromDraft({ draft }), foodId },
        });
      }),
    copyFood: ({
      draft,
      sourceFoodId,
    }: {
      readonly draft: FoodFormMachine.FoodFormSubmitInput;
      readonly sourceFoodId: Domain.FoodId;
    }) =>
      Effect.gen(function* () {
        const foods = yield* Foods.Foods;
        const result = yield* foods.copy({
          input: { ..._foodDetailsFromDraft({ draft }), sourceFoodId },
        });

        return result.food;
      }),
    editFood: ({
      draft,
      foodId,
    }: {
      readonly draft: FoodFormMachine.FoodFormSubmitInput;
      readonly foodId: Domain.FoodId;
    }) =>
      Effect.gen(function* () {
        const foods = yield* Foods.Foods;

        return yield* foods.editFoodDetails({
          input: { ..._foodDetailsFromDraft({ draft }), foodId },
        });
      }),
  },
}).handle({
  root: ({ input }) => ({ foodId: input.foodId, message: null }),
  initial: { target: "Editor" },
  states: {
    Editor: {
      initial: { target: "Editor.Loading" },
      invoke: {
        src: "foodForm",
        input: () => ({ initialFood: null, syncQuickInputFromFields: true }),
      },
      states: {
        Loading: {
          invoke: {
            src: "load",
            input: ({ root }) => root.foodId,
            onDone: {
              target: "Editor.Loaded",
              data: ({ output }) => output,
            },
            onFailure: {
              target: "Editor.LoadFailed",
              update: {
                root: ({ root }) => ({
                  ...root,
                  message: foodEditorLoadFailedMessage,
                }),
              },
            },
          },
        },
        LoadFailed: {
          on: {
            Retry: {
              target: "Editor.Loading",
              update: { root: ({ root }) => ({ ...root, message: null }) },
            },
          },
        },
        Deleted: {},
        Completed: {},
        Loaded: {
          initial: { target: "Editor.Loaded.ChoosingAction" },
          states: {
            ChoosingAction: {
              on: {
                DeleteFood: {
                  target: "Editor.Loaded.Deleting",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                  guard: ({ ancestors }) =>
                    ancestors["Editor.Loaded"].food.origin === "user" &&
                    ancestors["Editor.Loaded"].usage.mealEntryCount === 0,
                },
                Refresh: { target: "Editor.Loading" },
                ChooseCopy: {
                  branches: [
                    { target: "Editor.Loaded.CopyForm", update: "root" },
                  ],
                  resolve: ({ ancestors, root, select }, enqueue) => {
                    enqueue.sendTo(
                      FoodFormMachine.FoodFormChild,
                      FoodFormMachine.FoodFormEvents.LoadFood({
                        food: ancestors["Editor.Loaded"].food,
                      })
                    );

                    return select.target("Editor.Loaded.CopyForm", {
                      update: { root: { ...root, message: null } },
                    });
                  },
                },
                ChooseEdit: {
                  branches: [
                    { target: "Editor.Loaded.EditFormWarning", update: "root" },
                    { decline: true },
                  ],
                  resolve: ({ ancestors, root, select }, enqueue) => {
                    const { food } = ancestors["Editor.Loaded"];

                    if (food.origin === "app-default") {
                      return select.decline();
                    }

                    enqueue.sendTo(
                      FoodFormMachine.FoodFormChild,
                      FoodFormMachine.FoodFormEvents.LoadFood({ food })
                    );

                    return select.target("Editor.Loaded.EditFormWarning", {
                      update: { root: { ...root, message: null } },
                    });
                  },
                },
              },
            },
            Deleting: {
              invoke: {
                src: "deleteFood",
                input: ({ root }) => root.foodId,
                onDone: { target: "Editor.Deleted" },
                onFailure: {
                  target: "Editor.Loading",
                  update: {
                    root: ({ error, root }) => ({
                      ...root,
                      message: remoteFailureMessage({
                        error,
                        fallback:
                          "Could not delete this food. Only unused foods you created can be removed.",
                      }),
                    }),
                  },
                },
              },
            },
            EditFormWarning: {
              on: {
                BackToChoice: { target: "Editor.Loaded.ChoosingAction" },
                AcknowledgeEdit: {
                  target: "Editor.Loaded.EditForm",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                  data: () => ({ draft: null }),
                },
              },
            },
            CopyForm: {
              on: {
                BackToChoice: {
                  target: "Editor.Loaded.ChoosingAction",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                },
                FoodFormSubmitted: {
                  target: "Editor.Loaded.ReviewingCopy",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                  data: ({ event }) => ({ draft: event.input }),
                },
              },
            },
            EditForm: {
              on: {
                BackToChoice: {
                  target: "Editor.Loaded.ChoosingAction",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                },
                FoodFormSubmitted: {
                  target: "Editor.Loaded.PreviewingEdit",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                  data: ({ event }) => ({ draft: event.input }),
                },
              },
            },
            PreviewingEdit: {
              invoke: {
                src: "previewEdit",
                input: ({ root, state }) => ({
                  draft: state.draft,
                  foodId: root.foodId,
                }),
                onDone: {
                  target: "Editor.Loaded.ReviewingEdit",
                  update: { root: ({ root }) => ({ ...root, message: null }) },
                  data: ({ state }) => ({ draft: state.draft }),
                },
                onFailure: {
                  target: "Editor.Loaded.EditForm",
                  update: {
                    root: ({ error, root }) => ({
                      ...root,
                      message: _foodMutationErrorMessage({ error }),
                    }),
                  },
                  data: ({ state }) => ({ draft: state.draft }),
                },
              },
            },
            ReviewingEdit: {
              on: {
                BackToForm: {
                  target: "Editor.Loaded.EditForm",
                  data: ({ state }) => ({ draft: state.draft }),
                },
                ConfirmEdit: {
                  target: "Editor.Loaded.Editing",
                  data: ({ state }) => ({ draft: state.draft }),
                },
              },
            },
            Editing: {
              invoke: {
                src: "editFood",
                input: ({ root, state }) => ({
                  draft: state.draft,
                  foodId: root.foodId,
                }),
                onDone: {
                  target: "Editor.Completed",
                  update: {
                    root: ({ output, root }) => ({
                      ...root,
                      message:
                        output.revisedMealEntryCount === 0
                          ? "Food updated. No previous meal entries changed."
                          : `Food updated across ${output.revisedMealEntryCount} previous meal ${output.revisedMealEntryCount === 1 ? "entry" : "entries"}.`,
                    }),
                  },
                  data: ({ output }) => ({ food: output.food }),
                },
                onFailure: {
                  target: "Editor.Loaded.EditForm",
                  update: {
                    root: ({ error, root }) => ({
                      ...root,
                      message: _foodMutationErrorMessage({ error }),
                    }),
                  },
                  data: ({ state }) => ({ draft: state.draft }),
                },
              },
            },
            ReviewingCopy: {
              on: {
                BackToForm: { target: "Editor.Loaded.CopyForm" },
                Apply: {
                  target: "Editor.Loaded.Copying",
                  data: ({ state }) => ({ draft: state.draft }),
                },
              },
            },
            Copying: {
              invoke: {
                src: "copyFood",
                input: ({ root, state }) => ({
                  draft: state.draft,
                  sourceFoodId: root.foodId,
                }),
                onDone: {
                  target: "Editor.Completed",
                  update: {
                    root: ({ root }) => ({
                      ...root,
                      message:
                        "Food copy created. Previous meal entries were unchanged.",
                    }),
                  },
                  data: ({ output }) => ({ food: output }),
                },
                onFailure: {
                  target: "Editor.Loaded.ReviewingCopy",
                  update: {
                    root: ({ error, root }) => ({
                      ...root,
                      message: _foodMutationErrorMessage({ error }),
                    }),
                  },
                  data: ({ state }) => ({ draft: state.draft }),
                },
              },
            },
          },
        },
      },
    },
  },
});
