import {
  AttributeId,
  AttributeKind,
  AttributeOptionId,
  EntryAttribute,
  TrackerAttribute,
  TrackerAttributeInput,
  activeOptions,
  attributeInputsMisfit,
} from "@mai/event-tracking/attributes";
import { Array, Match, Option, Schema } from "effect";

export const EntryAttributeDraft = Schema.Union([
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
    text: Schema.String,
  }),
]);

export type EntryAttributeDraft = typeof EntryAttributeDraft.Type;

export const entryAttributeDrafts = (
  values: readonly EntryAttribute[]
): readonly EntryAttributeDraft[] =>
  values.map((value) =>
    value.kind === "number"
      ? {
          attributeId: value.attributeId,
          kind: value.kind,
          text: `${value.value}`,
        }
      : value
  );

export const nextEntryAttributeDrafts = ({
  change,
  drafts,
}: {
  readonly change: EntryAttributeDraft;
  readonly drafts: readonly EntryAttributeDraft[];
}): readonly EntryAttributeDraft[] => {
  const others = drafts.filter(
    (draft) => draft.attributeId !== change.attributeId
  );
  const current = drafts.find(
    (draft) => draft.attributeId === change.attributeId
  );
  const cleared =
    change.kind === "number"
      ? change.text === ""
      : change.kind === "choice"
        ? current?.kind === "choice" && current.optionId === change.optionId
        : current?.kind === "yes-no" && current.value === change.value;

  return cleared ? others : [...others, change];
};

const _parseNumber = (text: string): Option.Option<number> => {
  const trimmed = text.trim().replace(",", ".");
  const value = Number(trimmed);

  return trimmed !== "" && Number.isFinite(value)
    ? Option.some(value)
    : Option.none();
};

export const draftedEntryAttributes = (
  drafts: readonly EntryAttributeDraft[]
): Option.Option<readonly EntryAttribute[]> =>
  Option.all(
    drafts
      .filter((draft) => draft.kind !== "number" || draft.text.trim() !== "")
      .map((draft): Option.Option<EntryAttribute> =>
        draft.kind === "number"
          ? Option.map(_parseNumber(draft.text), (value) => ({
              attributeId: draft.attributeId,
              kind: draft.kind,
              value,
            }))
          : Option.some(draft)
      )
  );

export const AttributeForm = Schema.Struct({
  id: Schema.NullOr(AttributeId),
  name: Schema.String,
  kind: AttributeKind,
  options: Schema.Array(
    Schema.Struct({
      id: Schema.NullOr(AttributeOptionId),
      name: Schema.String,
    })
  ),
  optionInput: Schema.String,
  unit: Schema.String,
  minimum: Schema.String,
  maximum: Schema.String,
});

export type AttributeForm = typeof AttributeForm.Type;

export const AttributeTextField = Schema.Literals([
  "name",
  "optionInput",
  "unit",
  "minimum",
  "maximum",
]);

export const EmptyAttributeForm: AttributeForm = {
  id: null,
  name: "",
  kind: "choice",
  options: [],
  optionInput: "",
  unit: "",
  minimum: "",
  maximum: "",
};

export const attributeForm = (attribute: TrackerAttribute): AttributeForm => ({
  ...EmptyAttributeForm,
  id: attribute.id,
  name: attribute.name,
  kind: attribute.kind,
  options:
    attribute.kind === "choice"
      ? activeOptions(attribute).map(({ id, name }) => ({ id, name }))
      : [],
  ...(attribute.kind === "number"
    ? {
        unit: attribute.unit ?? "",
        minimum: attribute.minimum === undefined ? "" : `${attribute.minimum}`,
        maximum: attribute.maximum === undefined ? "" : `${attribute.maximum}`,
      }
    : {}),
});

export const withTypedOption = (form: AttributeForm): AttributeForm =>
  form.kind !== "choice" || form.optionInput.trim() === ""
    ? form
    : {
        ...form,
        optionInput: "",
        options: [...form.options, { id: null, name: form.optionInput.trim() }],
      };

export const attributeInputs = (
  forms: readonly AttributeForm[]
): Option.Option<readonly TrackerAttributeInput[]> =>
  Option.all(
    forms.map((form): Option.Option<TrackerAttributeInput> => {
      const base = {
        ...(form.id === null ? {} : { id: form.id }),
        name: form.name,
      };
      const decode = Schema.decodeOption(TrackerAttributeInput);

      return Match.value(form.kind).pipe(
        Match.when("yes-no", (kind) => decode({ ...base, kind })),
        Match.when("choice", (kind) =>
          decode({
            ...base,
            kind,
            options: form.options.map(({ id, name }) => ({
              ...(id === null ? {} : { id }),
              name,
            })),
          })
        ),
        Match.when("number", (kind) =>
          Option.all({
            minimum:
              form.minimum.trim() === ""
                ? Option.some(null)
                : _parseNumber(form.minimum),
            maximum:
              form.maximum.trim() === ""
                ? Option.some(null)
                : _parseNumber(form.maximum),
          }).pipe(
            Option.flatMap(({ minimum, maximum }) =>
              decode({
                ...base,
                kind,
                ...(form.unit.trim() === "" ? {} : { unit: form.unit }),
                ...(minimum === null ? {} : { minimum }),
                ...(maximum === null ? {} : { maximum }),
              })
            )
          )
        ),
        Match.exhaustive
      );
    })
  );

export const attributeFormsIssue = ({
  forms,
  previous,
}: {
  readonly forms: readonly AttributeForm[];
  readonly previous: readonly TrackerAttribute[];
}): string | null =>
  Option.match(attributeInputs(forms), {
    onNone: () => "Enter a short name, and plain numbers for the range.",
    onSome: (inputs) =>
      Option.getOrNull(attributeInputsMisfit({ inputs, previous })),
  });

export const attributeFormDetail = (form: AttributeForm): string =>
  Match.value(form.kind).pipe(
    Match.when("choice", () =>
      form.options.map((option) => option.name).join(", ")
    ),
    Match.when("yes-no", () => "Yes or no"),
    Match.when("number", () =>
      [
        "Number",
        form.minimum === "" && form.maximum === ""
          ? ""
          : form.maximum === ""
            ? `from ${form.minimum}`
            : form.minimum === ""
              ? `up to ${form.maximum}`
              : `${form.minimum}–${form.maximum}`,
        form.unit,
      ]
        .filter((part) => part !== "")
        .join(" ")
    ),
    Match.exhaustive
  );

export const replaceForm = ({
  form,
  forms,
  index,
}: {
  readonly form: AttributeForm;
  readonly forms: readonly AttributeForm[];
  readonly index: number | null;
}): readonly AttributeForm[] =>
  index === null
    ? [...forms, form]
    : Array.map(forms, (candidate, position) =>
        position === index ? form : candidate
      );
