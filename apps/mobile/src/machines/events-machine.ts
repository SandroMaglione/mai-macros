import {
  EntryAttribute,
  TrackerAttributeInput,
  activeAttributes,
  entryAttributesMisfit,
} from "@mai/event-tracking/attributes";
import * as EventDomain from "@mai/event-tracking/domain";
import * as RecordableEventsService from "@mai/event-tracking/services/recordable-events";
import * as RecordedEventsService from "@mai/event-tracking/services/recorded-events";
import * as Trackers from "@mai/event-tracking/trackers";
import { remoteFailureMessage } from "@mai/api/client/failure";
import { Machine } from "@typeonce/effect-machine";
import {
  Array,
  Clock,
  DateTime,
  Effect,
  HashMap,
  Option,
  Schema,
  Stream,
} from "effect";

import { dateKeyFromDate } from "../lib/date-keys.ts";
import { AppActivity } from "./services/app-activity.ts";
import { reloadOnDataChange } from "./services/data-changes.ts";
import {
  AttributeForm,
  AttributeTextField,
  EmptyAttributeForm,
  EntryAttributeDraft,
  attributeForm,
  attributeFormsIssue,
  attributeInputs,
  draftedEntryAttributes,
  entryAttributeDrafts,
  nextEntryAttributeDrafts,
  replaceForm,
  withTypedOption,
} from "./tracker-attribute-drafts.ts";

export const EventTimelinePageSize = 30;

const TrackerNotice = Schema.Struct({
  message: Schema.String,
  tone: Schema.Literals(["danger", "neutral", "success"]),
});

export const EventTrackerData = Schema.Struct({
  loadedStartDateKey: EventDomain.DateKey,
  recordableEvents: Schema.Array(EventDomain.RecordableEvent),
  recordedEvents: Schema.Array(EventDomain.RecordedEvent),
});

export type EventTrackerData = typeof EventTrackerData.Type;

const RecordEventInput = Schema.Struct({
  recordableEventId: EventDomain.RecordableEventId,
});

const RecordEntryInput = Schema.Struct({
  recordableEventId: EventDomain.RecordableEventId,
  value: Schema.NullOr(Schema.Number),
  note: Schema.NullOr(Schema.String),
  ongoing: Schema.Boolean,
  attributes: Schema.Array(EntryAttribute),
  recordedEvent: Schema.NullOr(EventDomain.RecordedEvent),
});

const EndPeriodInput = Schema.Struct({
  recordedEvent: EventDomain.RecordedEvent,
});

const EntryDraft = Schema.Struct({
  recordableEventId: EventDomain.RecordableEventId,
  amountInput: Schema.String,
  noteInput: Schema.String,
  ongoing: Schema.Boolean,
  score: Schema.NullOr(Schema.Int),
  attributes: Schema.Array(EntryAttributeDraft),
  recordedEvent: Schema.NullOr(EventDomain.RecordedEvent),
});

export type EntryDraft = typeof EntryDraft.Type;

const RecordPastEventsInput = Schema.Struct({
  dateKey: EventDomain.DateKey,
  recordableEventIds: Schema.Array(EventDomain.RecordableEventId).check(
    Schema.isNonEmpty()
  ),
});

const DeleteRecordedEventInput = Schema.Struct({
  recordedEventId: EventDomain.RecordedEventId,
});

const SaveRecordableEventInput = Schema.Union([
  Schema.TaggedStruct("Create", {
    emoji: Schema.String,
    name: Schema.String,
    kind: EventDomain.TrackerKind,
    unit: Schema.NullOr(Schema.String),
    tapAmount: Schema.NullOr(Schema.Number),
    attributes: Schema.NullOr(Schema.Array(TrackerAttributeInput)),
  }),
  Schema.TaggedStruct("Update", {
    emoji: Schema.String,
    name: Schema.String,
    position: EventDomain.RecordableEventPosition,
    recordableEventId: EventDomain.RecordableEventId,
    unit: Schema.NullOr(Schema.String),
    tapAmount: Schema.NullOr(Schema.Number),
    attributes: Schema.NullOr(Schema.Array(TrackerAttributeInput)),
  }),
]);

const ToggleRecordableEventInput = Schema.Struct({
  action: Schema.Literals(["archive", "unarchive"]),
  recordableEventId: EventDomain.RecordableEventId,
});

const AttributeEditor = Schema.Struct({
  index: Schema.NullOr(Schema.Int),
  form: AttributeForm,
  issue: Schema.NullOr(Schema.String),
});

export type AttributeEditor = typeof AttributeEditor.Type;

const PastEventSelection = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  recordableEventId: EventDomain.RecordableEventId,
});

export type PastEventSelection = typeof PastEventSelection.Type;

export const sortRecordableEvents = ({
  recordableEvents,
}: {
  readonly recordableEvents: readonly EventDomain.RecordableEvent[];
}) =>
  [...recordableEvents].sort((left, right) => {
    const positionOrder = left.position - right.position;

    if (positionOrder !== 0) {
      return positionOrder;
    }

    const createdAtOrder =
      DateTime.toEpochMillis(left.createdAt) -
      DateTime.toEpochMillis(right.createdAt);

    return createdAtOrder === 0
      ? left.id.localeCompare(right.id)
      : createdAtOrder;
  });

