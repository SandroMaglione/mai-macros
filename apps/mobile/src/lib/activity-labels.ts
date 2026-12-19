import type {
  ActivityActor,
  ActivityEntry,
  ActivitySummary,
  FoodChange,
  UndoRefusalReason,
  UndoState,
} from "@mai/api/activity";
import { Match } from "effect";

import { dateKeyFromDate, shiftDateKey } from "./date-keys.ts";
import { formatNumber } from "./format.ts";

export interface ActivityIdentity {
  readonly ownCredentialId: string | null;
  readonly tokenIds: readonly string[];
  readonly connectionIds: readonly string[];
}

const _kilograms = (value: number) =>
  `${formatNumber({ maximumFractionDigits: 1, minimumFractionDigits: 1, value })} kg`;

const _litres = (servings: number) =>
  `${formatNumber({ maximumFractionDigits: 2, value: servings / 4 })} L`;

const _dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

const _timeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const _plural = ({
  count,
  one,
  many,
}: {
  readonly count: number;
  readonly one: string;
  readonly many: string;
}) => `${count} ${count === 1 ? one : many}`;

const _energy = (kcal: number | null) =>
  kcal === null
    ? null
    : `${formatNumber({ maximumFractionDigits: 0, value: kcal })} kcal`;

const _join = (parts: readonly (string | null)[]) =>
  parts.filter((part): part is string => part !== null).join(" · ");

const _dayOf = (dateKey: string) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  return _dayFormat.format(new Date(year ?? 0, (month ?? 1) - 1, day ?? 1));
};

const FoodChangeLabel: Record<FoodChange, string> = {
  details: "details changed",
  conversion: "conversion changed",
  "portion-added": "portion added",
  "portion-changed-everywhere": "portion changed everywhere",
  "portion-removed": "portion removed",
  "price-added": "price added",
  "price-edited": "price changed",
  "price-removed": "price removed",
  "price-selected": "price selected",
};

const DayModeLabel = {
  eating: "eating",
  fasting: "fasting",
  "not-recorded": "not recorded",
} as const;

const DayChangeLabel = {
  opened: "Day started",
  removed: "Day removed",
  "plan-changed": "Day's plan changed",
} as const;

const _foodName = ({
  name,
  brand,
}: {
  readonly name: string;
  readonly brand: string | null;
}) => (brand === null ? name : `${name} (${brand})`);

const _plainLine = (
  summary: Exclude<ActivitySummary, { readonly _tag: "Undone" }>
): string =>
  Match.valueTags(summary, {
    MealLogged: (meal) =>
      _join([
        meal.mealName ?? "A meal",
        _plural({ count: meal.itemCount, one: "item", many: "items" }),
        _energy(meal.energyKcal),
        meal.estimatedCount > 0 ? `${meal.estimatedCount} estimated` : null,
      ]),
    MealEntryEdited: (edited) =>
      _join([
        `${edited.mealName ?? "Meal"}: ${edited.description} changed`,
        _energy(edited.energyKcal),
      ]),
    MealEntryDeleted: (deleted) =>
      _join([
        `${deleted.mealName ?? "Meal"}: ${deleted.description} removed`,
        _energy(deleted.energyKcal),
      ]),
    WeightSaved: (weight) => `Weight ${_kilograms(weight.weightKilograms)}`,
    WeightDeleted: (weight) =>
      `Weight ${_kilograms(weight.weightKilograms)} removed`,
    WeightsImported: (imported) =>
      `${_plural({ count: imported.count, one: "weight", many: "weights" })} imported`,
    WaterSet: (water) =>
      water.servings === null
        ? "Water cleared"
        : `Water ${_litres(water.servings)}`,
    DayModeSet: (day) => `Day marked ${DayModeLabel[day.mode]}`,
    DayChanged: (day) => DayChangeLabel[day.change],
    EventsRecorded: (recorded) =>
      recorded.events
        .map((event) =>
          event.detail === undefined
            ? `${event.emoji} ${event.name}`
            : `${event.emoji} ${event.name} ${event.detail}`
        )
        .join(", "),
    EventEdited: (edited) =>
      edited.event.detail === undefined
        ? `${edited.event.emoji} ${edited.event.name} changed`
        : `${edited.event.emoji} ${edited.event.name} ${edited.event.detail}`,
    EventDeleted: (deleted) =>
      `${deleted.event.emoji} ${deleted.event.name} removed`,
    EventTypeChanged: (changed) =>
      `${changed.event.emoji} ${changed.event.name} ${changed.change}`,
    FoodCreated: (food) => `New food: ${_foodName(food)}`,
    FoodChanged: (food) =>
      `${_foodName(food)}: ${FoodChangeLabel[food.change]}`,
    FoodDeleted: (food) => `Food removed: ${_foodName(food)}`,
    PlanChanged: (plan) => `Plan ${plan.name} ${plan.change}`,
    DataImported: () => "Backup imported: all data replaced",
    Changed: (changed) => changed.operation,
  });

export const summaryLine = (summary: ActivitySummary): string =>
  summary._tag !== "Undone"
    ? _plainLine(summary)
    : summary.undoneSummary._tag === "Undone"
      ? `Redid ${summary.undoneSummary.undoneOperation}`
      : `Undid ${_plainLine(summary.undoneSummary)}`;

