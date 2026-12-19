import { describe, expect, it } from "@effect/vitest";
import * as EventDomain from "@mai/event-tracking/domain";
import * as RecordableEventsService from "@mai/event-tracking/services/recordable-events";
import * as RecordedEventsService from "@mai/event-tracking/services/recorded-events";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { Effect, Layer, Option, Ref, Schema, Stream } from "effect";

import {
  DayTrackersEvents,
  DayTrackersMachine,
  DayTrackersStates,
} from "@/machines/day-trackers-machine";
import {
  draftEntryInput,
  EventTrackerEvents,
  EventTrackerMachine,
  EventTrackerStates,
} from "@/machines/events-machine";
import { AppActivity } from "@/machines/services/app-activity";
import { DataChanges } from "@/machines/services/data-changes";

const _todayDateKey = EventDomain.DateKey.make("2026-11-08");

const _sleepId = EventDomain.RecordableEventId.make(
  "11111111-1111-4111-8111-111111111111"
);

const _painId = EventDomain.RecordableEventId.make(
  "33333333-3333-4333-8333-333333333333"
);

const _walkId = EventDomain.RecordableEventId.make(
  "44444444-4444-4444-8444-444444444444"
);

const _tracker = ({
  id,
  kind,
  name,
  position,
  unit,
}: {
  readonly id: EventDomain.RecordableEventId;
  readonly kind: EventDomain.TrackerKind;
  readonly name: string;
  readonly position: number;
  readonly unit: string | undefined;
}) =>
  Effect.orDie(
    Schema.decodeEffect(EventDomain.RecordableEvent)({
      id,
      name,
      emoji: "😴",
      kind,
      ...(unit === undefined ? {} : { unit }),
      position,
      createdAt: 100,
      updatedAt: 100,
    })
  );

const _entry = ({
  dateKey,
  id,
  note,
  ongoing,
  recordableEventId,
  value,
}: {
  readonly dateKey: string;
  readonly id: string;
  readonly note: string | undefined;
  readonly ongoing: boolean;
  readonly recordableEventId: EventDomain.RecordableEventId;
  readonly value: number | undefined;
}) =>
  Effect.orDie(
    Schema.decodeEffect(EventDomain.RecordedEvent)({
      id,
      recordableEventId,
      dateKey,
      occurredAt: 2_000,
      ...(value === undefined ? {} : { value }),
      ...(note === undefined ? {} : { note }),
      ongoing,
      createdAt: 2_000,
      updatedAt: 2_000,
    })
  );

const _fixtures = Effect.all({
  sleep: _tracker({
    id: _sleepId,
    kind: "score",
    name: "Sleep",
    position: 0,
    unit: undefined,
  }),
  pain: _tracker({
    id: _painId,
    kind: "note",
    name: "Knee",
    position: 1,
    unit: undefined,
  }),
  walk: _tracker({
    id: _walkId,
    kind: "count",
    name: "Walk",
    position: 2,
    unit: "min",
  }),
  sleepEntry: _entry({
    dateKey: "2026-11-08",
    id: "55555555-5555-4555-8555-555555555555",
    note: undefined,
    ongoing: false,
    recordableEventId: _sleepId,
    value: 4,
  }),
  painEntry: _entry({
    dateKey: "2026-11-05",
    id: "66666666-6666-4666-8666-666666666666",
    note: "Sore after the run",
    ongoing: true,
    recordableEventId: _painId,
    value: undefined,
  }),
  walkEntry: _entry({
    dateKey: "2026-11-08",
    id: "77777777-7777-4777-8777-777777777777",
    note: undefined,
    ongoing: false,
    recordableEventId: _walkId,
    value: 30,
  }),
});

const _idleServices = Layer.mergeAll(
  Layer.succeed(AppActivity, { activations: Stream.never }),
  Layer.succeed(DataChanges, { changes: Stream.never })
);

