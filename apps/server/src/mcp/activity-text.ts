import type {
  ActivityActor,
  ActivityEntry,
  PlainActivitySummary,
} from "@mai/api/activity";
import { Effect, Match, Option } from "effect";

import { Activities } from "../services/activity.ts";
import { formatAmount } from "./answers.ts";

export interface ActivityText {
  readonly title: string;
  readonly detail: string;
  readonly sentence: string;
}

export const waterLitres = (servings: number) => servings / 4;

const _litres = (servings: number | null) =>
  `${formatAmount({ value: waterLitres(servings ?? 0), decimals: 2 })} litres`;

const _kcal = (energyKcal: number | null) =>
  energyKcal === null
    ? "unknown energy"
    : `${formatAmount({ value: energyKcal, decimals: 0 })} kcal`;

const _kg = (kilograms: number) =>
  `${formatAmount({ value: kilograms, decimals: 1 })} kg`;

const _meal = (mealName: string | null) => mealName ?? "a meal";

export const actorText = (actor: ActivityActor) =>
  Match.value(actor).pipe(
    Match.tag("Session", () => "the owner in the Mai app"),
    Match.tag("Token", (token) => `the connection ${token.name}`),
    Match.tag("ReminderAction", () => "the owner, from a reminder"),
    Match.exhaustive
  );

export const summaryText = (summary: PlainActivitySummary): ActivityText =>
  Match.value(summary).pipe(
    Match.tag("MealLogged", (logged) => {
      const what = `${logged.itemCount} ${logged.itemCount === 1 ? "item" : "items"}, ${_kcal(logged.energyKcal)}${logged.estimatedCount === 0 ? "" : `, ${logged.estimatedCount} estimated`}`;
      return {
        title: `${_meal(logged.mealName)} ${logged.repeatedFromDateKey === null ? "logged" : "repeated"}`,
        detail: `${what} on ${logged.dateKey}`,
        sentence:
          logged.repeatedFromDateKey === null
            ? `Logged ${what} in ${_meal(logged.mealName)} on ${logged.dateKey}`
            : `Repeated ${_meal(logged.mealName)} from ${logged.repeatedFromDateKey} on ${logged.dateKey}: ${what}`,
      };
    }),
    Match.tag("MealEntryEdited", (edited) => ({
      title: "Entry changed",
      detail: `${edited.description} in ${_meal(edited.mealName)} on ${edited.dateKey}, now ${_kcal(edited.energyKcal)}`,
      sentence: `Changed ${edited.description} in ${_meal(edited.mealName)} on ${edited.dateKey} from ${_kcal(edited.previousEnergyKcal)} to ${_kcal(edited.energyKcal)}`,
    })),
    Match.tag("MealEntryDeleted", (deleted) => ({
      title: "Entry deleted",
      detail: `${deleted.description} from ${_meal(deleted.mealName)} on ${deleted.dateKey}`,
      sentence: `Deleted ${deleted.description} (${_kcal(deleted.energyKcal)}) from ${_meal(deleted.mealName)} on ${deleted.dateKey}`,
    })),
    Match.tag("WeightSaved", (saved) => ({
      title: "Weight logged",
      detail: `${_kg(saved.weightKilograms)} on ${saved.dateKey}`,
      sentence: `Logged a weight of ${_kg(saved.weightKilograms)} on ${saved.dateKey}${saved.previousWeightKilograms === null ? "" : `, replacing ${_kg(saved.previousWeightKilograms)}`}`,
    })),
    Match.tag("WeightDeleted", (deleted) => ({
      title: "Weight deleted",
      detail: `${_kg(deleted.weightKilograms)} on ${deleted.dateKey}`,
      sentence: `Deleted the weight of ${_kg(deleted.weightKilograms)} on ${deleted.dateKey}`,
    })),
    Match.tag("WaterSet", (water) => {
      const added = (water.servings ?? 0) - (water.previousServings ?? 0);
      return added > 0
        ? {
            title: "Water added",
            detail: `${_litres(added)} on ${water.dateKey}, ${_litres(water.servings)} in the day`,
            sentence: `Added ${_litres(added)} of water on ${water.dateKey}, for ${_litres(water.servings)} in the day`,
          }
        : {
            title: "Water changed",
            detail: `${_litres(water.servings)} on ${water.dateKey}`,
            sentence: `Set the water on ${water.dateKey} to ${_litres(water.servings)}`,
          };
    }),
    Match.tag("EventsRecorded", (recorded) => {
      const names = recorded.events
        .map((event) => `${event.emoji} ${event.name}`)
        .join(", ");
      return {
        title: "Event recorded",
        detail: `${names} on ${recorded.dateKey}`,
        sentence: `Recorded ${names} on ${recorded.dateKey}`,
      };
    }),
    Match.tag("FoodCreated", (food) => {
      const name =
        food.brand === null ? food.name : `${food.name} (${food.brand})`;
      return {
        title: "Food added",
        detail: name,
        sentence: `Added the food ${name} to the catalog`,
      };
    }),
    Match.orElse(() => ({
      title: "Diary changed",
      detail: "A change to the diary",
      sentence: "Changed the diary",
    }))
  );

export const activityText = Effect.fn("activityText")(function* (
  entry: ActivityEntry
) {
  const activities = yield* Activities;
  const summary = entry.summary;
  if (summary._tag !== "Undone") {
    return { ...summaryText(summary), redid: false };
  }
  if (summary.undoneSummary._tag !== "Undone") {
    const undone = summaryText(summary.undoneSummary);
    return {
      title: "Undo",
      detail: `Undid activity ${summary.undoneActivityId}: ${undone.sentence}`,
      sentence: undone.sentence,
      redid: false,
    };
  }
  const originalId = summary.undoneSummary.undoneActivityId;
  const original = yield* activities.find(originalId).pipe(Effect.orDie);
  const sentence = Option.match(original, {
    onNone: () => `the write of activity ${originalId}`,
    onSome: (found) =>
      found.summary._tag === "Undone"
        ? `the write of activity ${originalId}`
        : summaryText(found.summary).sentence,
  });
  return {
    title: "Redo",
    detail: `Redid activity ${originalId}: ${sentence}`,
    sentence,
    redid: true,
  };
});
