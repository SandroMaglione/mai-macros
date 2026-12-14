import { niceLinearDomain } from "@/lib/format";
import {
  formatDayMonth,
  formatWeekdayShort,
  weekBarKind,
  weekDayAccessibilityLabel,
  type WeekBarKind,
} from "@/lib/period-labels";
import {
  chartColor,
  color,
  dayStatusColor,
  estimatedNutrientOpacity,
  layout,
  spacing,
  textStyle,
} from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import type * as PeriodSummary from "@mai/nutrition/period-summary";
import {
  Circle as SkiaCircle,
  DashPathEffect,
  LinearGradient,
  Line as SkiaLine,
  RoundedRect,
  vec,
} from "@shopify/react-native-skia";
import { ArrowDown, ArrowUp, Check, Moon } from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Area, CartesianChart, Line } from "victory-native";

const weekChartHeight = 210;
const weekChartTop = 14;
const weekBarMaxWidth = 28;
const weekMarkerSize = 16;
const trendChartPadding = { bottom: 6, left: 4, right: 8, top: 8 } as const;

type _WeekTone = "ok" | "over" | "under" | "plain";

const _weekToneColor = {
  ok: dayStatusColor.onTarget,
  over: dayStatusColor.offTarget,
  plain: dayStatusColor.inProgress,
  under: dayStatusColor.offTarget,
} as const satisfies Record<_WeekTone, string>;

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
    const tone: _WeekTone =
      energy.status === "on-target"
        ? "ok"
        : energy.status === "above"
          ? "over"
          : energy.status === "below"
            ? "under"
            : "plain";

    return {
      day,
      estimated: Math.min(total, energy.estimatedValue),
      index,
      kind: weekBarKind({ day }),
      target: energy.target,
      tone,
      total,
    };
  });
  const targets = bars.flatMap((bar) =>
    bar.target === null ? [] : [bar.target]
  );
  const [, maximum] = niceLinearDomain({
    domain: [
      0,
      Math.max(1, ...bars.map((bar) => bar.total), ...targets) * 1.06,
    ],
  });
  const placeholderValue = targets.at(-1) ?? maximum * 0.7;
  const data = bars.map((bar) => ({ total: bar.total, x: bar.index }));

  return (
    <View>
      <View style={styles.weekCanvas}>
        <CartesianChart
          data={data}
          domain={{ x: [-0.5, bars.length - 0.5], y: [0, maximum] }}
          frame={{
            lineColor: color.transparent,
            lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
          }}
          padding={{ bottom: 0, left: 0, right: 0, top: weekChartTop }}
          xKey="x"
          yKeys={["total"]}
        >
          {({ chartBounds, xScale, yScale }) => {
            const columnWidth =
              (chartBounds.right - chartBounds.left) / bars.length;
            const barWidth = Math.min(weekBarMaxWidth, columnWidth * 0.6);
            const corner = barWidth / 2;
            const baseline = yScale(0);
            const pillTop = (value: number) =>
              Math.min(baseline - barWidth, yScale(value));

            return (
              <>
                {bars.map((bar) => {
                  const x = xScale(bar.index) - barWidth / 2;

                  if (bar.kind === "missing" || bar.kind === "not-recorded") {
                    const top = pillTop(placeholderValue);

                    return (
                      <RoundedRect
                        color={
                          bar.kind === "not-recorded"
                            ? dayStatusColor.notRecorded
                            : dayStatusColor.missing
                        }
                        height={baseline - top}
                        key={bar.day.dateKey}
                        r={corner}
                        strokeWidth={1.4}
                        style="stroke"
                        width={barWidth}
                        x={x}
                        y={top}
                      >
                        <DashPathEffect intervals={[4, 5]} />
                      </RoundedRect>
                    );
                  }

                  if (bar.kind === "fasting") {
                    return (
                      <RoundedRect
                        color={dayStatusColor.fasting}
                        height={barWidth * 2}
                        key={bar.day.dateKey}
                        r={corner}
                        width={barWidth}
                        x={x}
                        y={baseline - barWidth * 2}
                      />
                    );
                  }

                  if (bar.kind === "in-progress") {
                    const top = pillTop(bar.total);

                    return (
                      <RoundedRect
                        color={dayStatusColor.inProgress}
                        height={baseline - top - 1.6}
                        key={bar.day.dateKey}
                        r={corner}
                        strokeWidth={1.6}
                        style="stroke"
                        width={barWidth - 1.6}
                        x={x + 0.8}
                        y={top + 0.8}
                      />
                    );
                  }

                  if (bar.kind === "counted" && bar.total > 0) {
                    const top = pillTop(bar.total);
                    const recorded = bar.total - bar.estimated;
                    const recordedTop = pillTop(recorded);
                    const barColor = _weekToneColor[bar.tone];

                    return (
                      <Fragment key={bar.day.dateKey}>
                        <RoundedRect
                          color={barColor}
                          height={baseline - top}
                          opacity={
                            bar.estimated > 0 ? estimatedNutrientOpacity : 1
                          }
                          r={corner}
                          width={barWidth}
                          x={x}
                          y={top}
                        />
                        {bar.estimated > 0 && recorded > 0 ? (
                          <RoundedRect
                            color={barColor}
                            height={baseline - recordedTop}
                            r={corner}
                            width={barWidth}
                            x={x}
                            y={recordedTop}
                          />
                        ) : null}
                      </Fragment>
                    );
                  }

                  return null;
                })}
                {bars.map((bar) =>
                  bar.target === null ? null : (
                    <Fragment key={`target-${bar.day.dateKey}`}>
                      <SkiaLine
                        color={chartColor.targetHalo}
                        p1={{
                          x: chartBounds.left + columnWidth * bar.index,
                          y: yScale(bar.target),
                        }}
                        p2={{
                          x: chartBounds.left + columnWidth * (bar.index + 1),
                          y: yScale(bar.target),
                        }}
                        strokeWidth={3}
                        style="stroke"
                      />
                      <SkiaLine
                        color={color.text}
                        p1={{
                          x: chartBounds.left + columnWidth * bar.index,
                          y: yScale(bar.target),
                        }}
                        p2={{
                          x: chartBounds.left + columnWidth * (bar.index + 1),
                          y: yScale(bar.target),
                        }}
                        strokeWidth={1.4}
                        style="stroke"
                      >
                        <DashPathEffect intervals={[5, 4]} />
                      </SkiaLine>
                    </Fragment>
                  )
                )}
              </>
            );
          }}
        </CartesianChart>
        <View style={styles.weekOverlay}>
          {bars.map((bar) => (
            <Pressable
              accessibilityHint="Opens the day"
              accessibilityLabel={weekDayAccessibilityLabel({
                day: bar.day,
                kind: bar.kind,
              })}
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
              <WeekBarMarker
                kind={bar.kind}
                showTone={
                  bar.kind === "counted" &&
                  ((weekChartHeight - weekChartTop) * bar.total) / maximum >=
                    weekMarkerSize * 2.5
                }
                tone={bar.tone}
              />
            </Pressable>
          ))}
        </View>
      </View>
      <View
        importantForAccessibility="no-hide-descendants"
        style={styles.weekAxis}
      >
        {bars.map((bar) => (
          <Text
            key={bar.day.dateKey}
            maxFontSizeMultiplier={1.3}
            numberOfLines={1}
            style={[
              styles.weekAxisLabel,
              bar.day.timing === "today" ? styles.weekAxisToday : null,
            ]}
          >
            {formatWeekdayShort({ dateKey: bar.day.dateKey })}
          </Text>
        ))}
      </View>
    </View>
  );
}