describe("draftEntryInput", () => {
  it.effect("reads amounts, scores and notes for each kind", () =>
    Effect.gen(function* () {
      const fixtures = yield* _fixtures;
      const draft = {
        recordableEventId: _walkId,
        amountInput: "1,5",
        noteInput: "  by the river ",
        ongoing: true,
        score: null,
      };

      expect(
        draftEntryInput({
          draft,
          recordableEvent: fixtures.walk,
          todayDateKey: _todayDateKey,
        })
      ).toEqual(
        Option.some({
          recordableEventId: _walkId,
          value: 1.5,
          note: "by the river",
          ongoing: false,
        })
      );
      expect(
        draftEntryInput({
          draft: { ...draft, amountInput: "lots" },
          recordableEvent: fixtures.walk,
          todayDateKey: _todayDateKey,
        })
      ).toEqual(Option.none());
      expect(
        draftEntryInput({
          draft: { ...draft, recordableEventId: _sleepId },
          recordableEvent: fixtures.sleep,
          todayDateKey: _todayDateKey,
        })
      ).toEqual(Option.none());
      expect(
        draftEntryInput({
          draft: { ...draft, recordableEventId: _sleepId, score: 3 },
          recordableEvent: fixtures.sleep,
          todayDateKey: _todayDateKey,
        })
      ).toEqual(
        Option.some({
          recordableEventId: _sleepId,
          value: 3,
          note: "by the river",
          ongoing: false,
        })
      );
      expect(
        draftEntryInput({
          draft: { ...draft, recordableEventId: _painId, noteInput: " " },
          recordableEvent: fixtures.pain,
          todayDateKey: _todayDateKey,
        })
      ).toEqual(Option.none());
      expect(
        draftEntryInput({
          draft: { ...draft, recordableEventId: _painId },
          recordableEvent: fixtures.pain,
          todayDateKey: _todayDateKey,
        })
      ).toEqual(
        Option.some({
          recordableEventId: _painId,
          value: null,
          note: "by the river",
          ongoing: true,
        })
      );
    })
  );
});

describe("EventTrackerMachine tracker entries", () => {
  it.live("records a score with a note and ends an ongoing note", () =>
    Effect.gen(function* () {
      const fixtures = yield* _fixtures;
      const recorded = yield* Ref.make<
        readonly RecordedEventsService.RecordNowInput[]
      >([]);
      const updates = yield* Ref.make<
        readonly RecordedEventsService.UpdateRecordedEventInput[]
      >([]);
      const machine = yield* LocalMachine.start(EventTrackerMachine, {
        todayDateKey: _todayDateKey,
        openRecordableEventId: _painId,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            _idleServices,
            Layer.mock(RecordableEventsService.RecordableEvents, {
              list: () =>
                Effect.succeed([fixtures.sleep, fixtures.pain, fixtures.walk]),
            }),
            Layer.mock(RecordedEventsService.RecordedEvents, {
              listRange: () => Effect.succeed([fixtures.painEntry]),
              recordNow: ({ input }) =>
                Effect.as(
                  Ref.update(recorded, (current) => [...current, input]),
                  new RecordedEventsService.RecordedEventNow({
                    recordableEvent: fixtures.sleep,
                    recordedEvent: fixtures.sleepEntry,
                  })
                ),
              update: ({ input }) =>
                Effect.as(
                  Ref.update(updates, (current) => [...current, input]),
                  new RecordedEventsService.UpdatedRecordedEvent({
                    previousRecordedEvent: fixtures.painEntry,
                    recordableEvent: fixtures.pain,
                    recordedEvent: new EventDomain.RecordedEvent({
                      ...fixtures.painEntry,
                      ongoing: false,
                      endDateKey: _todayDateKey,
                    }),
                  })
                ),
            })
          )
        )
      );
      const ready = yield* Machine.waitFor(machine, ({ state }) =>
        EventTrackerStates.matches(state, "Loaded.Ready")
      );

      expect(
        Option.map(
          EventTrackerStates.get(ready.state, "Loaded"),
          ({ focusRecordableEventId }) => focusRecordableEventId
        )
      ).toEqual(Option.some(_painId));

      yield* machine.send(EventTrackerEvents.CloseTracker());
      yield* machine.send(
        EventTrackerEvents.OpenEntry({ recordableEventId: _sleepId })
      );
      yield* machine.send(EventTrackerEvents.ChangeEntryScore({ value: 4 }));
      yield* machine.send(
        EventTrackerEvents.ChangeEntryNote({ value: "Woke once" })
      );
      yield* machine.send(EventTrackerEvents.SaveEntry());
      const saved = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          EventTrackerStates.matches(state, "Loaded.Ready") &&
          Option.exists(
            EventTrackerStates.get(state, "Loaded"),
            ({ data }) => data.recordedEvents.length === 2
          )
      );

      expect(yield* Ref.get(recorded)).toEqual([
        { recordableEventId: _sleepId, value: 4, note: "Woke once" },
      ]);
      expect(
        Option.map(
          EventTrackerStates.get(saved.state, "Loaded"),
          ({ entryDraft }) => entryDraft
        )
      ).toEqual(Option.some(null));

      yield* machine.send(
        EventTrackerEvents.EndPeriod({ recordedEvent: fixtures.painEntry })
      );
      const ended = yield* Machine.waitFor(
        machine,
        ({ state }) =>
          EventTrackerStates.matches(state, "Loaded.Ready") &&
          Option.exists(EventTrackerStates.get(state, "Loaded"), ({ data }) =>
            data.recordedEvents.some(
              (entry) => entry.id === fixtures.painEntry.id && !entry.ongoing
            )
          )
      );

      expect(yield* Ref.get(updates)).toEqual([
        {
          recordedEventId: fixtures.painEntry.id,
          note: "Sore after the run",
          endDateKey: _todayDateKey,
          ongoing: false,
        },
      ]);
      expect(EventTrackerStates.matches(ended.state, "Loaded.Ready")).toBe(
        true
      );
    }).pipe(Effect.scoped)
  );
});

