import { NutrientBreakdown } from "@/components/nutrition/macro-details-view";
import { AppScreen } from "@/components/ui/app-screen";
import { BackBar } from "@/components/ui/back-bar";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { ItemRow } from "@/components/ui/item-row";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { SectionHeader } from "@/components/ui/section-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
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
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Option, Schema } from "effect";
import { router } from "expo-router";
import { Droplet, Minus, Plus, RotateCcw } from "lucide-react-native";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

const canDeleteDayProjection = AtomMachine.can(DailyLogRouteEvents.DeleteDay());

const dayModeOptions = [
  { label: "Eating", value: "eating" },
  { label: "Fasting", value: "fasting" },
  { label: "Not recorded", value: "not-recorded" },
] as const satisfies readonly {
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

  return (
    <AppScreen contentStyle={styles.content} safeAreaEdges={["top"]} scroll>
      {back}
      <Text accessibilityRole="header" style={styles.title}>
        Day details
      </Text>

      {message === null ? null : (
        <Notice message={message} style={styles.notice} tone="danger" />
      )}

      <Surface padded={false}>
        <View style={styles.waterRow}>
          <Droplet color={color.cool} size={20} strokeWidth={1.9} />
          <View style={styles.copy}>
            <Text style={styles.rowTitle}>Water</Text>
            <Text accessibilityLiveRegion="polite" style={styles.rowDetail}>
              {waterServings === null
                ? "Not recorded · 250 ml a tap"
                : `${formatNumber({ maximumFractionDigits: 2, value: waterServings / 4 })} L · ${waterServings} × 250 ml`}
            </Text>
          </View>
          {waterServings === null ? null : (
            <Button
              accessibilityLabel="Clear water recording"
              disabled={disabled}
              onPress={() => {
                send(
                  DailyLogRouteEvents.SetWaterServings({ waterServings: null })
                );
              }}
              size="compact"
              variant="secondary"
            >
              Clear
            </Button>
          )}
          <IconButton
            accessibilityLabel="Remove 250 ml of water"
            disabled={disabled || waterServings === null || waterServings === 0}
            icon={Minus}
            onPress={() => {
              _waterServingsEvent({ next: (waterServings ?? 0) - 1 }).pipe(
                Option.map(send)
              );
            }}
          />
          <IconButton
            accessibilityLabel="Add 250 ml of water"
            disabled={disabled}
            icon={Plus}
            onPress={() => {
              _waterServingsEvent({ next: (waterServings ?? 0) + 1 }).pipe(
                Option.map(send)
              );
            }}
          />
        </View>
        <View style={styles.modeRow}>
          <Text style={styles.rowTitle}>Day</Text>
          <SegmentedControl
            accessibilityRole="radiogroup"
            disabled={disabled}
            onSelect={(next) => {
              if (next === mode) return;

              const confirmation = dayModeConfirmationCopy[next];
              Alert.alert(confirmation.title, confirmation.message, [
                { style: "cancel", text: "Cancel" },
                {
                  onPress: () => {
                    send(DailyLogRouteEvents.SetDayMode({ mode: next }));
                  },
                  text: confirmation.action,
                },
              ]);
            }}
            options={dayModeOptions}
            selected={mode}
            tone="neutral"
          />
        </View>
        <View style={styles.planRow}>
          <ItemRow
            accessibilityLabel={`Plan, ${data.plan.name}`}
            detail={null}
            divider
            onPress={() => {
              router.push({
                pathname: "/plans",
                params: { dateKey: data.dateKey },
              });
            }}
            title="Plan"
            value={data.plan.name}
          />
        </View>
      </Surface>

      <View style={styles.section}>
        <SectionHeader title="Nutrients" />
        <NutrientBreakdown
          foods={data.foods}
          mealEntries={data.mealEntries}
          plan={data.plan}
          withTarget
        />
      </View>

      {canDeleteDay ? (
        <Pressable
          accessibilityLabel="Delete empty day"
          accessibilityRole="button"
          disabled={disabled}
          onPress={() => {
            send(DailyLogRouteEvents.DeleteDay());
          }}
          style={({ pressed }) => [
            styles.deleteDay,
            pressed || disabled ? styles.pressed : null,
          ]}
        >
          <Text style={styles.deleteDayText}>Delete empty day</Text>
        </Pressable>
      ) : null}
    </AppScreen>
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
    paddingBottom: spacing.xxl,
    backgroundColor: color.bg,
  },
  title: {
    ...textStyle.title2,
    marginTop: spacing.sm,
    marginBottom: spacing.xl,
  },
  notice: {
    marginBottom: spacing.lg,
  },
  waterRow: {
    minHeight: layout.rowHeight + spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  rowTitle: {
    ...textStyle.bodyStrong,
  },
  rowDetail: {
    ...textStyle.small,
    fontVariant: ["tabular-nums"],
  },
  modeRow: {
    gap: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  planRow: {
    paddingHorizontal: spacing.lg,
  },
  section: {
    marginTop: spacing.section,
  },
  deleteDay: {
    minHeight: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.xl,
  },
  deleteDayText: {
    ...textStyle.bodyStrong,
    color: color.dangerText,
  },
  pressed: {
    opacity: 0.6,
  },
});
