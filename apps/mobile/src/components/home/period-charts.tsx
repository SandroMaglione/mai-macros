import { niceLinearDomain } from "@/lib/format";
import {
  formatDayMonth,
  formatKcal,
  formatKilograms,
  formatWeekdayInitial,
  weekBarKind,
  weekDayAccessibilityLabel,
} from "@/lib/period-labels";
import {
  color,
  estimatedNutrientOpacity,
  radius,
  spacing,
  tokens,
} from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import type * as PeriodSummary from "@mai/nutrition/period-summary";
import {
  Circle as SkiaCircle,
  DashPathEffect,
  Line as SkiaLine,
  Rect as SkiaRect,
  RoundedRect,
} from "@shopify/react-native-skia";
import { HashMap, Option } from "effect";
import { Fragment } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { CartesianChart, Line, Scatter } from "victory-native";

const weekChartHeight = 150;
const weekChartPadding = { bottom: 0, left: 0, right: 0, top: 14 } as const;
const rangeChartHeight = 150;
const rangeChartPadding = { bottom: 10, left: 6, right: 46, top: 12 } as const;

const _plotTop = ({
  height,
  maximum,
  minimum,
  padding,
  value,
}: {
  readonly height: number;
  readonly maximum: number;
  readonly minimum: number;
  readonly padding: { readonly bottom: number; readonly top: number };
  readonly value: number;
}) =>
  padding.top +
  (1 - (value - minimum) / (maximum - minimum)) *
    (height - padding.top - padding.bottom);

