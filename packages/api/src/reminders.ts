import { DateKey, MealId } from "@mai/nutrition/domain";
import { ReminderKind } from "@mai/nutrition/reminders";
import { Schema } from "effect";

import { ActivityId } from "./activity.ts";
import { IanaTimeZone } from "./time-zone.ts";

export const ReminderId = Schema.String.check(
  Schema.isPattern(/^[a-z-]+:\d{4}-\d{2}-\d{2}(:.+)?$/),
  Schema.isMaxLength(200)
).annotate({
  description:
    "kind:subjectDateKey, with :mealId for a meal, as in the notification data.",
});
export type ReminderId = typeof ReminderId.Type;

export const SnoozeReminderInput = Schema.Struct({ reminderId: ReminderId });
export type SnoozeReminderInput = typeof SnoozeReminderInput.Type;

export class SnoozedReminder extends Schema.Class<SnoozedReminder>(
  "SnoozedReminder"
)({
  reminderId: ReminderId,
  until: Schema.Int.annotate({
    description:
      "Epoch milliseconds. The reminder is sent again then, if it is still due and not in quiet hours.",
  }),
}) {}

export const RunnableReminderAction = Schema.Union([
  Schema.TaggedStruct("SameAsYesterday", { dateKey: DateKey, mealId: MealId }),
  Schema.TaggedStruct("MarkAsFasting", { dateKey: DateKey }),
]).annotate({
  description:
    "The reminder actions that write. Copy them from the notification's data.actions.",
});
export type RunnableReminderAction = typeof RunnableReminderAction.Type;

export const RunReminderActionInput = Schema.Struct({
  reminderId: ReminderId,
  action: RunnableReminderAction,
});
export type RunReminderActionInput = typeof RunReminderActionInput.Type;

export class RanReminderAction extends Schema.Class<RanReminderAction>(
  "RanReminderAction"
)({
  activityId: Schema.NullOr(ActivityId).annotate({
    description:
      "The activity entry of the write, null when there was nothing to change.",
  }),
}) {}

export class ReminderActionRefused extends Schema.TaggedError<ReminderActionRefused>()(
  "ReminderActionRefused",
  {
    reminderId: ReminderId,
    reason: Schema.Literals(["nothing-to-repeat", "no-meal-plan"]),
    message: Schema.String,
  }
) {}

export class SentReminder extends Schema.Class<SentReminder>("SentReminder")({
  reminderId: ReminderId,
  kind: ReminderKind,
  subjectDateKey: DateKey,
  mealId: Schema.NullOr(MealId),
  sentAt: Schema.Int,
  snoozedUntil: Schema.NullOr(Schema.Int),
}) {}

export class ReminderStatus extends Schema.Class<ReminderStatus>(
  "ReminderStatus"
)({
  timeZone: Schema.NullOr(IanaTimeZone).annotate({
    description: "Reminders are off until the app reports a time zone.",
  }),
  nextCheckAt: Schema.NullOr(Schema.Int).annotate({
    description: "When the server next evaluates reminders, epoch ms.",
  }),
  deviceCount: Schema.Int,
  recent: Schema.Array(SentReminder).annotate({
    description: "Reminders sent in the last two days, newest first.",
  }),
}) {}
