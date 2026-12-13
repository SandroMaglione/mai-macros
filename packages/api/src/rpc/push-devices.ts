import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { Forbidden, ServerFailure, Unauthenticated } from "../errors.ts";
import {
  PushDevice,
  RegisterPushDeviceInput,
  UnregisterPushDeviceInput,
} from "../push.ts";
import { RequiredScope, ServerStateOnly } from "../scopes.ts";

const Failures = [ServerFailure, Unauthenticated, Forbidden] as const;

export const PushDevicesRpcs = RpcGroup.make(
  Rpc.make("PushDevices.register", {
    payload: RegisterPushDeviceInput,
    success: PushDevice,
    error: Schema.Union(Failures),
  })
    .annotate(RequiredScope, "read")
    .annotate(ServerStateOnly, true),
  Rpc.make("PushDevices.unregister", {
    payload: UnregisterPushDeviceInput,
    error: Schema.Union(Failures),
  })
    .annotate(RequiredScope, "read")
    .annotate(ServerStateOnly, true),
  Rpc.make("PushDevices.list", {
    success: Schema.Array(PushDevice),
    error: Schema.Union(Failures),
  }).annotate(RequiredScope, "read")
);
