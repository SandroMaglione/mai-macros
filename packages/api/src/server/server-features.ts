import { Effect, Layer } from "effect";

import { ActivityLogRpcs } from "../rpc/activity-log.ts";
import { PushDevicesRpcs } from "../rpc/push-devices.ts";
import { RemindersRpcs } from "../rpc/reminders.ts";
import { ActivityLog } from "../services/activity-log.ts";
import { PushDevices } from "../services/push-devices.ts";
import { Reminders } from "../services/reminders.ts";

export const ActivityLogHandlers = ActivityLogRpcs.toLayer(
  Effect.gen(function* () {
    const activity = yield* ActivityLog;
    return ActivityLogRpcs.of({
      "ActivityLog.list": (input) => activity.list({ input }),
      "ActivityLog.get": (input) => activity.get({ input }),
      "ActivityLog.undo": (input) => activity.undo({ input }),
    });
  })
);

export const PushDevicesHandlers = PushDevicesRpcs.toLayer(
  Effect.gen(function* () {
    const devices = yield* PushDevices;
    return PushDevicesRpcs.of({
      "PushDevices.register": (input) => devices.register({ input }),
      "PushDevices.unregister": (input) => devices.unregister({ input }),
      "PushDevices.list": () => devices.list(),
    });
  })
);

export const RemindersHandlers = RemindersRpcs.toLayer(
  Effect.gen(function* () {
    const reminders = yield* Reminders;
    return RemindersRpcs.of({
      "Reminders.getSettings": () => reminders.getSettings(),
      "Reminders.setSettings": (input) => reminders.setSettings({ input }),
      "Reminders.snooze": (input) => reminders.snooze({ input }),
      "Reminders.runAction": (input) => reminders.runAction({ input }),
      "Reminders.status": () => reminders.status(),
    });
  })
);

export const ServerFeatureHandlersLayer = Layer.mergeAll(
  ActivityLogHandlers,
  PushDevicesHandlers,
  RemindersHandlers
);
