import { assert, describe, it } from "vitest";

import { Reporting, TargetMargin } from "../src/index.ts";

describe("TargetMargin", () => {
  it("classifies averages within five percent of the target as inside", () => {
    assert.equal(TargetMargin.nutritionTargetTrendMarginFraction, 0.05);
    assert.equal(
      TargetMargin.getNutritionTargetTrend({ actual: 105, target: 100 }),
      "above"
    );
    assert.equal(
      TargetMargin.getNutritionTargetTrend({ actual: 104.9, target: 100 }),
      "inside"
    );
    assert.equal(
      TargetMargin.getNutritionTargetTrend({ actual: 95, target: 100 }),
      "below"
    );
    assert.equal(
      TargetMargin.getNutritionTargetTrend({ actual: 0, target: 0 }),
      "inside"
    );
    assert.equal(
      TargetMargin.getNutritionTargetTrend({ actual: 1, target: 0 }),
      "above"
    );
  });

  it("applies the margin by target semantics", () => {
    assert.isTrue(
      TargetMargin.isInsideNutritionTargetMargin({
        actual: 130,
        semantics: "minimum",
        target: 100,
      })
    );
    assert.isFalse(
      TargetMargin.isInsideNutritionTargetMargin({
        actual: 130,
        semantics: "maximum",
        target: 100,
      })
    );
  });

  it("treats a nutrient day as on target only inside the plan tolerance", () => {
    const target = Reporting.makeNutrientTarget({
      amount: 100,
      nutrientName: "proteinGrams",
    });
    const onTarget = (value: number) =>
      TargetMargin.isNutrientTargetStatusOnTarget({
        status: Reporting.evaluateNutrientTarget({ target, value }),
      });

    assert.isFalse(onTarget(99));
    assert.isTrue(onTarget(100));
    assert.isTrue(onTarget(110));
    assert.isFalse(onTarget(111));
  });
});
