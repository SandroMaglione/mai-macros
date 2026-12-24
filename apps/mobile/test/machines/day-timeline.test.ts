import { describe, expect, it } from "@effect/vitest";
import * as EventDomain from "@mai/event-tracking/domain";
import * as RecordableEventsService from "@mai/event-tracking/services/recordable-events";
import * as RecordedEventsService from "@mai/event-tracking/services/recorded-events";
import * as Domain from "@mai/nutrition/domain";
import * as BodyWeights from "@mai/nutrition/services/body-weights";
import * as DailyLogs from "@mai/nutrition/services/daily-logs";
import * as NutritionViews from "@mai/nutrition/services/nutrition-views";
import { eventTimeText } from "@mai/event-tracking/event-time";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { Effect, Layer, Option, Queue, Ref, Schema, Stream } from "effect";

import { dayTimeline } from "@/lib/day-timeline";
import {
  eatenTimeChanged,
  eatenTimeInput,
  eatenTimeText,
} from "@/lib/eaten-time";
import {
  DayTimelineMachine,
  DayTimelineStates,
} from "@/machines/day-timeline-machine";
import { DataChanges } from "@/machines/services/data-changes";

const _dateKey = "2026-11-08";

const _at = (time: string) => Date.parse(`${_dateKey}T${time}:00Z`);

const _plan = Schema.decodeEffect(Domain.Plan)({
  id: "22222222-2222-4222-8222-222222222222",
  name: "Default",
  meals: [
    { id: "breakfast", name: "Breakfast", position: 0, createdAt: 100 },
    { id: "lunch", name: "Lunch", position: 1, createdAt: 100 },
  ],
  proteinTargetGrams: 120,
  carbsTargetGrams: 200,
  fatTargetGrams: 70,
  createdAt: 100,
});

const _food = ({
  id,
  mealId,
  name,
  time,
}: {
  readonly id: string;
  readonly mealId: string;
  readonly name: string;
  readonly time: {
    readonly eatenAt?: number;
    readonly timeOffsetMinutes?: number;
    readonly timeApproximate?: boolean;
    readonly dayPeriod?: "morning" | "evening";
  };
}) =>
  Schema.decodeEffect(Domain.OneOffMealEntry)({
    amountDescription: "one plate",
    createdAt: 100,
    dateKey: _dateKey,
    id,
    kind: "one-off",
    mealId,
    name,
    note: "",
    nutrients: {
      energyKcal: { _tag: "Recorded", value: 300 },
      proteinGrams: { _tag: "Unknown" },
      carbsGrams: { _tag: "Unknown" },
      fatGrams: { _tag: "Unknown" },
      fiberGrams: { _tag: "Unknown" },
      sugarGrams: { _tag: "Unknown" },
      saturatedFatGrams: { _tag: "Unknown" },
      saltGrams: { _tag: "Unknown" },
    },
    updatedAt: 100,
    ...time,
  });

const _tracker = ({
  id,
  kind,
  name,
  position,
}: {
  readonly id: string;
  readonly kind: EventDomain.TrackerKind;
  readonly name: string;
  readonly position: number;
}) =>
  Schema.decodeEffect(EventDomain.RecordableEvent)({
    id,
    name,
    emoji: "💊",
    kind,
    position,
    createdAt: 100,
    updatedAt: 100,
  });

const _fixtures = Effect.gen(function* () {
  const pill = yield* _tracker({
    id: "11111111-1111-4111-8111-111111111111",
    kind: "count",
    name: "Pill",
    position: 0,
  });
  const travel = yield* _tracker({
    id: "33333333-3333-4333-8333-333333333333",
    kind: "note",
    name: "Travel",
    position: 1,
  });
  const decodeEntry = Schema.decodeEffect(EventDomain.RecordedEvent);

  return {
    plan: yield* _plan,
    trackers: [travel, pill],
    toast: yield* _food({
      id: "44444444-4444-4444-8444-444444444441",
      mealId: "breakfast",
      name: "Toast",
      time: {
        eatenAt: _at("06:15"),
        timeOffsetMinutes: 60,
        timeApproximate: true,
      },
    }),
    egg: yield* _food({
      id: "44444444-4444-4444-8444-444444444442",
      mealId: "breakfast",
      name: "Egg",
      time: {
        eatenAt: _at("06:15"),
        timeOffsetMinutes: 60,
        timeApproximate: true,
      },
    }),
    soup: yield* _food({
      id: "44444444-4444-4444-8444-444444444443",
      mealId: "lunch",
      name: "Soup",
      time: { dayPeriod: "evening" },
    }),
    rice: yield* _food({
      id: "44444444-4444-4444-8444-444444444444",
      mealId: "lunch",
      name: "Rice",
      time: {},
    }),
    entries: [
      yield* decodeEntry({
        id: "55555555-5555-4555-8555-555555555551",
        recordableEventId: pill.id,
        dateKey: _dateKey,
        occurredAt: _at("11:00"),
        timeOffsetMinutes: 60,
        createdAt: 100,
        updatedAt: 100,
      }),
      yield* decodeEntry({
        id: "55555555-5555-4555-8555-555555555552",
        recordableEventId: pill.id,
        dateKey: _dateKey,
        createdAt: 100,
        updatedAt: 100,
      }),
      yield* decodeEntry({
        id: "55555555-5555-4555-8555-555555555553",
        recordableEventId: travel.id,
        dateKey: "2026-11-05",
        note: "Rome",
        ongoing: true,
        createdAt: 100,
        updatedAt: 100,
      }),
    ],
  };
}).pipe(Effect.orDie);

