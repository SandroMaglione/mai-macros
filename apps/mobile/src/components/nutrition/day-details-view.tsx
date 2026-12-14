import { NutrientBreakdown } from "@/components/nutrition/macro-details-view";
import { AppScreen } from "@/components/ui/app-screen";
import { BackBar } from "@/components/ui/back-bar";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { Row } from "@/components/ui/row";
import { Sheet } from "@/components/ui/sheet";
import { IconButton } from "@/components/ui/icon-button";
import { Surface } from "@/components/ui/surface";
import { useMachine, useMachineValue } from "@/hooks/use-machine";
import {
  dayBackLabel,
  relativeDayName,
  shortDateLabel,
} from "@/lib/date-labels";
import { formatNumber } from "@/lib/format";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  DailyLogRouteEvents,
  DailyLogRouteMachine,
  DailyLogRouteStates,
} from "@/machines/daily-log-machine";
import {
  InputSelectDialogEvents,
  InputSelectDialogMachine,
  InputSelectDialogStates,
} from "@/machines/input-select-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as Reporting from "@mai/nutrition/reporting";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Option, Schema } from "effect";
import { router } from "expo-router";
import { Check, Minus, Plus, RotateCcw } from "lucide-react-native";
import { Alert, StyleSheet, Text, View } from "react-native";

const canDeleteDayProjection = AtomMachine.can(DailyLogRouteEvents.DeleteDay());

const dayModeOptions = [
  { detail: "Count this day", label: "Eating", value: "eating" },
  {
    detail: "Leave this day out of trends",
    label: "Fasting",
    value: "fasting",
  },
  {
    detail: "Treat this day as missing",
    label: "Not recorded",
    value: "not-recorded",
  },
] as const satisfies readonly {
  readonly detail: string;
  readonly label: string;
  readonly value: Domain.DailyLogMode;
}[];

const dayModeConfirmationCopy = {
  eating: {
    action: "Count day",
    message:
      "All meals and entries on this day will be included in nutrition averages, trends, and insights.",
    title: "Count this day?",
  },
  fasting: {
    action: "Mark fasting",
    message:
      "You can keep adding and editing meals. The entire day, including any logged food, will be excluded from nutrition averages, trends, and insights.",
    title: "Mark as a fasting day?",
  },
  "not-recorded": {
    action: "Mark not recorded",
    message:
      "You can keep adding and editing meals. The entire day, including any logged food, will be excluded from nutrition averages, trends, and insights as missing or incomplete tracking.",
    title: "Mark as not recorded?",
  },
} satisfies Record<
  Domain.DailyLogMode,
  {
    readonly action: string;
    readonly message: string;
    readonly title: string;
  }
>;

function _waterServingsEvent({ next }: { readonly next: number }) {
  return Schema.decodeOption(Domain.WaterServingCount)(next).pipe(
    Option.map((waterServings) =>
      DailyLogRouteEvents.SetWaterServings({ waterServings })
    )
  );
}