export const sortRecordedEvents = ({
  recordedEvents,
}: {
  readonly recordedEvents: readonly EventDomain.RecordedEvent[];
}) =>
  [...recordedEvents].sort((left, right) => {
    const dateOrder = right.dateKey.localeCompare(left.dateKey);

    if (dateOrder !== 0) {
      return dateOrder;
    }

    const leftOccurrence =
      left.occurredAt === undefined
        ? null
        : DateTime.toEpochMillis(left.occurredAt);
    const rightOccurrence =
      right.occurredAt === undefined
        ? null
        : DateTime.toEpochMillis(right.occurredAt);

    if (leftOccurrence !== null && rightOccurrence !== null) {
      const occurrenceOrder = rightOccurrence - leftOccurrence;

      if (occurrenceOrder !== 0) {
        return occurrenceOrder;
      }
    } else if (leftOccurrence !== null) {
      return -1;
    } else if (rightOccurrence !== null) {
      return 1;
    }

    const createdAtOrder =
      DateTime.toEpochMillis(right.createdAt) -
      DateTime.toEpochMillis(left.createdAt);

    return createdAtOrder === 0
      ? right.id.localeCompare(left.id)
      : createdAtOrder;
  });

export const shiftEventDateKey = ({
  dateKey,
  days,
}: {
  readonly dateKey: EventDomain.DateKey;
  readonly days: number;
}) => {
  const [yearString, monthString, dayString] = dateKey.split("-");
  const targetDate = new Date(
    Number(yearString),
    Number(monthString) - 1,
    Number(dayString) + days
  );

  return Schema.decodeOption(EventDomain.DateKey)(
    dateKeyFromDate({ date: targetDate })
  ).pipe(Option.getOrElse(() => dateKey));
};

const _mergeRecordedEvents = ({
  current,
  incoming,
}: {
  readonly current: readonly EventDomain.RecordedEvent[];
  readonly incoming: readonly EventDomain.RecordedEvent[];
}) =>
  sortRecordedEvents({
    recordedEvents: globalThis.Array.from(
      HashMap.values(
        HashMap.fromIterable(
          [...current, ...incoming].map(
            (recordedEvent) => [recordedEvent.id, recordedEvent] as const
          )
        )
      )
    ),
  });

const _upsertRecordableEvent = ({
  data,
  recordableEvent,
}: {
  readonly data: EventTrackerData;
  readonly recordableEvent: EventDomain.RecordableEvent;
}) => ({
  ...data,
  recordableEvents: sortRecordableEvents({
    recordableEvents: data.recordableEvents.some(
      (candidate) => candidate.id === recordableEvent.id
    )
      ? data.recordableEvents.map((candidate) =>
          candidate.id === recordableEvent.id ? recordableEvent : candidate
        )
      : [...data.recordableEvents, recordableEvent],
  }),
});

export const parseEntryAmount = (input: string): Option.Option<number> => {
  const trimmed = input.trim().replace(",", ".");

  if (trimmed === "") {
    return Option.none();
  }

  const value = Number(trimmed);

  return Number.isFinite(value) && value > 0 && value <= 100_000
    ? Option.some(value)
    : Option.none();
};

const _tapAmount = ({
  tapAmountInput,
  unitInput,
}: {
  readonly tapAmountInput: string;
  readonly unitInput: string;
}) =>
  unitInput.trim() === "" || tapAmountInput.trim() === ""
    ? null
    : Option.getOrNull(parseEntryAmount(tapAmountInput));

const EmptyTrackerForm = {
  editingRecordableEventId: null,
  emojiInput: "",
  nameInput: "",
  kindInput: "count" as const,
  unitInput: "",
  tapAmountInput: "",
  attributeForms: [],
  attributesChanged: false,
  attributeEditor: null,
};

export const draftEntryInput = ({
  draft,
  recordableEvent,
  todayDateKey,
}: {
  readonly draft: EntryDraft;
  readonly recordableEvent: EventDomain.RecordableEvent;
  readonly todayDateKey: EventDomain.DateKey;
}): Option.Option<typeof RecordEntryInput.Type> => {
  const amountText = draft.amountInput.trim();
  const amount = parseEntryAmount(amountText);

  if (
    recordableEvent.kind === "count" &&
    amountText !== "" &&
    Option.isNone(amount)
  ) {
    return Option.none();
  }

  const value =
    recordableEvent.kind === "score"
      ? draft.score
      : recordableEvent.kind === "count"
        ? Option.getOrNull(amount)
        : null;
  const note = draft.noteInput.trim() === "" ? null : draft.noteInput.trim();
  const ongoing = recordableEvent.kind === "note" && draft.ongoing;

  return draftedEntryAttributes(draft.attributes).pipe(
    Option.filter(
      (attributes) =>
        (note === null || note.length <= 500) &&
        Option.isNone(
          Trackers.entryMisfit({
            kind: recordableEvent.kind,
            details: {
              dateKey: draft.recordedEvent?.dateKey ?? todayDateKey,
              ...(value === null ? {} : { value }),
              ...(note === null ? {} : { note }),
              ongoing,
              attributes,
            },
          })
        ) &&
        Option.isNone(
          entryAttributesMisfit({
            attributes: recordableEvent.attributes,
            previous: draft.recordedEvent?.attributes ?? [],
            values: attributes,
          })
        )
    ),
    Option.map((attributes) => ({
      recordableEventId: recordableEvent.id,
      value,
      note,
      ongoing,
      attributes,
      recordedEvent: draft.recordedEvent,
    }))
  );
};

const _danger = (message: string) => ({
  message,
  tone: "danger" as const,
});

const _loadRecordedEventRange = ({
  endDateKey,
}: {
  readonly endDateKey: EventDomain.DateKey;
}) =>
  Effect.gen(function* () {
    const recordedEvents = yield* RecordedEventsService.RecordedEvents;
    const startDateKey = shiftEventDateKey({
      dateKey: endDateKey,
      days: -(EventTimelinePageSize - 1),
    });

    return {
      loadedStartDateKey: startDateKey,
      recordedEvents: yield* recordedEvents.listRange({
        input: { endDateKey, startDateKey },
      }),
    };
  });