function WeekBarMarker({
  kind,
  showTone,
  tone,
}: {
  readonly kind: WeekBarKind;
  readonly showTone: boolean;
  readonly tone: _WeekTone;
}) {
  if (kind === "missing" || kind === "not-recorded") {
    return (
      <Text
        style={[
          styles.weekMissing,
          {
            color:
              kind === "not-recorded"
                ? dayStatusColor.notRecorded
                : dayStatusColor.missing,
          },
        ]}
      >
        ?
      </Text>
    );
  }

  if (kind === "fasting") {
    return (
      <View style={styles.weekMarker}>
        <Moon
          color={chartColor.barInk}
          size={weekMarkerSize - 2}
          strokeWidth={2.4}
        />
      </View>
    );
  }

  if (!showTone || tone === "plain") {
    return null;
  }

  const Icon = tone === "ok" ? Check : tone === "over" ? ArrowUp : ArrowDown;

  return (
    <View style={styles.weekMarker}>
      <Icon color={chartColor.barInk} size={weekMarkerSize} strokeWidth={2.4} />
    </View>
  );
}

export type TrendPoint = {
  readonly dateKey: Domain.DateKey;
  readonly value: number | null;
};

export function TrendAreaChart({
  domainPadding,
  height,
  lineColor,
  points,
  target,
}: {
  readonly domainPadding: number;
  readonly height: number;
  readonly lineColor: string;
  readonly points: readonly TrendPoint[];
  readonly target: number | null;
}) {
  const data = points.map((point, index) => ({
    target,
    value: point.value,
    x: index,
  }));
  const values = [
    ...points.flatMap((point) => (point.value === null ? [] : [point.value])),
    ...(target === null ? [] : [target]),
  ];
  const [minimum, maximum] = niceLinearDomain({
    domain: [
      Math.min(...values) - domainPadding,
      Math.max(...values) + domainPadding,
    ],
  });
  const lastIndex = points.reduce(
    (found, point, index) => (point.value === null ? found : index),
    -1
  );
  const last = points[lastIndex]?.value ?? null;

  return (
    <View style={{ height }}>
      <CartesianChart
        data={data}
        domain={{ x: [0, Math.max(1, data.length - 1)], y: [minimum, maximum] }}
        frame={{
          lineColor: color.transparent,
          lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
        }}
        padding={trendChartPadding}
        xKey="x"
        yKeys={["value", "target"]}
      >
        {({ chartBounds, points: chartPoints, xScale, yScale }) => (
          <>
            {target === null ? null : (
              <Line
                color={color.textMuted}
                points={chartPoints.target}
                strokeWidth={1.5}
              >
                <DashPathEffect intervals={[5, 4]} />
              </Line>
            )}
            <Area
              connectMissingData
              curveType="natural"
              opacity={chartColor.areaOpacity}
              points={chartPoints.value}
              y0={chartBounds.bottom}
            >
              <LinearGradient
                colors={[lineColor, color.bg]}
                end={vec(0, chartBounds.bottom)}
                start={vec(0, chartBounds.top)}
              />
            </Area>
            <Line
              color={lineColor}
              connectMissingData
              curveType="natural"
              points={chartPoints.value}
              strokeCap="round"
              strokeJoin="round"
              strokeWidth={3}
            />
            {last === null ? null : (
              <>
                <SkiaCircle
                  color={color.bg}
                  cx={xScale(lastIndex)}
                  cy={yScale(last)}
                  r={7}
                />
                <SkiaCircle
                  color={lineColor}
                  cx={xScale(lastIndex)}
                  cy={yScale(last)}
                  r={5}
                />
              </>
            )}
          </>
        )}
      </CartesianChart>
    </View>
  );
}

