import { DateKey, MealId } from "@mai/nutrition/domain";
import { ReminderAction, ReminderKind } from "@mai/nutrition/reminders";
import { Schema } from "effect";

import { ActivityActor, ActivityId, ActivitySummary } from "./activity.ts";

export const NotificationDataVersion = 1;

const _Version = Schema.Literal(NotificationDataVersion).annotate({
  description:
    "Bumped when a field changes meaning. Ignore a notification whose version you do not know.",
});

export const NotificationProtocol = {
  delivery: [
    "The server sends through Expo push (https://exp.host/--/api/v2/push/send).",
    "Each message has title and body ready to show, categoryId (one of NotificationCategoryId), channelId (Android, one of AndroidChannelId) and data, which decodes with decodeNotificationData.",
  ],
  setup: [
    "At startup, register every entry of NotificationCategories with Notifications.setNotificationCategoryAsync(identifier, actions).",
    "On Android, create every channel of AndroidChannels with Notifications.setNotificationChannelAsync(id, { name, description }).",
    "Get the Expo push token and call PushDevices.register with it, the platform and the device name. Call PushDevices.unregister before signing out.",
  ],
  answering: [
    "In addNotificationResponseReceivedListener, and getLastNotificationResponse on a cold start, decode response.notification.request.content.data with decodeNotificationData.",
    "Act on response.actionIdentifier as NotificationActionIds[actionIdentifier].does says, then dismiss the notification.",
    "A tap on the notification itself (Notifications.DEFAULT_ACTION_IDENTIFIER) opens the app: a Reminder on its subjectDateKey and meal, a WriteConfirmation on the Activity screen at its activityId.",
  ],
} as const;

export const NotificationActionId = Schema.Literals([
  "same_as_yesterday",
  "mark_fasting",
  "later",
  "enter_weight",
  "undo",
  "open",
]).annotate({
  description:
    "A notification button. Buttons with foreground false run without opening the app.",
});
export type NotificationActionId = typeof NotificationActionId.Type;

export const NotificationActionIds = {
  same_as_yesterday: {
    buttonTitle: "Same as yesterday",
    foreground: false,
    does: "Call Reminders.runAction with the SameAsYesterday action from data.actions. The server copies yesterday's entries of that meal into the reminder's day.",
  },
  mark_fasting: {
    buttonTitle: "Fasting",
    foreground: false,
    does: "Call Reminders.runAction with the MarkAsFasting action from data.actions. The server marks that day as fasting.",
  },
  later: {
    buttonTitle: "Later",
    foreground: false,
    does: "Call Reminders.snooze with data.reminderId. The reminder comes back after the snooze minutes in the reminder settings, if it is still due.",
  },
  enter_weight: {
    buttonTitle: "Enter weight",
    foreground: true,
    does: "Open the app on the weight entry for the EnterWeight action's dateKey, then save with BodyWeights.save.",
  },
  undo: {
    buttonTitle: "Undo",
    foreground: false,
    does: "Call ActivityLog.undo with data.activityId. On UndoRefused, show its message the next time the app opens.",
  },
  open: {
    buttonTitle: "Open",
    foreground: true,
    does: "Open the app on the Activity screen at data.activityId.",
  },
} as const satisfies Record<
  NotificationActionId,
  {
    readonly buttonTitle: string;
    readonly foreground: boolean;
    readonly does: string;
  }
>;

export const NotificationCategoryId = Schema.Literals([
  "mai_meal_repeat_fasting",
  "mai_meal_repeat",
  "mai_meal_fasting",
  "mai_meal",
  "mai_weight",
  "mai_yesterday",
  "mai_write",
]).annotate({
  description:
    "The set of buttons a notification shows. Expo category ids may not contain ':' or '-'.",
});
export type NotificationCategoryId = typeof NotificationCategoryId.Type;

