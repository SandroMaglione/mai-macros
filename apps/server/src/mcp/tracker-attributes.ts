import type { TrackerAttributeView } from "@mai/api/mcp/tools";
import {
  TrackerAttributeInput,
  activeAttributes,
  activeOptions,
  numberRangeText,
} from "@mai/event-tracking/attributes";
import type {
  AttributeId,
  AttributeKind,
  EntryAttribute,
  TrackerAttribute,
} from "@mai/event-tracking/attributes";
import type { RecordableEvent } from "@mai/event-tracking/domain";
import { Array, Effect, Match, Option, Schema } from "effect";

import {
  attributeValue,
  changedOptions,
  invalidDefinition,
  namedItem,
  valueNotAllowed,
} from "./attribute-inputs.ts";
import type { AttributeChange } from "./attribute-inputs.ts";
import { refuse } from "./owner-day.ts";

export interface AttributeDefinition {
  readonly name: string;
  readonly kind: AttributeKind;
  readonly options?: readonly string[] | undefined;
  readonly unit?: string | undefined;
  readonly minimum?: number | undefined;
  readonly maximum?: number | undefined;
}

export interface AttributeValueInput {
  readonly name: string;
  readonly value: string | number | boolean | null;
}

export const attributesText = (tracker: RecordableEvent): string =>
  activeAttributes(tracker.attributes)
    .map((attribute): string =>
      Match.value(attribute).pipe(
        Match.when(
          { kind: "choice" },
          (choice) =>
            `${choice.name} (one of ${activeOptions(choice)
              .map((option) => option.name)
              .join(", ")})`
        ),
        Match.when(
          { kind: "yes-no" },
          (yesNo) => `${yesNo.name} (true or false)`
        ),
        Match.when({ kind: "number" }, (number) => {
          const range = numberRangeText(number);
          return `${number.name} (a number${range === "" ? "" : ` ${range}`})`;
        }),
        Match.exhaustive
      )
    )
    .join("; ");

export const attributeView = (
  attribute: TrackerAttribute
): TrackerAttributeView => ({
  name: attribute.name,
  kind: attribute.kind,
  options:
    attribute.kind === "choice"
      ? activeOptions(attribute).map((option) => option.name)
      : [],
  unit: attribute.kind === "number" ? (attribute.unit ?? null) : null,
  minimum: attribute.kind === "number" ? (attribute.minimum ?? null) : null,
  maximum: attribute.kind === "number" ? (attribute.maximum ?? null) : null,
});

export const findAttribute = (options: {
  readonly tracker: RecordableEvent;
  readonly name: string;
}) => {
  const { tracker, name } = options;
  const attributes = activeAttributes(tracker.attributes);
  return Option.match(namedItem({ items: attributes, name }), {
    onNone: () =>
      Effect.fail(
        refuse({
          reason: "unknown-attribute",
          message: Array.isReadonlyArrayNonEmpty(attributes)
            ? `${tracker.name} has no attribute "${name}". It has: ${attributesText(tracker)}. Use one of these, put it in the note, or propose a new one to the owner and add it with set_tracker_attribute.`
            : `${tracker.name} has no attributes. Put "${name}" in the note, or propose an attribute to the owner and add it with set_tracker_attribute.`,
        })
      ),
    onSome: Effect.succeed,
  });
};

export const nextEntryAttributes = Effect.fnUntraced(function* (options: {
  readonly tracker: RecordableEvent;
  readonly inputs: readonly AttributeValueInput[];
  readonly previous: readonly EntryAttribute[];
}) {
  const changes = yield* Effect.forEach(options.inputs, (input) =>
    Effect.gen(function* () {
      if (input.value === null) {
        const known = namedItem({
          items: options.tracker.attributes,
          name: input.name,
        });
        const attribute = Option.isSome(known)
          ? known.value
          : yield* findAttribute({
              tracker: options.tracker,
              name: input.name,
            });
        return { attributeId: attribute.id, value: [] };
      }
      const attribute = yield* findAttribute({
        tracker: options.tracker,
        name: input.name,
      });
      return {
        attributeId: attribute.id,
        value: [yield* attributeValue({ attribute, value: input.value })],
      };
    })
  );
  const changed = changes.map((change): AttributeId => change.attributeId);
  if (Array.dedupe(changed).length !== changed.length) {
    return yield* valueNotAllowed("Give each attribute one value.");
  }
  return [
    ...options.previous.filter((value) => !changed.includes(value.attributeId)),
    ...changes.flatMap((change): readonly EntryAttribute[] => change.value),
  ];
});

