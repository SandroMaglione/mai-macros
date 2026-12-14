import { FoodPriceFields } from "@/components/nutrition/food-price-fields";
import { Button } from "@/components/ui/button";
import { Group } from "@/components/ui/group";
import { Row } from "@/components/ui/row";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { formatCurrencyMinor, formatNumber } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  FoodPricesEvents,
  FoodPricesLoaderEvents,
  FoodPricesLoaderMachine,
  FoodPricesMachine,
  FoodPricesStates,
  type FoodPricesData,
} from "@/machines/food-prices-machine";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { Domain, Measurements } from "@mai/nutrition";
import { Array, DateTime, Option, Schema } from "effect";
import { Redirect, router } from "expo-router";
import { Plus, Save, Trash2 } from "lucide-react-native";
import { Alert, StyleSheet, Text, View } from "react-native";

const RouteParams = Schema.Struct({ id: Domain.FoodId });

export default function FoodPricesRoute() {
  const params = useSchemaLocalSearchParams(RouteParams);
  return Option.isNone(params) ? (
    <Redirect href="/" />
  ) : (
    <FoodPricesLoader foodId={params.value.id} />
  );
}

function FoodPricesLoader({ foodId }: { readonly foodId: Domain.FoodId }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodPricesLoaderMachine, { foodId })
  );
  const state = snapshot.state;

  if (state.path === "Loading") {
    return (
      <Page back={_back} title="Prices">
        <LoadingView message="Loading prices" />
      </Page>
    );
  }
  if (state.path === "Failed") {
    return (
      <Page back={_back} title="Prices">
        <RetryNotice
          message={state.value.message}
          onRetry={() => {
            send(FoodPricesLoaderEvents.Retry());
          }}
          title="Food unavailable"
        />
      </Page>
    );
  }

  return <FoodPricesScreen data={state.value.data} />;
}