export function DayDetailsRoute({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    InsightsMachineAtoms.make(DailyLogRouteMachine, { dateKey })
  );
  const canDeleteDay = useMachineValue(canDeleteDayProjection(machine));
  const routeState = snapshot.state;
  const back = (
    <BackBar
      detail={
        relativeDayName({ dateKey }) === null
          ? undefined
          : shortDateLabel({ dateKey })
      }
      label={dayBackLabel({ dateKey })}
      onPress={() => {
        if (router.canGoBack()) {
          router.back();
          return;
        }

        router.replace({ pathname: "/days/[dateKey]", params: { dateKey } });
      }}
    />
  );

  if (routeState.path === "Loading" || routeState.path === "Redirected") {
    return (
      <AppScreen contentStyle={styles.centered}>
        {back}
        <View style={styles.fill}>
          <LoadingView message="Loading the day" />
        </View>
      </AppScreen>
    );
  }

  if (routeState.path === "Failed") {
    return (
      <AppScreen contentStyle={styles.centered}>
        {back}
        <View style={styles.fill}>
          <Notice
            message={routeState.value.message}
            title="Day unavailable"
            tone="danger"
          />
          <Button
            icon={RotateCcw}
            onPress={() => {
              send(DailyLogRouteEvents.Reload());
            }}
            variant="secondary"
          >
            Try again
          </Button>
        </View>
      </AppScreen>
    );
  }

  const { data, message } = routeState.value;
  const disabled = !DailyLogRouteStates.matches(snapshot, "Ready.Idle");
  const mode = data.dailyLog?.mode ?? "eating";
  const waterServings = data.dailyLog?.waterServings ?? null;
  const planEnergy = Reporting.getPlanNutrientTargetAmount({
    nutrientName: "energyKcal",
    plan: data.plan,
  });

  return (
    <AppScreen contentStyle={styles.content} safeAreaEdges={["top"]} scroll>
      {back}
      <Text accessibilityRole="header" style={styles.title}>
        Day details
      </Text>

      {message === null ? null : (
        <Notice message={message} style={styles.notice} tone="danger" />
      )}

      <Surface padded="rows" style={styles.group}>
        <Row
          accessibilityLabel={
            waterServings === null
              ? "Water not recorded"
              : `Water ${formatNumber({ maximumFractionDigits: 2, value: waterServings / 4 })} litres, ${waterServings} glasses of 250 ml`
          }
          detail={
            waterServings === null ? null : `${waterServings} × 250 ml`
          }
          divider={false}
          title="Water"
          trailing={
            <View style={styles.waterActions}>
              <IconButton
                accessibilityLabel={
                  waterServings === 0
                    ? "Clear the water reading"
                    : "Remove 250 ml of water"
                }
                disabled={disabled || waterServings === null}
                icon={Minus}
                onPress={() => {
                  if (waterServings === 0) {
                    send(
                      DailyLogRouteEvents.SetWaterServings({
                        waterServings: null,
                      })
                    );
                    return;
                  }
                  _waterServingsEvent({ next: (waterServings ?? 0) - 1 }).pipe(
                    Option.map(send)
                  );
                }}
                variant="ghost"
              />
              <IconButton
                accessibilityLabel="Add 250 ml of water"
                disabled={disabled}
                icon={Plus}
                iconColor={color.water}
                onPress={() => {
                  _waterServingsEvent({ next: (waterServings ?? 0) + 1 }).pipe(
                    Option.map(send)
                  );
                }}
                variant="ghost"
              />
            </View>
          }
          value={
            waterServings === null
              ? "—"
              : `${formatNumber({ maximumFractionDigits: 2, value: waterServings / 4 })} L`
          }
          valueColor={waterServings === null ? color.textSubtle : color.water}
        />
        <DayModeRow
          disabled={disabled}
          mode={mode}
          onSelect={(next) => {
            send(DailyLogRouteEvents.SetDayMode({ mode: next }));
          }}
        />
        <Row
          accessibilityHint="Opens the meal plans for this day"
          detail={
            planEnergy === undefined
              ? data.plan.name
              : `${data.plan.name} · ${formatNumber({ maximumFractionDigits: 0, value: planEnergy })} kcal`
          }
          divider
          onPress={() => {
            router.push({
              pathname: "/plans",
              params: { dateKey: data.dateKey },
            });
          }}
          title="Meal plan"
        />
      </Surface>

      <View style={styles.section}>
        <NutrientBreakdown
          foods={data.foods}
          mealEntries={data.mealEntries}
          plan={data.plan}
          withTarget
        />
      </View>

      {canDeleteDay ? (
        <Button
          disabled={disabled}
          onPress={() => {
            send(DailyLogRouteEvents.DeleteDay());
          }}
          style={styles.deleteDay}
          variant="danger"
        >
          Delete empty day
        </Button>
      ) : null}
    </AppScreen>
  );
}

function DayModeRow({
  disabled,
  mode,
  onSelect,
}: {
  readonly disabled: boolean;
  readonly mode: Domain.DailyLogMode;
  readonly onSelect: (mode: Domain.DailyLogMode) => void;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(InputSelectDialogMachine)
  );
  const current = dayModeOptions.find((option) => option.value === mode);

  return (
    <>
      <Row
        accessibilityHint="Chooses whether this day counts in averages and trends"
        disabled={disabled}
        divider
        onPress={() => {
          send(InputSelectDialogEvents.Open());
        }}
        title="Day mode"
        value={current?.label ?? "Eating"}
      />
      <Sheet
        onDismiss={() => {
          send(InputSelectDialogEvents.Close());
        }}
        title="Day mode"
        visible={InputSelectDialogStates.matches(snapshot, "Open")}
      >
        <View>
          {dayModeOptions.map((option, index) => (
            <Row
              chevron="none"
              detail={option.detail}
              divider={index > 0}
              key={option.value}
              onPress={() => {
                send(InputSelectDialogEvents.Close());
                if (option.value === mode) return;

                const confirmation = dayModeConfirmationCopy[option.value];
                Alert.alert(confirmation.title, confirmation.message, [
                  { style: "cancel", text: "Cancel" },
                  {
                    onPress: () => {
                      onSelect(option.value);
                    },
                    text: confirmation.action,
                  },
                ]);
              }}
              title={option.label}
              trailing={
                option.value === mode ? (
                  <Check color={color.accent} size={20} strokeWidth={2.2} />
                ) : undefined
              }
            />
          ))}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    paddingHorizontal: spacing.gutter,
    backgroundColor: color.bg,
  },
  fill: {
    flex: 1,
    justifyContent: "center",
    gap: spacing.lg,
  },
  content: {
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.xs,
    paddingBottom: spacing.section,
    backgroundColor: color.bg,
  },
  title: {
    ...textStyle.title,
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  notice: {
    marginBottom: spacing.lg,
  },
  group: {
    marginTop: spacing.md,
  },
  waterActions: {
    flexDirection: "row",
    alignItems: "center",
    marginRight: -spacing.sm,
  },
  section: {
    marginTop: spacing.lg,
  },
  deleteDay: {
    marginTop: spacing.section,
  },
});