export const summaryDetail = (summary: ActivitySummary): string | null =>
  Match.value(summary).pipe(
    Match.tag("MealLogged", (meal) =>
      _join([
        _dayOf(meal.dateKey),
        meal.repeatedFromDateKey === null
          ? null
          : `repeated from ${_dayOf(meal.repeatedFromDateKey)}`,
        meal.unknownEnergyCount > 0
          ? `${meal.unknownEnergyCount} without energy`
          : null,
      ])
    ),
    Match.tag("WeightSaved", (weight) =>
      _join([
        _dayOf(weight.dateKey),
        weight.previousWeightKilograms === null
          ? null
          : `was ${_kilograms(weight.previousWeightKilograms)}`,
      ])
    ),
    Match.tag(
      "MealEntryEdited",
      "MealEntryDeleted",
      "WeightDeleted",
      "WaterSet",
      "DayModeSet",
      "DayChanged",
      "EventsRecorded",
      "EventEdited",
      "EventDeleted",
      (dated) => _dayOf(dated.dateKey)
    ),
    Match.tag("FoodChanged", (food) =>
      food.revisedMealEntryCount > 0
        ? `${_plural({ count: food.revisedMealEntryCount, one: "past entry", many: "past entries" })} recalculated`
        : null
    ),
    Match.orElse(() => null)
  );

const _headline = (
  summary: Exclude<ActivitySummary, { readonly _tag: "Undone" }>
): { readonly title: string; readonly detail: string | null } =>
  Match.value(summary).pipe(
    Match.tag("MealLogged", (meal) => ({
      title: `${meal.mealName ?? "Meal"} added`,
      detail: _join([
        _plural({ count: meal.itemCount, one: "item", many: "items" }),
        _energy(meal.energyKcal),
        meal.estimatedCount > 0 ? `${meal.estimatedCount} estimated` : null,
      ]),
    })),
    Match.tag("MealEntryEdited", (edited) => ({
      title: `${edited.mealName ?? "Meal"} updated`,
      detail: _join([
        `${edited.description} changed`,
        _energy(edited.energyKcal),
      ]),
    })),
    Match.tag("MealEntryDeleted", (deleted) => ({
      title: `${deleted.mealName ?? "Meal"}: item removed`,
      detail: _join([deleted.description, _energy(deleted.energyKcal)]),
    })),
    Match.tag("WeightSaved", (weight) => ({
      title: "Weight logged",
      detail: _kilograms(weight.weightKilograms),
    })),
    Match.tag("WeightDeleted", (weight) => ({
      title: "Weight removed",
      detail: _kilograms(weight.weightKilograms),
    })),
    Match.tag("WaterSet", (water) => ({
      title: water.servings === null ? "Water cleared" : "Water logged",
      detail: water.servings === null ? null : _litres(water.servings),
    })),
    Match.orElse((other) => ({ title: _plainLine(other), detail: null }))
  );

export const activityHeadline = (
  summary: ActivitySummary
): { readonly title: string; readonly detail: string | null } => {
  const context = summaryDetail(summary);
  if (summary._tag === "Undone") {
    if (summary.undoneSummary._tag === "Undone") {
      return {
        title: `Redid ${summary.undoneSummary.undoneOperation}`,
        detail: context,
      };
    }
    const undone = _headline(summary.undoneSummary);
    return {
      title: `Undid: ${undone.title}`,
      detail: _join([undone.detail, context]) || null,
    };
  }
  const headline = _headline(summary);
  return {
    title: headline.title,
    detail: _join([headline.detail, context]) || null,
  };
};

export const actorLabel = ({
  actor,
  identity,
}: {
  readonly actor: ActivityActor;
  readonly identity: ActivityIdentity;
}): { readonly name: string; readonly kind: string | null } =>
  Match.valueTags(actor, {
    Session: (session) =>
      session.credentialId === identity.ownCredentialId
        ? { name: "This phone", kind: null }
        : { name: session.name, kind: "signed-in device" },
    Token: (token) => ({
      name: token.name,
      kind: identity.connectionIds.includes(token.credentialId)
        ? "connected app"
        : identity.tokenIds.includes(token.credentialId)
          ? "API token"
          : "access removed",
    }),
    ReminderAction: () => ({ name: "You", kind: "from a reminder" }),
  });

export const undoButtonLabel = (summary: ActivitySummary) =>
  summary._tag === "Undone" ? "Redo" : "Undo";

export const undoStateLabel = (undo: UndoState): string | null =>
  Match.valueTags(undo, {
    UndoAvailable: () => null,
    Undone: () => "Undone",
    UndoUnavailable: (unavailable) =>
      unavailable.reason === "import"
        ? "A backup import can't be undone"
        : "Too old to undo",
  });

export const UndoRefusalMessage: Record<UndoRefusalReason, string> = {
  "already-undone":
    "This was already undone. To bring it back, undo the undo instead.",
  "not-undoable":
    "This can't be undone: it was a backup import, or it is older than the server keeps changes for.",
  "changed-since":
    "Something changed the same data after this. Undo that later change first, or fix it by hand.",
  "would-break-references":
    "Later entries use what this would remove, so undoing it would break them.",
  "would-collide": "Putting this back would duplicate something added later.",
  "not-own-write": "Only whoever made this change can undo it.",
};

export const timeOfDay = (at: number) => _timeFormat.format(new Date(at));

export const groupByDay = ({
  entries,
  today,
}: {
  readonly entries: readonly ActivityEntry[];
  readonly today: string;
}) =>
  entries.reduce<
    readonly {
      readonly heading: string;
      readonly entries: readonly ActivityEntry[];
    }[]
  >((groups, entry) => {
    const day = dateKeyFromDate({ date: new Date(entry.at) });
    const heading =
      day === today
        ? "Today"
        : day === shiftDateKey({ dateKey: today, days: -1 })
          ? "Yesterday"
          : _dayOf(day);
    const last = groups.at(-1);
    return last?.heading === heading
      ? [...groups.slice(0, -1), { heading, entries: [...last.entries, entry] }]
      : [...groups, { heading, entries: [entry] }];
  }, []);
