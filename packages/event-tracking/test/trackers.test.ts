import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { assert, describe, it } from "vitest";

import {
  Domain,
  RecordableEvents,
  RecordedEvents,
  Trackers,
} from "../src/index.ts";
import { EventTrackingTestContext } from "./test-context.ts";

const _now = Date.parse("2026-12-19T09:00:00.000Z");

const _run = <A, E>(
  effect: Effect.Effect<
    A,
    E,
    RecordableEvents.RecordableEvents | RecordedEvents.RecordedEvents
  >
) => {
  const testContext = EventTrackingTestContext({});

  return Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(_now);

      return yield* effect;
    }).pipe(Effect.provide(testContext.layer))
  );
};

describe("Trackers", () => {
  it("keeps events made before trackers as counts", async () => {
    const tracker = await _run(
      Effect.gen(function* () {
        const recordableEvents = yield* RecordableEvents.RecordableEvents;
        const created = yield* recordableEvents.create({
          input: { emoji: "🏋️", name: "Trained" },
        });

        return created.recordableEvent;
      })
    );

    assert.equal(tracker.kind, "count");
    assert.equal(tracker.unit, undefined);
  });

  it("adds up count amounts and formats minutes as a duration", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const recordableEvents = yield* RecordableEvents.RecordableEvents;
        const recordedEvents = yield* RecordedEvents.RecordedEvents;
        const created = yield* recordableEvents.create({
          input: { emoji: "🧘", name: "Stretching", unit: "min" },
        });
        const first = yield* recordedEvents.recordNow({
          input: {
            recordableEventId: created.recordableEvent.id,
            value: 45,
          },
        });
        const second = yield* recordedEvents.recordNow({
          input: {
            recordableEventId: created.recordableEvent.id,
            value: 55,
            note: "Hips and shoulders",
          },
        });

        return {
          tracker: created.recordableEvent,
          entries: [first.recordedEvent, second.recordedEvent],
        };
      })
    );
    const total = Trackers.dayValue(result);

    assert.deepStrictEqual(total, Option.some(100));
    assert.equal(
      Trackers.formatDayValue({ tracker: result.tracker, value: 100 }),
      "1h 40"
    );
    assert.equal(Trackers.formatMinutes(65), "1h 05");
    assert.equal(Trackers.formatMinutes(120), "2h");
    assert.equal(Trackers.formatMinutes(15), "15 min");
    assert.equal(result.entries[1]?.note, "Hips and shoulders");
  });

  it("refuses a score outside 1 to 5 and a unit on a score tracker", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const recordableEvents = yield* RecordableEvents.RecordableEvents;
        const recordedEvents = yield* RecordedEvents.RecordedEvents;
        const unit = yield* Effect.flip(
          recordableEvents.create({
            input: { emoji: "😋", name: "Hunger", kind: "score", unit: "pts" },
          })
        );
        const created = yield* recordableEvents.create({
          input: { emoji: "😋", name: "Hunger", kind: "score" },
        });
        const missing = yield* Effect.flip(
          recordedEvents.recordNow({
            input: { recordableEventId: created.recordableEvent.id },
          })
        );
        const tooHigh = yield* Effect.flip(
          recordedEvents.recordNow({
            input: { recordableEventId: created.recordableEvent.id, value: 6 },
          })
        );
        const recorded = yield* recordedEvents.recordNow({
          input: { recordableEventId: created.recordableEvent.id, value: 2 },
        });

        return { unit, missing, tooHigh, recorded };
      })
    );

    assert.equal(result.unit._tag, "TrackerUnitNotAllowed");
    assert.equal(result.missing._tag, "RecordedEventDoesNotFitTracker");
    assert.equal(result.tooHigh._tag, "RecordedEventDoesNotFitTracker");
    assert.equal(result.recorded.recordedEvent.value, 2);
  });

  it("records an ongoing note and closes it with an end day", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const recordableEvents = yield* RecordableEvents.RecordableEvents;
        const recordedEvents = yield* RecordedEvents.RecordedEvents;
        const created = yield* recordableEvents.create({
          input: { emoji: "🤒", name: "Sick", kind: "note" },
        });
        const withoutText = yield* Effect.flip(
          recordedEvents.recordOnPastDay({
            input: {
              recordableEventId: created.recordableEvent.id,
              dateKey: "2026-12-16",
            },
          })
        );
        const started = yield* recordedEvents.recordOnPastDay({
          input: {
            recordableEventId: created.recordableEvent.id,
            dateKey: "2026-12-16",
            note: "Sore throat, training paused",
            ongoing: true,
          },
        });
        const whileOpen = yield* recordedEvents.listRange({
          input: { startDateKey: "2026-12-18", endDateKey: "2026-12-19" },
        });
        const closed = yield* recordedEvents.update({
          input: {
            recordedEventId: started.recordedEvent.id,
            note: "Sore throat, training paused",
            endDateKey: "2026-12-18",
          },
        });
        const afterClosing = yield* recordedEvents.listRange({
          input: { startDateKey: "2026-12-19", endDateKey: "2026-12-19" },
        });

        return { withoutText, started, whileOpen, closed, afterClosing };
      })
    );

    assert.equal(result.withoutText._tag, "RecordedEventDoesNotFitTracker");
    assert.isTrue(result.started.recordedEvent.ongoing);
    assert.equal(result.whileOpen.length, 1);
    assert.isFalse(result.closed.recordedEvent.ongoing);
    assert.equal(result.closed.recordedEvent.endDateKey, "2026-12-18");
    assert.isTrue(result.closed.previousRecordedEvent.ongoing);
    assert.equal(result.afterClosing.length, 0);
    assert.deepStrictEqual(
      Trackers.entryDateKeysInRange({
        entry: result.closed.recordedEvent,
        startDateKey: "2026-12-01",
        endDateKey: "2026-12-31",
        todayDateKey: Domain.DateKey.make("2026-12-19"),
      }),
      ["2026-12-16", "2026-12-17", "2026-12-18"]
    );
  });

  it("sums only the entries inside a range", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const recordableEvents = yield* RecordableEvents.RecordableEvents;
        const recordedEvents = yield* RecordedEvents.RecordedEvents;
        const created = yield* recordableEvents.create({
          input: { emoji: "🏋️", name: "Training", unit: "min" },
        });
        const recordableEventId = created.recordableEvent.id;
        const old = yield* recordedEvents.recordOnPastDay({
          input: { recordableEventId, dateKey: "2026-12-01", value: 90 },
        });
        const recent = yield* recordedEvents.recordOnPastDay({
          input: { recordableEventId, dateKey: "2026-12-15", value: 60 },
        });

        return {
          tracker: created.recordableEvent,
          entries: [old.recordedEvent, recent.recordedEvent],
        };
      })
    );
    const summary = Trackers.summarizeTrackerRange({
      ...result,
      startDateKey: "2026-12-13",
      endDateKey: "2026-12-19",
      todayDateKey: Domain.DateKey.make("2026-12-19"),
    });

    assert.equal(summary.days, 1);
    assert.equal(summary.entries, 1);
    assert.deepStrictEqual(summary.value, Option.some(60));
  });

  it("allows several days only on note trackers", () => {
    assert.isTrue(
      Option.isSome(
        Trackers.entryMisfit({
          kind: "count",
          details: { dateKey: "2026-12-10", endDateKey: "2026-12-12" },
        })
      )
    );
    assert.isTrue(
      Option.isSome(
        Trackers.entryMisfit({
          kind: "note",
          details: {
            dateKey: "2026-12-10",
            endDateKey: "2026-12-10",
            note: "Holiday",
          },
        })
      )
    );
    assert.isTrue(
      Option.isNone(
        Trackers.entryMisfit({
          kind: "note",
          details: {
            dateKey: "2026-12-10",
            endDateKey: "2026-12-12",
            note: "Holiday",
          },
        })
      )
    );
  });
});
