import { Context, Layer } from "effect";
import { RpcClient } from "effect/rpc";
import type { RpcGroup } from "effect/rpc";
import type { RpcClientError } from "effect/rpc/RpcClientError";

import { MaiRpcs } from "../rpc/index.ts";

export class MaiRpcClient extends Context.Service<
  MaiRpcClient,
  RpcClient.RpcClient<RpcGroup.Rpcs<typeof MaiRpcs>, RpcClientError>
>()("@mai/api/MaiRpcClient") {
  static readonly layer = Layer.effect(this, RpcClient.make(MaiRpcs));
}
