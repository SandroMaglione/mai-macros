import type { ToolRefused } from "@mai/api/mcp/errors";
import {
  activeOptions,
  attributeNameKey,
  numberRangeText,
} from "@mai/event-tracking/attributes";
import type {
  AttributeKind,
  EntryAttribute,
  TrackerAttribute,
} from "@mai/event-tracking/attributes";
import { Array, Effect, Option, Predicate } from "effect";

import { refuse } from "./owner-day.ts";
import { normalizeText } from "./text-matching.ts";

export interface AttributeChange {
  readonly name: string;
  readonly kind?: AttributeKind | undefined;
  readonly options?: readonly string[] | undefined;
  readonly unit?: string | undefined;
  readonly minimum?: number | undefined;
  readonly maximum?: number | undefined;
  readonly newName?: string | undefined;
  readonly renameOptions?:
    | readonly { readonly from: string; readonly to: string }[]
    | undefined;
}

export const namedItem = <Item extends { readonly name: string }>(options: {
  readonly items: readonly Item[];
  readonly name: string;
}) =>
  Option.orElse(
    Array.findFirst(
      options.items,
      (item) => attributeNameKey(item.name) === attributeNameKey(options.name)
    ),
    () => {
      const wanted = normalizeText(options.name);
      return wanted === ""
        ? Option.none()
        : Array.findFirst(
            options.items,
            (item) => normalizeText(item.name) === wanted
          );
    }
  );

export const valueNotAllowed = (message: string) =>
  Effect.fail(refuse({ reason: "attribute-value-not-allowed", message }));

export const invalidDefinition = (message: string) =>
  Effect.fail(refuse({ reason: "invalid-input", message }));

export const attributeValue = (options: {
  readonly attribute: TrackerAttribute;
  readonly value: string | number | boolean;
}): Effect.Effect<EntryAttribute, ToolRefused> => {
  const { attribute, value } = options;
  if (attribute.kind === "choice") {
    const choices = activeOptions(attribute);
    return Option.match(
      Predicate.isBoolean(value)
        ? Option.none()
        : namedItem({ items: choices, name: String(value) }),
      {
        onNone: () =>
          valueNotAllowed(
            `${attribute.name} is one of: ${choices.map((option) => option.name).join(", ")}; got "${value}". Use one of these, or, when the owner wants a new option, add it with set_tracker_attribute.`
          ),
        onSome: (option) =>
          Effect.succeed({
            attributeId: attribute.id,
            kind: "choice" as const,
            optionId: option.id,
          }),
      }
    );
  }
  if (attribute.kind === "yes-no") {
    return Predicate.isBoolean(value)
      ? Effect.succeed({ attributeId: attribute.id, kind: "yes-no", value })
      : valueNotAllowed(
          `${attribute.name} takes true or false; got "${value}".`
        );
  }
  return Predicate.isNumber(value) &&
    Number.isFinite(value) &&
    value >= (attribute.minimum ?? value) &&
    value <= (attribute.maximum ?? value)
    ? Effect.succeed({ attributeId: attribute.id, kind: "number", value })
    : valueNotAllowed(
        `${attribute.name} takes a number ${numberRangeText(attribute)}`.trimEnd() +
          `; got "${value}".`
      );
};

export const changedOptions = Effect.fnUntraced(function* (options: {
  readonly attribute: Extract<TrackerAttribute, { readonly kind: "choice" }>;
  readonly change: AttributeChange;
}) {
  const { attribute, change } = options;
  const renames = change.renameOptions ?? [];
  const known = activeOptions(attribute);
  const unknown = renames.find((rename) =>
    Option.isNone(namedItem({ items: known, name: rename.from }))
  );
  if (unknown !== undefined) {
    return yield* invalidDefinition(
      `${attribute.name} has no option "${unknown.from}". Its options are: ${known.map((option) => option.name).join(", ")}.`
    );
  }
  const current = known.map((option) => ({
    id: option.id,
    previousName: option.name,
    name:
      renames.find(
        (rename) =>
          attributeNameKey(rename.from) === attributeNameKey(option.name)
      )?.to ?? option.name,
  }));
  return change.options === undefined
    ? current.map(({ id, name }) => ({ id, name }))
    : change.options.map((name) => {
        const key = attributeNameKey(name);
        const byName = current.find(
          (option) => attributeNameKey(option.name) === key
        );
        const byPreviousName = current.find(
          (option) => attributeNameKey(option.previousName) === key
        );
        return byName !== undefined
          ? { id: byName.id, name }
          : byPreviousName !== undefined
            ? { id: byPreviousName.id, name: byPreviousName.name }
            : { name };
      });
});