export function DateAxis({
  dateKeys,
}: {
  readonly dateKeys: readonly Domain.DateKey[];
}) {
  const count = dateKeys.length;
  const ticks =
    count === 0
      ? []
      : [0, 1 / 3, 2 / 3, 1].map(
          (ratio) => dateKeys[Math.round((count - 1) * ratio)] ?? dateKeys[0]
        );

  return (
    <View importantForAccessibility="no-hide-descendants" style={styles.axis}>
      {ticks.map((dateKey, index) =>
        dateKey === undefined ? null : (
          <Text
            key={`${dateKey}-${index}`}
            maxFontSizeMultiplier={1.3}
            numberOfLines={1}
            style={styles.axisLabel}
          >
            {formatDayMonth({ dateKey })}
          </Text>
        )
      )}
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
    minWidth: layout.minTapTarget - spacing.md,
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: spacing.sm,
  },
  weekColumnPressed: {
    opacity: 0.6,
  },
  weekMarker: {
    width: weekMarkerSize + spacing.xs,
    height: weekMarkerSize + spacing.xs,
    alignItems: "center",
    justifyContent: "center",
  },
  weekMissing: {
    ...textStyle.bodyStrong,
    marginBottom: spacing.xxs,
  },
  weekAxis: {
    flexDirection: "row",
    marginTop: spacing.sm,
  },
  weekAxisLabel: {
    ...textStyle.caption,
    flex: 1,
    textAlign: "center",
  },
  weekAxisToday: {
    color: color.text,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  axis: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.sm,
  },
  axisLabel: {
    ...textStyle.caption,
    fontVariant: ["tabular-nums"],
  },
});
