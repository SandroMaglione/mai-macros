import { describe, expect, it } from "@effect/vitest";
import { Foods } from "@mai/nutrition/services/foods";
import { Effect } from "effect";

import { InProcessRemoteLayer } from "./in-process.ts";

describe("remote Foods", () => {
  it.effect("round trips create, get and typed errors", () =>
    Effect.gen(function* () {
      const foods = yield* Foods;
      const created = yield* foods.create({
        input: {
          name: "Greek yogurt",
          energyKcal: "97",
          proteinGrams: "9",
          carbsGrams: "4",
          fatGrams: "5",
          portions: [{ name: "Pot", size: { amount: "150", unit: "g" } }],
        },
      });
      expect(created._tag).toBe("CreatedFood");
      expect(created.food.name).toBe("Greek yogurt");
      const fetched = yield* foods.get({ input: { foodId: created.food.id } });
      expect(fetched.portions[0]?.name).toBe("Pot");
      expect(fetched.createdAt.epochMilliseconds).toBe(
        created.food.createdAt.epochMilliseconds
      );
      const missing = yield* foods
        .get({ input: { foodId: "11111111-1111-4111-8111-111111111111" } })
        .pipe(Effect.flip);
      expect(missing._tag).toBe("FoodNotFound");
      const invalid = yield* foods
        .create({
          input: {
            name: " ",
            energyKcal: "1",
            proteinGrams: "1",
            carbsGrams: "1",
            fatGrams: "1",
          },
        })
        .pipe(Effect.flip);
      expect(invalid._tag).toBe("SchemaError");
    }).pipe(Effect.provide(InProcessRemoteLayer))
  );
});
