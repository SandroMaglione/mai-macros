import { CurrentCaller } from "@mai/api/caller";
import { ToolRefused } from "@mai/api/mcp/errors";
import type { ToolRefusalReason } from "@mai/api/mcp/errors";
import {
  CreatedTracker,
  LoggedTrackerEntry,
  Timeline,
  TrackerList,
} from "@mai/api/mcp/tools";
import type {
  CreateTracker,
  DeleteTrackerEntry,
  EditTrackerEntry,
  EndTrackerPeriod,
  GetTimeline,
  LogTracker,
  TrackerEntryView,
  TrackerView,
} from "@mai/api/mcp/tools";
import {
  DateKey as EventDateKey,
  EventEmoji,
  RecordedEventId,
  TrackerUnit,
} from "@mai/event-tracking/domain";
import type {
  RecordableEvent,
  RecordedEvent,
} from "@mai/event-tracking/domain";
import { RecordableEvents } from "@mai/event-tracking/services/recordable-events";
import { RecordedEvents } from "@mai/event-tracking/services/recorded-events";
import { EventTrackingStore } from "@mai/event-tracking/services/store";
import {
  dayValue,
  entryLastDateKey,
  formatDayValue,
  formatEntryValue,
  isPeriodEntry,
  summarizeTrackerRange,
} from "@mai/event-tracking/trackers";
import {
  dateKeyDayDifference,
  dateKeyIsoWeekday,
  shiftDateKey,
} from "@mai/nutrition/date-key-arithmetic";
import type { DateKey } from "@mai/nutrition/domain";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { Array, DateTime, Effect, Option, Predicate, Schema } from "effect";
import type { Tool } from "effect/ai";

import type { ToolServices } from "./handlers.ts";
import { OwnerDay, refuse } from "./owner-day.ts";
import { normalizeText } from "./text-matching.ts";
import { runToolWrite } from "./tool-writes.ts";
import { ownedEntryIds } from "./views.ts";

const MaxTimelineDays = 366;
const MaxTrackerNameLength = 40;

const Weekdays: readonly string[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const TrackerRefusals: Record<
  string,
  { readonly reason: ToolRefusalReason; readonly message: string }
> = {
  RecordableEventArchived: {
    reason: "unknown-tracker",
    message:
      "That tracker is archived. list_trackers lists the trackers in use.",
  },
  RecordableEventNameAlreadyExists: {
    reason: "tracker-exists",
    message:
      "A tracker with this name already exists. list_trackers lists it; log entries on it instead.",
  },
  TrackerUnitNotAllowed: {
    reason: "invalid-input",
    message: "Only a count tracker has a unit.",
  },
  RecordedEventDateNotInPast: {
    reason: "invalid-date",
    message: "That day is not in the past.",
  },
  RecordedEventNotFound: {
    reason: "unknown-entry",
    message:
      "No tracker entry has this id. get_timeline lists entries with their ids.",
  },
};

const _trackerRefusals = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catch((error) => {
      if (error instanceof ToolRefused) {
        return Effect.fail(error);
      }
      if (
        Predicate.hasProperty(error, "_tag") &&
        error._tag === "RecordedEventDoesNotFitTracker" &&
        Predicate.hasProperty(error, "reason") &&
        Predicate.isString(error.reason)
      ) {
        return Effect.fail(
          refuse({ reason: "entry-does-not-fit", message: error.reason })
        );
      }
      const refusal =
        TrackerRefusals[
          Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
            ? error._tag
            : ""
        ];
      return refusal === undefined
        ? Effect.die(error)
        : Effect.fail(refuse(refusal));
    })
  );

const _kindHint = (tracker: RecordableEvent): string =>
  tracker.kind === "count"
    ? tracker.unit === undefined
      ? `${tracker.name} is a count: leave out amount for one time, or give the number of times.`
      : `${tracker.name} is a count in ${tracker.unit}: give amount in ${tracker.unit}, or leave it out for 1.`
    : tracker.kind === "score"
      ? `${tracker.name} is a score: give score, a whole number from 1 to 5.`
      : `${tracker.name} is a note: give note with the owner's words.`;

