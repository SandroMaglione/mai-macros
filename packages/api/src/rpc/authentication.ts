import { RpcMiddleware } from "effect/rpc";

import { CurrentCaller } from "../caller.ts";
import { AuthorizationError } from "../errors.ts";

export class RpcAuthentication extends RpcMiddleware.Service<
  RpcAuthentication,
  { provides: CurrentCaller }
>()("@mai/api/RpcAuthentication", { error: AuthorizationError }) {}
