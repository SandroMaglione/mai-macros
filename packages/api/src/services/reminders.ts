import type { ReminderSettings } from "@mai/nutrition/reminders";
import { Context } from "effect";
import type { Effect } from "effect";

import type {
  Forbidden,
  ServerFailure,
  Unauthenticated,
  WriteFailed,
} from "../errors.ts";
import type {
  RanReminderAction,
  ReminderActionRefused,
  ReminderStatus,
  RunReminderActionInput,
  SnoozeReminderInput,
  SnoozedReminder,
} from "../reminders.ts";

type Failure = ServerFailure | Unauthenticated | Forbidden;

export class Reminders extends Context.Service<
  Reminders,
  {
    readonly getSettings: () => Effect.Effect<ReminderSettings, Failure>;
    readonly setSettings: (options: {
      readonly input: ReminderSettings;
    }) => Effect.Effect<ReminderSettings, Failure>;
    readonly snooze: (options: {
      readonly input: SnoozeReminderInput;
    }) => Effect.Effect<SnoozedReminder, Failure>;
    readonly runAction: (options: {
      readonly input: RunReminderActionInput;
    }) => Effect.Effect<
      RanReminderAction,
      ReminderActionRefused | WriteFailed | Failure
    >;
    readonly status: () => Effect.Effect<ReminderStatus, Failure>;
  }
>()("@mai/api/Reminders") {}
