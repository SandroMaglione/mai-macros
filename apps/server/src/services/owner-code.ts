import { Context, Effect, Layer, Option, Redacted } from "effect";

import { ServerConfig } from "../config.ts";
import { normalizeOwnerCode } from "../owner-code.ts";
import { AuthFailures } from "./auth-failures.ts";
import { Secrets } from "./secrets.ts";

export class OwnerCode extends Context.Service<
  OwnerCode,
  {
    readonly verify: (options: {
      readonly code: string;
      readonly clientAddress: string;
    }) => Effect.Effect<boolean>;
  }
>()("@mai/server/OwnerCode") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const config = yield* ServerConfig;
      const secrets = yield* Secrets;
      const failures = yield* AuthFailures;
      return OwnerCode.of({
        verify: Effect.fn("OwnerCode.verify")(function* ({
          code,
          clientAddress,
        }) {
          const normalized = normalizeOwnerCode(code);
          const valid =
            Option.isSome(config.ownerCodeHash) &&
            normalized !== "" &&
            (yield* secrets.matches({
              value: normalized,
              hash: Redacted.value(config.ownerCodeHash.value),
            }));
          if (!valid) {
            yield* failures.record(clientAddress);
            yield* Effect.logWarning("An owner code was refused");
          }
          return valid;
        }),
      });
    })
  );
}
