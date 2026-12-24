import {
  LoggedTrackerEntry,
  SavedTracker,
  TrackerList,
} from "@mai/api/mcp/tools";
import type {
  CreateTracker,
  DeleteTrackerEntry,
  EditTracker,
  EditTrackerEntry,
  EndTrackerPeriod,
  ListTrackers,
  LogTracker,
  RemoveTrackerAttribute,
  SetTrackerAttribute,
  TrackerEntryView,
} from "@mai/api/mcp/tools";
import { attributeValueText } from "@mai/event-tracking/attributes";
import {
  EventEmoji,
  RecordedEventId,
  TrackerUnit,
} from "@mai/event-tracking/domain";
import type { RecordableEvent } from "@mai/event-tracking/domain";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import type { UpdateRecordableEventInput } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { EventTrackingStore } from "@mai/event-tracking/services/store";
import {
  dayValue,
  entryLastDateKey,
  formatDayValue,
  isPeriodEntry,
} from "@mai/event-tracking/trackers";
import { Array, Effect, Option, Schema } from "effect";
import type { Tool } from "effect/ai";

import type { ToolServices } from "./handlers.ts";
import { OwnerDay, refuse } from "./owner-day.ts";
import type { ResolvedTime } from "./owner-day.ts";
import { normalizeText } from "./text-matching.ts";
import { runToolWrite } from "./tool-writes.ts";
import {
  attributesText,
  changedAttributes,
  findAttribute,
  keptAttributes,
  newAttribute,
  nextEntryAttributes,
} from "./tracker-attributes.ts";
import { trackerReads, trackerRefusals } from "./tracker-reads.ts";

const MaxTrackerNameLength = 40;

const _kindHint = (tracker: RecordableEvent): string =>
  tracker.kind === "count"
    ? tracker.unit === undefined
      ? `${tracker.name} is a count: leave out amount for one time, or give the number of times.`
      : `${tracker.name} is a count in ${tracker.unit}: give amount in ${tracker.unit}, or leave it out for 1.`
    : tracker.kind === "score"
      ? `${tracker.name} is a score: give score, a whole number from 1 to 5.`
      : `${tracker.name} is a note: give note with the owner's words, or values for its attributes.`;

const _entryText = (entry: TrackerEntryView) => {
  const details = [
    ...(entry.valueText === "" ? [] : [entry.valueText]),
    ...entry.attributes.map(attributeValueText),
  ].join(", ");
  return `${entry.tracker}${details === "" ? "" : ` ${details}`}`;
};

const _whenText = (entry: TrackerEntryView) =>
  entry.time === null ? "" : `, ${entry.time}`;

const _undoText = (activityId: number) =>
  `To reverse it, call undo with activityId ${activityId}.`;

const _checkName = (input: string) => {
  const name = input.trim();
  return name === "" || name.length > MaxTrackerNameLength
    ? Effect.fail(
        refuse({
          reason: "invalid-input",
          message: `Give a name of 1 to ${MaxTrackerNameLength} characters.`,
        })
      )
    : Effect.succeed(name);
};

const _checkEmoji = (emoji: string) =>
  Schema.decodeEffect(EventEmoji)(emoji.trim()).pipe(
    Effect.mapError(() =>
      refuse({
        reason: "invalid-input",
        message: "Give exactly one emoji, such as 🧘.",
      })
    )
  );

const _checkUnit = (unit: string) =>
  Schema.decodeEffect(TrackerUnit)(unit).pipe(
    Effect.mapError(() =>
      refuse({
        reason: "invalid-input",
        message:
          "Give a short unit of at most 16 characters, such as cups or min.",
      })
    )
  );

const _trackerInput = (
  tracker: RecordableEvent
): UpdateRecordableEventInput => ({
  recordableEventId: tracker.id,
  name: tracker.name,
  emoji: tracker.emoji,
  position: tracker.position,
  ...(tracker.unit === undefined ? {} : { unit: tracker.unit }),
  ...(tracker.tapAmount === undefined ? {} : { tapAmount: tracker.tapAmount }),
});

const _timeInput = (time: ResolvedTime) => ({
  occurredAt: time.at ?? null,
  ...time.details,
});

