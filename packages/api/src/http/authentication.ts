import { Context } from "effect";
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";

import { CurrentCaller } from "../caller.ts";
import { Forbidden, Unauthenticated } from "../errors.ts";

export const SessionOnly = Context.Reference<boolean>("@mai/api/SessionOnly", {
  defaultValue: () => false,
});

export class HttpAuthentication extends HttpApiMiddleware.Service<
  HttpAuthentication,
  { provides: CurrentCaller }
>()("@mai/api/HttpAuthentication", {
  error: [Unauthenticated, Forbidden],
  security: { bearer: HttpApiSecurity.bearer },
}) {}
