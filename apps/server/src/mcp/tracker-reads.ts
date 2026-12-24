import type { ToolRefused } from "@mai/api/mcp/errors";
import type { TrackerEntryView, TrackerView } from "@mai/api/mcp/tools";
import {
  activeAttributes,
  namedAttributeValues,
} from "@mai/event-tracking/attributes";
import type {
  RecordableEvent,
  RecordedEvent,
} from "@mai/event-tracking/domain";
import { LocalEventTimeOrder } from "@mai/event-tracking/event-time";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { EventTrackingStore } from "@mai/event-tracking/services/store";
import { formatEntryValue, isPeriodEntry } from "@mai/event-tracking/trackers";
import { Array, DateTime, Effect, Option, Order, Predicate } from "effect";

import { OwnerDay, refuse, timeText } from "./owner-day.ts";
import { refusalsFrom } from "./refusals.ts";
import { normalizeText } from "./text-matching.ts";
import { attributeView } from "./tracker-attributes.ts";

const _byTag = refusalsFrom({
  RecordableEventArchived: {
    reason: "unknown-tracker",
    message:
      "That tracker is archived. list_trackers lists the trackers in use, and edit_tracker with archived false brings this one back.",
  },
  RecordableEventNotFound: {
    reason: "unknown-tracker",
    message: "That tracker no longer exists. list_trackers lists them.",
  },
  RecordableEventNameAlreadyExists: {
    reason: "tracker-exists",
    message:
      "A tracker with this name already exists. list_trackers lists it, with includeArchived for an archived one.",
  },
  TrackerUnitNotAllowed: {
    reason: "invalid-input",
    message: "Only a count tracker has a unit and a tap amount.",
  },
  RecordedEventNotFound: {
    reason: "unknown-entry",
    message:
      "No tracker entry has this id. get_timeline lists entries with their ids.",
  },
});

export const trackerRefusals = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catch((error): Effect.Effect<never, E | ToolRefused> =>
      Predicate.hasProperty(error, "_tag") &&
      (error._tag === "RecordedEventDoesNotFitTracker" ||
        error._tag === "InvalidTrackerAttributes") &&
      Predicate.hasProperty(error, "reason") &&
      Predicate.isString(error.reason)
        ? Effect.fail(
            refuse({
              reason:
                error._tag === "InvalidTrackerAttributes"
                  ? "invalid-input"
                  : "entry-does-not-fit",
              message: error.reason,
            })
          )
        : Effect.fail(error)
    ),
    _byTag
  );

export const trackerReads = Effect.gen(function* () {
  const ownerDay = yield* OwnerDay;
  const recordableEvents = yield* RecordableEvents;
  const recordedEvents = yield* RecordedEvents;
  const store = yield* EventTrackingStore;

  const allTrackers = recordableEvents.list().pipe(Effect.orDie);
  const allEntries = store.listRecordedEvents.pipe(Effect.orDie);

  const findTracker = (options: {
    readonly name: string;
    readonly archived: boolean;
  }) =>
    Effect.gen(function* () {
      const trackers = yield* allTrackers;
      const active = trackers.filter(
        (tracker) => tracker.archivedAt === undefined
      );
      const wanted = normalizeText(options.name);
      return yield* Option.match(
        Array.findFirst(
          options.archived ? trackers : active,
          (tracker) =>
            tracker.id === options.name ||
            normalizeText(tracker.name) === wanted
        ),
        {
          onNone: () =>
            Effect.fail(
              refuse({
                reason: "unknown-tracker",
                message: Array.isReadonlyArrayNonEmpty(active)
                  ? `The owner has no tracker named "${options.name}". Trackers: ${active.map((tracker) => tracker.name).join(", ")}. If none fits, propose a new one to the owner and create it with create_tracker once they agree.`
                  : `The owner has no trackers yet. Propose one to the owner and create it with create_tracker once they agree.`,
              })
            ),
          onSome: Effect.succeed,
        }
      );
    });

  const localTimeOf = Effect.map(
    ownerDay.localTime,
    (timeOf) => (entry: RecordedEvent) =>
      timeOf({ at: entry.occurredAt, dateKey: entry.dateKey, details: entry })
  );

  const entryView = (options: {
    readonly entry: RecordedEvent;
    readonly tracker: RecordableEvent;
  }) =>
    Effect.map(localTimeOf, (timeOf): TrackerEntryView => {
      const { entry, tracker } = options;
      return {
        entryId: entry.id,
        tracker: tracker.name,
        emoji: tracker.emoji,
        kind: tracker.kind,
        date: entry.dateKey,
        endDate: entry.endDateKey ?? null,
        ongoing: entry.ongoing,
        value: entry.value ?? null,
        valueText: formatEntryValue({ entry, tracker }),
        note: entry.note ?? null,
        time: timeText(timeOf(entry)),
        attributes: namedAttributeValues({
          attributes: tracker.attributes,
          values: entry.attributes,
        }),
      };
    });

  const entryViews = (entries: readonly RecordedEvent[]) =>
    Effect.gen(function* () {
      const trackers = yield* allTrackers;
      const views = yield* Effect.forEach(entries, (entry) =>
        Option.match(
          Array.findFirst(
            trackers,
            (tracker) => tracker.id === entry.recordableEventId
          ),
          {
            onNone: () => Effect.succeed(Option.none<TrackerEntryView>()),
            onSome: (tracker) =>
              Effect.map(entryView({ entry, tracker }), Option.some),
          }
        )
      );
      return Array.getSomes(views);
    });

  const listRange = (range: {
    readonly startDateKey: string;
    readonly endDateKey: string;
  }) =>
    Effect.gen(function* () {
      const entries = yield* recordedEvents
        .listRange({ input: range })
        .pipe(Effect.orDie);
      const timeOf = yield* localTimeOf;
      return Array.sort(
        entries,
        Order.combineAll([
          Order.mapInput(Order.String, (entry: RecordedEvent) => entry.dateKey),
          Order.mapInput(LocalEventTimeOrder, timeOf),
          Order.mapInput(Order.Number, (entry: RecordedEvent) =>
            DateTime.toEpochMillis(entry.createdAt)
          ),
        ])
      );
    });

  const trackerView = (tracker: RecordableEvent) =>
    Effect.gen(function* () {
      const entries = (yield* allEntries).filter(
        (entry) => entry.recordableEventId === tracker.id
      );
      return {
        name: tracker.name,
        emoji: tracker.emoji,
        kind: tracker.kind,
        unit: tracker.unit ?? null,
        tapAmount: tracker.tapAmount ?? null,
        attributes: activeAttributes(tracker.attributes).map(attributeView),
        archived: tracker.archivedAt !== undefined,
        lastEntryDate: entries.reduce<string | null>(
          (last, entry) =>
            last === null || entry.dateKey > last ? entry.dateKey : last,
          null
        ),
        ongoing: yield* entryViews(entries.filter((entry) => entry.ongoing)),
      } satisfies TrackerView;
    });

  return {
    allTrackers,
    allEntries,
    findTracker,
    localTimeOf,
    entryView,
    entryViews,
    listRange,
    trackerView,
    dayEntryViews: (dateKey: string) =>
      Effect.flatMap(
        listRange({ startDateKey: dateKey, endDateKey: dateKey }),
        entryViews
      ),
    periodViews: (range: {
      readonly startDateKey: string;
      readonly endDateKey: string;
    }) =>
      Effect.flatMap(listRange(range), (entries) =>
        entryViews(entries.filter(isPeriodEntry))
      ),
  };
});
