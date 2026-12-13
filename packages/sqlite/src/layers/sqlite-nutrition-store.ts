import * as Domain from "@mai/nutrition/domain";
import * as Store from "@mai/nutrition/services/store";
import { Array, Effect, Layer, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

const EmptyRequest = Schema.Struct({});

const CountRow = Schema.Struct({
  count: Schema.Number,
});

const _mapStoreError = <Value, Error, Requirements>(
  effect: Effect.Effect<Value, Error, Requirements>
) =>
  effect.pipe(
    Effect.mapError(
      (cause) =>
        new Store.NutritionStoreError({
          cause,
        })
    )
  );

const FoodRow = Schema.Struct({
  energyKcalOverride: Schema.NullOr(Domain.NonNegativeNumber),
  proteinGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  carbsGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  fatGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  fiberGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  sugarGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  saturatedFatGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  saltGramsOverride: Schema.NullOr(Domain.NonNegativeNumber),
  brand: Schema.NullOr(Domain.NonEmptyString),
  carbsGrams: Domain.NonNegativeNumber,
  category: Schema.NullOr(Domain.FoodCategory),
  conversionMassAmount: Schema.NullOr(Domain.PositiveNumber),
  conversionMassUnit: Schema.NullOr(Domain.MassUnit),
  conversionVolumeAmount: Schema.NullOr(Domain.PositiveNumber),
  conversionVolumeUnit: Schema.NullOr(Domain.VolumeUnit),
  createdAt: Schema.Number,
  energyKcal: Domain.NonNegativeNumber,
  fatGrams: Domain.NonNegativeNumber,
  fiberGrams: Schema.NullOr(Domain.NonNegativeNumber),
  id: Domain.FoodId,
  name: Domain.NonEmptyString,
  nutritionReferenceAmount: Domain.PositiveNumber,
  nutritionReferenceUnit: Domain.MeasurementUnit,
  origin: Domain.FoodOrigin,
  proteinGrams: Domain.NonNegativeNumber,
  saltGrams: Schema.NullOr(Domain.NonNegativeNumber),
  saturatedFatGrams: Schema.NullOr(Domain.NonNegativeNumber),
  sugarGrams: Schema.NullOr(Domain.NonNegativeNumber),
  updatedAt: Schema.Number,
});

const FoodPortionRow = Schema.Struct({
  foodId: Domain.FoodId,
  id: Domain.FoodPortionId,
  name: Domain.NonEmptyString,
  position: Domain.FoodPortionPosition,
  sizeAmount: Domain.PositiveNumber,
  sizeUnit: Domain.MeasurementUnit,
});

const FoodPriceRow = Schema.Struct({
  priceMinor: Domain.PriceMinor,
  createdAt: Schema.Number,
  currency: Domain.CurrencyCode,
  foodId: Domain.FoodId,
  id: Domain.FoodPriceId,
  isCurrent: Schema.Number,
  referenceAmount: Domain.PositiveNumber,
  referenceUnit: Domain.MeasurementUnit,
  updatedAt: Schema.Number,
});

const PlanRow = Schema.Struct({
  energyKcalRule: Domain.NutrientTargetSemantics,
  proteinGramsRule: Domain.NutrientTargetSemantics,
  carbsGramsRule: Domain.NutrientTargetSemantics,
  fatGramsRule: Domain.NutrientTargetSemantics,
  fiberGramsRule: Domain.NutrientTargetSemantics,
  sugarGramsRule: Domain.NutrientTargetSemantics,
  saturatedFatGramsRule: Domain.NutrientTargetSemantics,
  saltGramsRule: Domain.NutrientTargetSemantics,

  carbsTargetGrams: Domain.NonNegativeNumber,
  createdAt: Schema.Number,
  fatTargetGrams: Domain.NonNegativeNumber,
  fiberTargetGrams: Schema.NullOr(Domain.NonNegativeNumber),
  id: Domain.PlanId,
  name: Domain.NonEmptyString,
  proteinTargetGrams: Domain.NonNegativeNumber,
  saltTargetGrams: Schema.NullOr(Domain.NonNegativeNumber),
  saturatedFatTargetGrams: Schema.NullOr(Domain.NonNegativeNumber),
  sugarTargetGrams: Schema.NullOr(Domain.NonNegativeNumber),
});

const PlanMealRow = Schema.Struct({
  createdAt: Schema.Number,
  id: Domain.MealId,
  name: Domain.NonEmptyString,
  position: Domain.MealPosition,
  planId: Domain.PlanId,
});

const DailyLogRow = Schema.Struct({
  createdAt: Schema.Number,
  dateKey: Domain.DateKey,
  mode: Domain.DailyLogMode,
  planId: Domain.PlanId,
  updatedAt: Schema.Number,
  waterServings: Schema.NullOr(Domain.WaterServingCount),
});

const BodyWeightEntryRow = Schema.Struct({
  createdAt: Schema.Number,
  dateKey: Domain.DateKey,
  updatedAt: Schema.Number,
  weightKilograms: Domain.BodyWeightKilograms,
});

const ActiveMealPlanSelectionRow = Schema.Struct({
  id: Domain.ActiveMealPlanSelectionId,
  planId: Domain.PlanId,
  updatedAt: Schema.Number,
});

const MealEntryRow = Schema.Struct({
  kind: Schema.Literals(["catalog", "one-off"]),
  quantityAccuracy: Domain.QuantityAccuracy,
  oneOff: Schema.NullOr(Schema.String),
  createdAt: Schema.Number,
  dateKey: Domain.DateKey,
  foodId: Schema.NullOr(Domain.FoodId),
  id: Domain.MealEntryId,
  mealId: Domain.MealId,
  nutritionMultiplier: Schema.NullOr(Domain.NutritionMultiplier),
  portionId: Schema.NullOr(Domain.FoodPortionId),
  portionName: Schema.NullOr(Domain.NonEmptyString),
  portionSizeAmount: Schema.NullOr(Domain.PositiveNumber),
  portionSizeUnit: Schema.NullOr(Domain.MeasurementUnit),
  quantityAmount: Schema.NullOr(Domain.PositiveNumber),
  quantityKind: Schema.NullOr(Schema.Literals(["measured", "portion"])),
  quantityUnit: Schema.NullOr(Domain.MeasurementUnit),
  updatedAt: Schema.Number,
});

const selectFoodColumns = `
  id,
  name,
  brand,
  category,
  origin,
  energy_kcal_override AS energyKcalOverride,
  protein_grams_override AS proteinGramsOverride,
  carbs_grams_override AS carbsGramsOverride,
  fat_grams_override AS fatGramsOverride,
  fiber_grams_override AS fiberGramsOverride,
  sugar_grams_override AS sugarGramsOverride,
  saturated_fat_grams_override AS saturatedFatGramsOverride,
  salt_grams_override AS saltGramsOverride,
  nutrition_reference_amount AS nutritionReferenceAmount,
  nutrition_reference_unit AS nutritionReferenceUnit,
  conversion_mass_amount AS conversionMassAmount,
  conversion_mass_unit AS conversionMassUnit,
  conversion_volume_amount AS conversionVolumeAmount,
  conversion_volume_unit AS conversionVolumeUnit,
  energy_kcal_per_100g AS energyKcal,
  protein_grams_per_100g AS proteinGrams,
  carbs_grams_per_100g AS carbsGrams,
  fat_grams_per_100g AS fatGrams,
  fiber_grams_per_100g AS fiberGrams,
  sugar_grams_per_100g AS sugarGrams,
  saturated_fat_grams_per_100g AS saturatedFatGrams,
  salt_grams_per_100g AS saltGrams,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

const selectFoodPortionColumns = `
  id,
  food_id AS foodId,
  name,
  size_amount AS sizeAmount,
  size_unit AS sizeUnit,
  position
`;

const selectFoodPriceColumns = `
  id,
  food_id AS foodId,
  price_minor AS priceMinor,
  currency,
  reference_amount AS referenceAmount,
  reference_unit AS referenceUnit,
  is_current AS isCurrent,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

const selectPlanColumns = `
  energy_target_rule AS energyKcalRule,
  protein_target_rule AS proteinGramsRule,
  carbs_target_rule AS carbsGramsRule,
  fat_target_rule AS fatGramsRule,
  fiber_target_rule AS fiberGramsRule,
  sugar_target_rule AS sugarGramsRule,
  saturated_fat_target_rule AS saturatedFatGramsRule,
  salt_target_rule AS saltGramsRule,
  id,
  name,
  protein_target_grams AS proteinTargetGrams,
  carbs_target_grams AS carbsTargetGrams,
  fat_target_grams AS fatTargetGrams,
  fiber_target_grams AS fiberTargetGrams,
  sugar_target_grams AS sugarTargetGrams,
  salt_target_grams AS saltTargetGrams,
  saturated_fat_target_grams AS saturatedFatTargetGrams,
  created_at AS createdAt
`;

const selectPlanMealColumns = `
  id,
  plan_id AS planId,
  name,
  position,
  created_at AS createdAt
`;

const selectDailyLogColumns = `
  date_key AS dateKey,
  mode,
  plan_id AS planId,
  created_at AS createdAt,
  updated_at AS updatedAt,
  water_servings AS waterServings
`;

const selectBodyWeightEntryColumns = `
  date_key AS dateKey,
  weight_kilograms AS weightKilograms,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

const selectActiveMealPlanSelectionColumns = `
  id,
  plan_id AS planId,
  updated_at AS updatedAt
`;

const selectMealEntryColumns = `
  kind, quantity_accuracy AS quantityAccuracy, one_off AS oneOff,
  id,
  date_key AS dateKey,
  meal_id AS mealId,
  food_id AS foodId,
  quantity_kind AS quantityKind,
  quantity_amount AS quantityAmount,
  quantity_unit AS quantityUnit,
  portion_id AS portionId,
  portion_name AS portionName,
  portion_size_amount AS portionSizeAmount,
  portion_size_unit AS portionSizeUnit,
  nutrition_multiplier AS nutritionMultiplier,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

export const makeSqliteNutritionStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`PRAGMA foreign_keys = ON`;

  const decodeFoodPortionRow = ({
    foodId: _foodId,
    sizeAmount,
    sizeUnit,
    ...row
  }: typeof FoodPortionRow.Type) =>
    Schema.decodeEffect(Domain.FoodPortion)({
      ...row,
      size: {
        amount: sizeAmount,
        unit: sizeUnit,
      },
    });

  const decodeFoodPriceRow = ({
    foodId: _foodId,
    isCurrent,
    referenceAmount,
    referenceUnit,
    ...row
  }: typeof FoodPriceRow.Type) =>
    Schema.decodeEffect(Domain.FoodPrice)({
      ...row,
      isCurrent: isCurrent === 1,
      referenceQuantity: {
        amount: referenceAmount,
        unit: referenceUnit,
      },
    });

  const decodeFoodRow = ({
    prices,
    portions,
    row: {
      energyKcalOverride,
      proteinGramsOverride,
      carbsGramsOverride,
      fatGramsOverride,
      fiberGramsOverride,
      sugarGramsOverride,
      saturatedFatGramsOverride,
      saltGramsOverride,
      brand,
      category,
      conversionMassAmount,
      conversionMassUnit,
      conversionVolumeAmount,
      conversionVolumeUnit,
      fiberGrams,
      nutritionReferenceAmount,
      nutritionReferenceUnit,
      saltGrams,
      saturatedFatGrams,
      sugarGrams,
      ...row
    },
  }: {
    readonly prices: readonly (typeof Domain.FoodPrice.Encoded)[];
    readonly portions: readonly (typeof Domain.FoodPortion.Encoded)[];
    readonly row: typeof FoodRow.Type;
  }) =>
    Schema.decodeEffect(Domain.Food)({
      ...row,
      nutritionCorrections: {
        ...(energyKcalOverride === null
          ? {}
          : { energyKcal: energyKcalOverride }),
        ...(proteinGramsOverride === null
          ? {}
          : { proteinGrams: proteinGramsOverride }),
        ...(carbsGramsOverride === null
          ? {}
          : { carbsGrams: carbsGramsOverride }),
        ...(fatGramsOverride === null ? {} : { fatGrams: fatGramsOverride }),
        ...(fiberGramsOverride === null
          ? {}
          : { fiberGrams: fiberGramsOverride }),
        ...(sugarGramsOverride === null
          ? {}
          : { sugarGrams: sugarGramsOverride }),
        ...(saturatedFatGramsOverride === null
          ? {}
          : { saturatedFatGrams: saturatedFatGramsOverride }),
        ...(saltGramsOverride === null ? {} : { saltGrams: saltGramsOverride }),
      },
      nutritionReference: {
        amount: nutritionReferenceAmount,
        unit: nutritionReferenceUnit,
      },
      prices,
      portions,
      ...(brand === null ? {} : { brand }),
      ...(category === null ? {} : { category }),
      ...(fiberGrams === null ? {} : { fiberGrams }),
      ...(saltGrams === null ? {} : { saltGrams }),
      ...(saturatedFatGrams === null ? {} : { saturatedFatGrams }),
      ...(sugarGrams === null ? {} : { sugarGrams }),
      ...(conversionMassAmount === null ||
      conversionMassUnit === null ||
      conversionVolumeAmount === null ||
      conversionVolumeUnit === null
        ? {}
        : {
            massVolumeConversion: {
              mass: {
                amount: conversionMassAmount,
                unit: conversionMassUnit,
              },
              volume: {
                amount: conversionVolumeAmount,
                unit: conversionVolumeUnit,
              },
            },
          }),
    });

  const decodePlanMealRow = (row: typeof PlanMealRow.Type) =>
    Schema.decodeEffect(Domain.PlanMeal)(row);

  const decodePlanRow = ({
    meals,
    row: {
      fiberTargetGrams,
      saltTargetGrams,
      saturatedFatTargetGrams,
      sugarTargetGrams,
      ...row
    },
  }: {
    readonly meals: readonly (typeof Domain.PlanMeal.Encoded)[];
    readonly row: typeof PlanRow.Type;
  }) =>
    Schema.decodeEffect(Domain.Plan)({
      ...row,
      targetRules: {
        energyKcal: row.energyKcalRule,
        proteinGrams: row.proteinGramsRule,
        carbsGrams: row.carbsGramsRule,
        fatGrams: row.fatGramsRule,
        fiberGrams: row.fiberGramsRule,
        sugarGrams: row.sugarGramsRule,
        saturatedFatGrams: row.saturatedFatGramsRule,
        saltGrams: row.saltGramsRule,
      },
      meals,
      ...(fiberTargetGrams === null ? {} : { fiberTargetGrams }),
      ...(saltTargetGrams === null ? {} : { saltTargetGrams }),
      ...(saturatedFatTargetGrams === null ? {} : { saturatedFatTargetGrams }),
      ...(sugarTargetGrams === null ? {} : { sugarTargetGrams }),
    });

  const decodeDailyLogRow = (row: typeof DailyLogRow.Type) =>
    Schema.decodeEffect(Domain.DailyLog)(row);

  const decodeBodyWeightEntryRow = (row: typeof BodyWeightEntryRow.Type) =>
    Schema.decodeEffect(Domain.BodyWeightEntry)(row);

  const decodeActiveMealPlanSelectionRow = (
    row: typeof ActiveMealPlanSelectionRow.Type
  ) => Schema.decodeEffect(Domain.ActiveMealPlanSelection)(row);

  const decodeMealEntryRow = ({
    portionId,
    portionName,
    portionSizeAmount,
    portionSizeUnit,
    quantityAmount,
    quantityKind,
    quantityUnit,
    oneOff,
    ...row
  }: typeof MealEntryRow.Type) =>
    Effect.gen(function* () {
      if (row.kind === "one-off") {
        const details = yield* Schema.decodeUnknownEffect(
          Schema.fromJsonString(Domain.OneOffDetails)
        )(oneOff);
        return yield* Schema.decodeEffect(Domain.OneOffMealEntry)({
          ...row,
          ...details,
          kind: "one-off",
        });
      }
      if (
        row.foodId === null ||
        row.nutritionMultiplier === null ||
        quantityAmount === null
      ) {
        return yield* Effect.fail("Catalog entry is missing food or quantity.");
      }
      const catalogRow = {
        ...row,
        kind: "catalog" as const,
        foodId: row.foodId,
        nutritionMultiplier: row.nutritionMultiplier,
      };
      if (quantityKind === "measured") {
        if (quantityUnit === null) {
          return yield* Effect.fail(
            "Measured meal entry is missing its measurement unit."
          );
        }

        const unit = yield* Schema.decodeEffect(Domain.MeasurementUnit)(
          quantityUnit
        );

        return yield* Schema.decodeEffect(Domain.CatalogMealEntry)({
          ...catalogRow,
          quantity: {
            _tag: "MeasuredFoodQuantity",
            amount: quantityAmount,
            unit,
          },
        });
      }

      if (
        portionId === null ||
        portionName === null ||
        portionSizeAmount === null ||
        portionSizeUnit === null
      ) {
        return yield* Effect.fail(
          "Portion meal entry is missing its portion snapshot."
        );
      }

      const decodedPortionId = yield* Schema.decodeEffect(Domain.FoodPortionId)(
        portionId
      );
      const decodedPortionName = yield* Schema.decodeEffect(
        Domain.NonEmptyString
      )(portionName);
      const decodedPortionSizeAmount = yield* Schema.decodeEffect(
        Domain.PositiveNumber
      )(portionSizeAmount);
      const decodedPortionSizeUnit = yield* Schema.decodeEffect(
        Domain.MeasurementUnit
      )(portionSizeUnit);

      return yield* Schema.decodeEffect(Domain.CatalogMealEntry)({
        ...catalogRow,
        quantity: {
          _tag: "PortionFoodQuantity",
          count: quantityAmount,
          portionId: decodedPortionId,
          portionName: decodedPortionName,
          portionSize: {
            amount: decodedPortionSizeAmount,
            unit: decodedPortionSizeUnit,
          },
        },
      });
    });

  const listFoodRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: FoodRow,
    execute: () => sql`SELECT ${sql.literal(selectFoodColumns)} FROM foods`,
  });

  const FoodIdsRequest = Schema.Array(Domain.FoodId);

  const findFoodRowsByIds = SqlSchema.findAll({
    Request: FoodIdsRequest,
    Result: FoodRow,
    execute: (foodIds) =>
      sql`
        SELECT ${sql.literal(selectFoodColumns)}
        FROM foods
        WHERE id IN ${sql.in(foodIds)}
      `,
  });

  const listFoodPortionRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: FoodPortionRow,
    execute: () =>
      sql`
        SELECT ${sql.literal(selectFoodPortionColumns)}
        FROM food_portions
        ORDER BY food_id, position
      `,
  });

  const findFoodPortionRowsByFood = SqlSchema.findAll({
    Request: Domain.FoodId,
    Result: FoodPortionRow,
    execute: (foodId) =>
      sql`
        SELECT ${sql.literal(selectFoodPortionColumns)}
        FROM food_portions
        WHERE food_id = ${foodId}
        ORDER BY position
      `,
  });

  const findFoodPortionRowsByFoods = SqlSchema.findAll({
    Request: FoodIdsRequest,
    Result: FoodPortionRow,
    execute: (foodIds) =>
      sql`
        SELECT ${sql.literal(selectFoodPortionColumns)}
        FROM food_portions
        WHERE food_id IN ${sql.in(foodIds)}
        ORDER BY food_id, position
      `,
  });

  const listFoodPriceRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: FoodPriceRow,
    execute: () =>
      sql`
        SELECT ${sql.literal(selectFoodPriceColumns)}
        FROM food_prices
        ORDER BY food_id, created_at DESC
      `,
  });

  const findFoodPriceRowsByFood = SqlSchema.findAll({
    Request: Domain.FoodId,
    Result: FoodPriceRow,
    execute: (foodId) =>
      sql`
        SELECT ${sql.literal(selectFoodPriceColumns)}
        FROM food_prices
        WHERE food_id = ${foodId}
        ORDER BY created_at DESC
      `,
  });

  const findFoodPriceRowsByFoods = SqlSchema.findAll({
    Request: FoodIdsRequest,
    Result: FoodPriceRow,
    execute: (foodIds) =>
      sql`
        SELECT ${sql.literal(selectFoodPriceColumns)}
        FROM food_prices
        WHERE food_id IN ${sql.in(foodIds)}
        ORDER BY food_id, created_at DESC
      `,
  });

  const deleteUnusedUserFoodRows = SqlSchema.findAll({
    Request: Domain.FoodId,
    Result: Schema.Struct({ id: Domain.FoodId }),
    execute: (foodId) => sql`
      DELETE FROM foods
      WHERE id = ${foodId} AND origin = 'user'
        AND NOT EXISTS (SELECT 1 FROM meal_entries WHERE food_id = ${foodId})
      RETURNING id
    `,
  });

  const findFoodByIdRows = SqlSchema.findAll({
    Request: Domain.FoodId,
    Result: FoodRow,
    execute: (foodId) =>
      sql`SELECT ${sql.literal(selectFoodColumns)} FROM foods WHERE id = ${foodId}`,
  });

  const findFoodsByNameRows = SqlSchema.findAll({
    Request: Domain.NonEmptyString,
    Result: FoodRow,
    execute: (name) =>
      sql`SELECT ${sql.literal(selectFoodColumns)} FROM foods WHERE name = ${name}`,
  });

  const listPlanRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: PlanRow,
    execute: () => sql`SELECT ${sql.literal(selectPlanColumns)} FROM plans`,
  });

  const PlanIdsRequest = Schema.Array(Domain.PlanId);

  const findPlanRowsByIds = SqlSchema.findAll({
    Request: PlanIdsRequest,
    Result: PlanRow,
    execute: (planIds) =>
      sql`
        SELECT ${sql.literal(selectPlanColumns)}
        FROM plans
        WHERE id IN ${sql.in(planIds)}
      `,
  });

  const findLatestPlanRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: PlanRow,
    execute: () =>
      sql`
        SELECT ${sql.literal(selectPlanColumns)}
        FROM plans
        ORDER BY created_at DESC, rowid DESC
        LIMIT 1
      `,
  });

  const listPlanMealRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: PlanMealRow,
    execute: () =>
      sql`
        SELECT ${sql.literal(selectPlanMealColumns)}
        FROM plan_meals
        ORDER BY plan_id, position
      `,
  });

  const findPlanMealRowsByPlan = SqlSchema.findAll({
    Request: Domain.PlanId,
    Result: PlanMealRow,
    execute: (planId) =>
      sql`
        SELECT ${sql.literal(selectPlanMealColumns)}
        FROM plan_meals
        WHERE plan_id = ${planId}
        ORDER BY position
      `,
  });

  const findPlanMealRowsByPlans = SqlSchema.findAll({
    Request: PlanIdsRequest,
    Result: PlanMealRow,
    execute: (planIds) =>
      sql`
        SELECT ${sql.literal(selectPlanMealColumns)}
        FROM plan_meals
        WHERE plan_id IN ${sql.in(planIds)}
        ORDER BY plan_id, position
      `,
  });

  const findPlanByIdRows = SqlSchema.findAll({
    Request: Domain.PlanId,
    Result: PlanRow,
    execute: (planId) =>
      sql`SELECT ${sql.literal(selectPlanColumns)} FROM plans WHERE id = ${planId}`,
  });

  const findPlansByNameRows = SqlSchema.findAll({
    Request: Domain.NonEmptyString,
    Result: PlanRow,
    execute: (name) =>
      sql`SELECT ${sql.literal(selectPlanColumns)} FROM plans WHERE name = ${name}`,
  });

  const listDailyLogRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: DailyLogRow,
    execute: () =>
      sql`SELECT ${sql.literal(selectDailyLogColumns)} FROM daily_logs`,
  });

  const findDailyLogByDateKeyRows = SqlSchema.findAll({
    Request: Domain.DateKey,
    Result: DailyLogRow,
    execute: (dateKey) =>
      sql`SELECT ${sql.literal(selectDailyLogColumns)} FROM daily_logs WHERE date_key = ${dateKey}`,
  });

  const DailyLogRangeRequest = Schema.Struct({
    endDateKey: Domain.DateKey,
    startDateKey: Domain.DateKey,
  });

  const findDailyLogsByRangeRows = SqlSchema.findAll({
    Request: DailyLogRangeRequest,
    Result: DailyLogRow,
    execute: ({ endDateKey, startDateKey }) =>
      sql`
        SELECT ${sql.literal(selectDailyLogColumns)}
        FROM daily_logs
        WHERE date_key BETWEEN ${startDateKey} AND ${endDateKey}
        ORDER BY date_key
      `,
  });

  const listBodyWeightEntryRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: BodyWeightEntryRow,
    execute: () =>
      sql`
        SELECT ${sql.literal(selectBodyWeightEntryColumns)}
        FROM body_weight_entries
        ORDER BY date_key
      `,
  });

  const findBodyWeightEntryByDateKeyRows = SqlSchema.findAll({
    Request: Domain.DateKey,
    Result: BodyWeightEntryRow,
    execute: (dateKey) =>
      sql`
        SELECT ${sql.literal(selectBodyWeightEntryColumns)}
        FROM body_weight_entries
        WHERE date_key = ${dateKey}
      `,
  });

  const BodyWeightEntryRangeRequest = Schema.Struct({
    endDateKey: Domain.DateKey,
    startDateKey: Domain.DateKey,
  });

  const findBodyWeightEntriesByRangeRows = SqlSchema.findAll({
    Request: BodyWeightEntryRangeRequest,
    Result: BodyWeightEntryRow,
    execute: ({ endDateKey, startDateKey }) =>
      sql`
        SELECT ${sql.literal(selectBodyWeightEntryColumns)}
        FROM body_weight_entries
        WHERE date_key BETWEEN ${startDateKey} AND ${endDateKey}
        ORDER BY date_key
      `,
  });

  const findDailyLogsByPlanRows = SqlSchema.findAll({
    Request: Domain.PlanId,
    Result: DailyLogRow,
    execute: (planId) =>
      sql`SELECT ${sql.literal(selectDailyLogColumns)} FROM daily_logs WHERE plan_id = ${planId}`,
  });

  const findActiveMealPlanSelectionRows = SqlSchema.findAll({
    Request: Domain.ActiveMealPlanSelectionId,
    Result: ActiveMealPlanSelectionRow,
    execute: (id) =>
      sql`SELECT ${sql.literal(selectActiveMealPlanSelectionColumns)} FROM active_meal_plan_selections WHERE id = ${id}`,
  });

  const listMealEntryRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: MealEntryRow,
    execute: () =>
      sql`SELECT ${sql.literal(selectMealEntryColumns)} FROM meal_entries`,
  });

  const findMealEntryByIdRows = SqlSchema.findAll({
    Request: Domain.MealEntryId,
    Result: MealEntryRow,
    execute: (mealEntryId) =>
      sql`SELECT ${sql.literal(selectMealEntryColumns)} FROM meal_entries WHERE id = ${mealEntryId}`,
  });

  const findMealEntriesByDateRows = SqlSchema.findAll({
    Request: Domain.DateKey,
    Result: MealEntryRow,
    execute: (dateKey) =>
      sql`SELECT ${sql.literal(selectMealEntryColumns)} FROM meal_entries WHERE date_key = ${dateKey}`,
  });

  const findMealEntriesByFoodRows = SqlSchema.findAll({
    Request: Domain.FoodId,
    Result: MealEntryRow,
    execute: (foodId) =>
      sql`
        SELECT ${sql.literal(selectMealEntryColumns)}
        FROM meal_entries
        WHERE food_id = ${foodId}
      `,
  });

  const MealEntryRangeRequest = Schema.Struct({
    endDateKey: Domain.DateKey,
    startDateKey: Domain.DateKey,
  });

  const findMealEntriesByRangeRows = SqlSchema.findAll({
    Request: MealEntryRangeRequest,
    Result: MealEntryRow,
    execute: ({ endDateKey, startDateKey }) =>
      sql`
        SELECT ${sql.literal(selectMealEntryColumns)}
        FROM meal_entries
        WHERE date_key BETWEEN ${startDateKey} AND ${endDateKey}
        ORDER BY date_key
      `,
  });

  const RecentMealEntryDaysRequest = Schema.Struct({
    beforeDateKey: Domain.DateKey,
    dayLimit: Schema.Int,
  });

  const findMealEntriesForRecentDaysRows = SqlSchema.findAll({
    Request: RecentMealEntryDaysRequest,
    Result: MealEntryRow,
    execute: ({ beforeDateKey, dayLimit }) =>
      sql`
        SELECT ${sql.literal(selectMealEntryColumns)}
        FROM meal_entries
        WHERE date_key IN (
          SELECT DISTINCT date_key
          FROM meal_entries
          WHERE date_key < ${beforeDateKey}
          ORDER BY date_key DESC
          LIMIT ${dayLimit}
        )
        ORDER BY date_key DESC, created_at ASC, rowid ASC
      `,
  });

  const findMealEntriesForFoodUsageRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: MealEntryRow,
    execute: () =>
      sql`
        WITH ranked_meal_entries AS (
          SELECT
            meal_entries.*,
            rowid AS source_rowid,
            ROW_NUMBER() OVER (
              PARTITION BY food_id
              ORDER BY created_at DESC, rowid DESC
            ) AS food_rank,
            ROW_NUMBER() OVER (
              PARTITION BY food_id, meal_id
              ORDER BY created_at DESC, rowid DESC
            ) AS food_meal_rank
          FROM meal_entries
          WHERE kind = 'catalog'
        )
        SELECT ${sql.literal(selectMealEntryColumns)}
        FROM ranked_meal_entries
        WHERE food_rank = 1 OR food_meal_rank = 1
        ORDER BY created_at ASC, source_rowid ASC
      `,
  });

  const findOneOffMealEntryRows = SqlSchema.findAll({
    Request: EmptyRequest,
    Result: MealEntryRow,
    execute: () =>
      sql`
        SELECT ${sql.literal(selectMealEntryColumns)}
        FROM meal_entries
        WHERE kind = 'one-off'
        ORDER BY date_key DESC, created_at DESC, rowid DESC
      `,
  });

  const countMealEntriesByDateRows = SqlSchema.findOne({
    Request: Domain.DateKey,
    Result: CountRow,
    execute: (dateKey) =>
      sql`SELECT COUNT(*) AS count FROM meal_entries WHERE date_key = ${dateKey}`,
  });

  const countMealEntriesByFoodRows = SqlSchema.findOne({
    Request: Domain.FoodId,
    Result: CountRow,
    execute: (foodId) =>
      sql`SELECT COUNT(*) AS count FROM meal_entries WHERE food_id = ${foodId}`,
  });

  const countMealEntriesByMealRows = SqlSchema.findOne({
    Request: Domain.MealId,
    Result: CountRow,
    execute: (mealId) =>
      sql`SELECT COUNT(*) AS count FROM meal_entries WHERE meal_id = ${mealId}`,
  });

  const decodeFoodRowsWithRelatedRows = ({
    portionRows,
    priceRows,
    rows,
  }: {
    readonly portionRows: readonly (typeof FoodPortionRow.Type)[];
    readonly priceRows: readonly (typeof FoodPriceRow.Type)[];
    readonly rows: readonly (typeof FoodRow.Type)[];
  }) =>
    Effect.gen(function* () {
      const portionRowsByFoodId = Array.groupBy(
        portionRows,
        (portionRow) => portionRow.foodId
      );
      const priceRowsByFoodId = Array.groupBy(
        priceRows,
        (priceRow) => priceRow.foodId
      );

      return yield* Effect.forEach(rows, (row) =>
        Effect.gen(function* () {
          const portions = yield* Effect.forEach(
            portionRowsByFoodId[row.id] ?? [],
            decodeFoodPortionRow
          );
          const encodedPortions = yield* Schema.encodeEffect(
            Schema.Array(Domain.FoodPortion)
          )(portions);
          const prices = yield* Effect.forEach(
            priceRowsByFoodId[row.id] ?? [],
            decodeFoodPriceRow
          );
          const encodedPrices = yield* Schema.encodeEffect(
            Schema.Array(Domain.FoodPrice)
          )(prices);

          return yield* decodeFoodRow({
            prices: encodedPrices,
            portions: encodedPortions,
            row,
          });
        })
      );
    });

  const decodeFoodRows = (rows: readonly (typeof FoodRow.Type)[]) =>
    Effect.gen(function* () {
      const portionRows = yield* listFoodPortionRows({});
      const priceRows = yield* listFoodPriceRows({});

      return yield* decodeFoodRowsWithRelatedRows({
        portionRows,
        priceRows,
        rows,
      });
    });

  const decodeFoodRowsByIds = (
    foodIds: readonly (typeof Domain.FoodId.Type)[]
  ) =>
    Effect.gen(function* () {
      if (!Array.isReadonlyArrayNonEmpty(foodIds)) {
        return [];
      }

      const rows = yield* findFoodRowsByIds(foodIds);
      const portionRows = yield* findFoodPortionRowsByFoods(foodIds);
      const priceRows = yield* findFoodPriceRowsByFoods(foodIds);

      return yield* decodeFoodRowsWithRelatedRows({
        portionRows,
        priceRows,
        rows,
      });
    });

  const decodeFoodRowsWithRelatedQueries = (
    rows: readonly (typeof FoodRow.Type)[]
  ) =>
    Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const portionRows = yield* findFoodPortionRowsByFood(row.id);
        const portions = yield* Effect.forEach(
          portionRows,
          decodeFoodPortionRow
        );
        const encodedPortions = yield* Schema.encodeEffect(
          Schema.Array(Domain.FoodPortion)
        )(portions);
        const priceRows = yield* findFoodPriceRowsByFood(row.id);
        const prices = yield* Effect.forEach(priceRows, decodeFoodPriceRow);
        const encodedPrices = yield* Schema.encodeEffect(
          Schema.Array(Domain.FoodPrice)
        )(prices);

        return yield* decodeFoodRow({
          prices: encodedPrices,
          portions: encodedPortions,
          row,
        });
      })
    );

  const listFoods = listFoodRows({}).pipe(Effect.flatMap(decodeFoodRows));

  const decodePlanRowsWithMealRows = ({
    mealRows,
    rows,
  }: {
    readonly mealRows: readonly (typeof PlanMealRow.Type)[];
    readonly rows: readonly (typeof PlanRow.Type)[];
  }) =>
    Effect.gen(function* () {
      const mealRowsByPlanId = Array.groupBy(
        mealRows,
        (mealRow) => mealRow.planId
      );

      return yield* Effect.forEach(rows, (row) =>
        Effect.gen(function* () {
          const meals = yield* Effect.forEach(
            mealRowsByPlanId[row.id] ?? [],
            decodePlanMealRow
          );
          const encodedMeals = yield* Schema.encodeEffect(
            Schema.Array(Domain.PlanMeal)
          )(meals);

          return yield* decodePlanRow({
            meals: encodedMeals,
            row,
          });
        })
      );
    });

  const decodePlanRows = (rows: readonly (typeof PlanRow.Type)[]) =>
    Effect.gen(function* () {
      const mealRows = yield* listPlanMealRows({});

      return yield* decodePlanRowsWithMealRows({ mealRows, rows });
    });

  const decodePlanRowsByIds = (
    planIds: readonly (typeof Domain.PlanId.Type)[]
  ) =>
    Effect.gen(function* () {
      if (!Array.isReadonlyArrayNonEmpty(planIds)) {
        return [];
      }

      const rows = yield* findPlanRowsByIds(planIds);
      const mealRows = yield* findPlanMealRowsByPlans(planIds);

      return yield* decodePlanRowsWithMealRows({ mealRows, rows });
    });

  const decodePlanRowsWithPlanMealQuery = (
    rows: readonly (typeof PlanRow.Type)[]
  ) =>
    Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const mealRows = yield* findPlanMealRowsByPlan(row.id);
        const meals = yield* Effect.forEach(mealRows, decodePlanMealRow);
        const encodedMeals = yield* Schema.encodeEffect(
          Schema.Array(Domain.PlanMeal)
        )(meals);

        return yield* decodePlanRow({ row, meals: encodedMeals });
      })
    );

  const listPlans = listPlanRows({}).pipe(Effect.flatMap(decodePlanRows));

  const listDailyLogs = listDailyLogRows({}).pipe(
    Effect.flatMap((rows) => Effect.forEach(rows, decodeDailyLogRow))
  );

  const listBodyWeightEntries = listBodyWeightEntryRows({}).pipe(
    Effect.flatMap((rows) => Effect.forEach(rows, decodeBodyWeightEntryRow))
  );

  const listMealEntries = listMealEntryRows({}).pipe(
    Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow))
  );

  const foodRowValues = (food: typeof Domain.Food.Encoded) => ({
    energy_kcal_override: food.nutritionCorrections?.energyKcal ?? null,
    protein_grams_override: food.nutritionCorrections?.proteinGrams ?? null,
    carbs_grams_override: food.nutritionCorrections?.carbsGrams ?? null,
    fat_grams_override: food.nutritionCorrections?.fatGrams ?? null,
    fiber_grams_override: food.nutritionCorrections?.fiberGrams ?? null,
    sugar_grams_override: food.nutritionCorrections?.sugarGrams ?? null,
    saturated_fat_grams_override:
      food.nutritionCorrections?.saturatedFatGrams ?? null,
    salt_grams_override: food.nutritionCorrections?.saltGrams ?? null,

    brand: food.brand ?? null,
    carbs_grams_per_100g: food.carbsGrams,
    category: food.category ?? null,
    conversion_mass_amount: food.massVolumeConversion?.mass.amount ?? null,
    conversion_mass_unit: food.massVolumeConversion?.mass.unit ?? null,
    conversion_volume_amount: food.massVolumeConversion?.volume.amount ?? null,
    conversion_volume_unit: food.massVolumeConversion?.volume.unit ?? null,
    created_at: food.createdAt,
    energy_kcal_per_100g: food.energyKcal,
    fat_grams_per_100g: food.fatGrams,
    fiber_grams_per_100g: food.fiberGrams ?? null,
    id: food.id,
    name: food.name,
    nutrition_reference_amount: food.nutritionReference?.amount ?? 100,
    nutrition_reference_unit: food.nutritionReference?.unit ?? "g",
    origin: food.origin,
    protein_grams_per_100g: food.proteinGrams,
    salt_grams_per_100g: food.saltGrams ?? null,
    saturated_fat_grams_per_100g: food.saturatedFatGrams ?? null,
    sugar_grams_per_100g: food.sugarGrams ?? null,
    updated_at: food.updatedAt,
  });

  const foodPortionRowValues = ({
    foodId,
    portion,
  }: {
    readonly foodId: Domain.FoodId | string;
    readonly portion: typeof Domain.FoodPortion.Encoded;
  }) => ({
    food_id: foodId,
    id: portion.id,
    name: portion.name,
    position: portion.position,
    size_amount: portion.size.amount,
    size_unit: portion.size.unit,
  });

  const foodPriceRowValues = ({
    foodId,
    price,
  }: {
    readonly foodId: Domain.FoodId | string;
    readonly price: typeof Domain.FoodPrice.Encoded;
  }) => ({
    price_minor: price.priceMinor,
    created_at: price.createdAt,
    currency: price.currency,
    food_id: foodId,
    id: price.id,
    is_current: price.isCurrent ? 1 : 0,
    reference_amount: price.referenceQuantity.amount,
    reference_unit: price.referenceQuantity.unit,
    updated_at: price.updatedAt,
  });

  const planRowValues = (plan: typeof Domain.Plan.Encoded) => ({
    energy_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .energyKcal,
    protein_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .proteinGrams,
    carbs_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .carbsGrams,
    fat_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .fatGrams,
    fiber_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .fiberGrams,
    sugar_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .sugarGrams,
    saturated_fat_target_rule: (
      plan.targetRules ?? Domain.DefaultPlanTargetRules
    ).saturatedFatGrams,
    salt_target_rule: (plan.targetRules ?? Domain.DefaultPlanTargetRules)
      .saltGrams,

    carbs_target_grams: plan.carbsTargetGrams,
    created_at: plan.createdAt,
    fat_target_grams: plan.fatTargetGrams,
    fiber_target_grams: plan.fiberTargetGrams ?? null,
    id: plan.id,
    name: plan.name,
    protein_target_grams: plan.proteinTargetGrams,
    salt_target_grams: plan.saltTargetGrams ?? null,
    saturated_fat_target_grams: plan.saturatedFatTargetGrams ?? null,
    sugar_target_grams: plan.sugarTargetGrams ?? null,
  });

  const planMealRowValues = ({
    meal,
    planId,
  }: {
    readonly meal: typeof Domain.PlanMeal.Encoded;
    readonly planId: Domain.PlanId | string;
  }) => ({
    created_at: meal.createdAt,
    id: meal.id,
    name: meal.name,
    plan_id: planId,
    position: meal.position,
  });

  const dailyLogRowValues = (dailyLog: typeof Domain.DailyLog.Encoded) => ({
    created_at: dailyLog.createdAt,
    date_key: dailyLog.dateKey,
    mode: dailyLog.mode ?? "eating",
    plan_id: dailyLog.planId,
    updated_at: dailyLog.updatedAt,
    water_servings: dailyLog.waterServings ?? null,
  });

  const bodyWeightEntryRowValues = (
    bodyWeightEntry: typeof Domain.BodyWeightEntry.Encoded
  ) => ({
    created_at: bodyWeightEntry.createdAt,
    date_key: bodyWeightEntry.dateKey,
    updated_at: bodyWeightEntry.updatedAt,
    weight_kilograms: bodyWeightEntry.weightKilograms,
  });

  const activeMealPlanSelectionRowValues = (
    selection: typeof Domain.ActiveMealPlanSelection.Encoded
  ) => ({
    id: selection.id,
    plan_id: selection.planId,
    updated_at: selection.updatedAt,
  });

  const mealEntryRowValues = (
    mealEntry: typeof Domain.CatalogMealEntry.Encoded
  ) => ({
    kind: "catalog",
    quantity_accuracy: mealEntry.quantityAccuracy ?? "unspecified",
    one_off: null,
    created_at: mealEntry.createdAt,
    date_key: mealEntry.dateKey,
    food_id: mealEntry.foodId,
    id: mealEntry.id,
    meal_id: mealEntry.mealId,
    nutrition_multiplier: mealEntry.nutritionMultiplier,
    portion_id:
      mealEntry.quantity._tag === "PortionFoodQuantity"
        ? mealEntry.quantity.portionId
        : null,
    portion_name:
      mealEntry.quantity._tag === "PortionFoodQuantity"
        ? mealEntry.quantity.portionName
        : null,
    portion_size_amount:
      mealEntry.quantity._tag === "PortionFoodQuantity"
        ? mealEntry.quantity.portionSize.amount
        : null,
    portion_size_unit:
      mealEntry.quantity._tag === "PortionFoodQuantity"
        ? mealEntry.quantity.portionSize.unit
        : null,
    quantity_amount:
      mealEntry.quantity._tag === "MeasuredFoodQuantity"
        ? mealEntry.quantity.amount
        : mealEntry.quantity.count,
    quantity_kind:
      mealEntry.quantity._tag === "MeasuredFoodQuantity"
        ? "measured"
        : "portion",
    quantity_unit:
      mealEntry.quantity._tag === "MeasuredFoodQuantity"
        ? mealEntry.quantity.unit
        : null,
    updated_at: mealEntry.updatedAt,
  });

  const upsertFood = (food: Domain.Food) =>
    Schema.encodeEffect(Domain.Food)(food).pipe(
      Effect.flatMap((encodedFood) => {
        const row = foodRowValues(encodedFood);
        const portionRows = (encodedFood.portions ?? []).map((portion) =>
          foodPortionRowValues({ foodId: encodedFood.id, portion })
        );
        const priceRows = (encodedFood.prices ?? []).map((price) =>
          foodPriceRowValues({ foodId: encodedFood.id, price })
        );

        return Effect.gen(function* () {
          yield* sql`
            INSERT INTO foods ${sql.insert(row)}
            ON CONFLICT(id) DO UPDATE SET
              ${sql.update(row, ["id"])}
          `;
          yield* Effect.forEach(
            portionRows,
            (portionRow) =>
              sql`
                INSERT INTO food_portions ${sql.insert(portionRow)}
                ON CONFLICT(id) DO UPDATE SET
                  ${sql.update(portionRow, ["id"])}
              `,
            { discard: true }
          );
          yield* sql`
            UPDATE food_prices
            SET is_current = 0
            WHERE food_id = ${encodedFood.id}
          `;
          yield* Effect.forEach(
            priceRows,
            (priceRow) =>
              sql`
                INSERT INTO food_prices ${sql.insert(priceRow)}
                ON CONFLICT(id) DO UPDATE SET
                  ${sql.update(priceRow, ["id"])}
              `,
            { discard: true }
          );

          if (!Array.isReadonlyArrayNonEmpty(portionRows)) {
            yield* sql`
              DELETE FROM food_portions
              WHERE food_id = ${encodedFood.id}
            `;
          } else {
            yield* sql`
              DELETE FROM food_portions
              WHERE food_id = ${encodedFood.id}
                AND id NOT IN ${sql.in(portionRows.map((portionRow) => portionRow.id))}
            `;
          }
          if (!Array.isReadonlyArrayNonEmpty(priceRows)) {
            yield* sql`
              DELETE FROM food_prices
              WHERE food_id = ${encodedFood.id}
            `;
          } else {
            yield* sql`
              DELETE FROM food_prices
              WHERE food_id = ${encodedFood.id}
                AND id NOT IN ${sql.in(priceRows.map((priceRow) => priceRow.id))}
            `;
          }
        });
      })
    );

  const upsertPlan = (plan: Domain.Plan) =>
    Schema.encodeEffect(Domain.Plan)(plan).pipe(
      Effect.flatMap((encodedPlan) => {
        const row = planRowValues(encodedPlan);
        const mealRows = encodedPlan.meals.map((meal) =>
          planMealRowValues({ meal, planId: encodedPlan.id })
        );

        return Effect.gen(function* () {
          yield* sql`
            INSERT INTO plans ${sql.insert(row)}
            ON CONFLICT(id) DO UPDATE SET
              ${sql.update(row, ["id"])}
          `;
          yield* Effect.forEach(
            mealRows,
            (mealRow) =>
              sql`
                INSERT INTO plan_meals ${sql.insert(mealRow)}
                ON CONFLICT(id) DO UPDATE SET
                  ${sql.update(mealRow, ["id"])}
              `,
            { discard: true }
          );
          yield* sql`
            DELETE FROM plan_meals
            WHERE plan_id = ${encodedPlan.id}
              AND id NOT IN ${sql.in(mealRows.map((mealRow) => mealRow.id))}
          `;
        });
      })
    );

  const upsertDailyLog = (dailyLog: Domain.DailyLog) =>
    Schema.encodeEffect(Domain.DailyLog)(dailyLog).pipe(
      Effect.flatMap((encodedDailyLog) => {
        const row = dailyLogRowValues(encodedDailyLog);

        return sql`
          INSERT INTO daily_logs ${sql.insert(row)}
          ON CONFLICT(date_key) DO UPDATE SET
            ${sql.update(row, ["date_key"])}
        `;
      })
    );

  const upsertBodyWeightEntry = (bodyWeightEntry: Domain.BodyWeightEntry) =>
    Schema.encodeEffect(Domain.BodyWeightEntry)(bodyWeightEntry).pipe(
      Effect.flatMap((encodedBodyWeightEntry) => {
        const row = bodyWeightEntryRowValues(encodedBodyWeightEntry);

        return sql`
          INSERT INTO body_weight_entries ${sql.insert(row)}
          ON CONFLICT(date_key) DO UPDATE SET
            ${sql.update(row, ["date_key"])}
        `;
      })
    );

  const upsertActiveMealPlanSelection = (
    selection: Domain.ActiveMealPlanSelection
  ) =>
    Schema.encodeEffect(Domain.ActiveMealPlanSelection)(selection).pipe(
      Effect.flatMap((encodedSelection) => {
        const row = activeMealPlanSelectionRowValues(encodedSelection);

        return sql`
          INSERT INTO active_meal_plan_selections ${sql.insert(row)}
          ON CONFLICT(id) DO UPDATE SET
            ${sql.update(row, ["id"])}
        `;
      })
    );

  const upsertMealEntry = (mealEntry: Domain.MealEntry) =>
    Effect.gen(function* () {
      const encoded = yield* Schema.encodeEffect(Domain.MealEntry)(mealEntry);
      const oneOff =
        encoded.kind === "one-off"
          ? yield* Schema.encodeEffect(
              Schema.fromJsonString(Domain.OneOffDetails)
            )(encoded)
          : null;
      const row =
        encoded.kind === "one-off"
          ? {
              id: encoded.id,
              date_key: encoded.dateKey,
              meal_id: encoded.mealId,
              created_at: encoded.createdAt,
              updated_at: encoded.updatedAt,
              kind: "one-off",
              quantity_accuracy: "unspecified",
              one_off: oneOff,
              food_id: null,
              nutrition_multiplier: null,
              quantity_kind: null,
              quantity_amount: null,
              quantity_unit: null,
              portion_id: null,
              portion_name: null,
              portion_size_amount: null,
              portion_size_unit: null,
            }
          : mealEntryRowValues(encoded);
      return yield* sql`
        INSERT INTO meal_entries (
          id, date_key, meal_id, food_id, kind, quantity_accuracy, one_off,
          quantity_kind, quantity_amount, quantity_unit, portion_id, portion_name,
          portion_size_amount, portion_size_unit, nutrition_multiplier,
          created_at, updated_at
        ) VALUES (
          ${row.id}, ${row.date_key}, ${row.meal_id}, ${row.food_id},
          ${row.kind}, ${row.quantity_accuracy}, ${row.one_off},
          ${row.quantity_kind}, ${row.quantity_amount}, ${row.quantity_unit},
          ${row.portion_id}, ${row.portion_name}, ${row.portion_size_amount},
          ${row.portion_size_unit}, ${row.nutrition_multiplier},
          ${row.created_at}, ${row.updated_at}
        )
        ON CONFLICT(id) DO UPDATE SET
          date_key = excluded.date_key,
          meal_id = excluded.meal_id,
          food_id = excluded.food_id,
          kind = excluded.kind,
          quantity_accuracy = excluded.quantity_accuracy,
          one_off = excluded.one_off,
          quantity_kind = excluded.quantity_kind,
          quantity_amount = excluded.quantity_amount,
          quantity_unit = excluded.quantity_unit,
          portion_id = excluded.portion_id,
          portion_name = excluded.portion_name,
          portion_size_amount = excluded.portion_size_amount,
          portion_size_unit = excluded.portion_size_unit,
          nutrition_multiplier = excluded.nutrition_multiplier,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at
      `;
    });

  return Store.NutritionStore.of({
    applyFoodEdit: ({ food, mealEntries }) =>
      _mapStoreError(
        sql.withTransaction(
          Effect.gen(function* () {
            yield* upsertFood(food);
            yield* Effect.forEach(mealEntries, upsertMealEntry, {
              discard: true,
            });
          })
        )
      ),

    countMealEntriesByDate: (dateKey) =>
      _mapStoreError(
        countMealEntriesByDateRows(dateKey).pipe(Effect.map((row) => row.count))
      ),

    countMealEntriesByFood: (foodId) =>
      _mapStoreError(
        countMealEntriesByFoodRows(foodId).pipe(Effect.map((row) => row.count))
      ),

    countMealEntriesByMealIds: (mealIds) =>
      _mapStoreError(
        Effect.forEach(mealIds, (mealId) =>
          countMealEntriesByMealRows(mealId).pipe(
            Effect.map((row) => row.count)
          )
        ).pipe(
          Effect.map((counts) =>
            counts.reduce((total, count) => total + count, 0)
          )
        )
      ),

    deleteUnusedUserFood: (foodId) =>
      _mapStoreError(
        sql.withTransaction(
          Effect.gen(function* () {
            const deleted = yield* deleteUnusedUserFoodRows(foodId);
            if (!Array.isReadonlyArrayNonEmpty(deleted)) return false;
            yield* sql`DELETE FROM food_prices WHERE food_id = ${foodId}`;
            yield* sql`DELETE FROM food_portions WHERE food_id = ${foodId}`;
            return true;
          })
        )
      ),

    deleteMealEntry: (mealEntryId) =>
      _mapStoreError(sql`DELETE FROM meal_entries WHERE id = ${mealEntryId}`),

    deleteDailyLog: (dateKey) =>
      _mapStoreError(sql`DELETE FROM daily_logs WHERE date_key = ${dateKey}`),

    deleteBodyWeightEntry: (dateKey) =>
      _mapStoreError(
        sql`DELETE FROM body_weight_entries WHERE date_key = ${dateKey}`
      ),

    findBodyWeightEntryByDateKey: (dateKey) =>
      _mapStoreError(
        findBodyWeightEntryByDateKeyRows(dateKey).pipe(
          Effect.flatMap((rows) =>
            Effect.forEach(rows, decodeBodyWeightEntryRow)
          )
        )
      ),

    findBodyWeightEntriesByRange: (input) =>
      _mapStoreError(
        findBodyWeightEntriesByRangeRows(input).pipe(
          Effect.flatMap((rows) =>
            Effect.forEach(rows, decodeBodyWeightEntryRow)
          )
        )
      ),

    findActiveMealPlanSelectionById: (activeMealPlanSelectionId) =>
      _mapStoreError(
        findActiveMealPlanSelectionRows(activeMealPlanSelectionId).pipe(
          Effect.flatMap((rows) =>
            Effect.forEach(rows, decodeActiveMealPlanSelectionRow)
          )
        )
      ),

    findDailyLogByDateKey: (dateKey) =>
      _mapStoreError(
        findDailyLogByDateKeyRows(dateKey).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeDailyLogRow))
        )
      ),

    findDailyLogsByRange: (input) =>
      _mapStoreError(
        findDailyLogsByRangeRows(input).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeDailyLogRow))
        )
      ),

    findDailyLogsByPlan: (planId) =>
      _mapStoreError(
        findDailyLogsByPlanRows(planId).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeDailyLogRow))
        )
      ),

    findFoodById: (foodId) =>
      _mapStoreError(
        findFoodByIdRows(foodId).pipe(
          Effect.flatMap(decodeFoodRowsWithRelatedQueries)
        )
      ),

    findFoodsByIds: (foodIds) => _mapStoreError(decodeFoodRowsByIds(foodIds)),

    findFoodsByName: (name) =>
      _mapStoreError(
        findFoodsByNameRows(name).pipe(
          Effect.flatMap(decodeFoodRowsWithRelatedQueries)
        )
      ),

    findMealEntryById: (mealEntryId) =>
      _mapStoreError(
        findMealEntryByIdRows(mealEntryId).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow))
        )
      ),

    findMealEntriesByDate: (dateKey) =>
      _mapStoreError(
        findMealEntriesByDateRows(dateKey).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow))
        )
      ),

    findMealEntriesByFood: (foodId) =>
      _mapStoreError(
        findMealEntriesByFoodRows(foodId).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow)),
          Effect.map((entries) => entries.filter(Domain.isCatalogMealEntry))
        )
      ),

    findMealEntriesByRange: (input) =>
      _mapStoreError(
        findMealEntriesByRangeRows(input).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow))
        )
      ),

    findMealEntriesForRecentDays: (input) =>
      _mapStoreError(
        findMealEntriesForRecentDaysRows(input).pipe(
          Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow))
        )
      ),

    findMealEntriesForFoodUsage: _mapStoreError(
      findMealEntriesForFoodUsageRows({}).pipe(
        Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow)),
        Effect.map((entries) => entries.filter(Domain.isCatalogMealEntry))
      )
    ),

    findOneOffMealEntries: _mapStoreError(
      findOneOffMealEntryRows({}).pipe(
        Effect.flatMap((rows) => Effect.forEach(rows, decodeMealEntryRow)),
        Effect.map((entries) => entries.filter(Domain.isOneOffMealEntry))
      )
    ),

    findLatestPlan: _mapStoreError(
      findLatestPlanRows({}).pipe(
        Effect.flatMap(decodePlanRowsWithPlanMealQuery)
      )
    ),

    findPlanById: (planId) =>
      _mapStoreError(
        findPlanByIdRows(planId).pipe(
          Effect.flatMap(decodePlanRowsWithPlanMealQuery)
        )
      ),

    findPlansByIds: (planIds) => _mapStoreError(decodePlanRowsByIds(planIds)),

    findPlansByName: (name) =>
      _mapStoreError(
        findPlansByNameRows(name).pipe(
          Effect.flatMap(decodePlanRowsWithPlanMealQuery)
        )
      ),

    insertFood: (food) => _mapStoreError(upsertFood(food)),

    insertMealEntry: (mealEntry) => _mapStoreError(upsertMealEntry(mealEntry)),

    insertMealEntries: (mealEntries) =>
      _mapStoreError(
        sql.withTransaction(
          Effect.forEach(mealEntries, upsertMealEntry, { discard: true })
        )
      ),

    insertPlan: (plan) => _mapStoreError(upsertPlan(plan)),

    listDailyLogs: _mapStoreError(listDailyLogs),

    listBodyWeightEntries: _mapStoreError(listBodyWeightEntries),

    listFoods: _mapStoreError(listFoods),

    listMealEntries: _mapStoreError(listMealEntries),

    listPlans: _mapStoreError(listPlans),

    readStores: _mapStoreError(
      Effect.gen(function* () {
        return yield* sql.withTransaction(
          Effect.gen(function* () {
            const activeMealPlanSelections =
              yield* findActiveMealPlanSelectionRows(
                "active-meal-plan" satisfies Domain.ActiveMealPlanSelectionId
              ).pipe(
                Effect.flatMap((rows) =>
                  Effect.forEach(rows, decodeActiveMealPlanSelectionRow)
                )
              );
            const dailyLogs = yield* listDailyLogs;
            const bodyWeightEntries = yield* listBodyWeightEntries;
            const foods = yield* listFoods;
            const mealEntries = yield* listMealEntries;
            const plans = yield* listPlans;

            return {
              activeMealPlanSelections,
              bodyWeightEntries,
              dailyLogs,
              foods,
              mealEntries,
              plans,
            } satisfies Store.NutritionStores;
          })
        );
      })
    ),

    replaceStores: (stores) =>
      _mapStoreError(
        sql.withTransaction(
          Effect.gen(function* () {
            yield* sql`DELETE FROM meal_entries`;
            yield* sql`DELETE FROM body_weight_entries`;
            yield* sql`DELETE FROM active_meal_plan_selections`;
            yield* sql`DELETE FROM daily_logs`;
            yield* sql`DELETE FROM plan_meals`;
            yield* sql`DELETE FROM food_prices`;
            yield* sql`DELETE FROM food_portions`;
            yield* sql`DELETE FROM foods`;
            yield* sql`DELETE FROM plans`;
            yield* Effect.forEach(stores.plans, upsertPlan, { discard: true });
            yield* Effect.forEach(stores.foods, upsertFood, { discard: true });
            yield* Effect.forEach(
              stores.bodyWeightEntries,
              upsertBodyWeightEntry,
              { discard: true }
            );
            yield* Effect.forEach(stores.dailyLogs, upsertDailyLog, {
              discard: true,
            });
            yield* Effect.forEach(
              stores.activeMealPlanSelections,
              upsertActiveMealPlanSelection,
              { discard: true }
            );
            yield* Effect.forEach(stores.mealEntries, upsertMealEntry, {
              discard: true,
            });
          })
        )
      ),

    upsertActiveMealPlanSelection: (selection) =>
      _mapStoreError(upsertActiveMealPlanSelection(selection)),

    upsertDailyLog: (dailyLog) => _mapStoreError(upsertDailyLog(dailyLog)),

    upsertBodyWeightEntry: (bodyWeightEntry) =>
      _mapStoreError(upsertBodyWeightEntry(bodyWeightEntry)),

    upsertFood: (food) => _mapStoreError(upsertFood(food)),

    upsertFoods: (foods) =>
      _mapStoreError(Effect.forEach(foods, upsertFood, { discard: true })),

    upsertMealEntry: (mealEntry) => _mapStoreError(upsertMealEntry(mealEntry)),

    upsertMealEntries: (mealEntries) =>
      _mapStoreError(
        Effect.forEach(mealEntries, upsertMealEntry, { discard: true })
      ),

    upsertPlans: (plans) =>
      _mapStoreError(Effect.forEach(plans, upsertPlan, { discard: true })),
  });
});

export const SqliteNutritionStoreLayer = Layer.effect(
  Store.NutritionStore,
  makeSqliteNutritionStore.pipe(
    Effect.mapError(
      (cause) =>
        new Store.NutritionStoreError({
          cause,
        })
    )
  )
);