const _startDayTrackers = ({
  dateKey,
  recorded,
  trackers,
}: {
  readonly dateKey: string;
  readonly recorded: Ref.Ref<
    readonly { readonly dateKey: string; readonly value: number | undefined }[]
  >;
  readonly trackers: readonly EventDomain.RecordableEvent[];
}) =>
  Effect.gen(function* () {
    const fixtures = yield* _fixtures;
    return yield* LocalMachine.start(DayTrackersMachine, {
      dateKey: EventDomain.DateKey.make(dateKey),
      todayDateKey: _todayDateKey,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          _idleServices,
          Layer.mock(RecordableEventsService.RecordableEvents, {
            list: () => Effect.succeed([...trackers]),
          }),
          Layer.mock(RecordedEventsService.RecordedEvents, {
            listRange: () => Effect.succeed([fixtures.painEntry]),
            recordOnDay: ({ input }) =>
              Effect.as(
                Ref.update(recorded, (current) => [
                  ...current,
                  { dateKey: input.dateKey, value: input.value },
                ]),
                new RecordedEventsService.RecordedEventOnDay({
                  recordableEvent: fixtures.sleep,
                  recordedEvent: fixtures.sleepEntry,
                })
              ),
          })
        )
      )
    );
  });

describe("DayTrackersMachine", () => {
  it.live("loads the day's active trackers and adds one to a count", () =>
    Effect.gen(function* () {
      const fixtures = yield* _fixtures;
      const recorded = yield* Ref.make<
        readonly {
          readonly dateKey: string;
          readonly value: number | undefined;
        }[]
      >([]);
      const archived = new EventDomain.RecordableEvent({
        ...fixtures.walk,
        archivedAt: fixtures.walk.updatedAt,
      });
      const machine = yield* _startDayTrackers({
        dateKey: "2026-11-07",
        recorded,
        trackers: [fixtures.pain, archived, fixtures.sleep],
      });
      const ready = yield* Machine.waitFor(machine, ({ state }) =>
        DayTrackersStates.matches(state, "Ready")
      );

      expect(
        ready.state.value.data.recordableEvents.map(({ name }) => name)
      ).toEqual(["Sleep", "Knee"]);
      expect(ready.state.value.data.recordedEvents).toEqual([
        fixtures.painEntry,
      ]);

      yield* machine.send(
        DayTrackersEvents.AddOne({ recordableEventId: _sleepId })
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        DayTrackersStates.matches(state, "Adding")
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        DayTrackersStates.matches(state, "Ready")
      );

      expect(yield* Ref.get(recorded)).toEqual([
        { dateKey: "2026-11-07", value: undefined },
      ]);
    }).pipe(Effect.scoped)
  );

  it.live("adds a tracker's tap amount on a future day", () =>
    Effect.gen(function* () {
      const fixtures = yield* _fixtures;
      const recorded = yield* Ref.make<
        readonly {
          readonly dateKey: string;
          readonly value: number | undefined;
        }[]
      >([]);
      const water = new EventDomain.RecordableEvent({
        ...fixtures.walk,
        name: EventDomain.RecordableEventName.make("Water"),
        unit: EventDomain.TrackerUnit.make("L"),
        tapAmount: EventDomain.EntryValue.make(0.25),
      });
      const machine = yield* _startDayTrackers({
        dateKey: "2026-11-20",
        recorded,
        trackers: [water],
      });
      yield* Machine.waitFor(machine, ({ state }) =>
        DayTrackersStates.matches(state, "Ready")
      );

      yield* machine.send(
        DayTrackersEvents.AddOne({ recordableEventId: water.id })
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        DayTrackersStates.matches(state, "Adding")
      );
      yield* Machine.waitFor(machine, ({ state }) =>
        DayTrackersStates.matches(state, "Ready")
      );

      expect(yield* Ref.get(recorded)).toEqual([
        { dateKey: "2026-11-20", value: 0.25 },
      ]);
    }).pipe(Effect.scoped)
  );
});
