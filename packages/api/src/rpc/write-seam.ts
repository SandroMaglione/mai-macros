import { Schema } from "effect";
import { RpcMiddleware } from "effect/rpc";

import { CurrentCaller } from "../caller.ts";
import { Forbidden, WriteFailed } from "../errors.ts";

export class RpcWriteSeam extends RpcMiddleware.Service<
  RpcWriteSeam,
  { requires: CurrentCaller }
>()("@mai/api/RpcWriteSeam", {
  error: Schema.Union([WriteFailed, Forbidden]),
}) {}
