import { Effect, Schema } from "effect";

const NumberRows = Schema.Array(
  Schema.Struct({ value: Schema.NullOr(Schema.Number) })
);

const StringRows = Schema.Array(Schema.Struct({ value: Schema.String }));

export const firstNumberOrNull = <E, R>(
  rows: Effect.Effect<readonly unknown[], E, R>
) =>
  rows.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(NumberRows)),
    Effect.map((decoded) => decoded[0]?.value ?? null),
    Effect.catchTag("SchemaError", Effect.die)
  );

export const firstStringOrNull = <E, R>(
  rows: Effect.Effect<readonly unknown[], E, R>
) =>
  rows.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(StringRows)),
    Effect.map((decoded) => decoded[0]?.value ?? null),
    Effect.catchTag("SchemaError", Effect.die)
  );
