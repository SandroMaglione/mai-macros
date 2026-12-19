import type { ActivityEntry, PlainActivitySummary } from "@mai/api/activity";
import { Match } from "effect";

const _kcal = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const _litres = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const _kg = new Intl.NumberFormat("en-GB", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
});

const _parts = (parts: readonly (string | null)[]) =>
  parts.filter((part): part is string => part !== null).join(" · ");

const _energy = (energyKcal: number | null) =>
  energyKcal === null ? null : `${_kcal.format(energyKcal)} kcal`;

const _describe = ({
  summary,
  operation,
}: {
  readonly summary: PlainActivitySummary;
  readonly operation: string;
}): { readonly what: string; readonly body: string } =>
  Match.value(summary).pipe(
    Match.tag("MealLogged", (logged) => ({
      what: `${logged.mealName ?? "Meal"} ${logged.repeatedFromDateKey === null ? "logged" : "repeated"}`,
      body: _parts([
        `${logged.itemCount} ${logged.itemCount === 1 ? "item" : "items"}`,
        _energy(logged.energyKcal),
        logged.estimatedCount === 0
          ? null
          : `${logged.estimatedCount} estimated`,
      ]),
    })),
    Match.tag("MealEntryEdited", (edited) => ({
      what: `${edited.mealName ?? "Meal"} entry edited`,
      body: _parts([edited.description, _energy(edited.energyKcal)]),
    })),
    Match.tag("MealEntryDeleted", (deleted) => ({
      what: `${deleted.mealName ?? "Meal"} entry deleted`,
      body: deleted.description,
    })),
    Match.tag("WeightSaved", (saved) => ({
      what: "Weight logged",
      body: `${_kg.format(saved.weightKilograms)} kg`,
    })),
    Match.tag("WeightDeleted", (deleted) => ({
      what: "Weight deleted",
      body: `${_kg.format(deleted.weightKilograms)} kg on ${deleted.dateKey}`,
    })),
    Match.tag("WaterSet", (water) => ({
      what: "Water logged",
      body: `${_litres.format((water.servings ?? 0) / 4)} litres on ${water.dateKey}`,
    })),
    Match.tag("DayModeSet", (day) => ({
      what: `${day.dateKey} marked ${day.mode}`,
      body: day.dateKey,
    })),
    Match.tag("EventsRecorded", (recorded) => ({
      what: "Tracker entry logged",
      body: recorded.events
        .map((event) =>
          event.detail === undefined
            ? `${event.emoji} ${event.name}`
            : `${event.emoji} ${event.name} ${event.detail}`
        )
        .join(", "),
    })),
    Match.tag("FoodCreated", (food) => ({
      what: "New food",
      body: food.brand === null ? food.name : `${food.name} (${food.brand})`,
    })),
    Match.tag("Changed", (changed) => ({
      what: changed.operation,
      body: _parts(
        changed.rows.map(
          (row) => `${row.table}: ${row.inserted + row.updated + row.deleted}`
        )
      ),
    })),
    Match.orElse((other) => ({ what: operation, body: other._tag }))
  );

export const pushText = (
  entry: ActivityEntry
): { readonly title: string; readonly body: string } => {
  const by =
    entry.actor._tag === "ReminderAction" ? "a reminder" : entry.actor.name;
  const summary = entry.summary;
  const { what, body } =
    summary._tag === "Undone"
      ? {
          what: "Change undone",
          body:
            summary.undoneSummary._tag === "Undone"
              ? `Redid ${summary.undoneSummary.undoneOperation}`
              : _describe({
                  summary: summary.undoneSummary,
                  operation: summary.undoneOperation,
                }).what,
        }
      : _describe({ summary, operation: entry.operation });
  return { title: `${what} by ${by}`, body: body.length > 0 ? body : what };
};