const _decoded = (input: typeof TrackerAttributeInput.Encoded) =>
  Schema.decodeEffect(TrackerAttributeInput)(input).pipe(
    Effect.mapError(() =>
      refuse({
        reason: "invalid-input",
        message: `Check the attribute ${input.name}: names and options have 1 to 40 characters, and a unit at most 16.`,
      })
    )
  );

const _checkFields = (options: {
  readonly name: string;
  readonly kind: AttributeKind;
  readonly given: Pick<
    AttributeDefinition,
    "options" | "unit" | "minimum" | "maximum"
  >;
}) => {
  const { given, kind, name } = options;
  if (kind !== "choice" && given.options !== undefined) {
    return invalidDefinition(`Only a choice has options; ${name} is ${kind}.`);
  }
  if (
    kind !== "number" &&
    (given.unit !== undefined ||
      given.minimum !== undefined ||
      given.maximum !== undefined)
  ) {
    return invalidDefinition(
      `Only a number has a unit, a minimum or a maximum; ${name} is ${kind}.`
    );
  }
  return Effect.void;
};

const _rangeOf = (range: {
  readonly unit?: string | undefined;
  readonly minimum?: number | undefined;
  readonly maximum?: number | undefined;
}) => ({
  ...(range.unit === undefined || range.unit.trim() === ""
    ? {}
    : { unit: range.unit }),
  ...(range.minimum === undefined ? {} : { minimum: range.minimum }),
  ...(range.maximum === undefined ? {} : { maximum: range.maximum }),
});

export const newAttribute = Effect.fnUntraced(function* (
  definition: AttributeDefinition
) {
  const { name, kind } = definition;
  yield* _checkFields({ name, kind, given: definition });
  return yield* _decoded(
    kind === "choice"
      ? {
          name,
          kind,
          options: (definition.options ?? []).map((option) => ({
            name: option,
          })),
        }
      : kind === "number"
        ? { name, kind, ..._rangeOf(definition) }
        : { name, kind }
  );
});

const _keptInput = (attribute: TrackerAttribute): TrackerAttributeInput =>
  attribute.kind === "choice"
    ? {
        id: attribute.id,
        name: attribute.name,
        kind: attribute.kind,
        options: activeOptions(attribute).map((option) => ({
          id: option.id,
          name: option.name,
        })),
      }
    : attribute;

export const keptAttributes = (options: {
  readonly tracker: RecordableEvent;
  readonly except: AttributeId;
}) =>
  activeAttributes(options.tracker.attributes)
    .filter((attribute) => attribute.id !== options.except)
    .map(_keptInput);

export const changedAttributes = Effect.fnUntraced(function* (options: {
  readonly tracker: RecordableEvent;
  readonly change: AttributeChange;
}) {
  const { tracker, change } = options;
  const attributes = activeAttributes(tracker.attributes);
  const found = namedItem({ items: attributes, name: change.name });
  if (Option.isNone(found)) {
    if (change.newName !== undefined || change.renameOptions !== undefined) {
      return yield* findAttribute({ tracker, name: change.name }).pipe(
        Effect.andThen(Effect.die("The attribute was found the second time."))
      );
    }
    if (change.kind === undefined) {
      return yield* invalidDefinition(
        `${tracker.name} has no attribute "${change.name}" yet, so give its kind: choice, yes-no or number.${Array.isReadonlyArrayNonEmpty(attributes) ? ` It has: ${attributesText(tracker)}.` : ""}`
      );
    }
    return [
      ...attributes.map(_keptInput),
      yield* newAttribute({ ...change, kind: change.kind }),
    ];
  }
  const attribute = found.value;
  if (change.kind !== undefined && change.kind !== attribute.kind) {
    return yield* invalidDefinition(
      `${attribute.name} keeps its kind (${attribute.kind}). To change what it holds, remove it with remove_tracker_attribute and add a new one.`
    );
  }
  yield* _checkFields({
    name: attribute.name,
    kind: attribute.kind,
    given: change,
  });
  if (change.renameOptions !== undefined && attribute.kind !== "choice") {
    return yield* invalidDefinition(
      `Only a choice has options; ${attribute.name} is ${attribute.kind}.`
    );
  }
  const base = { id: attribute.id, name: change.newName ?? attribute.name };
  const input = yield* _decoded(
    attribute.kind === "choice"
      ? {
          ...base,
          kind: "choice",
          options: yield* changedOptions({ attribute, change }),
        }
      : attribute.kind === "number"
        ? {
            ...base,
            kind: "number",
            ..._rangeOf({
              unit: change.unit ?? attribute.unit,
              minimum: change.minimum ?? attribute.minimum,
              maximum: change.maximum ?? attribute.maximum,
            }),
          }
        : { ...base, kind: "yes-no" }
  );
  return attributes.map((candidate) =>
    candidate.id === attribute.id ? input : _keptInput(candidate)
  );
});
