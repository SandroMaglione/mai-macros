import { Array, Effect, Option, Schema } from "effect";

export const MaxTrackerAttributes = 12;

export const MaxAttributeOptions = 40;

export const AttributeId = Schema.String.check(Schema.isUUID(4)).pipe(
  Schema.brand("AttributeId")
);

export type AttributeId = typeof AttributeId.Type;

export const AttributeOptionId = Schema.String.check(Schema.isUUID(4)).pipe(
  Schema.brand("AttributeOptionId")
);

export type AttributeOptionId = typeof AttributeOptionId.Type;

export const AttributeName = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(40)
).pipe(Schema.brand("AttributeName"));

export type AttributeName = typeof AttributeName.Type;

const AttributeUnit = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(16)
);

export const AttributeKind = Schema.Literals(["choice", "yes-no", "number"]);

export type AttributeKind = typeof AttributeKind.Type;

export const AttributeOption = Schema.Struct({
  id: AttributeOptionId,
  name: AttributeName,
  archived: Schema.optional(Schema.Boolean).annotate({
    description:
      "True for an option that was removed but that older entries still use.",
  }),
});

export type AttributeOption = typeof AttributeOption.Type;

const AttributeFields = {
  id: AttributeId,
  name: AttributeName,
  archived: Schema.optional(Schema.Boolean).annotate({
    description:
      "True for an attribute that was removed but that older entries still use.",
  }),
};

export const TrackerAttribute = Schema.Union([
  Schema.Struct({
    ...AttributeFields,
    kind: Schema.Literal("choice"),
    options: Schema.Array(AttributeOption),
  }),
  Schema.Struct({ ...AttributeFields, kind: Schema.Literal("yes-no") }),
  Schema.Struct({
    ...AttributeFields,
    kind: Schema.Literal("number"),
    unit: Schema.optional(AttributeUnit),
    minimum: Schema.optional(Schema.Finite),
    maximum: Schema.optional(Schema.Finite),
  }),
]).annotate({
  description:
    "A detail an entry of this tracker can carry: one option of a choice, yes or no, or a number. Always optional.",
});

export type TrackerAttribute = typeof TrackerAttribute.Type;

export const EntryAttribute = Schema.Union([
  Schema.Struct({
    attributeId: AttributeId,
    kind: Schema.Literal("choice"),
    optionId: AttributeOptionId,
  }),
  Schema.Struct({
    attributeId: AttributeId,
    kind: Schema.Literal("yes-no"),
    value: Schema.Boolean,
  }),
  Schema.Struct({
    attributeId: AttributeId,
    kind: Schema.Literal("number"),
    value: Schema.Finite,
  }),
]).annotate({
  description:
    "An entry's value for one of its tracker's attributes, joined by attributeId and, for a choice, optionId.",
});

export type EntryAttribute = typeof EntryAttribute.Type;

const AttributeInputFields = {
  id: Schema.optional(AttributeId),
  name: AttributeName,
};

export const TrackerAttributeInput = Schema.Union([
  Schema.Struct({
    ...AttributeInputFields,
    kind: Schema.Literal("choice"),
    options: Schema.Array(
      Schema.Struct({
        id: Schema.optional(AttributeOptionId),
        name: AttributeName,
      })
    ),
  }),
  Schema.Struct({ ...AttributeInputFields, kind: Schema.Literal("yes-no") }),
  Schema.Struct({
    ...AttributeInputFields,
    kind: Schema.Literal("number"),
    unit: Schema.optional(AttributeUnit),
    minimum: Schema.optional(Schema.Finite),
    maximum: Schema.optional(Schema.Finite),
  }),
]);

export type TrackerAttributeInput = typeof TrackerAttributeInput.Type;

export const attributeNameKey = (name: string): string =>
  name.trim().normalize("NFKC").toLowerCase();

const _duplicateName = (names: readonly string[]): string | undefined =>
  names.find(
    (name, index) =>
      names.findIndex(
        (candidate) => attributeNameKey(candidate) === attributeNameKey(name)
      ) !== index
  );