export const NotificationCategoryActions = {
  mai_meal_repeat_fasting: ["same_as_yesterday", "mark_fasting", "later"],
  mai_meal_repeat: ["same_as_yesterday", "later"],
  mai_meal_fasting: ["mark_fasting", "later"],
  mai_meal: ["later"],
  mai_weight: ["enter_weight", "later"],
  mai_yesterday: ["mark_fasting", "later"],
  mai_write: ["undo", "open"],
} as const satisfies Record<
  NotificationCategoryId,
  readonly NotificationActionId[]
>;

export const NotificationCategories = NotificationCategoryId.literals.map(
  (identifier) => ({
    identifier,
    actions: NotificationCategoryActions[identifier].map((action) => ({
      identifier: action,
      buttonTitle: NotificationActionIds[action].buttonTitle,
      options: {
        opensAppToForeground: NotificationActionIds[action].foreground,
        isDestructive: false,
        isAuthenticationRequired: false,
      },
    })),
  })
);

export const AndroidChannelId = Schema.Literals(["reminders", "activity"]);
export type AndroidChannelId = typeof AndroidChannelId.Type;

export const AndroidChannels = {
  reminders: {
    name: "Reminders",
    description: "Something is not logged yet.",
  },
  activity: {
    name: "Activity",
    description: "An agent or token changed your data.",
  },
} as const satisfies Record<
  AndroidChannelId,
  { readonly name: string; readonly description: string }
>;

export const ReminderNotificationData = Schema.TaggedStruct("Reminder", {
  version: _Version,
  reminderId: Schema.String.annotate({
    description:
      "kind:subjectDateKey[:mealId]. Pass to Reminders.snooze and Reminders.runAction.",
  }),
  kind: ReminderKind,
  subjectDateKey: DateKey.annotate({
    description:
      "The local day the reminder is about: today for weight and meals, yesterday for nothing-recorded.",
  }),
  mealId: Schema.NullOr(MealId),
  actions: Schema.Array(ReminderAction).annotate({
    description:
      "The quick actions that apply, with their arguments. The category's buttons match them one to one.",
  }),
}).annotate({
  description:
    'Something is missing. Title and body are ready to show, such as "Dinner isn\'t logged yet." / "Usually 3 items · 520 kcal".',
});
export type ReminderNotificationData = typeof ReminderNotificationData.Type;

export const WriteConfirmationData = Schema.TaggedStruct("WriteConfirmation", {
  version: _Version,
  activityId: ActivityId.annotate({
    description: "Pass to ActivityLog.undo, or open the Activity screen at it.",
  }),
  operation: Schema.String,
  actor: ActivityActor,
  summary: ActivitySummary,
}).annotate({
  description:
    'Someone other than the phone wrote, such as "Lunch logged by Claude" / "5 items · 758 kcal · 2 estimated".',
});
export type WriteConfirmationData = typeof WriteConfirmationData.Type;

export const NotificationData = Schema.Union([
  ReminderNotificationData,
  WriteConfirmationData,
]).annotate({
  description:
    "The data of every Mai push notification. NotificationProtocol says how the phone sets up and answers them.",
});
export type NotificationData = typeof NotificationData.Type;

export const decodeNotificationData =
  Schema.decodeUnknownOption(NotificationData);

export const reminderCategory = ({
  kind,
  actions,
}: {
  readonly kind: ReminderKind;
  readonly actions: readonly ReminderAction[];
}): NotificationCategoryId => {
  if (kind === "weight-not-logged") {
    return "mai_weight";
  }
  if (kind === "yesterday-nothing-recorded") {
    return "mai_yesterday";
  }
  const repeat = actions.some((action) => action._tag === "SameAsYesterday");
  const fasting = actions.some((action) => action._tag === "MarkAsFasting");
  if (repeat && fasting) {
    return "mai_meal_repeat_fasting";
  }
  if (repeat) {
    return "mai_meal_repeat";
  }
  return fasting ? "mai_meal_fasting" : "mai_meal";
};

export const WriteConfirmationCategory: NotificationCategoryId = "mai_write";
