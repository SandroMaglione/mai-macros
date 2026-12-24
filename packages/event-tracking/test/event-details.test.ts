import { DateTime, Effect } from "effect";
import { TestClock } from "effect/testing";
import { assert, describe, it } from "vitest";

import {
  Attributes,
  EventTime,
  RecordableEvents,
  RecordedEvents,
  Trackers,
} from "../src/index.ts";
import { EventTrackingTestContext } from "./test-context.ts";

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
      yield* TestClock.setTime(Date.parse("2026-12-19T09:00:00.000Z"));

      return yield* effect;
    }).pipe(Effect.provide(testContext.layer))
  );
};

const _local = ({
  at,
  dateKey = "2026-12-19",
  details = {},
}: {
  readonly at?: string | undefined;
  readonly dateKey?: string | undefined;
  readonly details?: EventTime.EventTimeDetails | undefined;
}) =>
  EventTime.localEventTime({
    at: at === undefined ? undefined : DateTime.makeUnsafe(at),
    dateKey,
    details,
    offsetMinutesAt: () => 60,
  });

const _coffee = Effect.gen(function* () {
  const trackers = yield* RecordableEvents.RecordableEvents;
  const created = yield* trackers.create({
    input: {
      emoji: "☕",
      name: "Coffee",
      attributes: [
        {
          name: "Type",
          kind: "choice",
          options: [{ name: "Espresso" }, { name: "Americano" }],
        },
        { name: "Caffeinated", kind: "yes-no" },
        { name: "Strength", kind: "number", minimum: 1, maximum: 7 },
      ],
    },
  });
  const [type, caffeinated, strength] = created.recordableEvent.attributes;

  if (
    type?.kind !== "choice" ||
    caffeinated?.kind !== "yes-no" ||
    strength?.kind !== "number"
  ) {
    return yield* Effect.die("The tracker has its three attributes.");
  }

  const [espresso, americano] = type.options;

  if (espresso === undefined || americano === undefined) {
    return yield* Effect.die("The choice has its two options.");
  }

  return {
    tracker: created.recordableEvent,
    type,
    caffeinated,
    strength,
    espresso,
    americano,
  };
});

describe("Event times", () => {
  it("reads a time on the clock where it happened", () => {
    const saved = _local({
      at: "2026-12-19T06:15:00.000Z",
      details: { timeOffsetMinutes: 540, timeApproximate: true },
    });
    const older = _local({ at: "2026-12-19T06:15:00.000Z" });

    assert.equal(EventTime.eventTimeText(saved), "~15:15");
    assert.equal(EventTime.eventTimeText(older), "07:15");
    assert.equal(
      EventTime.eventTimeText(_local({ details: { dayPeriod: "evening" } })),
      "Evening"
    );
    assert.isNull(EventTime.eventTimeText(_local({})));
  });

  it("orders clock times, then the part of the day, then unknown times", () => {
    const times = [
      _local({}),
      _local({ details: { dayPeriod: "night" } }),
      _local({ at: "2026-12-19T23:30:00.000Z" }),
      _local({ details: { dayPeriod: "morning" } }),
      _local({ at: "2026-12-19T11:30:00.000Z" }),
      _local({ at: "2026-12-19T07:00:00.000Z" }),
    ];

    assert.deepEqual(
      times.sort(EventTime.LocalEventTimeOrder).map(EventTime.eventTimeText),
      ["08:00", "Morning", "12:30", "Night", "00:30", null]
    );
  });
});

describe("Entry times", () => {
  it("sets, replaces and removes the time of an entry", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const { tracker } = yield* _coffee;
        const entries = yield* RecordedEvents.RecordedEvents;
        const tapped = yield* entries.recordNow({
          input: { recordableEventId: tracker.id },
        });
        const recordedEventId = tapped.recordedEvent.id;
        const timed = yield* entries.setTime({
          input: {
            recordedEventId,
            occurredAt: Date.parse("2026-12-19T05:15:00.000Z"),
            timeOffsetMinutes: 60,
            timeApproximate: true,
          },
        });
        const period = yield* entries.setTime({
          input: { recordedEventId, occurredAt: null, dayPeriod: "morning" },
        });
        const unknown = yield* entries.setTime({
          input: { recordedEventId, occurredAt: null },
        });

        return [tapped, timed, period, unknown].map(
          ({ recordedEvent }) => recordedEvent
        );
      })
    );

    assert.deepEqual(
      result.map((entry) => [
        entry.occurredAt === undefined,
        entry.timeOffsetMinutes,
        entry.timeApproximate,
        entry.dayPeriod,
      ]),
      [
        [true, undefined, undefined, undefined],
        [false, 60, true, undefined],
        [true, undefined, undefined, "morning"],
        [true, undefined, undefined, undefined],
      ]
    );
  });
});