function FoodPricesScreen({ data }: { readonly data: FoodPricesData }) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(FoodPricesMachine, data)
  );
  const { food, form, message, messageTone } = snapshot.value;

  if (
    FoodPricesStates.matches(snapshot, "Adding") ||
    FoodPricesStates.matches(snapshot, "Editing")
  ) {
    const saving =
      FoodPricesStates.matches(snapshot, "Adding.Saving") ||
      FoodPricesStates.matches(snapshot, "Editing.Saving");
    const editing = FoodPricesStates.matches(snapshot, "Editing");
    const priceValue = Number(form.price.replace(",", "."));
    const quantityAmount = Number(form.quantityAmount.replace(",", "."));
    const formIsValid =
      Number.isFinite(priceValue) &&
      priceValue > 0 &&
      Number.isFinite(quantityAmount) &&
      quantityAmount > 0;
    const needsMassVolumeConversion =
      Measurements.isMassUnit(food.nutritionReference.unit) !==
        Measurements.isMassUnit(form.quantityUnit) &&
      food.massVolumeConversion === undefined;
    const editedPrice = Option.flatMap(
      FoodPricesStates.get(snapshot, "Editing"),
      ({ priceId }) =>
        Option.fromNullishOr(food.prices.find((price) => price.id === priceId))
    );
    return (
      <Page
        back={{
          label: "Prices",
          onPress: () => {
            send(FoodPricesEvents.Cancel());
          },
        }}
        footer={
          <>
            <Button
              disabled={!formIsValid}
              icon={Save}
              loading={saving}
              onPress={() => {
                send(FoodPricesEvents.Submit());
              }}
            >
              {editing ? "Save price" : "Add price"}
            </Button>
            {Option.match(editedPrice, {
              onNone: () => null,
              onSome: (price) => (
                <Button
                  disabled={saving}
                  icon={Trash2}
                  onPress={() => {
                    Alert.alert(
                      `Delete ${_priceLabel(price)}?`,
                      "Spending already worked out from it is recalculated.",
                      [
                        { style: "cancel", text: "Keep" },
                        {
                          onPress: () => {
                            send(
                              FoodPricesEvents.Remove({ priceId: price.id })
                            );
                          },
                          style: "destructive",
                          text: "Delete",
                        },
                      ]
                    );
                  }}
                  variant="danger"
                >
                  Delete price
                </Button>
              ),
            })}
          </>
        }
        subtitle={_foodLabel(food)}
        title={editing ? "Edit price" : "New price"}
      >
        <FoodPriceFields
          disabled={saving}
          price={form.price}
          quantity={form.quantityAmount}
          quantityUnit={form.quantityUnit}
          title="Price"
          onPriceChange={(value) => {
            send(FoodPricesEvents.ChangePrice({ value }));
          }}
          onQuantityChange={(value) => {
            send(FoodPricesEvents.ChangeQuantityAmount({ value }));
          }}
          onQuantityUnitChange={(unit) => {
            send(FoodPricesEvents.ChangeQuantityUnit({ unit }));
          }}
        />
        {needsMassVolumeConversion ? (
          <Notice
            message="Set the food's weight and volume to count this price."
            title="Conversion needed"
            tone="warning"
          />
        ) : null}
        {message === null ? null : <Notice message={message} tone="danger" />}
      </Page>
    );
  }

  const busy =
    FoodPricesStates.matches(snapshot, "Removing") ||
    FoodPricesStates.matches(snapshot, "Selecting");
  const currentPrice = food.prices.find((price) => price.isCurrent);
  return (
    <Page
      back={_back}
      subtitle={_foodLabel(food)}
      title="Prices"
      titleAction={
        <TextAction
          disabled={busy}
          icon={Plus}
          label="New price"
          onPress={() => {
            send(FoodPricesEvents.Add());
          }}
        />
      }
    >
      <View style={styles.lead}>
        {currentPrice === undefined ? (
          <Text style={[styles.hero, styles.heroEmpty]}>No price</Text>
        ) : (
          <Text
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.4}
            numberOfLines={1}
            style={styles.hero}
          >
            {formatCurrencyMinor({
              currency: currentPrice.currency,
              minorValue: currentPrice.priceMinor,
            })}
            <Text style={styles.heroUnit}>
              {` per ${formatNumber({ maximumFractionDigits: 2, value: currentPrice.referenceQuantity.amount })} ${currentPrice.referenceQuantity.unit === "l" ? "L" : currentPrice.referenceQuantity.unit}`}
            </Text>
          </Text>
        )}
      </View>
      {message === null ? null : (
        <Notice message={message} tone={messageTone} />
      )}
      {!Array.isReadonlyArrayNonEmpty(food.prices) ? null : (
        <Group title="All prices">
          <View>
            {food.prices.map((price, index) => (
              <Row
                accessibilityHint="Opens the price to change or delete it"
                accessibilityLabel={`${_priceLabel(price)}, added ${_addedAt(price)}${price.isCurrent ? ", current" : ""}`}
                detail={`Added ${_addedAt(price)}`}
                disabled={busy}
                divider={index > 0}
                key={price.id}
                onPress={() => {
                  send(FoodPricesEvents.Edit({ priceId: price.id }));
                }}
                title={_priceLabel(price)}
                trailing={
                  <View style={styles.trailing}>
                    <TextAction
                      accessibilityLabel={
                        price.isCurrent
                          ? `Stop using ${_priceLabel(price)}`
                          : `Use ${_priceLabel(price)}`
                      }
                      disabled={busy}
                      label={price.isCurrent ? "In use" : "Use"}
                      onPress={() => {
                        send(
                          price.isCurrent
                            ? FoodPricesEvents.ClearCurrent()
                            : FoodPricesEvents.Select({ priceId: price.id })
                        );
                      }}
                      tone={price.isCurrent ? "muted" : "accent"}
                    />
                  </View>
                }
              />
            ))}
          </View>
        </Group>
      )}
    </Page>
  );
}

const _back = {
  label: "Food",
  onPress: () => {
    router.back();
  },
};

function _foodLabel(food: Domain.Food) {
  return [food.name, food.brand]
    .filter((part) => part !== undefined)
    .join(" · ");
}

function _priceLabel(price: Domain.FoodPrice) {
  return `${formatCurrencyMinor({ currency: price.currency, minorValue: price.priceMinor })} per ${formatNumber({ maximumFractionDigits: 2, value: price.referenceQuantity.amount })} ${price.referenceQuantity.unit === "l" ? "L" : price.referenceQuantity.unit}`;
}

function _addedAt(price: Domain.FoodPrice) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(DateTime.toEpochMillis(price.createdAt)));
}

const styles = StyleSheet.create({
  hero: {
    ...textStyle.hero,
    color: color.warm,
  },
  heroEmpty: {
    color: color.textMuted,
  },
  heroUnit: {
    ...textStyle.heading,
    color: color.textMuted,
  },
  lead: { gap: spacing.sm },
  trailing: { minWidth: layout.minTapTarget * 1.5, alignItems: "flex-end" },
});
