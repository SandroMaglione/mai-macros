import { BigValue, TextAction, WeightDelta } from "@/components/home/period-ui";
import { ChartSelection } from "@/components/ui/chart-date-label";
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
import { useChildMachine, useMachine } from "@/hooks/use-machine";
import { InsightsMachineAtoms } from "@/lib/insights-runtime-client";
import { formatKilograms, formatSignedKilograms } from "@/lib/period-labels";
import {
  BodyWeightCalendarDates,
  BodyWeightEditorChild,
  BodyWeightEditorEvents,
  BodyWeightEditorStates,
  BodyWeightImporterChild,
  BodyWeightImporterEvents,
  BodyWeightImporterStates,
  BodyWeightRouteEvents,
  BodyWeightRouteMachine,
  BodyWeightRouteStates,
  findBodyWeightEntryForDateKey,
  type BodyWeightChartKind,
  type BodyWeightReportRange,
} from "@/machines/body-weight-panel-machine";
import type {
  InsightDateRange,
  InsightRangeDayCount,
} from "@mai/machines/insight-range";
import * as Domain from "@mai/nutrition/domain";
import {
  Circle as SkiaCircle,
  DashPathEffect,
  LinearGradient,
  Rect as SkiaRect,
  vec,
} from "@shopify/react-native-skia";
import type { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Option, Schema } from "effect";
import {
  ChevronLeft,
  ChevronRight,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react-native";
import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  Area,
  Bar,
  CartesianChart,
  Line,
  Scatter,
  useChartPressState,
} from "victory-native";

import { Button } from "@/components/ui/button";
import { NumberField, TextArea } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice } from "@/components/ui/notice";
import { todayDateKey } from "@/lib/date-keys";
import { formatNumber, niceLinearDomain } from "@/lib/format";
import {
  chartColor,
  color,
  layout,
  radius,
  spacing,
  textStyle,
  tokens,
  weightCalendarColors,
} from "@/theme/tokens";

const weighInListLimit = 10;

export type BodyWeightReportDayCount = typeof InsightRangeDayCount.Type;

export function BodyWeightPanel({
  chartKind,
  controls,
  reportDateRange = null,
  reportDayCount = 90,
}: {
  readonly chartKind: BodyWeightChartKind;
  readonly controls: ReactNode;
  readonly reportDateRange?: InsightDateRange | null;
  readonly reportDayCount?: BodyWeightReportDayCount;
}) {
  return Schema.decodeOption(Domain.DateKey)(
    reportDateRange?.endDateKey ?? todayDateKey()
  ).pipe(
    Option.match({
      onNone: () => (
        <View style={styles.centered}>
          <Notice
            message="Could not create a valid date for today."
            title="Weight unavailable"
            tone="danger"
          />
        </View>
      ),
      onSome: (dateKey) => (
        <BodyWeightRoute
          chartKind={chartKind}
          controls={controls}
          dateKey={dateKey}
          reportDateRange={reportDateRange}
          reportDayCount={reportDayCount}
        />
      ),
    })
  );
}