describe("Tracker attributes", () => {
  it("keeps typed values and refuses the ones that do not fit", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const coffee = yield* _coffee;
        const entries = yield* RecordedEvents.RecordedEvents;
        const record = (
          attributes: readonly (typeof Attributes.EntryAttribute.Encoded)[]
        ) =>
          entries.recordNow({
            input: { recordableEventId: coffee.tracker.id, attributes },
          });
        const saved = yield* record([
          {
            attributeId: coffee.type.id,
            kind: "choice",
            optionId: coffee.espresso.id,
          },
          { attributeId: coffee.caffeinated.id, kind: "yes-no", value: false },
        ]);
        const tooStrong = yield* record([
          { attributeId: coffee.strength.id, kind: "number", value: 8 },
        ]).pipe(Effect.flip);
        const wrongKind = yield* record([
          { attributeId: coffee.type.id, kind: "yes-no", value: true },
        ]).pipe(Effect.flip);

        return {
          text: Trackers.entryAttributeText({
            entry: saved.recordedEvent,
            tracker: coffee.tracker,
          }),
          reasons: [tooStrong, wrongKind].map((error) =>
            error._tag === "RecordedEventDoesNotFitTracker" ? error.reason : ""
          ),
        };
      })
    );

    assert.equal(result.text, "Espresso · Caffeinated: no");
    assert.deepEqual(result.reasons, [
      "Strength is a number from 1 to 7.",
      "Type is one of: Espresso, Americano.",
    ]);
  });

  it("renames in place and keeps removed options that entries use", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const coffee = yield* _coffee;
        const trackers = yield* RecordableEvents.RecordableEvents;
        const entries = yield* RecordedEvents.RecordedEvents;
        const saved = yield* entries.recordNow({
          input: {
            recordableEventId: coffee.tracker.id,
            attributes: [
              {
                attributeId: coffee.type.id,
                kind: "choice",
                optionId: coffee.americano.id,
              },
            ],
          },
        });
        const updated = yield* trackers.update({
          input: {
            recordableEventId: coffee.tracker.id,
            name: coffee.tracker.name,
            emoji: coffee.tracker.emoji,
            position: coffee.tracker.position,
            attributes: [
              {
                id: coffee.type.id,
                name: "Style",
                kind: "choice",
                options: [
                  { id: coffee.espresso.id, name: "Short" },
                  { name: "Filter" },
                ],
              },
            ],
          },
        });
        const renamed = yield* trackers.update({
          input: {
            recordableEventId: coffee.tracker.id,
            name: "Coffee cups",
            emoji: coffee.tracker.emoji,
            position: coffee.tracker.position,
          },
        });
        const duplicate = yield* trackers
          .update({
            input: {
              recordableEventId: coffee.tracker.id,
              name: "Coffee",
              emoji: coffee.tracker.emoji,
              position: coffee.tracker.position,
              attributes: [
                { name: "Milk", kind: "yes-no" },
                { name: "milk ", kind: "yes-no" },
              ],
            },
          })
          .pipe(Effect.flip);

        return { duplicate, renamed, saved, updated };
      })
    );
    const tracker = result.updated.recordableEvent;
    const [style] = Attributes.activeAttributes(tracker.attributes);

    assert.equal(tracker.attributes.length, 1);
    assert.equal(style?.name, "Style");
    assert.deepEqual(
      style?.kind === "choice"
        ? style.options.map(
            ({ archived, name }) =>
              `${name}${archived === true ? " (old)" : ""}`
          )
        : [],
      ["Short", "Filter", "Americano (old)"]
    );
    assert.equal(
      Trackers.entryAttributeText({
        entry: result.saved.recordedEvent,
        tracker,
      }),
      "Americano"
    );
    assert.deepEqual(
      result.renamed.recordableEvent.attributes,
      tracker.attributes
    );
    assert.equal(result.duplicate._tag, "InvalidTrackerAttributes");
  });

  it("refuses two overlapping periods of one tracker, not of two", async () => {
    const result = await _run(
      Effect.gen(function* () {
        const trackers = yield* RecordableEvents.RecordableEvents;
        const entries = yield* RecordedEvents.RecordedEvents;
        const travel = yield* trackers.create({
          input: { emoji: "✈️", name: "Travel", kind: "note" },
        });
        const sick = yield* trackers.create({
          input: { emoji: "🤒", name: "Sick", kind: "note" },
        });
        const period = ({
          dateKey,
          endDateKey,
          recordableEventId,
        }: {
          readonly dateKey: string;
          readonly endDateKey: string;
          readonly recordableEventId: string;
        }) =>
          entries.recordOnDay({
            input: { recordableEventId, dateKey, endDateKey, note: "Away" },
          });
        yield* period({
          recordableEventId: travel.recordableEvent.id,
          dateKey: "2026-12-10",
          endDateKey: "2026-12-14",
        });
        const overlapping = yield* period({
          recordableEventId: travel.recordableEvent.id,
          dateKey: "2026-12-14",
          endDateKey: "2026-12-20",
        }).pipe(Effect.flip);
        const after = yield* period({
          recordableEventId: travel.recordableEvent.id,
          dateKey: "2026-12-15",
          endDateKey: "2026-12-20",
        });
        const other = yield* period({
          recordableEventId: sick.recordableEvent.id,
          dateKey: "2026-12-12",
          endDateKey: "2026-12-16",
        });

        return { after, other, overlapping };
      })
    );

    assert.equal(result.overlapping._tag, "RecordedEventDoesNotFitTracker");
    assert.equal(result.after.recordedEvent.dateKey, "2026-12-15");
    assert.equal(result.other.recordedEvent.dateKey, "2026-12-12");
  });
});