const _trackerTools = (services: ToolServices) =>
  Effect.gen(function* () {
    const ownerDay = yield* OwnerDay;
    const recordableEvents = yield* RecordableEvents;
    const recordedEvents = yield* RecordedEvents;
    const bodyWeights = yield* BodyWeights;
    const store = yield* EventTrackingStore;

    const allTrackers = recordableEvents.list().pipe(Effect.orDie);
    const allEntries = store.listRecordedEvents.pipe(Effect.orDie);

    const findTracker = (name: string) =>
      Effect.gen(function* () {
        const active = (yield* allTrackers).filter(
          (tracker) => tracker.archivedAt === undefined
        );
        const wanted = normalizeText(name);
        return yield* Option.match(
          Array.findFirst(
            active,
            (tracker) =>
              tracker.id === name || normalizeText(tracker.name) === wanted
          ),
          {
            onNone: () =>
              Effect.fail(
                refuse({
                  reason: "unknown-tracker",
                  message: Array.isReadonlyArrayNonEmpty(active)
                    ? `The owner has no tracker named "${name}". Trackers: ${active.map((tracker) => tracker.name).join(", ")}. If none fits, propose a new one to the owner and create it with create_tracker once they agree.`
                    : `The owner has no trackers yet. Propose one to the owner and create it with create_tracker once they agree.`,
                })
              ),
            onSome: Effect.succeed,
          }
        );
      });

    const ownedIds = (entries: readonly RecordedEvent[]) =>
      Effect.gen(function* () {
        const caller = yield* CurrentCaller;
        return caller.kind === "session"
          ? []
          : yield* ownedEntryIds({
              table: "recorded_events",
              callerId: caller.id,
              entryIds: entries.map((entry) => entry.id),
            });
      });

    const entryView = ({
      entry,
      tracker,
      owned,
    }: {
      readonly entry: RecordedEvent;
      readonly tracker: RecordableEvent;
      readonly owned: readonly string[];
    }) =>
      Effect.gen(function* () {
        const time =
          entry.occurredAt === undefined
            ? null
            : (yield* ownerDay.localDateTime(
                DateTime.toEpochMillis(entry.occurredAt)
              )).slice(11, 16);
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
          time: time === "" ? null : time,
          loggedByThisConnection: owned.includes(entry.id),
        } satisfies TrackerEntryView;
      });

    const entryViews = (entries: readonly RecordedEvent[]) =>
      Effect.gen(function* () {
        const trackers = yield* allTrackers;
        const owned = yield* ownedIds(entries);
        const views = yield* Effect.forEach(entries, (entry) =>
          Option.match(
            Array.findFirst(
              trackers,
              (tracker) => tracker.id === entry.recordableEventId
            ),
            {
              onNone: () => Effect.succeed(Option.none<TrackerEntryView>()),
              onSome: (tracker) =>
                Effect.map(entryView({ entry, tracker, owned }), Option.some),
            }
          )
        );
        return Array.getSomes(views);
      });

    const listRange = (range: {
      readonly startDateKey: string;
      readonly endDateKey: string;
    }) => recordedEvents.listRange({ input: range }).pipe(Effect.orDie);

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
        const entries = (yield* listRange({
          startDateKey: dateKey,
          endDateKey: dateKey,
        })).filter((entry) => entry.recordableEventId === tracker.id);
        return Option.match(dayValue({ entries, tracker }), {
          onNone: () => null,
          onSome: (value) =>
            `${tracker.name} on ${dateKey}: ${formatDayValue({ tracker, value })}`,
        });
      });

    const ownEntry = (entryId: string) =>
      Effect.gen(function* () {
        const id = yield* Schema.decodeUnknownEffect(RecordedEventId)(
          entryId
        ).pipe(
          Effect.mapError(() =>
            refuse({
              reason: "unknown-entry",
              message:
                "No tracker entry has this id. get_timeline lists entries with their ids.",
            })
          )
        );
        const trackers = yield* allTrackers;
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
        const owned = yield* ownedIds([entry]);
        if (!owned.includes(entry.id)) {
          return yield* refuse({
            reason: "not-allowed",
            message: `This ${tracker.name} entry of ${entry.dateKey} was not recorded by this connection, so it cannot be changed here. Ask the owner to change it in the Mai app.`,
          });
        }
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

    const trackerView = ({
      tracker,
      entries,
      ongoing,
    }: {
      readonly tracker: RecordableEvent;
      readonly entries: readonly RecordedEvent[];
      readonly ongoing: readonly TrackerEntryView[];
    }): TrackerView => {
      const lastEntry = Array.findFirst(
        entries,
        (entry) => entry.recordableEventId === tracker.id
      );
      return {
        name: tracker.name,
        emoji: tracker.emoji,
        kind: tracker.kind,
        unit: tracker.unit ?? null,
        lastEntryDate: Option.match(lastEntry, {
          onNone: () => null,
          onSome: (entry) => entry.dateKey,
        }),
        ongoing: ongoing.filter((entry) => entry.tracker === tracker.name),
      };
    };

    return {
      list_trackers: () =>
        services.answer(TrackerList)(
          Effect.gen(function* () {
            const trackers = (yield* allTrackers).filter(
              (tracker) => tracker.archivedAt === undefined
            );
            const entries = yield* allEntries;
            const ongoing = yield* entryViews(
              entries.filter((entry) => entry.ongoing)
            );
            return {
              trackers: trackers.map((tracker) =>
                trackerView({ tracker, entries, ongoing })
              ),
            };
          })
        ),

      get_timeline: (params: Tool.Parameters<typeof GetTimeline>) =>
        services.answer(Timeline)(
          _trackerRefusals(
            Effect.gen(function* () {
              const owner = yield* ownerDay.now;
              const endDateKey: DateKey = yield* ownerDay.resolveDate({
                date: params.endDate,
                allowFuture: false,
              });
              const startDateKey: DateKey =
                params.startDate === undefined
                  ? yield* shiftDateKey({ dateKey: endDateKey, days: -6 }).pipe(
                      Effect.orDie
                    )
                  : yield* ownerDay.resolveDate({
                      date: params.startDate,
                      allowFuture: false,
                    });
              const span = yield* dateKeyDayDifference({
                fromDateKey: startDateKey,
                toDateKey: endDateKey,
              }).pipe(Effect.orDie);
              if (span < 0) {
                return yield* refuse({
                  reason: "invalid-date",
                  message: "startDate must not come after endDate.",
                });
              }
              if (span >= MaxTimelineDays) {
                return yield* refuse({
                  reason: "invalid-date",
                  message: `Ask for at most ${MaxTimelineDays} days at a time.`,
                });
              }
              const only =
                params.tracker === undefined
                  ? Option.none<RecordableEvent>()
                  : Option.some(yield* findTracker(params.tracker));
              const trackers = yield* allTrackers;
              const entries = (yield* listRange({
                startDateKey,
                endDateKey,
              })).filter((entry) =>
                Option.match(only, {
                  onNone: () => true,
                  onSome: (tracker) => entry.recordableEventId === tracker.id,
                })
              );
              const views = yield* entryViews(
                [...entries].sort((left, right) =>
                  left.dateKey === right.dateKey
                    ? (left.occurredAt === undefined
                        ? 0
                        : DateTime.toEpochMillis(left.occurredAt)) -
                      (right.occurredAt === undefined
                        ? 0
                        : DateTime.toEpochMillis(right.occurredAt))
                    : left.dateKey.localeCompare(right.dateKey)
                )
              );
              const weights = Option.isSome(only)
                ? []
                : yield* bodyWeights
                    .listRange({ input: { startDateKey, endDateKey } })
                    .pipe(Effect.orDie);
              const single = views.filter(
                (view) => !view.ongoing && view.endDate === null
              );
              const dateKeys = Array.dedupe([
                ...single.map((view) => view.date),
                ...weights.map((weight): string => weight.dateKey),
              ]).sort((left, right) => right.localeCompare(left));
              const days = yield* Effect.forEach(dateKeys, (dateKey) =>
                Effect.gen(function* () {
                  const weekday = yield* Schema.decodeEffect(EventDateKey)(
                    dateKey
                  ).pipe(
                    Effect.flatMap((key) =>
                      dateKeyIsoWeekday({ dateKey: key })
                    ),
                    Effect.orDie
                  );
                  return {
                    date: dateKey,
                    weekday: Weekdays[weekday - 1] ?? "",
                    weightKilograms:
                      weights.find((weight) => weight.dateKey === dateKey)
                        ?.weightKilograms ?? null,
                    entries: single.filter((view) => view.date === dateKey),
                  };
                })
              );
              const used = trackers.filter((tracker) =>
                entries.some((entry) => entry.recordableEventId === tracker.id)
              );
              const totalDays = span + 1;
              return {
                startDate: startDateKey,
                endDate: endDateKey,
                trackers: used.map((tracker) => {
                  const summary = summarizeTrackerRange({
                    entries,
                    tracker,
                    startDateKey,
                    endDateKey,
                    todayDateKey: owner.todayDateKey,
                  });
                  const value = Option.getOrNull(summary.value);
                  const valueText =
                    value === null
                      ? ""
                      : tracker.kind === "score"
                        ? `, average ${formatDayValue({ tracker, value })}`
                        : `, ${formatDayValue({ tracker, value })} in all`;
                  return {
                    tracker: tracker.name,
                    emoji: tracker.emoji,
                    kind: tracker.kind,
                    days: summary.days,
                    entries: summary.entries,
                    total: tracker.kind === "count" ? value : null,
                    average:
                      tracker.kind === "score" && value !== null
                        ? Math.round(value * 10) / 10
                        : null,
                    text: `${tracker.name} on ${summary.days} of ${totalDays} days${valueText}.`,
                  };
                }),
                periods: views.filter(
                  (view) => view.ongoing || view.endDate !== null
                ),
                days,
              };
            })
          )
        ),

      create_tracker: (params: Tool.Parameters<typeof CreateTracker>) =>
        services.answer(CreatedTracker)(
          Effect.gen(function* () {
            const name = params.name.trim();
            if (name === "" || name.length > MaxTrackerNameLength) {
              return yield* refuse({
                reason: "invalid-input",
                message: `Give a name of 1 to ${MaxTrackerNameLength} characters.`,
              });
            }
            const emoji = yield* Schema.decodeUnknownEffect(EventEmoji)(
              params.emoji.trim()
            ).pipe(
              Effect.mapError(() =>
                refuse({
                  reason: "invalid-input",
                  message: "Give exactly one emoji, such as 🧘.",
                })
              )
            );
            const unit =
              params.unit === undefined || params.unit.trim() === ""
                ? undefined
                : yield* Schema.decodeUnknownEffect(TrackerUnit)(
                    params.unit
                  ).pipe(
                    Effect.mapError(() =>
                      refuse({
                        reason: "invalid-input",
                        message:
                          "Give a short unit of at most 16 characters, such as cups or min.",
                      })
                    )
                  );
            if (unit !== undefined && params.kind !== "count") {
              return yield* refuse({
                reason: "invalid-input",
                message: "Only a count tracker has a unit.",
              });
            }
            const existing = (yield* allTrackers).find(
              (tracker) => normalizeText(tracker.name) === normalizeText(name)
            );
            if (existing !== undefined) {
              return yield* refuse({
                reason: "tracker-exists",
                message:
                  existing.archivedAt === undefined
                    ? `The owner already has the tracker ${existing.name} (${existing.kind}). Log entries on it with log_tracker.`
                    : `The owner archived a tracker named ${existing.name}. Ask them to restore it in the Mai app, or choose another name.`,
              });
            }
            return yield* runToolWrite({
              tool: "create_tracker",
              idempotencyKey: params.idempotencyKey,
              params,
              success: CreatedTracker,
              write: _trackerRefusals(
                recordableEvents.create({
                  input: {
                    name,
                    emoji,
                    kind: params.kind,
                    ...(unit === undefined ? {} : { unit }),
                  },
                })
              ),
              respond: ({ result, activityId }) =>
                Effect.gen(function* () {
                  const tracker = trackerView({
                    tracker: result.recordableEvent,
                    entries: [],
                    ongoing: [],
                  });
                  return {
                    tracker,
                    activityId,
                    replayed: false,
                    summary: `Created the tracker ${tracker.emoji} ${tracker.name} (${tracker.kind}${tracker.unit === null ? "" : `, ${tracker.unit}`}). It shows in the Mai app now. To reverse it, call undo with activityId ${activityId}.`,
                  };
                }),
            });
          })
        ),

      log_tracker: (params: Tool.Parameters<typeof LogTracker>) =>
        services.answer(LoggedTrackerEntry)(
          Effect.gen(function* () {
            const owner = yield* ownerDay.now;
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: false,
            });
            const tracker = yield* findTracker(params.tracker);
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
            const endDateKey = yield* resolveEndDate({
              endDate: params.endDate,
              allowFuture: true,
            });
            const fields = {
              ...(value === undefined ? {} : { value }),
              ...(params.note === undefined || params.note.trim() === ""
                ? {}
                : { note: params.note.trim() }),
              ...(endDateKey === undefined ? {} : { endDateKey }),
              ...(params.ongoing === true ? { ongoing: true } : {}),
            };
            return yield* runToolWrite({
              tool: "log_tracker",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordableEventId: tracker.id, dateKey, ...fields },
              success: LoggedTrackerEntry,
              write: _trackerRefusals(
                Effect.gen(function* () {
                  return dateKey === owner.todayDateKey
                    ? yield* recordedEvents.recordNow({
                        input: { recordableEventId: tracker.id, ...fields },
                      })
                    : yield* recordedEvents.recordOnPastDay({
                        input: {
                          recordableEventId: tracker.id,
                          dateKey,
                          ...fields,
                        },
                      });
                })
              ),
              respond: ({ result, activityId }) =>
                Effect.gen(function* () {
                  const entry = yield* entryView({
                    entry: result.recordedEvent,
                    tracker,
                    owned: [result.recordedEvent.id],
                  });
                  const total = yield* dayText({ tracker, dateKey });
                  const what =
                    entry.valueText === ""
                      ? tracker.name
                      : `${tracker.name} ${entry.valueText}`;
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
                    summary: `Logged ${what}${span}.${total === null ? "" : ` ${total}.`} To reverse it, call undo with activityId ${activityId}.`,
                  };
                }),
            });
          })
        ),

      end_tracker_period: (params: Tool.Parameters<typeof EndTrackerPeriod>) =>
        services.answer(LoggedTrackerEntry)(
          Effect.gen(function* () {
            const owner = yield* ownerDay.now;
            const tracker = yield* findTracker(params.tracker);
            const endDateKey: string = yield* ownerDay.resolveDate({
              date: params.endDate,
              allowFuture: false,
            });
            const recent = yield* allEntries;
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
            const previousViews = yield* entryViews([entry]);
            return yield* runToolWrite({
              tool: "end_tracker_period",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordedEventId: entry.id, endDateKey },
              success: LoggedTrackerEntry,
              write: _trackerRefusals(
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
                  const views = yield* entryViews([result.recordedEvent]);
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
        services.answer(LoggedTrackerEntry)(
          Effect.gen(function* () {
            const { entry, tracker } = yield* ownEntry(params.entryId);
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
            const ongoing =
              params.endDate === undefined ? entry.ongoing : false;
            const previous = yield* entryView({
              entry,
              tracker,
              owned: [entry.id],
            });
            return yield* runToolWrite({
              tool: "edit_tracker_entry",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: {
                recordedEventId: entry.id,
                value,
                note,
                endDateKey,
                ongoing,
              },
              success: LoggedTrackerEntry,
              write: _trackerRefusals(
                recordedEvents.update({
                  input: {
                    recordedEventId: entry.id,
                    ...(value === undefined ? {} : { value }),
                    ...(note === undefined ? {} : { note }),
                    ...(endDateKey === undefined ? {} : { endDateKey }),
                    ongoing,
                  },
                })
              ),
              respond: ({ result, activityId }) =>
                Effect.gen(function* () {
                  const view = yield* entryView({
                    entry: result.recordedEvent,
                    tracker,
                    owned: [entry.id],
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
                    summary: `Changed the ${tracker.name} entry of ${entry.dateKey}${view.valueText === "" ? "" : ` to ${view.valueText}`}.${total === null ? "" : ` ${total}.`} To reverse it, call undo with activityId ${activityId}.`,
                  };
                }),
            });
          })
        ),

      delete_tracker_entry: (
        params: Tool.Parameters<typeof DeleteTrackerEntry>
      ) =>
        services.answer(LoggedTrackerEntry)(
          Effect.gen(function* () {
            const { entry, tracker } = yield* ownEntry(params.entryId);
            const view = yield* entryView({
              entry,
              tracker,
              owned: [entry.id],
            });
            return yield* runToolWrite({
              tool: "delete_tracker_entry",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { recordedEventId: entry.id },
              success: LoggedTrackerEntry,
              write: _trackerRefusals(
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

      dayEntryViews: (dateKey: string) =>
        Effect.gen(function* () {
          const entries = yield* listRange({
            startDateKey: dateKey,
            endDateKey: dateKey,
          });
          return yield* entryViews(
            [...entries].sort((left, right) =>
              left.createdAt === right.createdAt
                ? 0
                : DateTime.toEpochMillis(left.createdAt) -
                  DateTime.toEpochMillis(right.createdAt)
            )
          );
        }),
    };
  });

export const trackerReadTools = (services: ToolServices) =>
  Effect.map(_trackerTools(services), (tools) => ({
    list_trackers: tools.list_trackers,
    get_timeline: tools.get_timeline,
  }));

export const trackerWriteTools = (services: ToolServices) =>
  Effect.map(_trackerTools(services), (tools) => ({
    create_tracker: tools.create_tracker,
    log_tracker: tools.log_tracker,
    end_tracker_period: tools.end_tracker_period,
    edit_tracker_entry: tools.edit_tracker_entry,
    delete_tracker_entry: tools.delete_tracker_entry,
  }));

export const trackerDayEntries = (services: ToolServices) =>
  Effect.map(_trackerTools(services), (tools) => tools.dayEntryViews);
