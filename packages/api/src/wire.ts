import { AppDataStoreError } from "@mai/nutrition/services/app-data-store";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import {
  EventTrackingStoreError,
  RecordableEventNameConflict,
} from "@mai/event-tracking/services/store";
import { Schema, SchemaIssue, SchemaTransformation } from "effect";

export const dataClass = <
  S extends Schema.Top,
  Self extends S["Type"],
>(options: {
  readonly schema: S;
  readonly self: new (args: S["Type"]) => Self;
}) =>
  Schema.instanceOf(options.self, {
    toCodecJson: () =>
      Schema.link<Self>()(
        options.schema,
        SchemaTransformation.transform({
          decode: (encoded) => new options.self(encoded),
          encode: (self) => self,
        })
      ),
  });

export const emptyDataClass = <const Tag extends string, Self>(options: {
  readonly tag: Tag;
  readonly self: new () => Self;
}) =>
  Schema.instanceOf(options.self, {
    toCodecJson: () =>
      Schema.link<Self>()(
        Schema.TaggedStruct(options.tag, {}),
        SchemaTransformation.transform({
          decode: () => new options.self(),
          encode: () => ({ _tag: options.tag }),
        })
      ),
  });

export class RemoteFailure extends Schema.TaggedError<RemoteFailure>()(
  "RemoteFailure",
  { message: Schema.String }
) {}

const remoteFailureMessage = "The server could not complete the operation.";

const _causeError = <const Tag extends string, Self>(options: {
  readonly tag: Tag;
  readonly self: new (args: { readonly cause: unknown }) => Self;
}) =>
  Schema.instanceOf(options.self, {
    toCodecJson: () =>
      Schema.link<Self>()(
        Schema.TaggedStruct(options.tag, { message: Schema.String }),
        SchemaTransformation.transform({
          decode: ({ message }) =>
            new options.self({ cause: new RemoteFailure({ message }) }),
          encode: () => ({ _tag: options.tag, message: remoteFailureMessage }),
        })
      ),
  });

export const NutritionStoreErrorWire = _causeError({
  tag: "NutritionStoreError",
  self: NutritionStoreError,
});

export const AppDataStoreErrorWire = _causeError({
  tag: "AppDataStoreError",
  self: AppDataStoreError,
});

export const EventTrackingStoreErrorWire = _causeError({
  tag: "EventTrackingStoreError",
  self: EventTrackingStoreError,
});

export const RecordableEventNameConflictWire = _causeError({
  tag: "RecordableEventNameConflict",
  self: RecordableEventNameConflict,
});

export const SchemaErrorWire = Schema.instanceOf(Schema.SchemaError, {
  toCodecJson: () =>
    Schema.link<Schema.SchemaError>()(
      Schema.TaggedStruct("SchemaError", { message: Schema.String }),
      SchemaTransformation.transform({
        decode: ({ message }) =>
          new Schema.SchemaError(new SchemaIssue.InvalidValue({ message })),
        encode: (error) => ({
          _tag: "SchemaError" as const,
          message: error.message,
        }),
      })
    ),
});
