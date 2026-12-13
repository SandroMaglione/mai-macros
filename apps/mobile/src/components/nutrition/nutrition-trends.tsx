import { ChartSelection } from "@/components/ui/chart-date-label";
import * as Reporting from "@mai/nutrition/reporting";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { BigValue } from "@/components/home/period-ui";
import {
  ChartAxis,
  ChartLegendItem,
  ChartScaleLabels,
  trendChartStyles,
} from "@/components/ui/trend-chart";
import {
  formatChartLongDate,
  trendChartLayout,
  trendChartPressConfig,
  trendChartScaleSteps,
} from "@/lib/trend-chart";
import { useMachine } from "@/hooks/use-machine";
import { todayDateKey } from "@/lib/date-keys";
import { formatNumber, niceLinearDomain } from "@/lib/format";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import {
  NutritionCalendarEvents,
  NutritionCalendarMachine,
  NutritionCalendarMonth,
  NutritionTrendMetricEvents,
  NutritionTrendMetricMachine,
  type NutritionCalendarDay,
  type NutritionTrendMetric,
} from "@/machines/nutrition-trends-machine";
import {
  chartColor,
  color,
  estimatedNutrientOpacity,
  layout,
  radius,
  spacing,
  subNutrientParentColors,
  textStyle,
  tokens,
  trendNutrientColors,
} from "@/theme/tokens";
import * as Domain from "@mai/nutrition/domain";
import * as NutritionReports from "@mai/nutrition/services/nutrition-reports";
import {
  Circle as SkiaCircle,
  DashPathEffect,
  Rect as SkiaRect,
} from "@shopify/react-native-skia";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Option, Schema } from "effect";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useMemo, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  StackedBar,
  CartesianChart,
  Line,
  Scatter,
  useChartPressState,
} from "victory-native";

export const NutritionChartKind = Schema.Literals(["daily", "trend"]);
export type NutritionChartKind = typeof NutritionChartKind.Type;

const trendMetrics = [
  "energyKcal",
  "proteinGrams",
  "carbsGrams",
  "fiberGrams",
  "sugarGrams",
  "fatGrams",
  "saturatedFatGrams",
  "saltGrams",
  "costEur",
  "waterLiters",
] as const satisfies readonly NutritionTrendMetric[];

const metricLabels = {
  carbsGrams: "Carbs",
  energyKcal: "Calories",
  fatGrams: "Fat",
  fiberGrams: "Fiber",
  proteinGrams: "Protein",
  saltGrams: "Salt",
  saturatedFatGrams: "Saturated fat",
  sugarGrams: "Sugar",
  costEur: "Food cost",
  waterLiters: "Water",
} satisfies Record<NutritionTrendMetric, string>;

const metricChipLabels = {
  carbsGrams: "Carbs",
  energyKcal: "Calories",
  fatGrams: "Fat",
  fiberGrams: "Fiber",
  proteinGrams: "Protein",
  saltGrams: "Salt",
  saturatedFatGrams: "Sat fat",
  sugarGrams: "Sugar",
  costEur: "Cost",
  waterLiters: "Water",
} satisfies Record<NutritionTrendMetric, string>;

const metricColors = {
  ...trendNutrientColors,
  costEur: color.safeText,
  waterLiters: color.water,
} satisfies Record<NutritionTrendMetric, string>;

const metricParentColors: Partial<Record<NutritionTrendMetric, string>> =
  subNutrientParentColors;

export function NutritionTrends({
  chartKind,
  controls,
  includeEstimates,
  currentReport,
  onSelectDate,
  todayDateKey: today,
}: {
  readonly includeEstimates: boolean;
  readonly chartKind: NutritionChartKind;
  readonly controls: ReactNode;
  readonly currentReport: NutritionReports.NutritionReportRange;
  readonly onSelectDate: (dateKey: Domain.DateKey) => void;
  readonly todayDateKey: Domain.DateKey;
}) {
  const initialCalendar = useMemo(
    () =>
      CalendarMonthModel.initialLoad({
        dateKey: currentReport.endDateKey,
        report: currentReport,
      }),
    [currentReport]
  );

  return (
    <View style={styles.root}>
      <NutritionTrendChart
        chartKind={chartKind}
        controls={controls}
        includeEstimates={includeEstimates}
        report={currentReport}
        todayDateKey={today}
      />
      <NutritionCalendar
        initialDays={initialCalendar.days}
        initialDateKey={currentReport.endDateKey}
        loadEndDateKey={initialCalendar.loadEndDateKey}
        loadStartDateKey={initialCalendar.loadStartDateKey}
        shouldLoadInitialMonth={initialCalendar.shouldLoad}
        onSelectDate={onSelectDate}
      />
    </View>
  );
}

