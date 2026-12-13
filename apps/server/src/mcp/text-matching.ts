import type { Food } from "@mai/nutrition/domain";
import { Array } from "effect";

export const normalizeText = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim();

export const textWords = (value: string) =>
  normalizeText(value)
    .split(" ")
    .filter((word) => word !== "");

export const searchScorer = (query: string) => {
  const tokens = textWords(query);
  const normalizedQuery = normalizeText(query);
  return (food: Food) => {
    if (!Array.isReadonlyArrayNonEmpty(tokens)) {
      return 0;
    }
    const words = textWords(`${food.name} ${food.brand ?? ""}`);
    const scores = tokens.map((token) =>
      words.some((word) => word === token)
        ? 3
        : words.some((word) => word.startsWith(token))
          ? 2
          : words.some((word) => word.includes(token))
            ? 1
            : 0
    );
    if (scores.includes(0)) {
      return 0;
    }
    const exact = normalizeText(food.name) === normalizedQuery ? 5 : 0;
    return scores.reduce((sum, score) => sum + score, exact);
  };
};

export const sameFood = (options: {
  readonly food: Food;
  readonly name: string;
  readonly brand: string | undefined;
}) =>
  normalizeText(options.food.name) === normalizeText(options.name) &&
  normalizeText(options.food.brand ?? "") ===
    normalizeText(options.brand ?? "");