export const EventTrackerStates = Machine.state({
  fields: {
    todayDateKey: EventDomain.DateKey,
    openRecordableEventId: Schema.NullOr(EventDomain.RecordableEventId),
  },
  states: {
    Loading: {},
    Failure: { fields: { message: Schema.String } },
    Loaded: {
      fields: {
        data: EventTrackerData,
        detailDateKey: Schema.NullOr(EventDomain.DateKey),
        detailRecordableEventId: Schema.NullOr(EventDomain.RecordableEventId),
        editingDateKey: Schema.NullOr(EventDomain.DateKey),
        editingRecordableEventId: Schema.NullOr(EventDomain.RecordableEventId),
        emojiInput: Schema.String,
        nameInput: Schema.String,
        kindInput: EventDomain.TrackerKind,
        unitInput: Schema.String,
        tapAmountInput: Schema.String,
        attributeForms: Schema.Array(AttributeForm),
        attributesChanged: Schema.Boolean,
        attributeEditor: Schema.NullOr(AttributeEditor),
        entryDraft: Schema.NullOr(EntryDraft),
        focusRecordableEventId: Schema.NullOr(EventDomain.RecordableEventId),
        notice: Schema.NullOr(TrackerNotice),
        pastEventSelections: Schema.Array(PastEventSelection),
      },
      states: {
        Ready: {},
        LoadingOlder: {},
        RecordingNow: { fields: RecordEntryInput.fields },
        EndingPeriod: { fields: EndPeriodInput.fields },
        RecordingPastEvents: { fields: RecordPastEventsInput.fields },
        DeletingRecordedEvent: { fields: DeleteRecordedEventInput.fields },
        SavingRecordableEvent: { fields: { input: SaveRecordableEventInput } },
        TogglingRecordableEvent: { fields: ToggleRecordableEventInput.fields },
      },
    },
  },
});

export const EventTrackerEvents = Machine.events({
  ArchiveRecordableEvent: RecordEventInput.fields,
  BeginCreate: {},
  CancelEdit: {},
  ChangeEmoji: { value: Schema.String },
  ChangeName: { value: Schema.String },
  ChangeKind: { value: EventDomain.TrackerKind },
  ChangeUnit: { value: Schema.String },
  ChangeTapAmount: { value: Schema.String },
  OpenAttribute: { index: Schema.NullOr(Schema.Int) },
  ChangeAttributeText: { field: AttributeTextField, value: Schema.String },
  ChangeAttributeKind: { value: AttributeForm.fields.kind },
  AddAttributeOption: {},
  RemoveAttributeOption: { index: Schema.Int },
  SaveAttribute: {},
  RemoveAttribute: {},
  CloseAttribute: {},
  OpenEntry: RecordEventInput.fields,
  EditEntry: EndPeriodInput.fields,
  ChangeEntryAttribute: { change: EntryAttributeDraft },
  ChangeEntryAmount: { value: Schema.String },
  ChangeEntryNote: { value: Schema.String },
  ChangeEntryScore: { value: Schema.Int },
  ToggleEntryOngoing: {},
  CloseEntry: {},
  SaveEntry: {},
  EndPeriod: EndPeriodInput.fields,
  OpenTracker: RecordEventInput.fields,
  CloseTracker: {},
  CloseDayEditor: {},
  CloseEventDetails: {},
  DecrementPastEvent: RecordEventInput.fields,
  DeleteRecordedEvent: DeleteRecordedEventInput.fields,
  EditRecordableEvent: RecordEventInput.fields,
  IncrementPastEvent: RecordEventInput.fields,
  LoadOlder: {},
  OpenDayEditor: { dateKey: EventDomain.DateKey },
  OpenEventDetails: {
    dateKey: EventDomain.DateKey,
    recordableEventId: EventDomain.RecordableEventId,
  },
  RecordNow: RecordEventInput.fields,
  RecordPastEvents: RecordPastEventsInput.fields,
  Reload: {},
  SaveRecordableEvent: {},
  UnarchiveRecordableEvent: RecordEventInput.fields,
});

