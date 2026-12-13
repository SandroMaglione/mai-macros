import type { Caller } from "@mai/api/caller";
import { Forbidden, Unauthenticated } from "@mai/api/errors";
import { RequiredScope, scopeAllows } from "@mai/api/scopes";
import { Context, Effect, Option, Redacted } from "effect";
import type { SqlError } from "effect/sql/SqlError";

import { Credentials } from "./services/credentials.ts";

const BearerPattern = /^Bearer (\S+)$/;

export const bearerFromHeader = (header: string | undefined) =>
  Option.fromNullishOr(BearerPattern.exec(header ?? "")?.[1]).pipe(
    Option.map((token) => Redacted.make(token))
  );

export const authorize = Effect.fn("authorize")(
  function* (options: {
    readonly token: Option.Option<Redacted.Redacted<string>>;
    readonly annotations: Context.Context<never>;
    readonly sessionOnly: boolean;
  }) {
    const credentials = yield* Credentials;
    if (Option.isNone(options.token)) {
      return yield* new Unauthenticated({
        message: "A bearer token is required.",
      });
    }
    const caller: Caller = yield* credentials.authenticate(options.token.value);
    const required = Context.get(options.annotations, RequiredScope);
    if (!scopeAllows({ granted: caller.scope, required })) {
      return yield* new Forbidden({
        message: "This credential does not allow the operation.",
        requiredScope: required,
      });
    }
    if (options.sessionOnly && caller.kind !== "session") {
      return yield* new Forbidden({
        message: "Only a signed-in session can manage credentials.",
        requiredScope: required,
      });
    }
    return caller;
  },
  (effect) =>
    effect.pipe(
      Effect.catchIf(
        (error): error is SqlError => error._tag === "SqlError",
        (error) => Effect.die(error)
      )
    )
);
