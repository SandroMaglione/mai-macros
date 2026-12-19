import * as EventDomain from "@mai/event-tracking/domain";
import * as RecordableEventsService from "@mai/event-tracking/services/recordable-events";
import * as RecordedEventsService from "@mai/event-tracking/services/recorded-events";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import { Array, Effect, Order, Schema } from "effect";

import { reloadOnDataChange } from "./services/data-changes.ts";

export const DayTrackersData = Schema.Struct({
  recordableEvents: Schema.Array(EventDomain.RecordableEvent),
  recordedEvents: Schema.Array(EventDomain.RecordedEvent),
});

export type DayTrackersData = typeof DayTrackersData.Type;

export const loadDayTrackers = (dateKey: EventDomain.DateKey) =>
  Effect.gen(function* () {
    const recordableEvents = yield* RecordableEventsService.RecordableEvents;
    const recordedEvents = yield* RecordedEventsService.RecordedEvents;
    const loaded = yield* Effect.all(
      {
        trackers: recordableEvents.list(),
        entries: recordedEvents.listRange({
          input: { startDateKey: dateKey, endDateKey: dateKey },
        }),
      },
      { concurrency: "unbounded" }
    );

    return {
      recordableEvents: Array.sort(
        loaded.trackers.filter((tracker) => tracker.archivedAt === undefined),
        Order.mapInput(
          Order.Number,
          (tracker: EventDomain.RecordableEvent) => tracker.position
        )
      ),
      recordedEvents: loaded.entries,
    };
  });

export const DayTrackersStates = Machine.state({
  fields: {
    dateKey: EventDomain.DateKey,
    todayDateKey: EventDomain.DateKey,
    data: DayTrackersData,
    message: Schema.NullOr(Schema.String),
  },
  states: {
    Loading: {},
    Failed: {},
    Ready: {},
    Adding: { fields: { recordableEventId: EventDomain.RecordableEventId } },
  },
});

export const DayTrackersEvents = Machine.events({
  AddOne: { recordableEventId: EventDomain.RecordableEventId },
  Retry: {},
});

export const DayTrackersMachine = Machine.make({
  id: "DayTrackers",
  root: DayTrackersStates,
  events: DayTrackersEvents,
  input: Schema.Struct({
    dateKey: EventDomain.DateKey,
    todayDateKey: EventDomain.DateKey,
  }),
  streams: {
    reloadTrackers: (dateKey: EventDomain.DateKey) =>
      reloadOnDataChange(loadDayTrackers(dateKey)),
  },
  effects: {
    loadTrackers: loadDayTrackers,
    addOne: (input: {
      readonly dateKey: EventDomain.DateKey;
      readonly todayDateKey: EventDomain.DateKey;
      readonly recordableEventId: EventDomain.RecordableEventId;
      readonly value: EventDomain.EntryValue | undefined;
    }) =>
      Effect.gen(function* () {
        const recordedEvents = yield* RecordedEventsService.RecordedEvents;
        const fields = {
          recordableEventId: input.recordableEventId,
          ...(input.value === undefined ? {} : { value: input.value }),
        };

        if (input.dateKey === input.todayDateKey) {
          yield* recordedEvents.recordNow({ input: fields });
        } else {
          yield* recordedEvents.recordOnDay({
            input: { ...fields, dateKey: input.dateKey },
          });
        }

        return yield* loadDayTrackers(input.dateKey);
      }),
  },
}).handle({
  root: ({ input }) => ({
    dateKey: input.dateKey,
    todayDateKey: input.todayDateKey,
    data: { recordableEvents: [], recordedEvents: [] },
    message: null,
  }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadTrackers",
        input: ({ root }) => root.dateKey,
        onDone: {
          target: "Ready",
          update: {
            root: ({ output, root }) => ({
              ...root,
              data: output,
              message: null,
            }),
          },
        },
        onFailure: {
          target: "Failed",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not load the trackers for this day.",
              }),
            }),
          },
        },
      },
    },
    Failed: {
      on: { Retry: { target: "Loading" } },
    },
    Ready: {
      invoke: {
        src: "reloadTrackers",
        input: ({ root }) => root.dateKey,
        onElement: {
          update: { root: ({ element, root }) => ({ ...root, data: element }) },
        },
        onDone: { stay: true },
      },
      on: {
        AddOne: {
          target: "Adding",
          data: ({ event }) => ({ recordableEventId: event.recordableEventId }),
          update: { root: ({ root }) => ({ ...root, message: null }) },
        },
      },
    },
    Adding: {
      invoke: {
        src: "addOne",
        input: ({ root, state }) => ({
          dateKey: root.dateKey,
          todayDateKey: root.todayDateKey,
          recordableEventId: state.recordableEventId,
          value: root.data.recordableEvents.find(
            (tracker) => tracker.id === state.recordableEventId
          )?.tapAmount,
        }),
        onDone: {
          target: "Ready",
          update: {
            root: ({ output, root }) => ({ ...root, data: output }),
          },
        },
        onFailure: {
          target: "Ready",
          update: {
            root: ({ error, root }) => ({
              ...root,
              message: remoteFailureMessage({
                error,
                fallback: "Could not add to this tracker. Please try again.",
              }),
            }),
          },
        },
      },
    },
  },
});