export const attributeInputsMisfit = ({
  inputs,
  previous,
}: {
  readonly inputs: readonly TrackerAttributeInput[];
  readonly previous: readonly TrackerAttribute[];
}): Option.Option<string> => {
  if (inputs.length > MaxTrackerAttributes) {
    return Option.some(
      `A tracker has at most ${MaxTrackerAttributes} attributes.`
    );
  }

  const duplicate = _duplicateName(inputs.map((input) => input.name));

  if (duplicate !== undefined) {
    return Option.some(`Two attributes are named ${duplicate}.`);
  }

  for (const input of inputs) {
    const known = previous.find((attribute) => attribute.id === input.id);

    if (input.id !== undefined && known === undefined) {
      return Option.some(`The attribute ${input.name} no longer exists.`);
    }

    if (known !== undefined && known.kind !== input.kind) {
      return Option.some(
        `${known.name} keeps its kind (${known.kind}). Remove it and add a new attribute instead.`
      );
    }

    if (input.kind === "choice") {
      if (!Array.isReadonlyArrayNonEmpty(input.options)) {
        return Option.some(`${input.name} needs at least one option.`);
      }

      if (input.options.length > MaxAttributeOptions) {
        return Option.some(
          `${input.name} has at most ${MaxAttributeOptions} options.`
        );
      }

      const duplicateOption = _duplicateName(
        input.options.map((option) => option.name)
      );

      if (duplicateOption !== undefined) {
        return Option.some(
          `${input.name} has the option ${duplicateOption} twice.`
        );
      }
    }

    if (
      input.kind === "number" &&
      input.minimum !== undefined &&
      input.maximum !== undefined &&
      input.minimum >= input.maximum
    ) {
      return Option.some(
        `The lowest value of ${input.name} must be below its highest.`
      );
    }
  }

  return Option.none();
};

const _matching = <
  Item extends { readonly id: string; readonly name: string },
>({
  input,
  items,
  taken,
}: {
  readonly input: {
    readonly id?: string | undefined;
    readonly name: string;
  };
  readonly items: readonly Item[];
  readonly taken: readonly string[];
}): Item | undefined =>
  input.id === undefined
    ? items.find(
        (item) =>
          !taken.includes(item.id) &&
          attributeNameKey(item.name) === attributeNameKey(input.name)
      )
    : items.find((item) => item.id === input.id);

export const nextTrackerAttributes = <E, R>({
  inputs,
  makeId,
  previous,
  usedValues,
}: {
  readonly inputs: readonly TrackerAttributeInput[];
  readonly makeId: Effect.Effect<string, E, R>;
  readonly previous: readonly TrackerAttribute[];
  readonly usedValues: readonly EntryAttribute[];
}): Effect.Effect<readonly (typeof TrackerAttribute.Encoded)[], E, R> =>
  Effect.gen(function* () {
    const givenIds = inputs.flatMap((input) =>
      input.id === undefined ? [] : [input.id]
    );
    const kept = yield* Effect.forEach(inputs, (input) =>
      Effect.gen(function* () {
        const known = _matching({
          input,
          items: previous.filter((attribute) => attribute.kind === input.kind),
          taken: givenIds,
        });
        const id = known?.id ?? (yield* makeId);

        if (input.kind === "yes-no") {
          return { id, name: input.name, kind: input.kind };
        }

        if (input.kind === "number") {
          return {
            id,
            name: input.name,
            kind: input.kind,
            ...(input.unit === undefined ? {} : { unit: input.unit }),
            ...(input.minimum === undefined ? {} : { minimum: input.minimum }),
            ...(input.maximum === undefined ? {} : { maximum: input.maximum }),
          };
        }

        const knownOptions = known?.kind === "choice" ? known.options : [];
        const givenOptionIds = input.options.flatMap((option) =>
          option.id === undefined ? [] : [option.id]
        );
        const options = yield* Effect.forEach(input.options, (option) =>
          Effect.gen(function* () {
            const knownOption = _matching({
              input: option,
              items: knownOptions,
              taken: givenOptionIds,
            });

            return {
              id: knownOption?.id ?? (yield* makeId),
              name: option.name,
            };
          })
        );
        const retired = knownOptions
          .filter(
            (option) =>
              !options.some((candidate) => candidate.id === option.id) &&
              usedValues.some(
                (value) =>
                  value.kind === "choice" && value.optionId === option.id
              )
          )
          .map((option) => ({ ...option, archived: true }));

        return {
          id,
          name: input.name,
          kind: input.kind,
          options: [...options, ...retired],
        };
      })
    );
    const retired = previous
      .filter(
        (attribute) =>
          !kept.some((candidate) => candidate.id === attribute.id) &&
          usedValues.some((value) => value.attributeId === attribute.id)
      )
      .map((attribute) => ({ ...attribute, archived: true }));

    return [...kept, ...retired];
  });

