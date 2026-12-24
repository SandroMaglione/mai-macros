import { ToolRefused } from "@mai/api/mcp/errors";
import type { ToolRefusalReason } from "@mai/api/mcp/errors";
import { Effect, Predicate } from "effect";

import { refuse } from "./owner-day.ts";

export type RefusalTable = Readonly<
  Record<
    string,
    { readonly reason: ToolRefusalReason; readonly message: string }
  >
>;

export const refusalsFrom =
  (table: RefusalTable) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.catch((error) => {
        if (error instanceof ToolRefused) {
          return Effect.fail(error);
        }
        const refusal =
          table[
            Predicate.hasProperty(error, "_tag") &&
            Predicate.isString(error._tag)
              ? error._tag
              : ""
          ];
        return refusal === undefined
          ? Effect.die(error)
          : Effect.fail(refuse(refusal));
      })
    );
