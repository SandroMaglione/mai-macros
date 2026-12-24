import {
  ChangedDayStatus,
  DeletedWeight,
  RemovedDay,
} from "@mai/api/mcp/tools";
import type {
  DayStatus,
  DeleteWeight,
  RemoveDay,
  SetDayStatus,
} from "@mai/api/mcp/tools";
import type { DateKey } from "@mai/nutrition/domain";
import { BodyWeights } from "@mai/nutrition/services/body-weights";
import { DailyLogs } from "@mai/nutrition/services/daily-logs";
import { Array, Effect } from "effect";
import type { Tool } from "effect/ai";

import type { ToolServices } from "./handlers.ts";
import { OwnerDay, refuse } from "./owner-day.ts";
import { refusalsFrom } from "./refusals.ts";
import { runToolWrite } from "./tool-writes.ts";
import { entryView } from "./views.ts";

const _dayRefusals = refusalsFrom({
  NoMealPlans: {
    reason: "no-meal-plan",
    message:
      "The owner has no meal plan yet, so there are no days. Create one with create_plan once they agree on it.",
  },
  DailyLogNotFound: {
    reason: "day-status",
    message: "That day was never opened, so there is nothing to remove.",
  },
  CannotRemoveLoggedDay: {
    reason: "day-status",
    message:
      "That day has food entries. Delete them first with delete_entry, or mark the day not-recorded with set_day_status to keep them out of averages.",
  },
  BodyWeightEntryNotFound: {
    reason: "unknown-entry",
    message: "That day has no weight.",
  },
});

const StatusText: Record<DayStatus, string> = {
  eating: "an eating day, and its food counts in averages",
  fasting:
    "a fasting day: it takes no food and counts as 0 kcal in the maintenance estimate",
  "not-recorded":
    "not recorded: it keeps its food, but stays out of every average",
  "no-record": "without a record",
};

export const statusOf = (
  day: Effect.Success<ReturnType<ToolServices["openPlan"]>>["day"]
): DayStatus => (day._tag === "OpenedDay" ? day.dailyLog.mode : "no-record");

export const refuseFastingDay = (options: {
  readonly status: DayStatus;
  readonly dateKey: DateKey;
}) =>
  options.status === "fasting"
    ? Effect.fail(
        refuse({
          reason: "day-status",
          message: `${options.dateKey} is marked as a fasting day, so it takes no food. When the owner did eat, set it to eating with set_day_status first, then log.`,
        })
      )
    : Effect.void;

export const dayWriteTools = (services: ToolServices) =>
  Effect.gen(function* () {
    const ownerDay = yield* OwnerDay;
    const dailyLogs = yield* DailyLogs;
    const bodyWeights = yield* BodyWeights;

    return {
      set_day_status: (params: Tool.Parameters<typeof SetDayStatus>) =>
        services.answerWrite({
          tool: "set_day_status",
          params,
          success: ChangedDayStatus,
        })(
          Effect.gen(function* () {
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: true,
            });
            const { day } = yield* services.openPlan(dateKey);
            const previousStatus = statusOf(day);
            const { entries, foods } = yield* services.dayEntries(dateKey);
            if (
              params.status === "fasting" &&
              Array.isReadonlyArrayNonEmpty(entries)
            ) {
              const timeOf = yield* ownerDay.localTime;
              const names = entries.map((entry) => {
                const view = entryView({ entry, foods, timeOf });
                return `${view.name}, ${view.amount}`;
              });
              return yield* refuse({
                reason: "day-status",
                message: `${dateKey} has food: ${names.join("; ")}. A fasting day has none. Ask the owner whether to delete those entries, or whether the day is an eating day.`,
              });
            }
            return yield* runToolWrite({
              tool: "set_day_status",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { dateKey, mode: params.status },
              success: ChangedDayStatus,
              write: _dayRefusals(
                dailyLogs.setMode({ input: { dateKey, mode: params.status } })
              ),
              respond: ({ activityId }) =>
                Effect.succeed({
                  date: dateKey,
                  status: params.status,
                  previousStatus,
                  activityId,
                  replayed: false,
                  summary: `${dateKey} is now ${StatusText[params.status]}. To reverse it, call undo with activityId ${activityId}.`,
                }),
            });
          })
        ),

      remove_day: (params: Tool.Parameters<typeof RemoveDay>) =>
        services.answerWrite({
          tool: "remove_day",
          params,
          success: RemovedDay,
        })(
          Effect.gen(function* () {
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: true,
            });
            return yield* runToolWrite({
              tool: "remove_day",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { dateKey },
              success: RemovedDay,
              write: _dayRefusals(dailyLogs.remove({ input: { dateKey } })),
              respond: ({ activityId }) =>
                Effect.succeed({
                  date: dateKey,
                  activityId,
                  replayed: false,
                  summary: `Removed ${dateKey} from the food diary. To bring it back, call undo with activityId ${activityId}.`,
                }),
            });
          })
        ),

      delete_weight: (params: Tool.Parameters<typeof DeleteWeight>) =>
        services.answerWrite({
          tool: "delete_weight",
          params,
          success: DeletedWeight,
        })(
          Effect.gen(function* () {
            const dateKey = yield* ownerDay.resolveDate({
              date: params.date,
              allowFuture: true,
            });
            return yield* runToolWrite({
              tool: "delete_weight",
              idempotencyKey: params.idempotencyKey,
              params,
              payload: { dateKey },
              success: DeletedWeight,
              write: _dayRefusals(bodyWeights.delete({ input: { dateKey } })),
              respond: ({ result, activityId }) => {
                const { weightKilograms } = result.bodyWeightEntry;
                return Effect.succeed({
                  date: dateKey,
                  weightKilograms,
                  activityId,
                  replayed: false,
                  summary: `Deleted the weight of ${weightKilograms} kg on ${dateKey}. To bring it back, call undo with activityId ${activityId}.`,
                });
              },
            });
          })
        ),
    };
  });
