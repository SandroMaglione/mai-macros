import { remoteFailureMessage } from "@mai/api/client/failure";
import * as EventDomain from "@mai/event-tracking/domain";
import * as RecordableEventsService from "@mai/event-tracking/services/recordable-events";
import * as RecordedEventsService from "@mai/event-tracking/services/recorded-events";
import * as Domain from "@mai/nutrition/domain";
import * as BodyWeights from "@mai/nutrition/services/body-weights";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema } from "effect";

import { reloadOnDataChange } from "./services/data-changes.ts";

export const DayTimelineData = Schema.Struct({
  foods: Schema.Array(Domain.Food),
  mealEntries: Schema.Array(Domain.MealEntry),
  mode: Domain.DailyLogMode,
  plan: Domain.Plan,
  recordableEvents: Schema.Array(EventDomain.RecordableEvent),
  recordedEvents: Schema.Array(EventDomain.RecordedEvent),
  weight: Schema.NullOr(Domain.BodyWeightEntry),
});

export type DayTimelineData = typeof DayTimelineData.Type;

const _loadTimeline = (dateKey: Domain.DateKey) =>
  Effect.gen(function* () {
    const views = yield* NutritionViews.NutritionViews;
    const recordableEvents = yield* RecordableEventsService.RecordableEvents;
    const recordedEvents = yield* RecordedEventsService.RecordedEvents;
    const bodyWeights = yield* BodyWeights.BodyWeights;
    const loaded = yield* Effect.all(
      {
        view: views.day({ input: { dateKey } }),
        recordableEvents: recordableEvents.list(),
        recordedEvents: recordedEvents.listRange({
          input: { startDateKey: dateKey, endDateKey: dateKey },
        }),
        weight: bodyWeights.findByDate({ input: { dateKey } }),
      },
      { concurrency: "unbounded" }
    );

    return {
      foods: loaded.view.foods,
      mealEntries: loaded.view.mealEntries,
      mode:
        loaded.view.day._tag === "OpenedDay"
          ? loaded.view.day.dailyLog.mode
          : ("eating" as const),
      plan: loaded.view.day.selectedPlan,
      recordableEvents: loaded.recordableEvents,
      recordedEvents: loaded.recordedEvents,
      weight: loaded.weight,
    };
  });

export const DayTimelineStates = Machine.state({
  fields: { dateKey: Domain.DateKey },
  states: {
    Loading: {},
    Failed: { fields: { message: Schema.String } },
    Ready: { fields: { data: DayTimelineData } },
  },
});

export const DayTimelineEvents = Machine.events({ Retry: {} });

export const DayTimelineMachine = Machine.make({
  id: "DayTimeline",
  root: DayTimelineStates,
  events: DayTimelineEvents,
  input: Schema.Struct({ dateKey: Domain.DateKey }),
  effects: { loadTimeline: _loadTimeline },
  streams: {
    reloadTimeline: (dateKey: Domain.DateKey) =>
      reloadOnDataChange(_loadTimeline(dateKey)),
  },
}).handle({
  root: ({ input }) => ({ dateKey: input.dateKey }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadTimeline",
        input: ({ root }) => root.dateKey,
        onDone: {
          target: "Ready",
          data: ({ output }) => ({ data: output }),
        },
        onFailure: {
          target: "Failed",
          data: ({ error }) => ({
            message: remoteFailureMessage({
              error,
              fallback: "Could not load this day. Please try again.",
            }),
          }),
        },
      },
    },
    Failed: { on: { Retry: { target: "Loading" } } },
    Ready: {
      invoke: {
        src: "reloadTimeline",
        input: ({ root }) => root.dateKey,
        onElement: {
          update: { Ready: ({ element }) => ({ data: element }) },
        },
        onDone: { stay: true },
      },
    },
  },
});
