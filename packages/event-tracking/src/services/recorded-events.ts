import {
  Array,
  Context,
  Data,
  DateTime,
  Effect,
  Layer,
  Option,
  Schema,
} from "effect";
import { SecureRandom } from "effect/crypto";

import { EntryAttribute, entryAttributesMisfit } from "../attributes.ts";
import {
  DateKey,
  EntryNote,
  EntryValue,
  RecordableEvent,
  RecordableEventId,
  RecordedEvent,
  RecordedEventId,
} from "../domain.ts";
import {
  EventTimeDetails,
  NoTimeDetails,
  storedTimeDetails,
} from "../event-time.ts";
import { entryMisfit, isPeriodEntry, periodsOverlap } from "../trackers.ts";
import { RecordableEventNotFound } from "./recordable-events.ts";
import { EventTrackingStore } from "./store.ts";
import { EventTrackingTimeZone } from "./time-zone.ts";

export { RecordableEventNotFound } from "./recordable-events.ts";

const _EntryInputFields = {
  value: Schema.optional(EntryValue),
  note: Schema.optional(EntryNote),
  endDateKey: Schema.optional(DateKey),
  ongoing: Schema.optional(Schema.Boolean),
  attributes: Schema.optional(Schema.Array(EntryAttribute)),
};

const _RecordNowInput = Schema.Struct({
  recordableEventId: RecordableEventId,
  ..._EntryInputFields,
});

const _RecordOnPastDayInput = Schema.Struct({
  recordableEventId: RecordableEventId,
  dateKey: DateKey,
  ..._EntryInputFields,
});

const _RecordOnDayInput = Schema.Struct({
  recordableEventId: RecordableEventId,
  dateKey: DateKey,
  ..._EntryInputFields,
  occurredAt: Schema.optional(Schema.DateTimeUtcFromMillis),
  ...EventTimeDetails,
});

const _UpdateRecordedEventInput = Schema.Struct({
  recordedEventId: RecordedEventId,
  ..._EntryInputFields,
});

const _SetRecordedEventTimeInput = Schema.Struct({
  recordedEventId: RecordedEventId,
  occurredAt: Schema.NullOr(Schema.DateTimeUtcFromMillis),
  ...EventTimeDetails,
});

const _RecordManyOnPastDayInput = Schema.Struct({
  dateKey: DateKey,
  recordableEventIds: Schema.Array(RecordableEventId).check(
    Schema.isNonEmpty()
  ),
});

const _ListRecentRecordedEventsInput = Schema.Struct({
  limit: Schema.Int.check(Schema.isGreaterThan(0)),
});

const _ListRecordedEventsRangeInput = Schema.Struct({
  endDateKey: DateKey,
  startDateKey: DateKey,
});

const _DeleteRecordedEventInput = Schema.Struct({
  recordedEventId: RecordedEventId,
});

export type RecordNowInput = typeof _RecordNowInput.Encoded;

export type RecordOnPastDayInput = typeof _RecordOnPastDayInput.Encoded;

export type RecordOnDayInput = typeof _RecordOnDayInput.Encoded;

export type RecordManyOnPastDayInput = typeof _RecordManyOnPastDayInput.Encoded;

export type ListRecentRecordedEventsInput =
  typeof _ListRecentRecordedEventsInput.Encoded;

export type ListRecordedEventsRangeInput =
  typeof _ListRecordedEventsRangeInput.Encoded;

export type DeleteRecordedEventInput = typeof _DeleteRecordedEventInput.Encoded;

export type UpdateRecordedEventInput = typeof _UpdateRecordedEventInput.Encoded;

export type SetRecordedEventTimeInput =
  typeof _SetRecordedEventTimeInput.Encoded;

type _EntryFields = {
  readonly value?: EntryValue | undefined;
  readonly note?: EntryNote | undefined;
  readonly endDateKey?: DateKey | undefined;
  readonly ongoing?: boolean | undefined;
  readonly attributes?: readonly EntryAttribute[] | undefined;
};

export class RecordedEventNow extends Data.TaggedClass("RecordedEventNow")<{
  readonly recordableEvent: RecordableEvent;
  readonly recordedEvent: RecordedEvent;
}> {}

export class RecordedEventOnPastDay extends Data.TaggedClass(
  "RecordedEventOnPastDay"
)<{
  readonly recordableEvent: RecordableEvent;
  readonly recordedEvent: RecordedEvent;
}> {}