export function WeekCaloriesChart({
  days,
  onSelectDay,
}: {
  readonly days: readonly PeriodSummary.PeriodDay[];
  readonly onSelectDay: (dateKey: Domain.DateKey) => void;
}) {
  const bars = days.map((day, index) => {
    const energy = day.nutrients.energyKcal;
    const total = energy.value ?? 0;
    const estimated = Math.min(total, energy.estimatedValue);

    return {
      day,
      estimated,
      index,
      kind: weekBarKind({ day }),
      recorded: total - estimated,
      target: energy.target,
      total,
    };
  });
  const targets = bars.flatMap((bar) =>
    bar.target === null ? [] : [bar.target]
  );
  const lastTarget = targets.at(-1) ?? null;
  const [, maximum] = niceLinearDomain({
    domain: [
      0,
      Math.max(1, ...bars.map((bar) => bar.total), ...targets) * 1.05,
    ],
  });
  const missingHeight = lastTarget ?? maximum * 0.6;
  const data = bars.map((bar) => ({ total: bar.total, x: bar.index }));

  return (
    <View>
      <View style={styles.weekCanvas}>
        <CartesianChart
          data={data}
          domain={{ x: [-0.5, bars.length - 0.5], y: [0, maximum] }}
          frame={{
            lineColor: color.divider,
            lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
          }}
          padding={weekChartPadding}
          xKey="x"
          yKeys={["total"]}
        >
          {({ chartBounds, xScale, yScale }) => {
            const columnWidth =
              (chartBounds.right - chartBounds.left) / bars.length;
            const barWidth = Math.min(34, columnWidth * 0.62);
            const baseline = yScale(0);

            return (
              <>
                <SkiaRect
                  color={color.divider}
                  height={1}
                  width={chartBounds.right - chartBounds.left}
                  x={chartBounds.left}
                  y={baseline}
                />
                {bars.map((bar) => {
                  const x = xScale(bar.index) - barWidth / 2;

                  if (bar.kind === "missing" || bar.kind === "not-recorded") {
                    return (
                      <RoundedRect
                        color={color.textSubtle}
                        height={baseline - yScale(missingHeight)}
                        key={bar.day.dateKey}
                        r={4}
                        strokeWidth={1.2}
                        style="stroke"
                        width={barWidth}
                        x={x}
                        y={yScale(missingHeight)}
                      >
                        <DashPathEffect intervals={[4, 4]} />
                      </RoundedRect>
                    );
                  }

                  if (bar.kind === "counted" && bar.total > 0) {
                    const top = yScale(bar.total);
                    const recordedTop = yScale(bar.recorded);

                    return (
                      <Fragment key={bar.day.dateKey}>
                        <RoundedRect
                          color={color.primary}
                          height={baseline - top}
                          opacity={
                            bar.estimated > 0 ? estimatedNutrientOpacity : 1
                          }
                          r={4}
                          width={barWidth}
                          x={x}
                          y={top}
                        />
                        {bar.estimated > 0 && bar.recorded > 0 ? (
                          <SkiaRect
                            color={color.primary}
                            height={baseline - recordedTop}
                            width={barWidth}
                            x={x}
                            y={recordedTop}
                          />
                        ) : null}
                      </Fragment>
                    );
                  }

                  if (bar.kind === "in-progress" && bar.total > 0) {
                    const top = yScale(bar.total);

                    return (
                      <RoundedRect
                        color={color.primary}
                        height={baseline - top}
                        key={bar.day.dateKey}
                        r={4}
                        strokeWidth={1.6}
                        style="stroke"
                        width={barWidth - 1.6}
                        x={x + 0.8}
                        y={top + 0.8}
                      />
                    );
                  }

                  return null;
                })}
                {bars.map((bar) =>
                  bar.target === null ? null : (
                    <SkiaLine
                      color={color.textMuted}
                      key={`target-${bar.day.dateKey}`}
                      opacity={0.8}
                      p1={{
                        x: chartBounds.left + columnWidth * bar.index,
                        y: yScale(bar.target),
                      }}
                      p2={{
                        x: chartBounds.left + columnWidth * (bar.index + 1),
                        y: yScale(bar.target),
                      }}
                      strokeWidth={1.2}
                      style="stroke"
                    >
                      <DashPathEffect intervals={[4, 4]} />
                    </SkiaLine>
                  )
                )}
              </>
            );
          }}
        </CartesianChart>
        {lastTarget === null ? null : (
          <Text
            numberOfLines={1}
            style={[
              styles.targetLabel,
              {
                top:
                  _plotTop({
                    height: weekChartHeight,
                    maximum,
                    minimum: 0,
                    padding: weekChartPadding,
                    value: lastTarget,
                  }) - 16,
              },
            ]}
          >
            target {formatKcal({ value: lastTarget })}
          </Text>
        )}
        <View style={styles.weekOverlay}>
          {bars.map((bar) => (
            <Pressable
              accessibilityLabel={weekDayAccessibilityLabel({
                day: bar.day,
                kind: bar.kind,
              })}
              accessibilityHint="Opens the day"
              accessibilityRole="button"
              key={bar.day.dateKey}
              onPress={() => {
                onSelectDay(bar.day.dateKey);
              }}
              style={({ pressed }) => [
                styles.weekColumn,
                pressed ? styles.weekColumnPressed : null,
              ]}
            >
              {bar.kind === "missing" || bar.kind === "not-recorded" ? (
                <Text
                  style={[
                    styles.weekMarker,
                    {
                      bottom:
                        ((weekChartHeight - weekChartPadding.top) *
                          missingHeight) /
                          maximum /
                          2 -
                        8,
                    },
                  ]}
                >
                  ?
                </Text>
              ) : bar.kind === "fasting" ? (
                <Text style={[styles.weekMarker, styles.weekMarkerSmall]}>
                  Fast
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.weekAxis}>
        {bars.map((bar) => (
          <Text
            key={bar.day.dateKey}
            style={[
              styles.weekAxisLabel,
              bar.day.timing === "today" ? styles.weekAxisToday : null,
            ]}
          >
            {formatWeekdayInitial({ dateKey: bar.day.dateKey })}
          </Text>
        ))}
      </View>
    </View>
  );
}

export function WeightTrendChart({
  summary,
}: {
  readonly summary: PeriodSummary.PeriodSummary;
}) {
  const weighIns = HashMap.fromIterable(
    summary.weight.weighIns.map((point): readonly [string, number] => [
      point.dateKey,
      point.weightKilograms,
    ])
  );
  const trend = HashMap.fromIterable(
    summary.weight.trendPoints.map((point): readonly [string, number] => [
      point.dateKey,
      point.weightKilograms,
    ])
  );
  const data = summary.days.map((day, index) => ({
    trend: HashMap.get(trend, day.dateKey).pipe(Option.getOrNull),
    weighIn: HashMap.get(weighIns, day.dateKey).pipe(Option.getOrNull),
    x: index,
  }));
  const values = [...HashMap.toValues(weighIns), ...HashMap.toValues(trend)];
  const [minimum, maximum] = niceLinearDomain({
    domain: [Math.min(...values) - 0.3, Math.max(...values) + 0.3],
  });
  const latest = summary.weight.trendPoints.at(-1) ?? null;
  const latestIndex =
    latest === null
      ? -1
      : summary.days.findIndex((day) => day.dateKey === latest.dateKey);

  return (
    <View>
      <View style={styles.rangeCanvas}>
        <CartesianChart
          data={data}
          domain={{
            x: [0, Math.max(1, data.length - 1)],
            y: [minimum, maximum],
          }}
          frame={{
            lineColor: color.divider,
            lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
          }}
          padding={rangeChartPadding}
          xKey="x"
          yKeys={["weighIn", "trend"]}
        >
          {({ chartBounds, points, xScale, yScale }) => (
            <>
              <RangeGrid
                bottom={chartBounds.bottom}
                left={chartBounds.left}
                right={chartBounds.right}
                top={chartBounds.top}
              />
              <Scatter
                color={color.textMuted}
                opacity={0.7}
                points={points.weighIn}
                radius={data.length > 120 ? 2 : 3}
              />
              <Line
                color={color.primary}
                connectMissingData
                curveType="natural"
                points={points.trend}
                strokeCap="round"
                strokeJoin="round"
                strokeWidth={2}
              />
              {latest === null || latestIndex < 0 ? null : (
                <SkiaCircle
                  color={color.primary}
                  cx={xScale(latestIndex)}
                  cy={yScale(latest.weightKilograms)}
                  r={4}
                />
              )}
            </>
          )}
        </CartesianChart>
        <ScaleLabels maximum={maximum} minimum={minimum} unit="kg" />
        {latest === null ? null : (
          <Text
            numberOfLines={1}
            style={[
              styles.endLabel,
              {
                top:
                  _plotTop({
                    height: rangeChartHeight,
                    maximum,
                    minimum,
                    padding: rangeChartPadding,
                    value: latest.weightKilograms,
                  }) - 9,
              },
            ]}
          >
            {formatKilograms({ value: latest.weightKilograms })}
          </Text>
        )}
      </View>
      <RangeAxis summary={summary} />
    </View>
  );
}

export function IntakeAverageChart({
  intakeAverages,
  summary,
}: {
  readonly intakeAverages: readonly PeriodSummary.TrailingAveragePoint[];
  readonly summary: PeriodSummary.PeriodSummary;
}) {
  const averages = HashMap.fromIterable(
    intakeAverages.map((point): readonly [string, number | null] => [
      point.dateKey,
      point.average,
    ])
  );
  const data = summary.days.map((day, index) => ({
    average: HashMap.get(averages, day.dateKey).pipe(Option.getOrNull),
    target: day.nutrients.energyKcal.target,
    x: index,
  }));
  const values = data.flatMap((datum) =>
    [datum.average, datum.target].filter(
      (value): value is number => value !== null
    )
  );
  const [minimum, maximum] = niceLinearDomain({
    domain: [Math.min(...values) * 0.94, Math.max(...values) * 1.04],
  });
  const lastTarget =
    data
      .flatMap((datum) => (datum.target === null ? [] : [datum.target]))
      .at(-1) ?? null;

  return (
    <View>
      <View style={styles.rangeCanvas}>
        <CartesianChart
          data={data}
          domain={{
            x: [0, Math.max(1, data.length - 1)],
            y: [minimum, maximum],
          }}
          frame={{
            lineColor: color.divider,
            lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
          }}
          padding={rangeChartPadding}
          xKey="x"
          yKeys={["average", "target"]}
        >
          {({ chartBounds, points }) => (
            <>
              <RangeGrid
                bottom={chartBounds.bottom}
                left={chartBounds.left}
                right={chartBounds.right}
                top={chartBounds.top}
              />
              <Line
                color={color.textMuted}
                connectMissingData={false}
                opacity={0.8}
                points={points.target}
                strokeWidth={1.2}
              >
                <DashPathEffect intervals={[4, 4]} />
              </Line>
              <Line
                color={color.primary}
                connectMissingData={false}
                curveType="linear"
                points={points.average}
                strokeCap="round"
                strokeJoin="round"
                strokeWidth={2}
              />
            </>
          )}
        </CartesianChart>
        <ScaleLabels maximum={maximum} minimum={minimum} unit="kcal" />
        {lastTarget === null ? null : (
          <Text
            numberOfLines={1}
            style={[
              styles.endLabel,
              {
                top:
                  _plotTop({
                    height: rangeChartHeight,
                    maximum,
                    minimum,
                    padding: rangeChartPadding,
                    value: lastTarget,
                  }) - 9,
              },
            ]}
          >
            target
          </Text>
        )}
      </View>
      <RangeAxis summary={summary} />
    </View>
  );
}

function RangeGrid({
  bottom,
  left,
  right,
  top,
}: {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}) {
  return (
    <>
      <SkiaRect
        color={color.hairline}
        height={1}
        width={right - left}
        x={left}
        y={top}
      />
      <SkiaRect
        color={color.hairline}
        height={1}
        width={right - left}
        x={left}
        y={bottom}
      />
    </>
  );
}

const _formatScale = ({
  unit,
  value,
}: {
  readonly unit: "kcal" | "kg";
  readonly value: number;
}) => (unit === "kg" ? formatKilograms({ value }) : formatKcal({ value }));

function ScaleLabels({
  maximum,
  minimum,
  unit,
}: {
  readonly maximum: number;
  readonly minimum: number;
  readonly unit: "kcal" | "kg";
}) {
  return (
    <>
      <Text
        numberOfLines={1}
        style={[styles.scaleLabel, { top: rangeChartPadding.top + 2 }]}
      >
        {_formatScale({ unit, value: maximum })}
      </Text>
      <Text
        numberOfLines={1}
        style={[
          styles.scaleLabel,
          { top: rangeChartHeight - rangeChartPadding.bottom - 16 },
        ]}
      >
        {_formatScale({ unit, value: minimum })}
      </Text>
    </>
  );
}

function RangeAxis({
  summary,
}: {
  readonly summary: PeriodSummary.PeriodSummary;
}) {
  return (
    <View style={styles.rangeAxis}>
      <Text style={styles.axisLabel}>
        {formatDayMonth({ dateKey: summary.startDateKey })}
      </Text>
      <Text style={styles.axisLabel}>
        {formatDayMonth({ dateKey: summary.endDateKey })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  weekCanvas: {
    height: weekChartHeight,
  },
  weekOverlay: {
    ...StyleSheet.absoluteFill,
    flexDirection: "row",
  },
  weekColumn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    borderRadius: radius.xs,
  },
  weekColumnPressed: {
    backgroundColor: color.surfaceRaised,
    opacity: 0.6,
  },
  weekMarker: {
    position: "absolute",
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
  },
  weekMarkerSmall: {
    bottom: spacing.xs,
    fontSize: 10,
  },
  weekAxis: {
    flexDirection: "row",
    marginTop: spacing.xs,
  },
  weekAxisLabel: {
    flex: 1,
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    textAlign: "center",
  },
  weekAxisToday: {
    color: color.text,
    fontWeight: tokens.type.weight.bold,
  },
  targetLabel: {
    position: "absolute",
    right: 0,
    color: color.textMuted,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  rangeCanvas: {
    height: rangeChartHeight,
  },
  endLabel: {
    position: "absolute",
    right: 0,
    width: rangeChartPadding.right - 4,
    color: color.text,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    fontVariant: ["tabular-nums"],
    textAlign: "left",
  },
  scaleLabel: {
    position: "absolute",
    left: rangeChartPadding.left + 2,
    color: color.textSubtle,
    fontSize: 10,
    fontVariant: ["tabular-nums"],
  },
  rangeAxis: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.xs,
    paddingLeft: rangeChartPadding.left,
    paddingRight: rangeChartPadding.right,
  },
  axisLabel: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
  },
});