export const EventTrackerMachine = Machine.make({
  id: "EventTracker",
  root: EventTrackerStates,
  events: EventTrackerEvents,
  input: Schema.Struct({
    todayDateKey: EventDomain.DateKey,
    openRecordableEventId: Schema.NullOr(EventDomain.RecordableEventId),
  }),
  effects: {
    loadEventTracker: (todayDateKey: EventDomain.DateKey) =>
      Effect.gen(function* () {
        const recordableEvents =
          yield* RecordableEventsService.RecordableEvents;
        const loadedRecordableEvents = yield* recordableEvents.list();
        const range = yield* _loadRecordedEventRange({
          endDateKey: todayDateKey,
        });

        return { ...range, recordableEvents: loadedRecordableEvents };
      }),
    loadOlderEvents: (loadedStartDateKey: EventDomain.DateKey) =>
      _loadRecordedEventRange({
        endDateKey: shiftEventDateKey({
          dateKey: loadedStartDateKey,
          days: -1,
        }),
      }),
    deleteRecordedEvent: (input: typeof DeleteRecordedEventInput.Type) =>
      Effect.gen(function* () {
        const recordedEvents = yield* RecordedEventsService.RecordedEvents;
        const deleted = yield* recordedEvents.delete({ input });

        return {
          _tag: "Deleted" as const,
          recordedEvent: deleted.recordedEvent,
        };
      }).pipe(
        Effect.catchTags({
          RecordedEventNotFound: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This recorded event no longer exists.",
            }),
          SchemaError: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "The recorded event could not be validated.",
            }),
        }),
        Effect.catch((error) =>
          Effect.succeed({
            _tag: "Failed" as const,
            message: remoteFailureMessage({
              error,
              fallback:
                "Could not delete the recorded event. Please try again.",
            }),
          })
        )
      ),
    recordEntry: ({
      input,
      todayDateKey,
    }: {
      readonly input: typeof RecordEntryInput.Type;
      readonly todayDateKey: EventDomain.DateKey;
    }) =>
      Effect.gen(function* () {
        const recordedEvents = yield* RecordedEventsService.RecordedEvents;
        const previous = input.recordedEvent;
        const fields = {
          ...(input.value === null ? {} : { value: input.value }),
          ...(input.note === null ? {} : { note: input.note }),
          ...(input.ongoing ? { ongoing: true } : {}),
        };
        const lastDateKey =
          previous === null || input.ongoing
            ? undefined
            : previous.ongoing
              ? todayDateKey
              : previous.endDateKey;
        const recorded = yield* previous === null
          ? recordedEvents.recordNow({
              input: {
                recordableEventId: input.recordableEventId,
                ...fields,
                ...(Array.isReadonlyArrayNonEmpty(input.attributes)
                  ? { attributes: input.attributes }
                  : {}),
              },
            })
          : recordedEvents.update({
              input: {
                recordedEventId: previous.id,
                ...fields,
                ...(lastDateKey === undefined || lastDateKey <= previous.dateKey
                  ? {}
                  : { endDateKey: lastDateKey }),
                attributes: input.attributes,
              },
            });

        return {
          _tag: "Recorded" as const,
          recordableEvent: recorded.recordableEvent,
          recordedEvent: recorded.recordedEvent,
        };
      }).pipe(
        Effect.catchTags({
          RecordableEventArchived: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event is archived and cannot be recorded.",
            }),
          RecordableEventNotFound: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event no longer exists.",
            }),
          RecordedEventNotFound: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This entry no longer exists.",
            }),
          RecordedEventDoesNotFitTracker: (error) =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: error.reason,
            }),
          SchemaError: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "The event could not be validated.",
            }),
        }),
        Effect.tapCause((cause) =>
          Effect.logError("Could not record event", cause)
        ),
        Effect.catch((error) =>
          Effect.succeed({
            _tag: "Failed" as const,
            message: remoteFailureMessage({
              error,
              fallback: "Could not record the event. Please try again.",
            }),
          })
        )
      ),
    endPeriod: ({
      recordedEvent,
      todayDateKey,
    }: {
      readonly recordedEvent: EventDomain.RecordedEvent;
      readonly todayDateKey: EventDomain.DateKey;
    }) =>
      Effect.gen(function* () {
        const recordedEvents = yield* RecordedEventsService.RecordedEvents;
        const updated = yield* recordedEvents.update({
          input: {
            recordedEventId: recordedEvent.id,
            ...(recordedEvent.value === undefined
              ? {}
              : { value: recordedEvent.value }),
            ...(recordedEvent.note === undefined
              ? {}
              : { note: recordedEvent.note }),
            ...(todayDateKey > recordedEvent.dateKey
              ? { endDateKey: todayDateKey }
              : {}),
            ongoing: false,
          },
        });

        return {
          _tag: "Ended" as const,
          recordedEvent: updated.recordedEvent,
        };
      }).pipe(
        Effect.catch((error) =>
          Effect.succeed({
            _tag: "Failed" as const,
            message: remoteFailureMessage({
              error,
              fallback: "Could not end this period. Please try again.",
            }),
          })
        )
      ),
    recordPastEvents: (input: typeof RecordPastEventsInput.Type) =>
      Effect.gen(function* () {
        const recordedEvents = yield* RecordedEventsService.RecordedEvents;
        const recorded = yield* recordedEvents.recordManyOnPastDay({
          input,
        });

        return {
          _tag: "Recorded" as const,
          recordedEvents: recorded.recordedEvents,
        };
      }).pipe(
        Effect.catchTags({
          RecordableEventArchived: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event is archived and cannot be recorded.",
            }),
          RecordableEventNotFound: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event no longer exists.",
            }),
          RecordedEventDateNotInPast: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "Choose a real day before today.",
            }),
          SchemaError: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "The event or date could not be validated.",
            }),
        }),
        Effect.catch((error) =>
          Effect.succeed({
            _tag: "Failed" as const,
            message: remoteFailureMessage({
              error,
              fallback: "Could not record the past event. Please try again.",
            }),
          })
        )
      ),
    saveRecordableEvent: (input: typeof SaveRecordableEventInput.Type) =>
      Effect.gen(function* () {
        const recordableEvents =
          yield* RecordableEventsService.RecordableEvents;

        if (input._tag === "Create") {
          const created = yield* recordableEvents.create({
            input: {
              emoji: input.emoji,
              name: input.name,
              kind: input.kind,
              ...(input.unit === null || input.kind !== "count"
                ? {}
                : { unit: input.unit }),
              ...(input.tapAmount === null || input.kind !== "count"
                ? {}
                : { tapAmount: input.tapAmount }),
              ...(input.attributes === null
                ? {}
                : { attributes: input.attributes }),
            },
          });

          return {
            _tag: "Saved" as const,
            action: "created" as const,
            recordableEvent: created.recordableEvent,
          };
        }

        const updated = yield* recordableEvents.update({
          input: {
            emoji: input.emoji,
            name: input.name,
            position: input.position,
            recordableEventId: input.recordableEventId,
            ...(input.unit === null ? {} : { unit: input.unit }),
            ...(input.tapAmount === null ? {} : { tapAmount: input.tapAmount }),
            ...(input.attributes === null
              ? {}
              : { attributes: input.attributes }),
          },
        });

        return {
          _tag: "Saved" as const,
          action: "updated" as const,
          recordableEvent: updated.recordableEvent,
        };
      }).pipe(
        Effect.catchTags({
          RecordableEventNameAlreadyExists: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "An event with this name already exists.",
            }),
          RecordableEventNotFound: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event no longer exists.",
            }),
          InvalidTrackerAttributes: (error) =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: error.reason,
            }),
          TrackerUnitNotAllowed: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "Only a count has a unit.",
            }),
          SchemaError: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message:
                "Enter a name, exactly one emoji, a short unit and a tap amount above 0.",
            }),
        }),
        Effect.catch((error) =>
          Effect.succeed({
            _tag: "Failed" as const,
            message: remoteFailureMessage({
              error,
              fallback: "Could not save the event. Please try again.",
            }),
          })
        )
      ),
    toggleRecordableEvent: (input: typeof ToggleRecordableEventInput.Type) =>
      Effect.gen(function* () {
        const recordableEvents =
          yield* RecordableEventsService.RecordableEvents;
        const toggled = yield* input.action === "archive"
          ? recordableEvents.archive({
              input: { recordableEventId: input.recordableEventId },
            })
          : recordableEvents.unarchive({
              input: { recordableEventId: input.recordableEventId },
            });

        return {
          _tag: "Toggled" as const,
          action:
            input.action === "archive"
              ? ("archived" as const)
              : ("unarchived" as const),
          recordableEvent: toggled.recordableEvent,
        };
      }).pipe(
        Effect.catchTags({
          RecordableEventAlreadyArchived: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event is already archived.",
            }),
          RecordableEventNotArchived: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event is already active.",
            }),
          RecordableEventNotFound: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "This event no longer exists.",
            }),
          SchemaError: () =>
            Effect.succeed({
              _tag: "Failed" as const,
              message: "The event could not be validated.",
            }),
        }),
        Effect.catch((error) =>
          Effect.succeed({
            _tag: "Failed" as const,
            message: remoteFailureMessage({
              error,
              fallback: "Could not update the event. Please try again.",
            }),
          })
        )
      ),
  },
  streams: {
    reloadEventTracker: (range: {
      readonly startDateKey: EventDomain.DateKey;
      readonly endDateKey: EventDomain.DateKey;
    }) =>
      reloadOnDataChange(
        Effect.gen(function* () {
          const recordableEvents =
            yield* RecordableEventsService.RecordableEvents;
          const recordedEvents = yield* RecordedEventsService.RecordedEvents;

          const loaded = yield* Effect.all(
            {
              recordableEvents: recordableEvents.list(),
              recordedEvents: recordedEvents.listRange({ input: range }),
            },
            { concurrency: "unbounded" }
          );

          return { ...loaded, range };
        })
      ),
    trackToday: Stream.unwrap(
      Effect.gen(function* () {
        const appActivity = yield* AppActivity;

        return Stream.merge(
          Stream.tick("1 minute"),
          appActivity.activations
        ).pipe(
          Stream.mapEffect(() => Clock.currentTimeMillis),
          Stream.map((millis) =>
            Schema.decodeOption(EventDomain.DateKey)(
              dateKeyFromDate({ date: new Date(millis) })
            )
          ),
          Stream.filter(Option.isSome),
          Stream.map(({ value }) => value)
        );
      })
    ),
  },
}).handle({
  root: ({ input }) => ({
    todayDateKey: input.todayDateKey,
    openRecordableEventId: input.openRecordableEventId,
  }),
  initial: { target: "Loading" },
  states: {
    Loading: {
      invoke: {
        src: "loadEventTracker",
        input: ({ root }) => root.todayDateKey,
        onDone: {
          target: "Loaded",
          data: ({ output, root }) => ({
            data: output,
            detailDateKey: null,
            detailRecordableEventId: null,
            editingDateKey: null,
            ...EmptyTrackerForm,
            entryDraft: null,
            focusRecordableEventId: root.openRecordableEventId,
            notice: null,
            pastEventSelections: [],
          }),
        },
        onFailure: {
          target: "Failure",
          data: { message: "Could not load events. Please try again." },
        },
      },
    },
    Failure: {
      on: { Reload: { target: "Loading" } },
    },
    Loaded: {
      initial: { target: "Loaded.Ready" },
      invoke: {
        src: "reloadEventTracker",
        input: ({ root, state }) => ({
          startDateKey: state.data.loadedStartDateKey,
          endDateKey: root.todayDateKey,
        }),
        onElement: {
          update: {
            Loaded: ({ element, state }) => ({
              ...state,
              data: {
                ...state.data,
                recordableEvents: element.recordableEvents,
                recordedEvents: _mergeRecordedEvents({
                  current: state.data.recordedEvents.filter(
                    ({ dateKey }) =>
                      dateKey < element.range.startDateKey ||
                      dateKey > element.range.endDateKey
                  ),
                  incoming: element.recordedEvents,
                }),
              },
            }),
          },
        },
        onDone: { stay: true },
      },
      states: {
        Ready: {
          invoke: {
            src: "trackToday",
            onElement: {
              update: {
                root: ({ element, root }) => ({
                  ...root,
                  todayDateKey: element,
                }),
              },
            },
            onDone: { stay: true },
          },
          on: {
            ArchiveRecordableEvent: {
              target: "Loaded.TogglingRecordableEvent",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  notice: null,
                }),
              },
              data: ({ event }) => ({
                action: "archive" as const,
                recordableEventId: event.recordableEventId,
              }),
            },
            BeginCreate: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  ...EmptyTrackerForm,
                  notice: null,
                }),
              },
            },
            CancelEdit: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  ...EmptyTrackerForm,
                }),
              },
            },
            ChangeKind: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  kindInput: event.value,
                  unitInput:
                    event.value === "count" ? ancestors.Loaded.unitInput : "",
                  tapAmountInput:
                    event.value === "count"
                      ? ancestors.Loaded.tapAmountInput
                      : "",
                }),
              },
              guard: ({ ancestors }) =>
                ancestors.Loaded.editingRecordableEventId === null,
            },
            ChangeUnit: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  unitInput: event.value,
                }),
              },
            },
            ChangeTapAmount: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  tapAmountInput: event.value,
                }),
              },
            },
            OpenEntry: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  entryDraft: {
                    recordableEventId: event.recordableEventId,
                    amountInput: "",
                    noteInput: "",
                    ongoing: false,
                    score: null,
                    attributes: [],
                    recordedEvent: null,
                  },
                  notice: null,
                }),
              },
            },
            EditEntry: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  entryDraft: {
                    recordableEventId: event.recordedEvent.recordableEventId,
                    amountInput:
                      event.recordedEvent.value === undefined
                        ? ""
                        : `${event.recordedEvent.value}`,
                    noteInput: event.recordedEvent.note ?? "",
                    ongoing: event.recordedEvent.ongoing,
                    score: event.recordedEvent.value ?? null,
                    attributes: entryAttributeDrafts(
                      event.recordedEvent.attributes
                    ),
                    recordedEvent: event.recordedEvent,
                  },
                  notice: null,
                }),
              },
            },
            ChangeEntryAttribute: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  entryDraft:
                    ancestors.Loaded.entryDraft === null
                      ? null
                      : {
                          ...ancestors.Loaded.entryDraft,
                          attributes: nextEntryAttributeDrafts({
                            change: event.change,
                            drafts: ancestors.Loaded.entryDraft.attributes,
                          }),
                        },
                }),
              },
            },
            OpenAttribute: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  attributeEditor: {
                    index: event.index,
                    form:
                      (event.index === null
                        ? undefined
                        : ancestors.Loaded.attributeForms[event.index]) ??
                      EmptyAttributeForm,
                    issue: null,
                  },
                }),
              },
            },
            ChangeAttributeText: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  attributeEditor:
                    ancestors.Loaded.attributeEditor === null
                      ? null
                      : {
                          ...ancestors.Loaded.attributeEditor,
                          form: {
                            ...ancestors.Loaded.attributeEditor.form,
                            [event.field]: event.value,
                          },
                          issue: null,
                        },
                }),
              },
            },
            ChangeAttributeKind: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  attributeEditor:
                    ancestors.Loaded.attributeEditor === null
                      ? null
                      : {
                          ...ancestors.Loaded.attributeEditor,
                          form: {
                            ...ancestors.Loaded.attributeEditor.form,
                            kind: event.value,
                          },
                          issue: null,
                        },
                }),
              },
              guard: ({ ancestors }) =>
                ancestors.Loaded.attributeEditor?.form.id === null,
            },
            AddAttributeOption: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  attributeEditor:
                    ancestors.Loaded.attributeEditor === null
                      ? null
                      : {
                          ...ancestors.Loaded.attributeEditor,
                          form: withTypedOption(
                            ancestors.Loaded.attributeEditor.form
                          ),
                          issue: null,
                        },
                }),
              },
            },
            RemoveAttributeOption: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  attributeEditor:
                    ancestors.Loaded.attributeEditor === null
                      ? null
                      : {
                          ...ancestors.Loaded.attributeEditor,
                          form: {
                            ...ancestors.Loaded.attributeEditor.form,
                            options:
                              ancestors.Loaded.attributeEditor.form.options.filter(
                                (_, index) => index !== event.index
                              ),
                          },
                          issue: null,
                        },
                }),
              },
            },
            SaveAttribute: {
              update: {
                Loaded: ({ ancestors }) => {
                  const loaded = ancestors.Loaded;
                  const editor = loaded.attributeEditor;

                  if (editor === null) {
                    return loaded;
                  }

                  const form = withTypedOption(editor.form);
                  const forms = replaceForm({
                    form,
                    forms: loaded.attributeForms,
                    index: editor.index,
                  });
                  const issue = attributeFormsIssue({
                    forms,
                    previous:
                      loaded.data.recordableEvents.find(
                        (recordableEvent) =>
                          recordableEvent.id === loaded.editingRecordableEventId
                      )?.attributes ?? [],
                  });

                  return issue === null
                    ? {
                        ...loaded,
                        attributeEditor: null,
                        attributeForms: forms,
                        attributesChanged: true,
                      }
                    : {
                        ...loaded,
                        attributeEditor: { ...editor, form, issue },
                      };
                },
              },
            },
            RemoveAttribute: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  attributeEditor: null,
                  attributeForms: ancestors.Loaded.attributeForms.filter(
                    (_, index) =>
                      index !== ancestors.Loaded.attributeEditor?.index
                  ),
                  attributesChanged: true,
                }),
              },
            },
            CloseAttribute: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  attributeEditor: null,
                }),
              },
            },
            ChangeEntryAmount: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  entryDraft:
                    ancestors.Loaded.entryDraft === null
                      ? null
                      : {
                          ...ancestors.Loaded.entryDraft,
                          amountInput: event.value,
                        },
                }),
              },
            },
            ChangeEntryNote: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  entryDraft:
                    ancestors.Loaded.entryDraft === null
                      ? null
                      : {
                          ...ancestors.Loaded.entryDraft,
                          noteInput: event.value,
                        },
                }),
              },
            },
            ChangeEntryScore: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  entryDraft:
                    ancestors.Loaded.entryDraft === null
                      ? null
                      : { ...ancestors.Loaded.entryDraft, score: event.value },
                }),
              },
            },
            ToggleEntryOngoing: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  entryDraft:
                    ancestors.Loaded.entryDraft === null
                      ? null
                      : {
                          ...ancestors.Loaded.entryDraft,
                          ongoing: !ancestors.Loaded.entryDraft.ongoing,
                        },
                }),
              },
            },
            CloseEntry: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  entryDraft: null,
                }),
              },
            },
            SaveEntry: {
              branches: [
                { target: "Loaded.RecordingNow", update: "Loaded" },
                { decline: true },
              ],
              resolve: ({ ancestors, root, select }) => {
                const loaded = ancestors.Loaded;
                const draft = loaded.entryDraft;

                if (draft === null) {
                  return select.decline();
                }

                return Array.findFirst(
                  loaded.data.recordableEvents,
                  (candidate) => candidate.id === draft.recordableEventId
                ).pipe(
                  Option.flatMap((recordableEvent) =>
                    draftEntryInput({
                      draft,
                      recordableEvent,
                      todayDateKey: root.todayDateKey,
                    })
                  ),
                  Option.match({
                    onNone: () => select.decline(),
                    onSome: (input) =>
                      select.target("Loaded.RecordingNow", {
                        data: input,
                        update: {
                          Loaded: { ...loaded, notice: null },
                        },
                      }),
                  })
                );
              },
            },
            EndPeriod: {
              target: "Loaded.EndingPeriod",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  notice: null,
                }),
              },
              data: ({ event }) => ({ recordedEvent: event.recordedEvent }),
            },
            OpenTracker: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  focusRecordableEventId: event.recordableEventId,
                }),
              },
            },
            CloseTracker: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  focusRecordableEventId: null,
                }),
              },
            },
            ChangeEmoji: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  emojiInput: event.value,
                }),
              },
            },
            ChangeName: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  nameInput: event.value,
                }),
              },
            },
            CloseDayEditor: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  editingDateKey: null,
                  pastEventSelections: [],
                }),
              },
            },
            CloseEventDetails: {
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  detailDateKey: null,
                  detailRecordableEventId: null,
                }),
              },
            },
            DecrementPastEvent: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  pastEventSelections:
                    ancestors.Loaded.pastEventSelections.flatMap((selection) =>
                      selection.recordableEventId !== event.recordableEventId
                        ? [selection]
                        : selection.count <= 1
                          ? []
                          : [{ ...selection, count: selection.count - 1 }]
                    ),
                }),
              },
            },
            DeleteRecordedEvent: {
              target: "Loaded.DeletingRecordedEvent",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  notice: null,
                }),
              },
              data: ({ event }) => ({ recordedEventId: event.recordedEventId }),
            },
            EditRecordableEvent: {
              update: {
                Loaded: ({ ancestors, event }) =>
                  Array.findFirst(
                    ancestors.Loaded.data.recordableEvents,
                    (candidate) => candidate.id === event.recordableEventId
                  ).pipe(
                    Option.match({
                      onNone: () => ({
                        ...ancestors.Loaded,
                        notice: _danger("This event no longer exists."),
                      }),
                      onSome: (recordableEvent) => ({
                        ...ancestors.Loaded,
                        editingRecordableEventId: recordableEvent.id,
                        emojiInput: recordableEvent.emoji,
                        nameInput: recordableEvent.name,
                        kindInput: recordableEvent.kind,
                        unitInput: recordableEvent.unit ?? "",
                        tapAmountInput:
                          recordableEvent.tapAmount === undefined
                            ? ""
                            : `${recordableEvent.tapAmount}`,
                        attributeForms: activeAttributes(
                          recordableEvent.attributes
                        ).map(attributeForm),
                        attributesChanged: false,
                        attributeEditor: null,
                        notice: null,
                      }),
                    })
                  ),
              },
            },
            IncrementPastEvent: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  pastEventSelections:
                    ancestors.Loaded.pastEventSelections.some(
                      (selection) =>
                        selection.recordableEventId === event.recordableEventId
                    )
                      ? ancestors.Loaded.pastEventSelections.map((selection) =>
                          selection.recordableEventId ===
                          event.recordableEventId
                            ? { ...selection, count: selection.count + 1 }
                            : selection
                        )
                      : [
                          ...ancestors.Loaded.pastEventSelections,
                          {
                            count: 1,
                            recordableEventId: event.recordableEventId,
                          },
                        ],
                }),
              },
            },
            LoadOlder: { target: "Loaded.LoadingOlder" },
            OpenDayEditor: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  editingDateKey: event.dateKey,
                  pastEventSelections: [],
                }),
              },
              guard: ({ event, root }) => event.dateKey < root.todayDateKey,
            },
            OpenEventDetails: {
              update: {
                Loaded: ({ ancestors, event }) => ({
                  ...ancestors.Loaded,
                  detailDateKey: event.dateKey,
                  detailRecordableEventId: event.recordableEventId,
                }),
              },
            },
            RecordNow: {
              target: "Loaded.RecordingNow",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  notice: null,
                }),
              },
              data: ({ event }) => ({
                recordableEventId: event.recordableEventId,
                value: null,
                note: null,
                ongoing: false,
                attributes: [],
                recordedEvent: null,
              }),
            },
            RecordPastEvents: {
              target: "Loaded.RecordingPastEvents",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  editingDateKey: null,
                  notice: null,
                  pastEventSelections: [],
                }),
              },
              data: ({ event }) => ({
                dateKey: event.dateKey,
                recordableEventIds: event.recordableEventIds,
              }),
            },
            SaveRecordableEvent: {
              branches: [
                { target: "Loaded.SavingRecordableEvent", update: "Loaded" },
                { decline: true },
              ],
              resolve: ({ ancestors, select }) => {
                const loaded = ancestors.Loaded;
                const update = { Loaded: { ...loaded, notice: null } };
                const attributes = loaded.attributesChanged
                  ? Option.getOrNull(attributeInputs(loaded.attributeForms))
                  : null;

                if (loaded.editingRecordableEventId === null) {
                  return select.target("Loaded.SavingRecordableEvent", {
                    data: {
                      input: {
                        _tag: "Create",
                        emoji: loaded.emojiInput,
                        name: loaded.nameInput,
                        kind: loaded.kindInput,
                        unit:
                          loaded.unitInput.trim() === ""
                            ? null
                            : loaded.unitInput.trim(),
                        tapAmount: _tapAmount(loaded),
                        attributes,
                      },
                    },
                    update,
                  });
                }

                return Array.findFirst(
                  loaded.data.recordableEvents,
                  (candidate) =>
                    candidate.id === loaded.editingRecordableEventId
                ).pipe(
                  Option.match({
                    onNone: () => select.decline(),
                    onSome: (recordableEvent) =>
                      select.target("Loaded.SavingRecordableEvent", {
                        data: {
                          input: {
                            _tag: "Update",
                            emoji: loaded.emojiInput,
                            name: loaded.nameInput,
                            position: recordableEvent.position,
                            recordableEventId: recordableEvent.id,
                            unit:
                              loaded.unitInput.trim() === ""
                                ? null
                                : loaded.unitInput.trim(),
                            tapAmount: _tapAmount(loaded),
                            attributes,
                          },
                        },
                        update,
                      }),
                  })
                );
              },
            },
            UnarchiveRecordableEvent: {
              target: "Loaded.TogglingRecordableEvent",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  notice: null,
                }),
              },
              data: ({ event }) => ({
                action: "unarchive" as const,
                recordableEventId: event.recordableEventId,
              }),
            },
          },
        },
        LoadingOlder: {
          invoke: {
            src: "loadOlderEvents",
            input: ({ ancestors }) => ancestors.Loaded.data.loadedStartDateKey,
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) => ({
                  ...ancestors.Loaded,
                  data: {
                    ...ancestors.Loaded.data,
                    loadedStartDateKey: output.loadedStartDateKey,
                    recordedEvents: _mergeRecordedEvents({
                      current: ancestors.Loaded.data.recordedEvents,
                      incoming: output.recordedEvents,
                    }),
                  },
                }),
              },
            },
            onFailure: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors }) => ({
                  ...ancestors.Loaded,
                  notice: _danger(
                    "Could not load older days. Scroll down to try again."
                  ),
                }),
              },
            },
          },
        },
        RecordingNow: {
          invoke: {
            src: "recordEntry",
            input: ({ root, state }) => ({
              input: state,
              todayDateKey: root.todayDateKey,
            }),
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) =>
                  output._tag === "Failed"
                    ? { ...ancestors.Loaded, notice: _danger(output.message) }
                    : {
                        ...ancestors.Loaded,
                        entryDraft: null,
                        data: {
                          ...ancestors.Loaded.data,
                          recordedEvents: _mergeRecordedEvents({
                            current: ancestors.Loaded.data.recordedEvents,
                            incoming: [output.recordedEvent],
                          }),
                        },
                        notice: null,
                      },
              },
            },
          },
        },
        EndingPeriod: {
          invoke: {
            src: "endPeriod",
            input: ({ root, state }) => ({
              recordedEvent: state.recordedEvent,
              todayDateKey: root.todayDateKey,
            }),
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) =>
                  output._tag === "Failed"
                    ? { ...ancestors.Loaded, notice: _danger(output.message) }
                    : {
                        ...ancestors.Loaded,
                        data: {
                          ...ancestors.Loaded.data,
                          recordedEvents: _mergeRecordedEvents({
                            current: ancestors.Loaded.data.recordedEvents,
                            incoming: [output.recordedEvent],
                          }),
                        },
                        notice: null,
                      },
              },
            },
          },
        },
        RecordingPastEvents: {
          invoke: {
            src: "recordPastEvents",
            input: ({ state }) => ({
              dateKey: state.dateKey,
              recordableEventIds: state.recordableEventIds,
            }),
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) =>
                  output._tag === "Failed"
                    ? { ...ancestors.Loaded, notice: _danger(output.message) }
                    : {
                        ...ancestors.Loaded,
                        data: {
                          ...ancestors.Loaded.data,
                          recordedEvents: _mergeRecordedEvents({
                            current: ancestors.Loaded.data.recordedEvents,
                            incoming: output.recordedEvents,
                          }),
                        },
                        notice: null,
                      },
              },
            },
          },
        },
        DeletingRecordedEvent: {
          invoke: {
            src: "deleteRecordedEvent",
            input: ({ state }) => ({ recordedEventId: state.recordedEventId }),
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) =>
                  output._tag === "Failed"
                    ? { ...ancestors.Loaded, notice: _danger(output.message) }
                    : {
                        ...ancestors.Loaded,
                        data: {
                          ...ancestors.Loaded.data,
                          recordedEvents:
                            ancestors.Loaded.data.recordedEvents.filter(
                              (candidate) =>
                                candidate.id !== output.recordedEvent.id
                            ),
                        },
                        notice: null,
                      },
              },
            },
          },
        },
        SavingRecordableEvent: {
          invoke: {
            src: "saveRecordableEvent",
            input: ({ state }) => state.input,
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) =>
                  output._tag === "Failed"
                    ? { ...ancestors.Loaded, notice: _danger(output.message) }
                    : {
                        ...ancestors.Loaded,
                        data: _upsertRecordableEvent({
                          data: ancestors.Loaded.data,
                          recordableEvent: output.recordableEvent,
                        }),
                        ...EmptyTrackerForm,
                        notice: null,
                      },
              },
            },
          },
        },
        TogglingRecordableEvent: {
          invoke: {
            src: "toggleRecordableEvent",
            input: ({ state }) => ({
              action: state.action,
              recordableEventId: state.recordableEventId,
            }),
            onDone: {
              target: "Loaded.Ready",
              update: {
                Loaded: ({ ancestors, output }) =>
                  output._tag === "Failed"
                    ? { ...ancestors.Loaded, notice: _danger(output.message) }
                    : {
                        ...ancestors.Loaded,
                        data: _upsertRecordableEvent({
                          data: ancestors.Loaded.data,
                          recordableEvent: output.recordableEvent,
                        }),
                        ...EmptyTrackerForm,
                        notice: null,
                      },
              },
            },
          },
        },
      },
    },
  },
});