export const activeAttributes = (
  attributes: readonly TrackerAttribute[]
): readonly TrackerAttribute[] =>
  attributes.filter((attribute) => attribute.archived !== true);

export const activeOptions = (
  attribute: Extract<TrackerAttribute, { readonly kind: "choice" }>
): readonly AttributeOption[] =>
  attribute.options.filter((option) => option.archived !== true);

export const numberRangeText = (
  attribute: Extract<TrackerAttribute, { readonly kind: "number" }>
): string => {
  const unit = attribute.unit === undefined ? "" : ` ${attribute.unit}`;

  if (attribute.minimum !== undefined && attribute.maximum !== undefined) {
    return `from ${attribute.minimum} to ${attribute.maximum}${unit}`;
  }

  return attribute.minimum !== undefined
    ? `from ${attribute.minimum}${unit}`
    : attribute.maximum !== undefined
      ? `up to ${attribute.maximum}${unit}`
      : attribute.unit === undefined
        ? ""
        : `in ${attribute.unit}`;
};

export const entryAttributesMisfit = ({
  attributes,
  previous,
  values,
}: {
  readonly attributes: readonly TrackerAttribute[];
  readonly previous: readonly EntryAttribute[];
  readonly values: readonly EntryAttribute[];
}): Option.Option<string> => {
  for (const [index, value] of values.entries()) {
    if (
      values.findIndex(
        (candidate) => candidate.attributeId === value.attributeId
      ) !== index
    ) {
      return Option.some("An entry holds one value per attribute.");
    }

    if (
      previous.some(
        (candidate) =>
          candidate.attributeId === value.attributeId &&
          (candidate.kind === "choice"
            ? value.kind === "choice" && candidate.optionId === value.optionId
            : value.kind !== "choice" && candidate.value === value.value)
      )
    ) {
      continue;
    }

    const attribute = activeAttributes(attributes).find(
      (candidate) => candidate.id === value.attributeId
    );

    if (attribute === undefined) {
      return Option.some("This tracker has no such attribute.");
    }

    if (attribute.kind === "choice") {
      if (
        value.kind !== "choice" ||
        !activeOptions(attribute).some((option) => option.id === value.optionId)
      ) {
        return Option.some(
          `${attribute.name} is one of: ${activeOptions(attribute)
            .map((option) => option.name)
            .join(", ")}.`
        );
      }
      continue;
    }

    if (attribute.kind === "yes-no") {
      if (value.kind !== "yes-no") {
        return Option.some(`${attribute.name} is yes or no.`);
      }
      continue;
    }

    if (
      value.kind !== "number" ||
      (attribute.minimum !== undefined && value.value < attribute.minimum) ||
      (attribute.maximum !== undefined && value.value > attribute.maximum)
    ) {
      return Option.some(
        `${attribute.name} is a number ${numberRangeText(attribute)}`.trimEnd() +
          "."
      );
    }
  }

  return Option.none();
};

export type NamedAttributeValue = {
  readonly name: string;
  readonly value: string | number | boolean;
  readonly unit: string | null;
};

export const namedAttributeValues = ({
  attributes,
  values,
}: {
  readonly attributes: readonly TrackerAttribute[];
  readonly values: readonly EntryAttribute[];
}): readonly NamedAttributeValue[] =>
  attributes.flatMap((attribute): readonly NamedAttributeValue[] => {
    const value = values.find(
      (candidate) => candidate.attributeId === attribute.id
    );

    if (value === undefined || value.kind !== attribute.kind) {
      return [];
    }

    if (value.kind === "choice") {
      const option =
        attribute.kind === "choice"
          ? attribute.options.find(
              (candidate) => candidate.id === value.optionId
            )
          : undefined;

      return option === undefined
        ? []
        : [{ name: attribute.name, value: option.name, unit: null }];
    }

    return [
      {
        name: attribute.name,
        value: value.value,
        unit: attribute.kind === "number" ? (attribute.unit ?? null) : null,
      },
    ];
  });

export const attributeValueText = ({
  name,
  unit,
  value,
}: NamedAttributeValue): string =>
  typeof value === "string"
    ? value
    : typeof value === "boolean"
      ? value
        ? name
        : `${name}: no`
      : `${name} ${value}${unit === null ? "" : ` ${unit}`}`;

export const entryAttributesText = (options: {
  readonly attributes: readonly TrackerAttribute[];
  readonly values: readonly EntryAttribute[];
}): string => namedAttributeValues(options).map(attributeValueText).join(" · ");
