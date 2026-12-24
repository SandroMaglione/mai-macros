import { NutrientNames } from "@mai/nutrition/reporting";
import type { NutrientName } from "@mai/nutrition/reporting";
import { Array, Effect, Option, Predicate, Schema } from "effect";

import { refuse } from "./owner-day.ts";

const _isNutrientName = (value: unknown): value is NutrientName =>
  Predicate.isString(value) &&
  NutrientNames.some((nutrientName) => nutrientName === value);

export const nutrientDecimals = (nutrient: NutrientName) =>
  nutrient === "energyKcal" ? 0 : 1;

export const roundTo = (options: {
  readonly value: number;
  readonly decimals: number;
}) => {
  const factor = 10 ** options.decimals;
  const rounded = Math.round(options.value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
};

export const formatAmount = (options: {
  readonly value: number;
  readonly decimals: number;
}) => String(roundTo(options));

const ExactKeys = ["attributes", "tapAmount"];

const _rounded = (options: {
  readonly value: unknown;
  readonly decimals: number;
}): unknown => {
  const { value, decimals } = options;
  if (Predicate.isNumber(value)) {
    return Number.isFinite(value) ? roundTo({ value, decimals }) : value;
  }
  if (globalThis.Array.isArray(value)) {
    return value.map((item) => _rounded({ value: item, decimals }));
  }
  if (!Predicate.isObject(value)) {
    return value;
  }
  const entries = Object.entries(value);
  const inherited = Option.getOrElse(
    Array.findFirst(entries, ([key, item]) =>
      (key === "nutrient" || key === "nutrientName") && _isNutrientName(item)
        ? Option.some(nutrientDecimals(item))
        : Option.none()
    ),
    () => decimals
  );
  const tracker = entries.some(([key]) => key === "tracker");
  const storedFood = entries.some(([key]) => key === "massOfVolume");
  return Object.fromEntries(
    entries.map(([key, item]) => [
      key,
      storedFood || ExactKeys.includes(key)
        ? item
        : _rounded({
            value: item,
            decimals:
              key.endsWith("Kcal") || key.endsWith("KcalPerDay")
                ? 0
                : key.endsWith("Kilograms")
                  ? 1
                  : key.endsWith("Share") ||
                      key.endsWith("Litres") ||
                      (tracker && (key === "value" || key === "total"))
                    ? 2
                    : _isNutrientName(key)
                      ? nutrientDecimals(key)
                      : key.endsWith("Count") ||
                          key.endsWith("Days") ||
                          key.endsWith("Id")
                        ? 0
                        : inherited,
          }),
    ])
  );
};

export const toolAnswer = <A, I, E, R>(options: {
  readonly success: Schema.Codec<A, I>;
  readonly effect: Effect.Effect<A, E, R>;
}) =>
  options.effect.pipe(
    Effect.flatMap((answer) =>
      Schema.encodeEffect(options.success)(answer).pipe(
        Effect.map((encoded) => _rounded({ value: encoded, decimals: 1 })),
        Effect.flatMap(Schema.decodeUnknownEffect(options.success)),
        Effect.orDie
      )
    ),
    Effect.catchDefect((defect) =>
      Effect.logError("An MCP tool call failed", defect).pipe(
        Effect.andThen(
          Effect.fail(
            refuse({
              reason: "server-busy",
              message:
                "The server could not answer this call. Retry the same call; for a write, send the same idempotencyKey, so it is recorded at most once. If it fails again, tell the owner.",
            })
          )
        )
      )
    )
  );
