import { Effect, Layer } from "effect";
import { RpcClientError } from "effect/rpc/RpcClientError";

import { ServerFailure, WriteFailed } from "../errors.ts";
import { ActivityLog } from "../services/activity-log.ts";
import { PushDevices } from "../services/push-devices.ts";
import { Reminders } from "../services/reminders.ts";
import { MaiRpcClient } from "./rpc-client.ts";

const _transportFailure = new ServerFailure({
  message: "The server could not be reached.",
});

const _remote = <A, E, R>(effect: Effect.Effect<A, E | RpcClientError, R>) =>
  Effect.catchIf(
    effect,
    (error): error is RpcClientError => error instanceof RpcClientError,
    () => Effect.fail(_transportFailure)
  );

const _read = <A, E, R>(
  effect: Effect.Effect<A, E | RpcClientError | WriteFailed, R>
) =>
  _remote(effect).pipe(
    Effect.catchIf(
      (error): error is WriteFailed => error instanceof WriteFailed,
      (error) => Effect.fail(new ServerFailure({ message: error.message }))
    )
  );

export const RemoteActivityLogLayer = Layer.effect(
  ActivityLog,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return ActivityLog.of({
      list: ({ input }) => _read(client["ActivityLog.list"](input)),
      get: ({ input }) => _read(client["ActivityLog.get"](input)),
      undo: ({ input }) => _remote(client["ActivityLog.undo"](input)),
    });
  })
);

export const RemotePushDevicesLayer = Layer.effect(
  PushDevices,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return PushDevices.of({
      register: ({ input }) => _read(client["PushDevices.register"](input)),
      unregister: ({ input }) => _read(client["PushDevices.unregister"](input)),
      list: () => _read(client["PushDevices.list"]()),
    });
  })
);

export const RemoteRemindersLayer = Layer.effect(
  Reminders,
  Effect.gen(function* () {
    const client = yield* MaiRpcClient;
    return Reminders.of({
      getSettings: () => _read(client["Reminders.getSettings"]()),
      setSettings: ({ input }) => _read(client["Reminders.setSettings"](input)),
      snooze: ({ input }) => _read(client["Reminders.snooze"](input)),
      runAction: ({ input }) => _remote(client["Reminders.runAction"](input)),
      status: () => _read(client["Reminders.status"]()),
    });
  })
);