export class RecordedEventOnDay extends Data.TaggedClass("RecordedEventOnDay")<{
  readonly recordableEvent: RecordableEvent;
  readonly recordedEvent: RecordedEvent;
}> {}

export class RecordedEventsOnPastDay extends Data.TaggedClass(
  "RecordedEventsOnPastDay"
)<{
  readonly recordedEvents: readonly RecordedEvent[];
}> {}

export class UpdatedRecordedEvent extends Data.TaggedClass(
  "UpdatedRecordedEvent"
)<{
  readonly previousRecordedEvent: RecordedEvent;
  readonly recordableEvent: RecordableEvent;
  readonly recordedEvent: RecordedEvent;
}> {}

export class DeletedRecordedEvent extends Data.TaggedClass(
  "DeletedRecordedEvent"
)<{
  readonly recordedEvent: RecordedEvent;
}> {}

export class RecordableEventArchived extends Data.TaggedError(
  "RecordableEventArchived"
)<{
  readonly recordableEventId: RecordableEventId;
}> {}

export class RecordedEventDoesNotFitTracker extends Data.TaggedError(
  "RecordedEventDoesNotFitTracker"
)<{
  readonly recordableEventId: RecordableEventId;
  readonly reason: string;
}> {}

export class RecordedEventNotFound extends Data.TaggedError(
  "RecordedEventNotFound"
)<{
  readonly recordedEventId: RecordedEventId;
}> {}

export class RecordedEventDateNotInPast extends Data.TaggedError(
  "RecordedEventDateNotInPast"
)<{
  readonly dateKey: DateKey;
  readonly todayDateKey: DateKey;
}> {}

export class InvalidRecordedEventDateRange extends Data.TaggedError(
  "InvalidRecordedEventDateRange"
)<{
  readonly endDateKey: DateKey;
  readonly startDateKey: DateKey;
}> {}

const _sortRecordedEvents = (recordedEvents: readonly RecordedEvent[]) =>
  [...recordedEvents].sort((left, right) => {
    const dateOrder = right.dateKey.localeCompare(left.dateKey);

    if (dateOrder !== 0) {
      return dateOrder;
    }

    const leftOccurredAt =
      left.occurredAt === undefined
        ? null
        : DateTime.toEpochMillis(left.occurredAt);
    const rightOccurredAt =
      right.occurredAt === undefined
        ? null
        : DateTime.toEpochMillis(right.occurredAt);

    if (leftOccurredAt !== null && rightOccurredAt !== null) {
      const occurrenceOrder = rightOccurredAt - leftOccurredAt;

      if (occurrenceOrder !== 0) {
        return occurrenceOrder;
      }
    } else if (leftOccurredAt !== null) {
      return -1;
    } else if (rightOccurredAt !== null) {
      return 1;
    }

    const createdAtOrder =
      DateTime.toEpochMillis(right.createdAt) -
      DateTime.toEpochMillis(left.createdAt);

    return createdAtOrder === 0
      ? right.id.localeCompare(left.id)
      : createdAtOrder;
  });