function BodyWeightRoute({
  chartKind,
  controls,
  dateKey,
  reportDateRange,
  reportDayCount,
}: {
  readonly chartKind: BodyWeightChartKind;
  readonly controls: ReactNode;
  readonly dateKey: Domain.DateKey;
  readonly reportDateRange: InsightDateRange | null;
  readonly reportDayCount: BodyWeightReportDayCount;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    InsightsMachineAtoms.make(BodyWeightRouteMachine, {
      dateKey,
      reportDateRange,
      reportDayCount,
    })
  );
  const isEditing = BodyWeightRouteStates.matches(snapshot, "Ready.Editing");
  const isImportingForm = BodyWeightRouteStates.matches(
    snapshot,
    "Ready.ImportingForm"
  );
  const route = snapshot.value;
  const disabled =
    isEditing ||
    isImportingForm ||
    BodyWeightRouteStates.matches(snapshot, "Loading") ||
    BodyWeightRouteStates.matches(snapshot, "Ready.LoadingMonth");

  if (
    BodyWeightRouteStates.matches(snapshot, "Failed") &&
    route.report === null
  ) {
    return (
      <View style={styles.failureStack}>
        <Notice
          message={route.message ?? "Could not load weight data."}
          title="Could not load"
          tone="danger"
        />
        <Button
          onPress={() => {
            send(BodyWeightRouteEvents.Reload());
          }}
          variant="secondary"
        >
          Try again
        </Button>
      </View>
    );
  }

  if (route.report === null) {
    return (
      <View style={styles.centered}>
        <LoadingView message="Loading weight" />
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      {isEditing ? (
        <BodyWeightEntryDialog editor={machine.child(BodyWeightEditorChild)} />
      ) : null}
      {isImportingForm ? (
        <BodyWeightImportDialog
          importer={machine.child(BodyWeightImporterChild)}
        />
      ) : null}

      <BodyWeightTrend
        chartKind={chartKind}
        controls={controls}
        report={route.report}
      />

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Weigh-ins
          </Text>
          <TextAction
            accessibilityLabel="Add a weight for today"
            disabled={disabled}
            label="Add weight"
            onPress={() => {
              Schema.decodeOption(Domain.DateKey)(todayDateKey()).pipe(
                Option.map((dateKey) => {
                  send(BodyWeightRouteEvents.SelectDate({ dateKey }));
                })
              );
            }}
          />
        </View>
        {!Array.isReadonlyArrayNonEmpty(route.report.entries) ? (
          <Text style={styles.emptyText}>No weigh-ins in this range.</Text>
        ) : (
          <View>
            {[...route.report.entries]
              .sort((left, right) => right.dateKey.localeCompare(left.dateKey))
              .slice(0, weighInListLimit)
              .map((entry, index) => {
                const isOutlier =
                  route.report?.outliers.some(
                    (outlier) => outlier.entry.dateKey === entry.dateKey
                  ) ?? false;
                const weight = _formatPreciseKilograms({
                  value: entry.weightKilograms,
                });

                return (
                  <Pressable
                    accessibilityHint="Opens this weigh-in to change or delete it"
                    accessibilityLabel={`${formatChartLongDate(entry.dateKey)}, ${weight} kilograms${isOutlier ? ", outlier" : ""}`}
                    accessibilityRole="button"
                    disabled={disabled}
                    key={entry.dateKey}
                    onPress={() => {
                      send(
                        BodyWeightRouteEvents.SelectDate({
                          dateKey: entry.dateKey,
                        })
                      );
                    }}
                    style={({ pressed }) => [
                      styles.weighIn,
                      index === 0 ? null : styles.weighInDivider,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text numberOfLines={1} style={styles.weighInDate}>
                      {formatChartLongDate(entry.dateKey)}
                    </Text>
                    {isOutlier ? (
                      <Text style={styles.weighInOutlier}>outlier</Text>
                    ) : null}
                    <Text style={styles.weighInValue}>{`${weight} kg`}</Text>
                    <ChevronRight
                      color={color.textSubtle}
                      size={18}
                      strokeWidth={2}
                    />
                  </Pressable>
                );
              })}
            {route.report.entries.length > weighInListLimit ? (
              <Text style={styles.weighInMore}>
                {`${route.report.entries.length - weighInListLimit} earlier weigh-ins are in the calendar below.`}
              </Text>
            ) : null}
          </View>
        )}
      </View>

      <BodyWeightCalendar
        dateKey={route.dateKey}
        disabled={disabled}
        entries={route.monthEntries}
        message={route.message}
        onImport={() => {
          send(BodyWeightRouteEvents.OpenImport());
        }}
        onNextMonth={() => {
          send(BodyWeightRouteEvents.NextMonth());
        }}
        onPreviousMonth={() => {
          send(BodyWeightRouteEvents.PreviousMonth());
        }}
        onRetry={() => {
          send(BodyWeightRouteEvents.Reload());
        }}
        onSelectDate={(dateKey) => {
          send(BodyWeightRouteEvents.SelectDate({ dateKey }));
        }}
      />
    </View>
  );
}

function BodyWeightCalendar({
  dateKey,
  disabled,
  entries,
  message,
  onImport,
  onNextMonth,
  onPreviousMonth,
  onRetry,
  onSelectDate,
}: {
  readonly dateKey: Domain.DateKey;
  readonly disabled: boolean;
  readonly entries: readonly Domain.BodyWeightEntry[];
  readonly message: string | null;
  readonly onImport: () => void;
  readonly onNextMonth: () => void;
  readonly onPreviousMonth: () => void;
  readonly onRetry: () => void;
  readonly onSelectDate: (dateKey: Domain.DateKey) => void;
}) {
  const calendar = CalendarMonthModel.make({
    dateKey,
    entries,
  });

  const weights = entries.map((entry) => entry.weightKilograms);
  const low = Array.isReadonlyArrayNonEmpty(weights)
    ? Math.min(...weights)
    : null;
  const high = Array.isReadonlyArrayNonEmpty(weights)
    ? Math.max(...weights)
    : null;

  return (
    <View style={styles.calendarSection}>
      <View style={styles.monthNavigator}>
        <Text numberOfLines={1} style={styles.monthText}>
          {CalendarMonthModel.monthLabel({ dateKey })}
        </Text>
        <View style={styles.monthControls}>
          <IconButton
            accessibilityLabel="Previous weight month"
            disabled={disabled}
            icon={ChevronLeft}
            onPress={onPreviousMonth}
          />
          <IconButton
            accessibilityLabel="Next weight month"
            disabled={disabled}
            icon={ChevronRight}
            onPress={onNextMonth}
          />
        </View>
      </View>
      <View style={styles.calendarBody}>
        <View style={styles.weekdayRow}>
          {CalendarWeekdays.map((weekday) => (
            <Text key={weekday} style={styles.weekdayText}>
              {weekday}
            </Text>
          ))}
        </View>
        <View style={styles.calendarGrid}>
          {calendar.weeks.map((week, weekIndex) => (
            <View key={`week-${weekIndex}`} style={styles.calendarWeekRow}>
              {week.map((cell) => {
                const tone =
                  cell.weightKilograms === null || low === null || high === null
                    ? undefined
                    : weightCalendarColors[
                        high === low
                          ? Math.floor(weightCalendarColors.length / 2)
                          : Math.min(
                              weightCalendarColors.length - 1,
                              Math.floor(
                                ((cell.weightKilograms - low) / (high - low)) *
                                  weightCalendarColors.length
                              )
                            )
                      ];
                return (
                  <Pressable
                    accessibilityLabel={cell.accessibilityLabel}
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: disabled || !cell.isCurrentMonth,
                      selected: cell.isSelected,
                    }}
                    disabled={disabled || !cell.isCurrentMonth}
                    key={cell.dateKey}
                    onPress={() => {
                      onSelectDate(cell.dateKey);
                    }}
                    style={({ pressed }) => [
                      styles.calendarCell,
                      tone === undefined
                        ? null
                        : { backgroundColor: tone.backgroundColor },
                      !cell.isCurrentMonth ? styles.calendarCellOutside : null,
                      cell.isToday ? styles.calendarCellToday : null,
                      pressed ? styles.pressed : null,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.calendarDayText,
                        tone === undefined ? null : { color: tone.color },
                      ]}
                    >
                      {cell.dayLabel}
                    </Text>
                    {cell.weightLabel === null ? null : (
                      <Text
                        adjustsFontSizeToFit
                        numberOfLines={1}
                        style={[
                          styles.calendarWeightText,
                          tone === undefined ? null : { color: tone.color },
                        ]}
                      >
                        {cell.weightLabel}
                      </Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>
      <View style={styles.calendarFooter}>
        <TextAction
          accessibilityLabel="Import weights"
          disabled={disabled}
          label="Import"
          onPress={onImport}
        />
        <View style={styles.calendarLegend}>
          {low === null || high === null ? (
            <Text style={styles.calendarLegendText}>No weights this month</Text>
          ) : (
            <>
              <Text style={styles.calendarLegendText}>
                {formatNumber({ maximumFractionDigits: 1, value: low })}
              </Text>
              <View style={styles.calendarLegendSwatches}>
                {weightCalendarColors.map((tone) => (
                  <View
                    key={tone.backgroundColor}
                    style={[
                      styles.calendarSwatch,
                      { backgroundColor: tone.backgroundColor },
                    ]}
                  />
                ))}
              </View>
              <Text style={styles.calendarLegendText}>
                {`${formatNumber({ maximumFractionDigits: 1, value: high })} kg`}
              </Text>
            </>
          )}
        </View>
      </View>
      {message === null ? null : (
        <View style={styles.failureStack}>
          <Notice message={message} tone="danger" />
          <Button disabled={disabled} onPress={onRetry} variant="secondary">
            Try again
          </Button>
        </View>
      )}
    </View>
  );
}

function BodyWeightEntryDialog({
  editor,
}: {
  readonly editor: AtomMachine.ChildMachineAtom<typeof BodyWeightEditorChild>;
}) {
  const [editorSnapshot, send] = useChildMachine(editor);

  if (Option.isNone(editorSnapshot)) {
    return null;
  }

  const snapshot = editorSnapshot.value;
  const dateKey = snapshot.value.dateKey;
  const deleting = BodyWeightEditorStates.matches(snapshot, "Deleting");
  const saving = BodyWeightEditorStates.matches(snapshot, "Saving");
  const disabled = deleting || saving;
  const hasEntry = snapshot.value.selectedEntry !== null;
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    weekday: "long",
  }).format(BodyWeightCalendarDates.dateFromDateKey({ dateKey }));

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        if (!disabled) {
          send(BodyWeightEditorEvents.Close());
        }
      }}
      transparent
      visible
    >
      <Pressable
        accessible={false}
        accessibilityLabel="Close weight editor"
        accessibilityRole="button"
        disabled={disabled}
        onPress={() => {
          send(BodyWeightEditorEvents.Close());
        }}
        style={styles.editorBackdrop}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.editorKeyboardAvoiding}
        >
          <View
            style={[styles.editorDialog, styles.editorDialogContent]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.editorHeader}>
              <View style={styles.editorTitleCopy}>
                <Text style={styles.editorTitle}>{dateLabel}</Text>
              </View>
              <Pressable
                accessibilityLabel="Close weight editor"
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => {
                  send(BodyWeightEditorEvents.Close());
                }}
                style={({ pressed }) => [
                  styles.editorCloseButton,
                  pressed && !disabled ? styles.editorCloseButtonPressed : null,
                  disabled ? styles.editorCloseButtonDisabled : null,
                ]}
              >
                <X color={color.textMuted} size={18} strokeWidth={3} />
              </Pressable>
            </View>
            {snapshot.value.message === null ? null : (
              <Notice message={snapshot.value.message} tone="neutral" />
            )}
            <NumberField
              accessibilityLabel="Weight in kilograms"
              autoFocus
              editable={!disabled}
              key={`${dateKey}-open`}
              onChangeText={(value) => {
                send(BodyWeightEditorEvents.ChangeWeight({ value }));
              }}
              placeholder="82.4"
              rightElement={<Text style={styles.unitText}>kg</Text>}
              selectTextOnFocus
              value={snapshot.value.weightInput}
            />
            <View style={styles.editorActions}>
              <Button
                disabled={disabled || !hasEntry}
                icon={Trash2}
                loading={deleting}
                onPress={() => {
                  send(BodyWeightEditorEvents.DeleteWeight());
                }}
                style={styles.editorAction}
                variant="danger"
              >
                Delete
              </Button>
              <Button
                disabled={disabled}
                icon={Save}
                loading={saving}
                onPress={() => {
                  send(BodyWeightEditorEvents.Save());
                }}
                style={styles.editorAction}
              >
                {hasEntry ? "Update" : "Save"}
              </Button>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

function BodyWeightImportDialog({
  importer,
}: {
  readonly importer: AtomMachine.ChildMachineAtom<
    typeof BodyWeightImporterChild
  >;
}) {
  const [importerSnapshot, send] = useChildMachine(importer);

  if (Option.isNone(importerSnapshot)) {
    return null;
  }

  const snapshot = importerSnapshot.value;
  const importing = BodyWeightImporterStates.matches(snapshot, "Submitting");
  const disabled = importing;
  const canImport = snapshot.value.input.trim().length > 0;

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        if (!disabled) {
          send(BodyWeightImporterEvents.Close());
        }
      }}
      transparent
      visible
    >
      <Pressable
        accessible={false}
        accessibilityLabel="Close weight importer"
        accessibilityRole="button"
        disabled={disabled}
        onPress={() => {
          send(BodyWeightImporterEvents.Close());
        }}
        style={styles.editorBackdrop}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.editorKeyboardAvoiding}
        >
          <View
            style={[styles.editorDialog, styles.editorDialogScrollable]}
            onStartShouldSetResponder={() => true}
          >
            <ScrollView
              contentContainerStyle={styles.editorDialogContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              style={styles.editorDialogScroll}
            >
              <View style={styles.editorHeader}>
                <View style={styles.editorTitleCopy}>
                  <Text style={styles.editorTitle}>Import weights</Text>
                </View>
                <Pressable
                  accessibilityLabel="Close weight importer"
                  accessibilityRole="button"
                  disabled={disabled}
                  onPress={() => {
                    send(BodyWeightImporterEvents.Close());
                  }}
                  style={({ pressed }) => [
                    styles.editorCloseButton,
                    pressed && !disabled
                      ? styles.editorCloseButtonPressed
                      : null,
                    disabled ? styles.editorCloseButtonDisabled : null,
                  ]}
                >
                  <X color={color.textMuted} size={18} strokeWidth={3} />
                </Pressable>
              </View>
              {snapshot.value.message === null ? null : (
                <Notice message={snapshot.value.message} tone="danger" />
              )}
              <TextArea
                accessibilityLabel="Weight import rows"
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
                editable={!disabled}
                helperText="Use one date and weight per line."
                inputStyle={styles.importTextAreaInput}
                key="weight-import-open"
                onChangeText={(value) => {
                  send(BodyWeightImporterEvents.ChangeImportInput({ value }));
                }}
                placeholder={"26-06-26 77.40\n26-06-23 77.40"}
                scrollEnabled
                value={snapshot.value.input}
              />
              <View style={styles.editorActions}>
                <Button
                  disabled={disabled || !canImport}
                  icon={Upload}
                  loading={importing}
                  onPress={() => {
                    send(BodyWeightImporterEvents.ImportWeights());
                  }}
                  style={styles.editorAction}
                >
                  Import
                </Button>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

function BodyWeightTrend({
  chartKind,
  controls,
  report,
}: {
  readonly chartKind: BodyWeightChartKind;
  readonly controls: ReactNode;
  readonly report: BodyWeightReportRange;
}) {
  const chart = BodyWeightChartDataModel.make({ report });
  const { state: pressState, isActive: isPressActive } = useChartPressState({
    x: 0,
    y: {
      change: 0,
      changeDown: 0,
      changeUp: 0,
      estimate: 0,
      normalRaw: 0,
      outlierRaw: 0,
      stable: 0,
      trend: 0,
    },
  });
  const activeDomain =
    chartKind === "trend" ? chart.trendDomain : chart.changeDomain;
  const scaleValueOffset =
    chartKind === "change" && chart.averageReference !== null
      ? chart.averageReference.value
      : 0;
  const scaleSteps = trendChartScaleSteps(activeDomain);
  const latestTrendPoint = report.trendPoints.at(-1);
  const trendStart = report.trendStart;
  const trendChange =
    trendStart === null ||
    latestTrendPoint === undefined ||
    report.cleanedEntries.length < 2
      ? null
      : latestTrendPoint.weightKilograms - trendStart.weightKilograms;
  const progressDayCount =
    trendStart === null || latestTrendPoint === undefined
      ? 0
      : _dateKeyToDayIndex({ dateKey: latestTrendPoint.dateKey }) -
        _dateKeyToDayIndex({ dateKey: trendStart.dateKey });
  const latestEntry = report.latestEntry;

  if (!Array.isReadonlyArrayNonEmpty(report.entries)) {
    return (
      <View style={styles.trendBlock}>
        <View style={trendChartStyles.hero}>
          <BigValue tone="muted" unit="" value="–" />
          <Text style={trendChartStyles.heroCaption}>
            No weigh-ins in this range.
          </Text>
        </View>
        <View style={trendChartStyles.controls}>{controls}</View>
      </View>
    );
  }

  return (
    <View style={styles.trendBlock}>
      <ChartSelection pressState={pressState}>
        {(dayIndex) => {
          const point =
            dayIndex === null
              ? undefined
              : chart.data.find((datum) => datum.dayIndex === dayIndex);

          if (point === undefined) {
            return (
              <View style={trendChartStyles.hero}>
                <View style={trendChartStyles.heroRow}>
                  {latestTrendPoint === undefined ? (
                    <BigValue tone="muted" unit="" value="–" />
                  ) : (
                    <BigValue
                      accessibilityLabel={`Smoothed trend ${formatKilograms({ value: latestTrendPoint.weightKilograms })} kilograms`}
                      unit="kg"
                      value={formatKilograms({
                        value: latestTrendPoint.weightKilograms,
                      })}
                    />
                  )}
                  {trendChange === null ? null : (
                    <WeightDelta
                      label={`${formatSignedKilograms({ value: trendChange })} kg in ${progressDayCount} ${progressDayCount === 1 ? "day" : "days"}`}
                      valueKilograms={trendChange}
                    />
                  )}
                </View>
                <Text style={trendChartStyles.heroCaption}>
                  {[
                    latestTrendPoint === undefined
                      ? null
                      : `Trend on ${formatChartLongDate(latestTrendPoint.dateKey)}`,
                    latestEntry === null
                      ? null
                      : `last weigh-in ${_formatPreciseKilograms({ value: latestEntry.weightKilograms })}\u00a0kg${latestEntry.dateKey === latestTrendPoint?.dateKey ? "" : ` on ${formatChartLongDate(latestEntry.dateKey)}`}`,
                    report.weightedWeightKilograms === null
                      ? null
                      : `14-day average ${_formatPreciseKilograms({ value: report.weightedWeightKilograms })}\u00a0kg`,
                  ]
                    .filter((part): part is string => part !== null)
                    .join(" · ")}
                </Text>
              </View>
            );
          }

          const shown = point.entryWeight ?? point.trend;

          return (
            <View style={trendChartStyles.hero}>
              <View style={trendChartStyles.heroRow}>
                <BigValue
                  tone={point.entryWeight === null ? "muted" : "default"}
                  unit={shown === null ? "" : "kg"}
                  value={
                    shown === null
                      ? "–"
                      : _formatPreciseKilograms({ value: shown })
                  }
                />
                {chartKind === "change" && point.change !== null ? (
                  <Text
                    style={[
                      trendChartStyles.heroDelta,
                      point.change > 0
                        ? trendChartStyles.heroDeltaOver
                        : trendChartStyles.heroDeltaUnder,
                    ]}
                  >
                    {`${formatSignedKilograms({ value: point.change })} kg vs average`}
                  </Text>
                ) : null}
              </View>
              <Text style={trendChartStyles.heroCaption}>
                {[
                  formatChartLongDate(point.dateKey),
                  point.entryWeight === null
                    ? "no weigh-in, trend shown"
                    : point.isOutlier
                      ? "outlier, left out of the trend"
                      : null,
                  point.entryWeight === null || point.trend === null
                    ? null
                    : `trend ${_formatPreciseKilograms({ value: point.trend })}\u00a0kg`,
                  point.stable === null
                    ? null
                    : `14-day average ${_formatPreciseKilograms({ value: point.stable })}\u00a0kg`,
                ]
                  .filter((part): part is string => part !== null)
                  .join(" · ")}
              </Text>
            </View>
          );
        }}
      </ChartSelection>
      <View
        accessibilityLabel={`Weight ${chartKind === "trend" ? "trend" : "compared with the weighted average"} from ${formatChartLongDate(chart.startDateKey)} to ${formatChartLongDate(chart.endDateKey)}. Touch and drag across the chart for a day's exact value.`}
        accessible
        style={trendChartStyles.canvas}
      >
        <CartesianChart
          chartPressConfig={trendChartPressConfig}
          chartPressState={pressState}
          data={chart.data}
          domain={{ y: [activeDomain[0], activeDomain[1]] }}
          domainPadding={{ left: 8, right: 8 }}
          frame={{
            lineColor: color.transparent,
            lineWidth: { bottom: 0, left: 0, right: 0, top: 0 },
          }}
          padding={trendChartLayout.padding}
          xKey="dayIndex"
          yKeys={[
            "change",
            "changeDown",
            "changeUp",
            "estimate",
            "normalRaw",
            "outlierRaw",
            "stable",
            "trend",
          ]}
        >
          {({ chartBounds, points, yScale }) => (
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
                  <Area
                    connectMissingData={false}
                    curveType="natural"
                    opacity={chartColor.areaOpacity}
                    points={points.trend}
                    y0={chartBounds.bottom}
                  >
                    <LinearGradient
                      colors={[color.cool, color.bg]}
                      end={vec(0, chartBounds.bottom)}
                      start={vec(0, chartBounds.top)}
                    />
                  </Area>
                  <Line
                    color={color.textMuted}
                    connectMissingData={false}
                    curveType="natural"
                    opacity={0.7}
                    points={points.stable}
                    strokeCap="round"
                    strokeWidth={1.5}
                  >
                    <DashPathEffect intervals={[5, 4]} />
                  </Line>
                  <Scatter
                    color={color.textMuted}
                    points={points.normalRaw}
                    radius={3.5}
                  />
                  <Scatter
                    color={color.warm}
                    points={points.outlierRaw}
                    radius={4}
                  />
                  <Line
                    color={color.cool}
                    connectMissingData={false}
                    curveType="natural"
                    points={points.trend}
                    strokeCap="round"
                    strokeJoin="round"
                    strokeWidth={3}
                  />
                </>
              ) : (
                <>
                  <SkiaRect
                    color={color.textMuted}
                    height={1}
                    width={chartBounds.right - chartBounds.left}
                    x={chartBounds.left}
                    y={yScale(0)}
                  />
                  <Bar
                    chartBounds={chartBounds}
                    color={color.cool}
                    innerPadding={0.32}
                    points={points.changeDown}
                    roundedCorners={{ topLeft: 3, topRight: 3 }}
                  />
                  <Bar
                    chartBounds={chartBounds}
                    color={color.warm}
                    innerPadding={0.32}
                    points={points.changeUp}
                    roundedCorners={{ topLeft: 3, topRight: 3 }}
                  />
                </>
              )}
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
                    color={chartKind === "trend" ? color.cool : color.text}
                    cx={pressState.x.position}
                    cy={
                      chartKind === "trend"
                        ? pressState.y.trend.position
                        : pressState.y.change.position
                    }
                    r={5}
                  />
                </>
              ) : null}
            </>
          )}
        </CartesianChart>
        <ChartScaleLabels
          steps={scaleSteps.map((step) => ({
            label: formatNumber({
              maximumFractionDigits: 1,
              minimumFractionDigits: 1,
              value: step.value + scaleValueOffset,
            }),
            top: step.top,
          }))}
        />
      </View>
      <ChartAxis
        endDateKey={chart.endDateKey}
        pressState={pressState}
        startDateKey={chart.startDateKey}
      />
      <View style={trendChartStyles.legend}>
        {chartKind === "trend" ? (
          <>
            <ChartLegendItem
              color={color.textMuted}
              dot
              label={`${report.entries.length} ${report.entries.length === 1 ? "weigh-in" : "weigh-ins"}`}
            />
            <ChartLegendItem color={color.cool} label="Smoothed trend" />
            <ChartLegendItem
              color={color.textMuted}
              dashed
              label="14-day average"
            />
            {Array.isReadonlyArrayNonEmpty(report.outliers) ? (
              <ChartLegendItem color={color.warm} dot label="Outlier" />
            ) : null}
          </>
        ) : (
          <>
            <ChartLegendItem color={color.cool} label="Below average" />
            <ChartLegendItem color={color.warm} label="Above average" />
          </>
        )}
      </View>
      <Text style={trendChartStyles.hint}>
        Touch and hold the chart to read a day.
      </Text>
      <View style={trendChartStyles.controls}>{controls}</View>
      {Array.isReadonlyArrayNonEmpty(report.insights) ? (
        <View style={styles.insightList}>
          {report.insights.map((insight) => (
            <Text key={insight.id} style={styles.insightText}>
              {insight.parts.map((part, index) => (
                <Text
                  key={`${insight.id}-${index}`}
                  style={
                    part.tone === "highlight"
                      ? styles.insightHighlightText
                      : undefined
                  }
                >
                  {part.text}
                </Text>
              ))}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const CalendarWeekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const CalendarMonthModel = {
  make({
    dateKey,
    entries,
  }: {
    readonly dateKey: Domain.DateKey;
    readonly entries: readonly Domain.BodyWeightEntry[];
  }) {
    const displayedDate = BodyWeightCalendarDates.dateFromDateKey({ dateKey });
    const monthIndex = displayedDate.getMonth();
    const firstOfMonth = new Date(displayedDate.getFullYear(), monthIndex, 1);
    const gridStartDate = new Date(
      displayedDate.getFullYear(),
      monthIndex,
      1 - firstOfMonth.getDay()
    );
    const totalCellCount = 42;
    const today = todayDateKey();
    const cells = globalThis.Array.from(
      { length: totalCellCount },
      (_, index) => {
        const cellDate = new Date(
          gridStartDate.getFullYear(),
          gridStartDate.getMonth(),
          gridStartDate.getDate() + index
        );
        const cellDateKey = BodyWeightCalendarDates.dateKeyFromDate({
          date: cellDate,
          fallbackDateKey: dateKey,
        });
        const isCurrentMonth = cellDate.getMonth() === monthIndex;
        const entry = isCurrentMonth
          ? findBodyWeightEntryForDateKey({
              dateKey: cellDateKey,
              entries,
            })
          : null;
        const weightLabel =
          entry === null
            ? null
            : formatNumber({
                maximumFractionDigits: 2,
                minimumFractionDigits: 2,
                value: entry.weightKilograms,
              });
        const fullDateLabel = new Intl.DateTimeFormat("en-US", {
          day: "numeric",
          month: "long",
          weekday: "long",
          year: "numeric",
        }).format(cellDate);
        const accessibilityLabel =
          weightLabel === null
            ? `${fullDateLabel}, no weight`
            : `${fullDateLabel}, ${weightLabel} kg`;

        return {
          accessibilityLabel,
          dateKey: cellDateKey,
          dayLabel: String(cellDate.getDate()),
          isCurrentMonth,
          isSelected: cellDateKey === dateKey,
          isToday: cellDateKey === today,
          weightLabel,
          weightKilograms: entry?.weightKilograms ?? null,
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
    const date = BodyWeightCalendarDates.dateFromDateKey({ dateKey });

    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(date);
  },
};

const BodyWeightChartDataModel = {
  make({ report }: { readonly report: BodyWeightReportRange }) {
    const dateKeys = [
      ...report.entries.map((entry) => entry.dateKey),
      ...report.trendPoints.map((point) => point.dateKey),
      ...report.stableTrendPoints.map((point) => point.dateKey),
    ]
      .filter((dateKey, index, values) => values.indexOf(dateKey) === index)
      .sort();
    const startDateKey = dateKeys[0] ?? report.startDateKey;
    const endDateKey = dateKeys.at(-1) ?? report.endDateKey;
    const latestStableTrendPoint = report.stableTrendPoints.at(-1) ?? null;
    const averageReference =
      report.weightedWeightKilograms === null
        ? latestStableTrendPoint === null
          ? null
          : {
              value: latestStableTrendPoint.weightKilograms,
            }
        : {
            value: report.weightedWeightKilograms,
          };
    const data = dateKeys.map((dateKey) => {
      const entry = report.entries.find(
        (candidate) => candidate.dateKey === dateKey
      );
      const trendPoint = report.trendPoints.find(
        (candidate) => candidate.dateKey === dateKey
      );
      const stablePoint = report.stableTrendPoints.find(
        (candidate) => candidate.dateKey === dateKey
      );
      const isOutlier = report.outliers.some(
        (outlier) => outlier.entry.dateKey === dateKey
      );
      const trend = trendPoint?.weightKilograms ?? null;
      const stable = stablePoint?.weightKilograms ?? null;
      const comparisonWeight = entry?.weightKilograms ?? null;
      const change =
        comparisonWeight === null || averageReference === null
          ? null
          : comparisonWeight - averageReference.value;
      return {
        change,
        changeDown: change !== null && change < 0 ? change : null,
        changeUp: change !== null && change >= 0 ? change : null,
        dateKey,
        dayIndex: _dateKeyToDayIndex({ dateKey }),
        entryWeight: comparisonWeight,
        estimate: report.weightedWeightKilograms,
        isOutlier,
        normalRaw:
          entry === undefined || isOutlier ? null : entry.weightKilograms,
        outlierRaw:
          entry === undefined || !isOutlier ? null : entry.weightKilograms,
        stable,
        trend,
      };
    });
    const allWeights = [
      ...report.entries.map((entry) => entry.weightKilograms),
      ...report.trendPoints.map((point) => point.weightKilograms),
      ...report.stableTrendPoints.map((point) => point.weightKilograms),
      ...(report.weightedWeightKilograms === null
        ? []
        : [report.weightedWeightKilograms]),
    ];
    const minimumWeight = Array.isReadonlyArrayNonEmpty(allWeights)
      ? Math.min(...allWeights)
      : 0;
    const maximumWeight = Array.isReadonlyArrayNonEmpty(allWeights)
      ? Math.max(...allWeights)
      : 0;
    const trendPadding = Math.max(0.5, (maximumWeight - minimumWeight) * 0.15);
    const changes = data.map((point) => point.change ?? 0);
    const minimumChange = Math.min(0, ...changes);
    const maximumChange = Math.max(0, ...changes);
    const changeRange = maximumChange - minimumChange;
    const changePadding = Math.max(0.1, changeRange * 0.12);
    const rawChangeDomain: [number, number] =
      changeRange === 0
        ? [-0.25, 0.25]
        : [minimumChange - changePadding, maximumChange + changePadding];
    const changeDomain = niceLinearDomain({ domain: rawChangeDomain });
    const trendDomain = niceLinearDomain({
      domain: [minimumWeight - trendPadding, maximumWeight + trendPadding],
    });

    return {
      averageReference,
      changeDomain,
      data,
      endDateKey,
      startDateKey,
      trendDomain,
    };
  },
};

function _dateKeyToDayIndex({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  const [yearString, monthString, dayString] = dateKey.split("-");
  const year = Number(yearString);
  const month = Number(monthString);
  const day = Number(dayString);

  return Math.floor(Date.UTC(year, month - 1, day, 12) / 86_400_000);
}

function _formatPreciseKilograms({ value }: { readonly value: number }) {
  return formatNumber({
    maximumFractionDigits: 2,
    minimumFractionDigits: 1,
    value,
  });
}

const styles = StyleSheet.create({
  centered: {
    minHeight: trendChartLayout.height,
    justifyContent: "center",
  },
  failureStack: {
    gap: spacing.lg,
    paddingVertical: spacing.lg,
  },
  stack: {
    gap: spacing.section,
    marginTop: spacing.xs,
  },
  trendBlock: {
    gap: spacing.md,
  },
  insightList: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  insightText: {
    ...textStyle.small,
  },
  insightHighlightText: {
    color: color.text,
    fontWeight: tokens.type.weight.semibold,
  },
  section: {
    gap: spacing.xs,
    borderTopColor: color.rule,
    borderTopWidth: 1,
    paddingTop: spacing.lg,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  sectionTitle: {
    ...textStyle.heading,
  },
  emptyText: {
    ...textStyle.small,
    paddingVertical: spacing.lg,
  },
  weighIn: {
    minHeight: layout.minTapTarget + spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  weighInDivider: {
    borderTopColor: color.rule,
    borderTopWidth: 1,
  },
  weighInDate: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
  },
  weighInOutlier: {
    ...textStyle.caption,
    color: color.warm,
  },
  weighInValue: {
    ...textStyle.bodyStrong,
    fontVariant: ["tabular-nums"],
  },
  weighInMore: {
    ...textStyle.caption,
    paddingTop: spacing.sm,
  },
  pressed: {
    opacity: 0.72,
  },
  calendarSection: {
    gap: spacing.sm,
    borderTopColor: color.rule,
    borderTopWidth: 1,
    paddingTop: spacing.lg,
  },
  monthNavigator: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  monthText: {
    ...textStyle.heading,
    minWidth: 0,
    flexShrink: 1,
  },
  monthControls: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  calendarBody: {
    gap: spacing.xs,
  },
  weekdayRow: {
    flexDirection: "row",
    gap: spacing.xxs,
  },
  weekdayText: {
    ...textStyle.caption,
    minWidth: 0,
    flex: 1,
    paddingVertical: spacing.xs,
    textAlign: "center",
  },
  calendarGrid: {
    gap: spacing.xxs,
  },
  calendarWeekRow: {
    flexDirection: "row",
    gap: spacing.xxs,
  },
  calendarCell: {
    minWidth: 0,
    minHeight: layout.minTapTarget + spacing.md,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xxs,
  },
  calendarCellOutside: {
    opacity: 0.25,
  },
  calendarCellToday: {
    borderColor: color.accent,
    borderWidth: 1,
  },
  calendarDayText: {
    ...textStyle.caption,
    color: color.textMuted,
    fontVariant: ["tabular-nums"],
  },
  calendarWeightText: {
    ...textStyle.caption,
    color: color.text,
    fontVariant: ["tabular-nums"],
    fontWeight: tokens.type.weight.semibold,
  },
  calendarFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  calendarLegend: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  calendarLegendText: {
    ...textStyle.caption,
    fontVariant: ["tabular-nums"],
  },
  calendarLegendSwatches: {
    flexDirection: "row",
    gap: spacing.xxs,
  },
  calendarSwatch: {
    width: spacing.md,
    height: spacing.md,
    borderRadius: radius.xs,
  },
  editorBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: color.overlay,
  },
  editorKeyboardAvoiding: {
    width: "100%",
  },
  editorDialog: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    borderWidth: 1,
    borderColor: color.sheetBorder,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: color.sheet,
  },
  editorDialogContent: {
    gap: spacing.md,
  },
  editorDialogScrollable: {
    maxHeight: "88%",
  },
  editorDialogScroll: {
    flexShrink: 1,
  },
  editorHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  editorTitleCopy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  editorTitle: {
    color: color.text,
    fontSize: tokens.type.size.lg,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.lg,
  },
  editorCloseButton: {
    width: 28,
    height: 28,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  editorCloseButtonPressed: {
    opacity: 0.86,
  },
  editorCloseButtonDisabled: {
    opacity: 0.5,
  },
  editorActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  editorAction: {
    minWidth: 0,
    flex: 1,
  },
  importTextAreaInput: {
    maxHeight: 180,
  },
  unitText: {
    color: color.textMuted,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.md,
  },
});
