import { Context } from "effect";
import type { Effect } from "effect";

import type { Forbidden, ServerFailure, Unauthenticated } from "../errors.ts";
import type {
  PushDevice,
  RegisterPushDeviceInput,
  UnregisterPushDeviceInput,
} from "../push.ts";

type Failure = ServerFailure | Unauthenticated | Forbidden;

export class PushDevices extends Context.Service<
  PushDevices,
  {
    readonly register: (options: {
      readonly input: RegisterPushDeviceInput;
    }) => Effect.Effect<PushDevice, Failure>;
    readonly unregister: (options: {
      readonly input: UnregisterPushDeviceInput;
    }) => Effect.Effect<void, Failure>;
    readonly list: () => Effect.Effect<readonly PushDevice[], Failure>;
  }
>()("@mai/api/PushDevices") {}
