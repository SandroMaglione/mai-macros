import { RpcMiddleware } from "effect/rpc";

import { CurrentCaller } from "../caller.ts";
import { WriteFailed } from "../errors.ts";

export class RpcWriteSeam extends RpcMiddleware.Service<
  RpcWriteSeam,
  { requires: CurrentCaller }
>()("@mai/api/RpcWriteSeam", { error: WriteFailed }) {}