export const trackerReadTools = (services: ToolServices) =>
  Effect.map(trackerReads, (reads) => ({
    list_trackers: (params: Tool.Parameters<typeof ListTrackers>) =>
      services.answer(TrackerList)(
        Effect.gen(function* () {
          const trackers = (yield* reads.allTrackers).filter(
            (tracker) =>
              params.includeArchived === true ||
              tracker.archivedAt === undefined
          );
          return {
            trackers: yield* Effect.forEach(trackers, reads.trackerView),
          };
        })
      ),
  }));

export const trackerWriteTools = (services: ToolServices) =>
  Effect.gen(function* () {
    const ownerDay = yield* OwnerDay;
    const recordableEvents = yield* RecordableEvents;
    const recordedEvents = yield* RecordedEvents;
    const store = yield* EventTrackingStore;
    const reads = yield* trackerReads;

    const dayText = ({
      tracker,
      dateKey,
    }: {
      readonly tracker: RecordableEvent;
      readonly dateKey: string;
    }) =>
      Effect.gen(function* () {
        if (tracker.kind === "note") {
          return null;
        }
        const entries = (yield* reads.listRange({
          startDateKey: dateKey,
          endDateKey: dateKey,
        })).filter((entry) => entry.recordableEventId === tracker.id);
        return Option.match(dayValue({ entries, tracker }), {
          onNone: () => null,
          onSome: (value) =>
            `${tracker.name} on ${dateKey}: ${formatDayValue({ tracker, value })}`,
        });
      });

    const findEntry = (entryId: string) =>
      Effect.gen(function* () {
        const id = yield* Schema.decodeEffect(RecordedEventId)(entryId).pipe(
          Effect.mapError(() =>
            refuse({
              reason: "unknown-entry",
              message:
                "No tracker entry has this id. get_timeline lists entries with their ids.",
            })
          )
        );
        const trackers = yield* reads.allTrackers;
        const found = yield* store.findRecordedEventById(id).pipe(Effect.orDie);
        const entry = yield* Option.match(Array.head(found), {
          onNone: () =>
            Effect.fail(
              refuse({
                reason: "unknown-entry",
                message:
                  "No tracker entry has this id. get_timeline lists entries with their ids.",
              })
            ),
          onSome: Effect.succeed,
        });
        const tracker = yield* Option.match(
          Array.findFirst(
            trackers,
            (candidate) => candidate.id === entry.recordableEventId
          ),
          {
            onNone: () =>
              Effect.fail(
                refuse({
                  reason: "unknown-tracker",
                  message: "This entry's tracker no longer exists.",
                })
              ),
            onSome: Effect.succeed,
          }
        );
        return { entry, tracker };
      });

    const entryValue = ({
      tracker,
      amount,
      score,
    }: {
      readonly tracker: RecordableEvent;
      readonly amount: number | undefined;
      readonly score: number | undefined;
    }) =>
      Effect.gen(function* () {
        if (tracker.kind === "count" && score !== undefined) {
          return yield* refuse({
            reason: "entry-does-not-fit",
            message: _kindHint(tracker),
          });
        }
        if (tracker.kind === "score" && amount !== undefined) {
          return yield* refuse({
            reason: "entry-does-not-fit",
            message: _kindHint(tracker),
          });
        }
        if (
          tracker.kind === "note" &&
          (amount !== undefined || score !== undefined)
        ) {
          return yield* refuse({
            reason: "entry-does-not-fit",
            message: _kindHint(tracker),
          });
        }
        const value = tracker.kind === "score" ? score : amount;
        if (
          value !== undefined &&
          !(Number.isFinite(value) && value > 0 && value <= 100_000)
        ) {
          return yield* refuse({
            reason: "amount-out-of-range",
            message: `The value must be more than 0 and at most 100000; got ${value}.`,
          });
        }
        return value;
      });

    const resolveEndDate = ({
      endDate,
      allowFuture,
    }: {
      readonly endDate: string | null | undefined;
      readonly allowFuture: boolean;
    }) =>
      endDate === undefined || endDate === null
        ? Effect.succeed(undefined)
        : Effect.map(
            ownerDay.resolveDate({ date: endDate, allowFuture }),
            (dateKey): string => dateKey
          );

    const saved = (options: {
      readonly tracker: RecordableEvent;
      readonly activityId: number;
      readonly text: string;
    }) =>
      Effect.map(reads.trackerView(options.tracker), (tracker) => ({
        tracker,
        activityId: options.activityId,
        replayed: false,
        summary: `${options.text} ${_undoText(options.activityId)}`,
      }));

    const attributesSummary = (tracker: RecordableEvent) => {
      const text = attributesText(tracker);
      return text === ""
        ? `${tracker.name} has no attributes now.`
        : `${tracker.name} has these attributes now: ${text}.`;
    };

    const moved = (options: {
      readonly tracker: RecordableEvent;
      readonly position: number;
    }) =>
      Effect.gen(function* () {
        const others = (yield* reads.allTrackers).filter(
          (tracker) =>
            tracker.archivedAt === undefined &&
            tracker.id !== options.tracker.id
        );
        const index = Math.min(options.position, others.length);
        yield* Effect.forEach(others, (tracker, order) => {
          const position = order < index ? order : order + 1;
          return tracker.position === position
            ? Effect.void
            : recordableEvents.update({
                input: { ..._trackerInput(tracker), position },
              });
        });
        return index;
      });

    return {
      create_tracker: (params: Tool.Parameters<typeof CreateTracker>) =>
        services.answerWrite({
          tool: "create_tracker",
          params,
          success: SavedTracker,
        })(
          Effect.gen(function* () {
            const name = yield* _checkName(params.name);
            const emoji = yield* _checkEmoji(params.emoji);
            const unit =
              params.unit === undefined || params.unit.trim() === ""
                ? undefined
                : yield* _checkUnit(params.unit);
            if (unit !== undefined && params.kind !== "count") {
              return yield* refuse({
                reason: "invalid-input",
                message: "Only a count tracker has a unit.",
              });
            }
            const attributes = yield* Effect.forEach(
              params.attributes ?? [],
              newAttribute
            );
            const existing = (yield* reads.allTrackers).find(
              (tracker) => normalizeText(tracker.name) === normalizeText(name)
            );
            if (existing !== undefined) {
              return yield* refuse({
                reason: "tracker-exists",
                message:
                  existing.archivedAt === undefined
                    ? `The owner already has the tracker ${existing.name} (${existing.kind}). Log entries on it with log_tracker.`
                    : `The owner archived a tracker named ${existing.name}. Bring it back with edit_tracker and archived false, if they agree, or choose another name.`,
              });
            }
            return yield* runToolWrite({
              tool: "create_tracker",
              idempotencyKey: params.idempotencyKey,
              params,
              success: SavedTracker,
              write: trackerRefusals(
                recordableEvents.create({
                  input: {
                    name,
                    emoji,
                    kind: params.kind,
                    ...(unit === undefined ? {} : { unit }),
                    attributes,
                  },
                })
              ),
              respond: ({ result, activityId }) => {
                const tracker = result.recordableEvent;
                const details = attributesText(tracker);
                return saved({
                  tracker,
                  activityId,
                  text: `Created the tracker ${tracker.emoji} ${tracker.name} (${tracker.kind}${tracker.unit === undefined ? "" : `, ${tracker.unit}`})${details === "" ? "" : `, with ${details}`}. It shows in the Mai app now.`,
                });
              },
            });
          })
        ),

      edit_tracker: (params: Tool.Parameters<typeof EditTracker>) =>
        services.answerWrite({
          tool: "edit_tracker",
          params,
          success: SavedTracker,
        })(
          Effect.gen(function* () {
            const tracker = yield* reads.findTracker({
              name: params.tracker,
              archived: true,
            });
            const { unit, tapAmount, position } = params;
            const name =
              params.name === undefined
                ? tracker.name
                : yield* _checkName(params.name);
            const emoji =
              params.emoji === undefined
                ? tracker.emoji
                : yield* _checkEmoji(params.emoji);
            const nextUnit =
              unit === undefined
                ? tracker.unit
                : unit === null || unit.trim() === ""
                  ? undefined
                  : yield* _checkUnit(unit);
            const nextTapAmount =
              tapAmount === undefined
                ? tracker.tapAmount
                : tapAmount === null
                  ? undefined
                  : yield* Number.isFinite(tapAmount) &&
                    tapAmount > 0 &&
                    tapAmount <= 100_000
                      ? Effect.succeed(tapAmount)
                      : Effect.fail(
                          refuse({
                            reason: "amount-out-of-range",
                            message: `The value must be more than 0 and at most 100000; got ${tapAmount}.`,
                          })
                        );
            if (
              position !== undefined &&
              !(Number.isInteger(position) && position >= 0)
            ) {
              return yield* refuse({
                reason: "invalid-input",
                message: "position is a whole number, 0 for the first place.",
              });
            }
            const archive =
              params.archived !== undefined &&
              params.archived !== (tracker.archivedAt !== undefined);
            const edits =
              name !== tracker.name ||
              emoji !== tracker.emoji ||
              nextUnit !== tracker.unit ||
              nextTapAmount !== tracker.tapAmount ||
              position !== undefined;
            if (!archive && !edits) {
              return yield* refuse({
                reason: "invalid-input",
                message: `Nothing changes: ${tracker.name} is already like that.`,
              });
            }
            return yield* runToolWrite({
              tool: "edit_tracker",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordableEventId: tracker.id, params },
              success: SavedTracker,
              write: trackerRefusals(
                Effect.gen(function* () {
                  const edited = yield* recordableEvents.update({
                    input: {
                      recordableEventId: tracker.id,
                      name,
                      emoji,
                      position:
                        position === undefined
                          ? tracker.position
                          : yield* moved({ tracker, position }),
                      ...(nextUnit === undefined ? {} : { unit: nextUnit }),
                      ...(nextTapAmount === undefined
                        ? {}
                        : { tapAmount: nextTapAmount }),
                    },
                  });
                  if (!archive) {
                    return edited;
                  }
                  const input = { recordableEventId: tracker.id };
                  return tracker.archivedAt === undefined
                    ? yield* recordableEvents.archive({ input })
                    : yield* recordableEvents.unarchive({ input });
                })
              ),
              respond: ({ result, activityId }) => {
                const next = result.recordableEvent;
                return saved({
                  tracker: next,
                  activityId,
                  text: archive
                    ? next.archivedAt === undefined
                      ? `${next.name} is back in the app.`
                      : `Archived ${next.name}. Its entries stay.`
                    : `Changed ${next.name === tracker.name ? tracker.name : `${tracker.name} to ${next.name}`}.`,
                });
              },
            });
          })
        ),

      set_tracker_attribute: (
        params: Tool.Parameters<typeof SetTrackerAttribute>
      ) =>
        services.answerWrite({
          tool: "set_tracker_attribute",
          params,
          success: SavedTracker,
        })(
          Effect.gen(function* () {
            const tracker = yield* reads.findTracker({
              name: params.tracker,
              archived: false,
            });
            const attributes = yield* changedAttributes({
              tracker,
              change: params,
            });
            return yield* runToolWrite({
              tool: "set_tracker_attribute",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordableEventId: tracker.id, params },
              success: SavedTracker,
              write: trackerRefusals(
                recordableEvents.update({
                  input: { ..._trackerInput(tracker), attributes },
                })
              ),
              respond: ({ result, activityId }) =>
                saved({
                  tracker: result.recordableEvent,
                  activityId,
                  text: attributesSummary(result.recordableEvent),
                }),
            });
          })
        ),

      remove_tracker_attribute: (
        params: Tool.Parameters<typeof RemoveTrackerAttribute>
      ) =>
        services.answerWrite({
          tool: "remove_tracker_attribute",
          params,
          success: SavedTracker,
        })(
          Effect.gen(function* () {
            const tracker = yield* reads.findTracker({
              name: params.tracker,
              archived: false,
            });
            const attribute = yield* findAttribute({
              tracker,
              name: params.name,
            });
            return yield* runToolWrite({
              tool: "remove_tracker_attribute",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordableEventId: tracker.id, params },
              success: SavedTracker,
              write: trackerRefusals(
                recordableEvents.update({
                  input: {
                    ..._trackerInput(tracker),
                    attributes: keptAttributes({
                      tracker,
                      except: attribute.id,
                    }),
                  },
                })
              ),
              respond: ({ result, activityId }) =>
                saved({
                  tracker: result.recordableEvent,
                  activityId,
                  text: `Removed ${attribute.name}. ${attributesSummary(result.recordableEvent)}`,
                }),
            });
          })
        ),

      log_tracker: (params: Tool.Parameters<typeof LogTracker>) =>
        services.answerWrite({
          tool: "log_tracker",
          params,
          success: LoggedTrackerEntry,
        })(
          Effect.gen(function* () {
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: true,
            });
            const tracker = yield* reads.findTracker({
              name: params.tracker,
              archived: false,
            });
            const value = yield* entryValue({
              tracker,
              amount: params.amount,
              score: params.score,
            });
            if (
              tracker.kind !== "note" &&
              (params.ongoing === true || params.endDate !== undefined)
            ) {
              return yield* refuse({
                reason: "entry-does-not-fit",
                message: `${tracker.name} is a ${tracker.kind}, and only note trackers cover several days. Log one entry per day instead.`,
              });
            }
            const attributes = yield* nextEntryAttributes({
              tracker,
              inputs: params.attributes ?? [],
              previous: [],
            });
            const time = yield* ownerDay.resolveTime({
              dateKey,
              time: params.time,
            });
            const endDateKey = yield* resolveEndDate({
              endDate: params.endDate,
              allowFuture: true,
            });
            const input = {
              recordableEventId: tracker.id,
              dateKey,
              ...(value === undefined ? {} : { value }),
              ...(params.note === undefined || params.note.trim() === ""
                ? {}
                : { note: params.note.trim() }),
              ...(endDateKey === undefined ? {} : { endDateKey }),
              ...(params.ongoing === true ? { ongoing: true } : {}),
              attributes,
              ...Option.match(time, {
                onNone: () => ({}),
                onSome: ({ at, details }) => ({
                  ...(at === undefined ? {} : { occurredAt: at }),
                  ...details,
                }),
              }),
            };
            return yield* runToolWrite({
              tool: "log_tracker",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: input,
              success: LoggedTrackerEntry,
              write: trackerRefusals(recordedEvents.recordOnDay({ input })),
              respond: ({ result, activityId }) =>
                Effect.gen(function* () {
                  const entry = yield* reads.entryView({
                    entry: result.recordedEvent,
                    tracker,
                  });
                  const total = yield* dayText({ tracker, dateKey });
                  const span = entry.ongoing
                    ? ` from ${dateKey}, ongoing`
                    : entry.endDate === null
                      ? ` on ${dateKey}`
                      : ` from ${dateKey} to ${entry.endDate}`;
                  return {
                    entry,
                    previous: null,
                    dayText: total,
                    activityId,
                    replayed: false,
                    summary: `Logged ${_entryText(entry)}${span}${_whenText(entry)}.${total === null ? "" : ` ${total}.`} ${_undoText(activityId)}`,
                  };
                }),
            });
          })
        ),

      end_tracker_period: (params: Tool.Parameters<typeof EndTrackerPeriod>) =>
        services.answerWrite({
          tool: "end_tracker_period",
          params,
          success: LoggedTrackerEntry,
        })(
          Effect.gen(function* () {
            const owner = yield* ownerDay.now;
            const tracker = yield* reads.findTracker({
              name: params.tracker,
              archived: false,
            });
            const endDateKey: string = yield* ownerDay.resolveDate({
              date: params.endDate,
              allowFuture: true,
            });
            const recent = yield* reads.allEntries;
            const open = recent.filter(
              (entry) => entry.recordableEventId === tracker.id && entry.ongoing
            );
            const entry = yield* Option.match(Array.head(open), {
              onNone: () =>
                Effect.fail(
                  refuse({
                    reason: "unknown-entry",
                    message: `${tracker.name} has no period going on. list_trackers shows the ongoing periods.`,
                  })
                ),
              onSome: Effect.succeed,
            });
            if (endDateKey < entry.dateKey) {
              return yield* refuse({
                reason: "invalid-date",
                message: `The ${tracker.name} period started on ${entry.dateKey}, so it cannot end on ${endDateKey}.`,
              });
            }
            const previousViews = yield* reads.entryViews([entry]);
            return yield* runToolWrite({
              tool: "end_tracker_period",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordedEventId: entry.id, endDateKey },
              success: LoggedTrackerEntry,
              write: trackerRefusals(
                recordedEvents.update({
                  input: {
                    recordedEventId: entry.id,
                    ...(entry.value === undefined
                      ? {}
                      : { value: entry.value }),
                    ...(entry.note === undefined ? {} : { note: entry.note }),
                    ...(endDateKey > entry.dateKey ? { endDateKey } : {}),
                    ongoing: false,
                  },
                })
              ),
              respond: ({ result, activityId }) =>
                Effect.gen(function* () {
                  const views = yield* reads.entryViews([result.recordedEvent]);
                  const view = yield* Option.match(Array.head(views), {
                    onNone: () => Effect.die("The ended entry has no tracker."),
                    onSome: Effect.succeed,
                  });
                  const last = entryLastDateKey({
                    entry: result.recordedEvent,
                    todayDateKey: owner.todayDateKey,
                  });
                  return {
                    entry: view,
                    previous: Option.getOrNull(Array.head(previousViews)),
                    dayText: null,
                    activityId,
                    replayed: false,
                    summary: `Ended ${tracker.name}: ${entry.dateKey === last ? `on ${last}` : `from ${entry.dateKey} to ${last}`}. To reverse it, call undo with activityId ${activityId}.`,
                  };
                }),
            });
          })
        ),

      edit_tracker_entry: (params: Tool.Parameters<typeof EditTrackerEntry>) =>
        services.answerWrite({
          tool: "edit_tracker_entry",
          params,
          success: LoggedTrackerEntry,
        })(
          Effect.gen(function* () {
            const { entry, tracker } = yield* findEntry(params.entryId);
            const newValue = yield* entryValue({
              tracker,
              amount: params.amount,
              score: params.score,
            });
            if (tracker.kind !== "note" && params.endDate !== undefined) {
              return yield* refuse({
                reason: "entry-does-not-fit",
                message: `${tracker.name} is a ${tracker.kind}, and only note trackers cover several days.`,
              });
            }
            const endDateKey =
              params.endDate === undefined
                ? entry.endDateKey
                : yield* resolveEndDate({
                    endDate: params.endDate,
                    allowFuture: true,
                  });
            const value = newValue ?? entry.value;
            const note =
              params.note === undefined
                ? entry.note
                : params.note === null || params.note.trim() === ""
                  ? undefined
                  : params.note.trim();
            const attributes = yield* nextEntryAttributes({
              tracker,
              inputs: params.attributes ?? [],
              previous: entry.attributes,
            });
            const time = yield* ownerDay.resolveTime({
              dateKey: entry.dateKey,
              time: params.time,
            });
            const input = {
              recordedEventId: entry.id,
              ...(value === undefined ? {} : { value }),
              ...(note === undefined ? {} : { note }),
              ...(endDateKey === undefined ? {} : { endDateKey }),
              ongoing: params.endDate === undefined ? entry.ongoing : false,
              attributes,
            };
            const previous = yield* reads.entryView({ entry, tracker });
            return yield* runToolWrite({
              tool: "edit_tracker_entry",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: {
                ...input,
                ...Option.match(time, {
                  onNone: () => ({}),
                  onSome: _timeInput,
                }),
              },
              success: LoggedTrackerEntry,
              write: trackerRefusals(
                Effect.gen(function* () {
                  const updated = yield* recordedEvents.update({ input });
                  return Option.isNone(time)
                    ? updated
                    : yield* recordedEvents.setTime({
                        input: {
                          recordedEventId: entry.id,
                          ..._timeInput(time.value),
                        },
                      });
                })
              ),
              respond: ({ result, activityId }) =>
                Effect.gen(function* () {
                  const view = yield* reads.entryView({
                    entry: result.recordedEvent,
                    tracker,
                  });
                  const total = yield* dayText({
                    tracker,
                    dateKey: entry.dateKey,
                  });
                  return {
                    entry: view,
                    previous,
                    dayText: total,
                    activityId,
                    replayed: false,
                    summary: `Changed the entry of ${entry.dateKey}: it is now ${_entryText(view)}${_whenText(view)}.${total === null ? "" : ` ${total}.`} ${_undoText(activityId)}`,
                  };
                }),
            });
          })
        ),

      delete_tracker_entry: (
        params: Tool.Parameters<typeof DeleteTrackerEntry>
      ) =>
        services.answerWrite({
          tool: "delete_tracker_entry",
          params,
          success: LoggedTrackerEntry,
        })(
          Effect.gen(function* () {
            const { entry, tracker } = yield* findEntry(params.entryId);
            const view = yield* reads.entryView({ entry, tracker });
            return yield* runToolWrite({
              tool: "delete_tracker_entry",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordedEventId: entry.id },
              success: LoggedTrackerEntry,
              write: trackerRefusals(
                recordedEvents.delete({ input: { recordedEventId: entry.id } })
              ),
              respond: ({ activityId }) =>
                Effect.gen(function* () {
                  const total = yield* dayText({
                    tracker,
                    dateKey: entry.dateKey,
                  });
                  return {
                    entry: view,
                    previous: view,
                    dayText: total,
                    activityId,
                    replayed: false,
                    summary: `Deleted the ${tracker.name} entry of ${entry.dateKey}${isPeriodEntry(entry) ? " (a period)" : ""}.${total === null ? "" : ` ${total}.`} Undo brings it back: call undo with activityId ${activityId}.`,
                  };
                }),
            });
          })
        ),
    };
  });
