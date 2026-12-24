import { Schema } from "effect";

export const ToolRefusalReason = Schema.Literals([
  "unknown-food",
  "unknown-portion",
  "unknown-meal",
  "unknown-entry",
  "unknown-tracker",
  "unknown-attribute",
  "attribute-value-not-allowed",
  "tracker-exists",
  "entry-does-not-fit",
  "unknown-activity",
  "invalid-date",
  "future-date",
  "amount-out-of-range",
  "invalid-input",
  "duplicate-food",
  "food-in-use",
  "day-status",
  "no-meal-plan",
  "unknown-plan",
  "plan-name-taken",
  "meal-moves-needed",
  "not-allowed",
  "idempotency-key-reused",
  "nothing-to-undo",
  "undo-refused",
  "server-busy",
]).annotate({
  description:
    "Why a tool call recorded nothing. The message says what to do next in a plain sentence.",
});
export type ToolRefusalReason = typeof ToolRefusalReason.Type;

export class ToolRefused extends Schema.TaggedError<ToolRefused>()(
  "ToolRefused",
  {
    reason: ToolRefusalReason,
    message: Schema.String,
  }
) {}