export class RecordedEvents extends Context.Service<RecordedEvents>()(
  "RecordedEvents",
  {
    make: Effect.gen(function* () {
      const store = yield* EventTrackingStore;
      const crypto = yield* SecureRandom.SecureRandom;
      const timeZone = yield* EventTrackingTimeZone;
      const findRecordableEvent = Effect.fn(
        "RecordedEvents.findRecordableEvent"
      )(function* (recordableEventId: RecordableEventId) {
        const recordableEvents =
          yield* store.findRecordableEventById(recordableEventId);

        return yield* Array.head(recordableEvents).pipe(
          Option.match({
            onNone: () => new RecordableEventNotFound({ recordableEventId }),
            onSome: Effect.succeed,
          })
        );
      });
      const findRecordedEvent = Effect.fn("RecordedEvents.findRecordedEvent")(
        function* (recordedEventId: RecordedEventId) {
          return yield* Array.head(
            yield* store.findRecordedEventById(recordedEventId)
          ).pipe(
            Option.match({
              onNone: () => new RecordedEventNotFound({ recordedEventId }),
              onSome: Effect.succeed,
            })
          );
        }
      );
      const ensureRecordable = Effect.fn("RecordedEvents.ensureRecordable")(
        function* (recordableEventId: RecordableEventId) {
          const recordableEvent = yield* findRecordableEvent(recordableEventId);

          if (recordableEvent.archivedAt !== undefined) {
            return yield* new RecordableEventArchived({ recordableEventId });
          }

          return recordableEvent;
        }
      );
      const ensureFits = Effect.fn("RecordedEvents.ensureFits")(function* ({
        dateKey,
        fields,
        previous,
        recordableEvent,
      }: {
        readonly dateKey: DateKey;
        readonly fields: _EntryFields;
        readonly previous: RecordedEvent | null;
        readonly recordableEvent: RecordableEvent;
      }) {
        const details = { dateKey, ...fields };
        const misfit = entryMisfit({
          kind: recordableEvent.kind,
          details,
        }).pipe(
          Option.orElse(() =>
            entryAttributesMisfit({
              attributes: recordableEvent.attributes,
              previous: previous?.attributes ?? [],
              values: fields.attributes ?? [],
            })
          )
        );

        if (Option.isSome(misfit)) {
          return yield* new RecordedEventDoesNotFitTracker({
            recordableEventId: recordableEvent.id,
            reason: misfit.value,
          });
        }

        if (fields.ongoing !== true && fields.endDateKey === undefined) {
          return;
        }

        const overlapping = (yield* store.listRecordedEvents).find(
          (recordedEvent) =>
            recordedEvent.recordableEventId === recordableEvent.id &&
            recordedEvent.id !== previous?.id &&
            isPeriodEntry(recordedEvent) &&
            periodsOverlap({ first: recordedEvent, second: details })
        );

        if (overlapping !== undefined) {
          return yield* new RecordedEventDoesNotFitTracker({
            recordableEventId: recordableEvent.id,
            reason: `${recordableEvent.name} is already recorded from ${overlapping.dateKey}${overlapping.endDateKey === undefined ? " and still going" : ` to ${overlapping.endDateKey}`}. Edit that entry instead.`,
          });
        }
      });
      const makeRecordedEvent = Effect.fn("RecordedEvents.makeRecordedEvent")(
        function* ({
          dateKey,
          fields,
          now,
          recordableEvent,
          time,
        }: {
          readonly dateKey: DateKey;
          readonly fields: _EntryFields;
          readonly now: number;
          readonly recordableEvent: RecordableEvent;
          readonly time: {
            readonly occurredAt?: DateTime.Utc | undefined;
          } & EventTimeDetails;
        }) {
          yield* ensureFits({
            dateKey,
            fields,
            previous: null,
            recordableEvent,
          });

          return yield* Schema.decodeEffect(RecordedEvent)({
            id: yield* crypto.uuidV4(),
            recordableEventId: recordableEvent.id,
            dateKey,
            ...(time.occurredAt === undefined
              ? {}
              : { occurredAt: DateTime.toEpochMillis(time.occurredAt) }),
            ...storedTimeDetails({
              hasClockTime: time.occurredAt !== undefined,
              details: time,
            }),
            ...(fields.value === undefined ? {} : { value: fields.value }),
            ...(fields.note === undefined ? {} : { note: fields.note }),
            ...(fields.endDateKey === undefined
              ? {}
              : { endDateKey: fields.endDateKey }),
            ongoing: fields.ongoing === true,
            attributes: fields.attributes ?? [],
            createdAt: now,
            updatedAt: now,
          });
        }
      );

      return {
        recordNow: Effect.fn("RecordedEvents.recordNow")(function* ({
          input,
        }: {
          readonly input: RecordNowInput;
        }) {
          const decodedInput =
            yield* Schema.decodeEffect(_RecordNowInput)(input);
          const recordableEvent = yield* ensureRecordable(
            decodedInput.recordableEventId
          );
          const currentDateTime = yield* DateTime.now;
          const currentTimeZone = yield* timeZone.current;
          const now = DateTime.toEpochMillis(currentDateTime);
          const localDateTime = DateTime.setZone(
            currentDateTime,
            currentTimeZone
          );
          const dateKey = yield* Schema.decodeEffect(DateKey)(
            DateTime.formatIsoDate(localDateTime)
          );
          const recordedEvent = yield* makeRecordedEvent({
            dateKey,
            fields: decodedInput,
            now,
            recordableEvent,
            time: {},
          });

          yield* store.insertRecordedEvent(recordedEvent);

          return new RecordedEventNow({
            recordableEvent,
            recordedEvent,
          });
        }),

        recordOnPastDay: Effect.fn("RecordedEvents.recordOnPastDay")(
          function* ({ input }: { readonly input: RecordOnPastDayInput }) {
            const decodedInput = yield* Schema.decodeEffect(
              _RecordOnPastDayInput
            )(input);
            const currentDateTime = yield* DateTime.now;
            const currentTimeZone = yield* timeZone.current;
            const localDateTime = DateTime.setZone(
              currentDateTime,
              currentTimeZone
            );
            const todayDateKey = yield* Schema.decodeEffect(DateKey)(
              DateTime.formatIsoDate(localDateTime)
            );

            if (decodedInput.dateKey >= todayDateKey) {
              return yield* new RecordedEventDateNotInPast({
                dateKey: decodedInput.dateKey,
                todayDateKey,
              });
            }

            const recordableEvent = yield* ensureRecordable(
              decodedInput.recordableEventId
            );
            const now = DateTime.toEpochMillis(currentDateTime);
            const recordedEvent = yield* makeRecordedEvent({
              dateKey: decodedInput.dateKey,
              fields: decodedInput,
              now,
              recordableEvent,
              time: {},
            });

            yield* store.insertRecordedEvent(recordedEvent);

            return new RecordedEventOnPastDay({
              recordableEvent,
              recordedEvent,
            });
          }
        ),

        recordOnDay: Effect.fn("RecordedEvents.recordOnDay")(function* ({
          input,
        }: {
          readonly input: RecordOnDayInput;
        }) {
          const decodedInput =
            yield* Schema.decodeEffect(_RecordOnDayInput)(input);
          const recordableEvent = yield* ensureRecordable(
            decodedInput.recordableEventId
          );
          const now = DateTime.toEpochMillis(yield* DateTime.now);
          const recordedEvent = yield* makeRecordedEvent({
            dateKey: decodedInput.dateKey,
            fields: decodedInput,
            now,
            recordableEvent,
            time: decodedInput,
          });

          yield* store.insertRecordedEvent(recordedEvent);

          return new RecordedEventOnDay({ recordableEvent, recordedEvent });
        }),

        recordManyOnPastDay: Effect.fn("RecordedEvents.recordManyOnPastDay")(
          function* ({ input }: { readonly input: RecordManyOnPastDayInput }) {
            const decodedInput = yield* Schema.decodeEffect(
              _RecordManyOnPastDayInput
            )(input);
            const currentDateTime = yield* DateTime.now;
            const currentTimeZone = yield* timeZone.current;
            const localDateTime = DateTime.setZone(
              currentDateTime,
              currentTimeZone
            );
            const todayDateKey = yield* Schema.decodeEffect(DateKey)(
              DateTime.formatIsoDate(localDateTime)
            );

            if (decodedInput.dateKey >= todayDateKey) {
              return yield* new RecordedEventDateNotInPast({
                dateKey: decodedInput.dateKey,
                todayDateKey,
              });
            }

            const recordableEvents = yield* Effect.forEach(
              decodedInput.recordableEventIds,
              ensureRecordable
            );
            const now = DateTime.toEpochMillis(currentDateTime);
            const recordedEvents = yield* Effect.forEach(
              recordableEvents,
              (recordableEvent) =>
                makeRecordedEvent({
                  dateKey: decodedInput.dateKey,
                  fields: {},
                  now,
                  recordableEvent,
                  time: {},
                })
            );

            yield* store.insertRecordedEvents(recordedEvents);

            return new RecordedEventsOnPastDay({ recordedEvents });
          }
        ),

        listRecent: Effect.fn("RecordedEvents.listRecent")(function* ({
          input,
        }: {
          readonly input: ListRecentRecordedEventsInput;
        }) {
          const decodedInput = yield* Schema.decodeEffect(
            _ListRecentRecordedEventsInput
          )(input);
          const recordedEvents = yield* store.listRecentRecordedEvents(
            decodedInput.limit
          );

          return _sortRecordedEvents(recordedEvents);
        }),

        listRange: Effect.fn("RecordedEvents.listRange")(function* ({
          input,
        }: {
          readonly input: ListRecordedEventsRangeInput;
        }) {
          const decodedInput = yield* Schema.decodeEffect(
            _ListRecordedEventsRangeInput
          )(input);

          if (decodedInput.startDateKey > decodedInput.endDateKey) {
            return yield* new InvalidRecordedEventDateRange({
              endDateKey: decodedInput.endDateKey,
              startDateKey: decodedInput.startDateKey,
            });
          }

          const recordedEvents =
            yield* store.findRecordedEventsByRange(decodedInput);

          return _sortRecordedEvents(recordedEvents);
        }),

        update: Effect.fn("RecordedEvents.update")(function* ({
          input,
        }: {
          readonly input: UpdateRecordedEventInput;
        }) {
          const decodedInput = yield* Schema.decodeEffect(
            _UpdateRecordedEventInput
          )(input);
          const previousRecordedEvent = yield* findRecordedEvent(
            decodedInput.recordedEventId
          );
          const recordableEvent = yield* findRecordableEvent(
            previousRecordedEvent.recordableEventId
          );

          const attributes =
            decodedInput.attributes ?? previousRecordedEvent.attributes;

          yield* ensureFits({
            dateKey: previousRecordedEvent.dateKey,
            fields: { ...decodedInput, attributes },
            previous: previousRecordedEvent,
            recordableEvent,
          });

          const encodedPreviousRecordedEvent = yield* Schema.encodeEffect(
            RecordedEvent
          )(previousRecordedEvent);
          const recordedEvent = yield* Schema.decodeEffect(RecordedEvent)({
            ...encodedPreviousRecordedEvent,
            value: decodedInput.value,
            note: decodedInput.note,
            endDateKey: decodedInput.endDateKey,
            ongoing: decodedInput.ongoing === true,
            attributes,
            updatedAt: Math.max(
              DateTime.toEpochMillis(yield* DateTime.now),
              encodedPreviousRecordedEvent.createdAt
            ),
          });

          yield* store.updateRecordedEvent(recordedEvent);

          return new UpdatedRecordedEvent({
            previousRecordedEvent,
            recordableEvent,
            recordedEvent,
          });
        }),

        setTime: Effect.fn("RecordedEvents.setTime")(function* ({
          input,
        }: {
          readonly input: SetRecordedEventTimeInput;
        }) {
          const decodedInput = yield* Schema.decodeEffect(
            _SetRecordedEventTimeInput
          )(input);
          const previousRecordedEvent = yield* findRecordedEvent(
            decodedInput.recordedEventId
          );
          const recordableEvent = yield* findRecordableEvent(
            previousRecordedEvent.recordableEventId
          );
          const encodedPreviousRecordedEvent = yield* Schema.encodeEffect(
            RecordedEvent
          )(previousRecordedEvent);
          const recordedEvent = yield* Schema.decodeEffect(RecordedEvent)({
            ...encodedPreviousRecordedEvent,
            ...NoTimeDetails,
            occurredAt:
              decodedInput.occurredAt === null
                ? undefined
                : DateTime.toEpochMillis(decodedInput.occurredAt),
            ...storedTimeDetails({
              hasClockTime: decodedInput.occurredAt !== null,
              details: decodedInput,
            }),
            updatedAt: Math.max(
              DateTime.toEpochMillis(yield* DateTime.now),
              encodedPreviousRecordedEvent.createdAt
            ),
          });

          yield* store.updateRecordedEvent(recordedEvent);

          return new UpdatedRecordedEvent({
            previousRecordedEvent,
            recordableEvent,
            recordedEvent,
          });
        }),

        delete: Effect.fn("RecordedEvents.delete")(function* ({
          input,
        }: {
          readonly input: DeleteRecordedEventInput;
        }) {
          const decodedInput = yield* Schema.decodeEffect(
            _DeleteRecordedEventInput
          )(input);
          const recordedEvent = yield* findRecordedEvent(
            decodedInput.recordedEventId
          );

          yield* store.deleteRecordedEvent(recordedEvent.id);

          return new DeletedRecordedEvent({ recordedEvent });
        }),
      };
    }),
  }
) {
  static readonly layer = Layer.effect(this)(this.make);
}

export const RecordedEventsInputSchemas = {
  recordNow: _RecordNowInput,
  recordOnPastDay: _RecordOnPastDayInput,
  recordOnDay: _RecordOnDayInput,
  recordManyOnPastDay: _RecordManyOnPastDayInput,
  listRecent: _ListRecentRecordedEventsInput,
  listRange: _ListRecordedEventsRangeInput,
  update: _UpdateRecordedEventInput,
  setTime: _SetRecordedEventTimeInput,
  delete: _DeleteRecordedEventInput,
};