function NutritionTrendChart({
  chartKind,
  controls,
  includeEstimates,
  report,
  todayDateKey: today,
}: {
  readonly includeEstimates: boolean;
  readonly chartKind: NutritionChartKind;
  readonly controls: ReactNode;
  readonly report: NutritionReports.NutritionReportRange;
  readonly todayDateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(NutritionTrendMetricMachine)
  );
  const nutrientName = snapshot.value.nutrientName;
  const isWaterMetric = nutrientName === "waterLiters";
  const chart = useMemo(
    () =>
      NutritionChartDataModel.make({
        includeEstimates,
        nutrientName,
        report,
      }),
    [includeEstimates, nutrientName, report]
  );
  const unit =
    nutrientName === "energyKcal"
      ? "kcal"
      : nutrientName === "costEur"
        ? "€"
        : isWaterMetric
          ? "L"
          : "g";
  const { state: pressState, isActive: isPressActive } = useChartPressState({
    x: 0,
    y: {
      actual: 0,
      recordedActual: 0,
      estimatedActual: 0,
      average: 0,
      fastingActual: 0,
      notRecordedActual: 0,
      target: 0,
    },
  });
  const scaleSteps = trendChartScaleSteps([0, chart.maximumValue]);
  const countedDays = chart.data.filter(
    (point) =>
      point.actual !== null &&
      point.dateKey !== today &&
      (isWaterMetric || point.mode === "eating")
  );
  const average = Array.isReadonlyArrayNonEmpty(countedDays)
    ? countedDays.reduce((total, point) => total + (point.actual ?? 0), 0) /
      countedDays.length
    : null;
  const target = chart.targetReference;

  return (
    <View style={styles.chartSection}>
      <ScrollView
        accessibilityRole="tablist"
        contentContainerStyle={styles.metricSelector}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.metricScroller}
      >
        {trendMetrics.map((metric) => {
          const selected = nutrientName === metric;
          const parentColor = metricParentColors[metric];

          return (
            <Pressable
              accessibilityLabel={metricLabels[metric]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={metric}
              onPress={() => {
                send(
                  NutritionTrendMetricEvents.SelectMetric({
                    nutrientName: metric,
                  })
                );
              }}
              style={({ pressed }) => [
                styles.metricChip,
                selected ? styles.metricChipSelected : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <View
                style={[
                  styles.metricDot,
                  parentColor === undefined
                    ? { backgroundColor: metricColors[metric] }
                    : {
                        backgroundColor: metricColors[metric],
                        borderColor: parentColor,
                        borderWidth: 2,
                      },
                ]}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.metricChipLabel,
                  selected ? styles.metricChipLabelSelected : null,
                ]}
              >
                {metricChipLabels[metric]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {!chart.hasRecordedValues ? (
        <Text style={styles.emptyText}>
          {isWaterMetric
            ? "No water recorded in this range."
            : `No ${metricLabels[nutrientName].toLowerCase()} recorded in this range.`}
        </Text>
      ) : (
        <>
          <ChartSelection pressState={pressState}>
            {(dayIndex) => {
              const point =
                dayIndex === null
                  ? undefined
                  : chart.data.find((datum) => datum.dayIndex === dayIndex);

              return point === undefined ? (
                <View style={trendChartStyles.hero}>
                  <View style={trendChartStyles.heroRow}>
                    {average === null ? (
                      <BigValue tone="muted" unit="" value="–" />
                    ) : (
                      <BigValue
                        unit={unit === "€" ? "a day" : `${unit} a day`}
                        value={
                          unit === "€"
                            ? _formatNutritionChartValue({
                                unit,
                                value: average,
                              })
                            : formatNumber({
                                maximumFractionDigits:
                                  unit === "kcal" ? 0 : unit === "L" ? 2 : 1,
                                value: average,
                              })
                        }
                      />
                    )}
                    {average === null || target === null ? null : (
                      <Text
                        style={[
                          trendChartStyles.heroDelta,
                          average > target.value
                            ? trendChartStyles.heroDeltaOver
                            : trendChartStyles.heroDeltaUnder,
                        ]}
                      >
                        {`${average > target.value ? "+" : "−"}${_formatNutritionChartValue({ unit, value: Math.abs(average - target.value) })} vs ${target.semantics === "maximum" ? "limit" : "target"}`}
                      </Text>
                    )}
                  </View>
                  <Text style={trendChartStyles.heroCaption}>
                    {average === null
                      ? `${metricLabels[nutrientName]}: no complete day in this range`
                      : `${metricLabels[nutrientName]}, average of ${countedDays.length} ${countedDays.length === 1 ? "day" : "days"}${report.endDateKey >= today && report.startDateKey <= today ? ", today not counted" : ""}`}
                  </Text>
                </View>
              ) : (
                <View style={trendChartStyles.hero}>
                  <View style={trendChartStyles.heroRow}>
                    <BigValue
                      tone={point.actual === null ? "muted" : "default"}
                      unit={
                        point.actual === null ||
                        (!isWaterMetric && point.mode !== "eating") ||
                        unit === "€"
                          ? ""
                          : unit
                      }
                      value={
                        !isWaterMetric && point.mode === "fasting"
                          ? "Fasting"
                          : !isWaterMetric && point.mode === "not-recorded"
                            ? "Not recorded"
                            : point.actual === null
                              ? "–"
                              : unit === "€"
                                ? _formatNutritionChartValue({
                                    unit,
                                    value: point.actual,
                                  })
                                : formatNumber({
                                    maximumFractionDigits:
                                      unit === "kcal"
                                        ? 0
                                        : unit === "L"
                                          ? 2
                                          : 1,
                                    value: point.actual,
                                  })
                      }
                    />
                  </View>
                  <Text style={trendChartStyles.heroCaption}>
                    {[
                      formatChartLongDate(point.dateKey),
                      point.estimatedActual !== null &&
                      point.estimatedActual > 0
                        ? `≈ ${_formatNutritionChartValue({ unit, value: point.estimatedActual })} estimated`
                        : null,
                      point.average === null
                        ? null
                        : `7-day avg ${_formatNutritionChartValue({ unit, value: point.average })}`,
                      point.target === null
                        ? null
                        : `${point.targetSemantics === "maximum" ? "limit" : "target"} ${_formatNutritionChartValue({ unit, value: point.target })}`,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(" · ")}
                  </Text>
                </View>
              );
            }}
          </ChartSelection>
          <View
            accessibilityLabel={`${metricLabels[nutrientName]} ${chartKind === "trend" ? "trend" : "daily bars"} from ${_formatShortDate({ dateKey: report.startDateKey })} to ${_formatShortDate({ dateKey: report.endDateKey })}. Touch and drag across the chart for a day's exact value.`}
            accessible
            style={trendChartStyles.canvas}
          >
            <CartesianChart
              chartPressConfig={trendChartPressConfig}
              chartPressState={pressState}
              data={chart.data}
              domain={{ y: [0, chart.maximumValue] }}
              domainPadding={{ left: 8, right: 8 }}
              frame={{
                lineColor: color.transparent,
                lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
              }}
              padding={trendChartLayout.padding}
              xKey="dayIndex"
              yKeys={[
                "actual",
                "recordedActual",
                "estimatedActual",
                "average",
                "fastingActual",
                "notRecordedActual",
                "target",
              ]}
            >
              {({ chartBounds, points }) => (
                <>
                  {scaleSteps.map((step) => (
                    <SkiaRect
                      color={chartColor.grid}
                      height={1}
                      key={step.ratio}
                      width={chartBounds.right - chartBounds.left}
                      x={chartBounds.left}
                      y={step.top}
                    />
                  ))}
                  {chartKind === "trend" ? (
                    <>
                      <Scatter
                        color={metricColors[nutrientName]}
                        opacity={0.45}
                        points={points.actual}
                        radius={3}
                      />
                      <Scatter
                        color={color.cool}
                        points={points.fastingActual}
                        radius={4}
                      />
                      <Scatter
                        color={color.notRecordedText}
                        points={points.notRecordedActual}
                        radius={4}
                      />
                      <Line
                        color={metricColors[nutrientName]}
                        connectMissingData={false}
                        curveType="natural"
                        points={points.average}
                        strokeCap="round"
                        strokeJoin="round"
                        strokeWidth={3}
                      />
                    </>
                  ) : (
                    <StackedBar
                      chartBounds={chartBounds}
                      innerPadding={0.3}
                      points={[points.recordedActual, points.estimatedActual]}
                      barOptions={({ seriesIndex, datumIndex, isTop }) => ({
                        color:
                          !isWaterMetric &&
                          chart.data[datumIndex]?.mode === "fasting"
                            ? color.cool
                            : !isWaterMetric &&
                                chart.data[datumIndex]?.mode === "not-recorded"
                              ? color.notRecordedText
                              : metricColors[nutrientName],
                        opacity:
                          seriesIndex === 1 ? estimatedNutrientOpacity : 1,
                        roundedCorners: {
                          topLeft: isTop ? 4 : 0,
                          topRight: isTop ? 4 : 0,
                        },
                      })}
                    />
                  )}
                  <Line
                    color={chartColor.targetHalo}
                    connectMissingData={false}
                    points={points.target}
                    strokeWidth={3}
                  />
                  <Line
                    color={color.text}
                    connectMissingData={false}
                    points={points.target}
                    strokeWidth={1.4}
                  >
                    <DashPathEffect intervals={[5, 4]} />
                  </Line>
                  {isPressActive ? (
                    <>
                      <SkiaRect
                        color={color.text}
                        height={chartBounds.bottom - chartBounds.top}
                        opacity={0.5}
                        width={1}
                        x={pressState.x.position}
                        y={chartBounds.top}
                      />
                      <SkiaCircle
                        color={metricColors[nutrientName]}
                        cx={pressState.x.position}
                        cy={pressState.y.actual.position}
                        r={5}
                      />
                    </>
                  ) : null}
                </>
              )}
            </CartesianChart>
            <ChartScaleLabels
              steps={scaleSteps.map((step) => ({
                label:
                  unit === "kcal" && step.value >= 1000
                    ? `${formatNumber({
                        maximumFractionDigits: step.value % 1000 === 0 ? 0 : 1,
                        value: step.value / 1000,
                      })}k`
                    : unit === "€"
                      ? `€${formatNumber({ maximumFractionDigits: 1, value: step.value })}`
                      : formatNumber({
                          maximumFractionDigits: unit === "kcal" ? 0 : 1,
                          value: step.value,
                        }),
                top: step.top,
              }))}
            />
          </View>
          <ChartAxis
            endDateKey={report.endDateKey}
            pressState={pressState}
            startDateKey={report.startDateKey}
          />
          <View style={trendChartStyles.legend}>
            <ChartLegendItem
              color={metricColors[nutrientName]}
              label={chartKind === "trend" ? "7-day average" : "Per day"}
            />
            {target === null ? null : (
              <ChartLegendItem color={color.text} dashed label={target.label} />
            )}
            {isWaterMetric ? null : (
              <>
                <ChartLegendItem color={color.cool} label="Fasting" />
                <ChartLegendItem
                  color={color.notRecordedText}
                  label="Not recorded"
                />
              </>
            )}
          </View>
          <Text style={trendChartStyles.hint}>
            Touch and hold the chart to read a day.
          </Text>
        </>
      )}
      <View style={trendChartStyles.controls}>{controls}</View>
    </View>
  );
}

function NutritionCalendar({
  initialDays,
  initialDateKey,
  loadEndDateKey,
  loadStartDateKey,
  onSelectDate,
  shouldLoadInitialMonth,
}: {
  readonly initialDays: readonly NutritionCalendarDay[];
  readonly initialDateKey: Domain.DateKey;
  readonly loadEndDateKey: Domain.DateKey | null;
  readonly loadStartDateKey: Domain.DateKey | null;
  readonly onSelectDate: (dateKey: Domain.DateKey) => void;
  readonly shouldLoadInitialMonth: boolean;
}) {
  const [snapshot, send] = useMachine(() =>
    InsightsMachineAtoms.make(NutritionCalendarMachine, {
      dateKey: initialDateKey,
      days: initialDays,
      loadEndDateKey,
      loadStartDateKey,
      shouldLoad: shouldLoadInitialMonth,
    })
  );
  const calendarState = snapshot.state;
  const calendar = useMemo(
    () =>
      CalendarMonthModel.make({
        dateKey: snapshot.value.dateKey,
        days: snapshot.value.days,
      }),
    [snapshot.value.dateKey, snapshot.value.days]
  );

  return (
    <View style={styles.calendarSection}>
      <View style={styles.monthNavigator}>
        <Text style={styles.monthLabel}>
          {CalendarMonthModel.monthLabel({
            dateKey: snapshot.value.dateKey,
          })}
        </Text>
        <View style={styles.monthControls}>
          <IconButton
            accessibilityLabel="Previous nutrition month"
            disabled={calendarState.path === "Loading"}
            icon={ChevronLeft}
            onPress={() => {
              send(NutritionCalendarEvents.PreviousMonth());
            }}
          />
          <IconButton
            accessibilityLabel="Next nutrition month"
            disabled={calendarState.path === "Loading"}
            icon={ChevronRight}
            onPress={() => {
              send(NutritionCalendarEvents.NextMonth());
            }}
          />
        </View>
      </View>
      {calendarState.path === "Loading" ? (
        <View style={styles.calendarLoading}>
          <LoadingView message="Loading nutrition month..." />
        </View>
      ) : calendarState.path === "Failed" ? (
        <View style={styles.calendarFailure}>
          <Notice message={calendarState.value.message} tone="warning" />
          <Button
            onPress={() => {
              send(NutritionCalendarEvents.Retry());
            }}
            variant="secondary"
          >
            Retry month
          </Button>
        </View>
      ) : (
        <View style={styles.calendarBody}>
          <View style={styles.weekdayRow}>
            {CalendarWeekdays.map((weekday) => (
              <Text key={weekday} style={styles.weekdayLabel}>
                {weekday}
              </Text>
            ))}
          </View>
          <View style={styles.calendarGrid}>
            {calendar.weeks.map((week, weekIndex) => (
              <View key={`nutrition-week-${weekIndex}`} style={styles.weekRow}>
                {week.map((cell) => (
                  <Pressable
                    accessibilityLabel={cell.accessibilityLabel}
                    accessibilityRole="button"
                    disabled={!cell.isCurrentMonth}
                    key={cell.dateKey}
                    onPress={() => {
                      onSelectDate(cell.dateKey);
                    }}
                    style={({ pressed }) => [
                      styles.calendarCell,
                      !cell.isCurrentMonth ? styles.calendarCellOutside : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.calendarDay,
                        !cell.isCurrentMonth ? styles.calendarDayOutside : null,
                        cell.isFuture
                          ? styles.calendarDayFuture
                          : cell.isCurrentMonth && cell.status === "none"
                            ? styles.calendarDayUnrecorded
                            : null,
                        cell.isToday ? styles.calendarDayToday : null,
                      ]}
                    >
                      {cell.dayLabel}
                    </Text>
                    {cell.status === "none" ? null : (
                      <View
                        style={[
                          styles.calendarStatus,
                          calendarStatusStyles[cell.status],
                        ]}
                      />
                    )}
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
          <View style={styles.calendarLegend}>
            <CalendarLegendItem label="Inside targets" status="inside" />
            <CalendarLegendItem label="Outside targets" status="outside" />
            <CalendarLegendItem label="Empty day" status="empty" />
            <CalendarLegendItem label="Fasting day" status="fasting" />
            <CalendarLegendItem label="Not recorded" status="notRecorded" />
          </View>
        </View>
      )}
    </View>
  );
}

type CalendarStatus =
  | "empty"
  | "fasting"
  | "inside"
  | "none"
  | "notRecorded"
  | "outside";

function CalendarLegendItem({
  label,
  status,
}: {
  readonly label: string;
  readonly status: Exclude<CalendarStatus, "none">;
}) {
  return (
    <View style={trendChartStyles.legendItem}>
      <View style={[styles.calendarStatus, calendarStatusStyles[status]]} />
      <Text style={trendChartStyles.legendLabel}>{label}</Text>
    </View>
  );
}

const calendarStatusStyles = StyleSheet.create({
  empty: {
    backgroundColor: color.textSubtle,
  },
  fasting: {
    backgroundColor: color.safeText,
  },
  inside: {
    backgroundColor: color.successText,
  },
  notRecorded: {
    backgroundColor: color.notRecordedText,
  },
  outside: {
    backgroundColor: color.warningText,
  },
}) satisfies Record<Exclude<CalendarStatus, "none">, object>;

const CalendarWeekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const calendarAccessibilityDateFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  weekday: "long",
  year: "numeric",
});
const calendarMonthFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});
const chartShortDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});
const euroChartValueFormatter = new Intl.NumberFormat(undefined, {
  currency: "EUR",
  maximumFractionDigits: 2,
  style: "currency",
});

const CalendarMonthModel = {
  ...NutritionCalendarMonth,
  make({
    dateKey,
    days,
  }: {
    readonly dateKey: Domain.DateKey;
    readonly days: readonly NutritionCalendarDay[];
  }) {
    const displayedDate = CalendarMonthModel.dateFromDateKey({ dateKey });
    const monthIndex = displayedDate.getMonth();
    const firstOfMonth = new Date(displayedDate.getFullYear(), monthIndex, 1);
    const lastOfMonth = new Date(
      displayedDate.getFullYear(),
      monthIndex + 1,
      0
    );
    const gridStartDate = new Date(
      displayedDate.getFullYear(),
      monthIndex,
      1 - firstOfMonth.getDay()
    );
    const totalCellCount =
      firstOfMonth.getDay() + lastOfMonth.getDate() + 6 - lastOfMonth.getDay();
    const today = todayDateKey();
    const daysByDateKey: Record<string, NutritionCalendarDay | undefined> =
      Object.fromEntries(days.map((day) => [day.dateKey, day]));
    const cells = globalThis.Array.from(
      { length: totalCellCount },
      (_, index) => {
        const cellDate = new Date(
          gridStartDate.getFullYear(),
          gridStartDate.getMonth(),
          gridStartDate.getDate() + index
        );
        const cellDateKey = CalendarMonthModel.dateKeyFromDate({
          date: cellDate,
          fallbackDateKey: dateKey,
        });
        const isCurrentMonth = cellDate.getMonth() === monthIndex;
        const isFuture = isCurrentMonth && cellDateKey > today;
        const day = daysByDateKey[cellDateKey];
        const status: CalendarStatus =
          !isCurrentMonth || day === undefined
            ? "none"
            : day.mode === "fasting"
              ? "fasting"
              : day.mode === "not-recorded"
                ? "notRecorded"
                : !day.hasEntries
                  ? "empty"
                  : day.isInsideTargetMargin
                    ? "inside"
                    : "outside";
        const fullDateLabel =
          calendarAccessibilityDateFormatter.format(cellDate);
        const statusLabel = {
          empty: "empty nutrition log",
          fasting: "fasting day, excluded from nutrition averages and insights",
          inside: "inside nutrition targets",
          none: "no nutrition log",
          notRecorded:
            "not recorded day, excluded from nutrition averages and insights",
          outside: "outside nutrition targets",
        } satisfies Record<CalendarStatus, string>;

        const accessibilityStatus =
          isFuture && status === "none" ? "future date" : statusLabel[status];

        return {
          accessibilityLabel: `${fullDateLabel}, ${accessibilityStatus}`,
          dateKey: cellDateKey,
          dayLabel: String(cellDate.getDate()),
          isCurrentMonth,
          isFuture,
          isToday: cellDateKey === today,
          status,
        };
      }
    );

    return {
      weeks: globalThis.Array.from({ length: totalCellCount / 7 }, (_, index) =>
        cells.slice(index * 7, index * 7 + 7)
      ),
    };
  },
  monthLabel({ dateKey }: { readonly dateKey: Domain.DateKey }) {
    return calendarMonthFormatter.format(
      CalendarMonthModel.dateFromDateKey({ dateKey })
    );
  },
  initialLoad({
    dateKey,
    report,
  }: {
    readonly dateKey: Domain.DateKey;
    readonly report: NutritionReports.NutritionReportRange;
  }) {
    const monthRange = CalendarMonthModel.range({ dateKey });
    const today = todayDateKey();
    const neededEndDateKey =
      monthRange.endDateKey < today ? monthRange.endDateKey : today;
    const reportCoversMonthEnd = report.endDateKey >= neededEndDateKey;
    const days = NutritionCalendarMonth.daysFromReport({ report });

    if (
      report.startDateKey <= monthRange.startDateKey &&
      reportCoversMonthEnd
    ) {
      return {
        days,
        loadEndDateKey: null,
        loadStartDateKey: null,
        shouldLoad: false,
      };
    }

    if (report.startDateKey > monthRange.startDateKey && reportCoversMonthEnd) {
      const reportStartDate = CalendarMonthModel.dateFromDateKey({
        dateKey: report.startDateKey,
      });
      const loadEndDateKey = CalendarMonthModel.dateKeyFromDate({
        date: new Date(
          reportStartDate.getFullYear(),
          reportStartDate.getMonth(),
          reportStartDate.getDate() - 1
        ),
        fallbackDateKey: monthRange.startDateKey,
      });

      return {
        days,
        loadEndDateKey,
        loadStartDateKey: monthRange.startDateKey,
        shouldLoad: true,
      };
    }

    return {
      days: [],
      loadEndDateKey: null,
      loadStartDateKey: null,
      shouldLoad: true,
    };
  },
};

const NutritionChartDataModel = {
  make({
    includeEstimates,
    nutrientName,
    report,
  }: {
    readonly includeEstimates: boolean;
    readonly nutrientName: NutritionTrendMetric;
    readonly report: NutritionReports.NutritionReportRange;
  }) {
    const unit =
      nutrientName === "energyKcal"
        ? "kcal"
        : nutrientName === "costEur"
          ? "€"
          : nutrientName === "waterLiters"
            ? "L"
            : "g";
    const dayValues = report.days.map((day) => {
      const [yearString, monthString, dayString] = day.dateKey.split("-");

      return {
        rawActual:
          nutrientName === "costEur"
            ? day.costTotals.costMinorByCurrency.EUR / 100
            : nutrientName === "waterLiters"
              ? day.dailyLog.waterServings === null
                ? null
                : day.dailyLog.waterServings / 4
              : day.nutrition.coverage[nutrientName] === 0 &&
                  Array.isReadonlyArrayNonEmpty(day.entries)
                ? null
                : includeEstimates
                  ? day.nutrition.totals[nutrientName]
                  : day.nutrition.recorded[nutrientName],
        day,
        dayIndex: Math.floor(
          Date.UTC(
            Number(yearString),
            Number(monthString) - 1,
            Number(dayString),
            12
          ) / 86_400_000
        ),
      };
    });
    let windowStart = 0;
    let windowTotal = 0;
    let windowDayCount = 0;
    const data = dayValues.map(({ rawActual, day, dayIndex }) => {
      const mode = day.dailyLog.mode;
      const isWaterMetric = nutrientName === "waterLiters";
      const isCounted =
        rawActual !== null && (isWaterMetric || mode === "eating");

      if (isCounted && rawActual !== null) {
        windowTotal += rawActual;
        windowDayCount += 1;
      }

      while (true) {
        const firstWindowDay = dayValues[windowStart];

        if (
          firstWindowDay === undefined ||
          dayIndex - firstWindowDay.dayIndex <= 6
        ) {
          break;
        }

        if (
          firstWindowDay.rawActual !== null &&
          (isWaterMetric || firstWindowDay.day.dailyLog.mode === "eating")
        ) {
          windowTotal -= firstWindowDay.rawActual;
          windowDayCount -= 1;
        }
        windowStart += 1;
      }

      const actual = rawActual;
      const average =
        !isCounted || windowDayCount === 0
          ? null
          : windowTotal / windowDayCount;
      const targetStatus =
        nutrientName === "costEur" || isWaterMetric || !isCounted
          ? undefined
          : day.targetStatuses.find(
              (status) => status.nutrientName === nutrientName
            );
      const target =
        nutrientName === "costEur" || isWaterMetric
          ? (targetStatus?.amount ?? null)
          : (Reporting.getPlanNutrientTargetAmount({
              plan: day.plan,
              nutrientName,
            }) ?? null);
      const targetLabel =
        target === null
          ? "No target"
          : `target ${_formatNutritionChartValue({ unit, value: target })}`;

      const qualityLabel =
        nutrientName === "costEur" || isWaterMetric
          ? ""
          : ` · ${formatNumber({ value: day.nutrition.recorded[nutrientName], maximumFractionDigits: 1 })} + ≈ ${formatNumber({ value: day.nutrition.estimated[nutrientName], maximumFractionDigits: 1 })}${day.nutrition.missing[nutrientName] > 0 ? ` · — ×${day.nutrition.missing[nutrientName]}` : ""}`;
      return {
        actual,
        recordedActual:
          rawActual === null
            ? null
            : nutrientName === "costEur" || isWaterMetric
              ? rawActual
              : day.nutrition.recorded[nutrientName],
        estimatedActual:
          rawActual === null
            ? null
            : nutrientName === "costEur" || isWaterMetric || !includeEstimates
              ? 0
              : day.nutrition.estimated[nutrientName],
        mode,
        average,
        dateKey: day.dateKey,
        dayIndex,
        fastingActual: !isWaterMetric && mode === "fasting" ? rawActual : null,
        notRecordedActual:
          !isWaterMetric && mode === "not-recorded" ? rawActual : null,
        target,
        targetSemantics: targetStatus?.semantics ?? null,
        tooltipPrimary:
          rawActual === null
            ? `${_formatShortDate({ dateKey: day.dateKey })} · —${qualityLabel}`
            : !isWaterMetric && mode === "fasting"
              ? `${_formatShortDate({ dateKey: day.dateKey })} · Fasting day`
              : !isWaterMetric && mode === "not-recorded"
                ? `${_formatShortDate({ dateKey: day.dateKey })} · Not recorded`
                : `${_formatShortDate({ dateKey: day.dateKey })} · ${_formatNutritionChartValue({ unit, value: rawActual })}${qualityLabel}`,
        tooltipSecondary:
          average === null
            ? "Excluded from averages"
            : `7d ${_formatNutritionChartValue({ unit, value: average })} · ${targetLabel}`,
      };
    });
    const rawMaximumValue =
      Math.max(
        1,
        ...data.flatMap((point) =>
          [point.actual, point.average, point.target].filter(
            (value): value is number => value !== null
          )
        )
      ) * 1.08;
    const [, maximumValue] = niceLinearDomain({
      domain: [0, rawMaximumValue],
    });
    const referencePoint = Array.findLast(
      data,
      (point) => point.target !== null
    ).pipe(Option.getOrNull);
    const targetReference =
      referencePoint?.target === null || referencePoint?.target === undefined
        ? null
        : {
            label: `${referencePoint.targetSemantics === "maximum" ? "Limit" : "Target"} ${_formatNutritionChartValue({ unit, value: referencePoint.target })}`,
            semantics: referencePoint.targetSemantics,
            value: referencePoint.target,
          };
    return {
      data,
      hasRecordedValues: data.some((point) => point.actual !== null),
      maximumValue,
      targetReference,
    };
  },
};

function _formatNutritionChartValue({
  unit,
  value,
}: {
  readonly unit: "€" | "g" | "kcal" | "L";
  readonly value: number;
}) {
  return unit === "€"
    ? euroChartValueFormatter.format(value)
    : `${formatNumber({
        maximumFractionDigits: unit === "kcal" ? 0 : unit === "L" ? 2 : 1,
        value,
      })} ${unit}`;
}

function _formatShortDate({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  return chartShortDateFormatter.format(
    CalendarMonthModel.dateFromDateKey({ dateKey })
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.section,
  },
  chartSection: {
    gap: spacing.md,
  },
  metricScroller: {
    marginHorizontal: -spacing.gutter,
  },
  metricSelector: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.gutter,
  },
  metricChip: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    backgroundColor: color.surface,
  },
  metricChipSelected: {
    backgroundColor: color.surfaceRaised,
  },
  metricDot: {
    width: 10,
    height: 10,
    borderRadius: radius.pill,
  },
  metricChipLabel: {
    ...textStyle.small,
  },
  metricChipLabelSelected: {
    color: color.text,
    fontWeight: tokens.type.weight.semibold,
  },
  emptyText: {
    ...textStyle.small,
    paddingVertical: spacing.xxl,
    textAlign: "center",
  },
  calendarSection: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: color.rule,
    paddingTop: spacing.lg,
  },
  monthNavigator: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  monthLabel: {
    ...textStyle.heading,
  },
  monthControls: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  calendarLoading: {
    minHeight: 220,
    justifyContent: "center",
  },
  calendarFailure: {
    gap: spacing.md,
  },
  calendarBody: {
    gap: spacing.xs,
  },
  weekdayRow: {
    flexDirection: "row",
  },
  weekdayLabel: {
    ...textStyle.caption,
    minWidth: 0,
    flex: 1,
    paddingVertical: spacing.xs,
    textAlign: "center",
  },
  calendarGrid: {
    gap: spacing.xxs,
  },
  weekRow: {
    flexDirection: "row",
  },
  calendarCell: {
    minWidth: 0,
    minHeight: layout.minTapTarget + spacing.xs,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    borderRadius: radius.sm,
  },
  calendarCellOutside: {
    opacity: 0.25,
  },
  calendarDay: {
    ...textStyle.small,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  calendarDayOutside: {
    color: color.textSubtle,
  },
  calendarDayUnrecorded: {
    color: color.textMuted,
  },
  calendarDayFuture: {
    color: color.textSubtle,
  },
  calendarDayToday: {
    color: color.accent,
    fontWeight: tokens.type.weight.bold,
  },
  calendarStatus: {
    width: 7,
    height: 7,
    borderRadius: radius.pill,
  },
  calendarLegend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.lg,
    rowGap: spacing.xs,
    paddingTop: spacing.sm,
  },
  pressed: {
    opacity: 0.72,
  },
});