describe("dayTimeline", () => {
  it.effect("orders the day and keeps entries without a time apart", () =>
    Effect.gen(function* () {
      const fixtures = yield* _fixtures;
      const timeline = dayTimeline({
        dateKey: _dateKey,
        foods: [],
        mealEntries: [
          fixtures.rice,
          fixtures.soup,
          fixtures.toast,
          fixtures.egg,
        ],
        plan: fixtures.plan,
        recordableEvents: fixtures.trackers,
        recordedEvents: fixtures.entries,
      });

      expect(
        timeline.timed.map(({ item, minutesToNext }) => [
          eventTimeText(item.time),
          item._tag === "Meal"
            ? item.lines.map(({ name }) => name).join(", ")
            : item.tracker.name,
          minutesToNext,
        ])
      ).toEqual([
        ["~07:15", "Toast, Egg", 285],
        ["12:00", "Pill", 480],
        ["Evening", "Soup", null],
      ]);
      expect(
        timeline.untimed.map((item) =>
          item._tag === "Meal" ? item.title : item.tracker.name
        )
      ).toEqual(["Lunch", "Pill"]);
      expect(
        timeline.periods.map(({ text, tracker }) => [tracker.name, text])
      ).toEqual([["Travel", "Rome"]]);
    })
  );
});

describe("eaten time", () => {
  it.effect("reads stored details and only counts a typed change", () =>
    Effect.gen(function* () {
      const { rice, soup, toast } = yield* _fixtures;

      expect([toast, soup, rice].map(eatenTimeText)).toEqual([
        "~07:15",
        "Evening",
        null,
      ]);
      expect([toast, soup, rice].map(eatenTimeInput)).toEqual([
        "07:15",
        "",
        "",
      ]);
      expect(eatenTimeChanged({ previous: toast, text: "07:15" })).toBe(false);
      expect(eatenTimeChanged({ previous: soup, text: "" })).toBe(false);
      expect(eatenTimeChanged({ previous: soup, text: "20:00" })).toBe(true);
    })
  );
});

describe("DayTimelineMachine", () => {
  it.live("loads a day and reloads it when the data changes", () =>
    Effect.gen(function* () {
      const fixtures = yield* _fixtures;
      const changes = yield* Queue.unbounded<void>();
      const loads = yield* Ref.make(0);
      const dateKey = Domain.DateKey.make(_dateKey);
      const machine = yield* LocalMachine.start(DayTimelineMachine, {
        dateKey,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(DataChanges, { changes: Stream.fromQueue(changes) }),
            Layer.mock(NutritionViews.NutritionViews, {
              day: () =>
                Effect.succeed({
                  comparisonReport: {
                    activePlan: fixtures.plan,
                    days: [],
                    endDateKey: dateKey,
                    startDateKey: dateKey,
                  },
                  day: new DailyLogs.UnrecordedDay({
                    dateKey,
                    plans: [fixtures.plan],
                    selectedPlan: fixtures.plan,
                  }),
                  foods: [],
                  mealEntries: [fixtures.toast],
                  repeats: [],
                }),
            }),
            Layer.mock(RecordableEventsService.RecordableEvents, {
              list: () => Effect.succeed(fixtures.trackers),
            }),
            Layer.mock(RecordedEventsService.RecordedEvents, {
              listRange: () =>
                Effect.map(
                  Ref.updateAndGet(loads, (count) => count + 1),
                  (count) => fixtures.entries.slice(0, count)
                ),
            }),
            Layer.mock(BodyWeights.BodyWeights, {
              findByDate: () => Effect.succeed(null),
            })
          )
        )
      );
      const entryCount = (
        snapshot: Machine.Machine.Snapshot<
          Machine.Machine.States<typeof DayTimelineMachine>
        >
      ) =>
        DayTimelineStates.get(snapshot, "Ready").pipe(
          Option.map(({ data }) => data.recordedEvents.length)
        );

      yield* Machine.waitFor(machine, ({ state }) =>
        Option.contains(entryCount(state), 1)
      );
      yield* Queue.offer(changes, undefined);
      const reloaded = yield* Machine.waitFor(machine, ({ state }) =>
        Option.contains(entryCount(state), 2)
      );

      expect(DayTimelineStates.matches(reloaded.state, "Ready")).toBe(true);
    }).pipe(Effect.scoped)
  );
});
