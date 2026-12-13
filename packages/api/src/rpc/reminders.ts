import { ReminderSettings } from "@mai/nutrition/reminders";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import {
  Forbidden,
  ServerFailure,
  Unauthenticated,
  WriteFailed,
} from "../errors.ts";
import {
  RanReminderAction,
  ReminderActionRefused,
  ReminderStatus,
  RunReminderActionInput,
  SnoozeReminderInput,
  SnoozedReminder,
} from "../reminders.ts";
import { RequiredScope, ServerStateOnly } from "../scopes.ts";

const Failures = [ServerFailure, Unauthenticated, Forbidden] as const;

export const RemindersRpcs = RpcGroup.make(
  Rpc.make("Reminders.getSettings", {
    success: ReminderSettings,
    error: Schema.Union(Failures),
  }).annotate(RequiredScope, "read"),
  Rpc.make("Reminders.setSettings", {
    payload: ReminderSettings,
    success: ReminderSettings,
    error: Schema.Union(Failures),
  })
    .annotate(RequiredScope, "log")
    .annotate(ServerStateOnly, true),
  Rpc.make("Reminders.snooze", {
    payload: SnoozeReminderInput,
    success: SnoozedReminder,
    error: Schema.Union(Failures),
  })
    .annotate(RequiredScope, "log")
    .annotate(ServerStateOnly, true),
  Rpc.make("Reminders.runAction", {
    payload: RunReminderActionInput,
    success: RanReminderAction,
    error: Schema.Union([ReminderActionRefused, WriteFailed, ...Failures]),
  }).annotate(RequiredScope, "log"),
  Rpc.make("Reminders.status", {
    success: ReminderStatus,
    error: Schema.Union(Failures),
  }).annotate(RequiredScope, "read")
);
