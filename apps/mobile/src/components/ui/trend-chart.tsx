import {
  ChartSelection,
  type ChartSelectionPressState,
} from "@/components/ui/chart-date-label";
import { radius, spacing, textStyle, tokens, color } from "@/theme/tokens";
import {
  chartShortDateFormatter,
  formatChartShortDate,
  trendChartLayout,
} from "@/lib/trend-chart";
import { StyleSheet, Text, View } from "react-native";

export function ChartScaleLabels({
  steps,
}: {
  readonly steps: readonly { readonly label: string; readonly top: number }[];
}) {
  return (
    <View pointerEvents="none" style={trendChartStyles.plotOverlay}>
      {steps.map((step) => (
        <Text
          key={step.top}
          maxFontSizeMultiplier={1.2}
          numberOfLines={1}
          style={[trendChartStyles.scale, { top: step.top - spacing.sm }]}
        >
          {step.label}
        </Text>
      ))}
    </View>
  );
}

export function ChartAxis({
  endDateKey,
  pressState,
  startDateKey,
}: {
  readonly endDateKey: string;
  readonly pressState: ChartSelectionPressState;
  readonly startDateKey: string;
}) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={trendChartStyles.axis}
    >
      <Text style={trendChartStyles.axisLabel}>
        {formatChartShortDate(startDateKey)}
      </Text>
      <ChartSelection pressState={pressState}>
        {(dayIndex) =>
          dayIndex === null ? null : (
            <Text
              style={[trendChartStyles.axisLabel, trendChartStyles.axisActive]}
            >
              {chartShortDateFormatter.format(new Date(dayIndex * 86_400_000))}
            </Text>
          )
        }
      </ChartSelection>
      <Text style={trendChartStyles.axisLabel}>
        {formatChartShortDate(endDateKey)}
      </Text>
    </View>
  );
}

export function ChartLegendItem({
  color: legendColor,
  dashed = false,
  dot = false,
  label,
}: {
  readonly color: string;
  readonly dashed?: boolean;
  readonly dot?: boolean;
  readonly label: string;
}) {
  return (
    <View style={trendChartStyles.legendItem}>
      <View
        style={
          dashed
            ? [trendChartStyles.legendDash, { borderColor: legendColor }]
            : dot
              ? [trendChartStyles.legendDot, { backgroundColor: legendColor }]
              : [trendChartStyles.legendMark, { backgroundColor: legendColor }]
        }
      />
      <Text style={trendChartStyles.legendLabel}>{label}</Text>
    </View>
  );
}

export const trendChartStyles = StyleSheet.create({
  hero: {
    minHeight: tokens.type.lineHeight.hero + tokens.type.lineHeight.caption * 2,
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  heroDelta: {
    ...textStyle.bodyStrong,
    fontVariant: ["tabular-nums"],
  },
  heroDeltaOver: {
    color: color.warm,
  },
  heroDeltaUnder: {
    color: color.cool,
  },
  heroCaption: {
    ...textStyle.small,
    fontVariant: ["tabular-nums"],
  },
  canvas: {
    position: "relative",
    height: trendChartLayout.height,
  },
  plotOverlay: {
    ...StyleSheet.absoluteFill,
  },
  scale: {
    ...textStyle.caption,
    position: "absolute",
    right: 0,
    width: trendChartLayout.padding.right - spacing.xs,
    fontSize: tokens.type.size.xs,
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  axis: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingRight: trendChartLayout.padding.right,
  },
  axisLabel: {
    ...textStyle.caption,
    fontVariant: ["tabular-nums"],
  },
  axisActive: {
    color: color.text,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.lg,
    rowGap: spacing.xs,
    marginTop: spacing.xs,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  legendMark: {
    width: spacing.md,
    height: 3,
    borderRadius: radius.pill,
  },
  legendDot: {
    width: spacing.sm,
    height: spacing.sm,
    borderRadius: radius.pill,
  },
  legendDash: {
    width: spacing.lg,
    borderTopWidth: 2,
    borderStyle: "dashed",
  },
  legendLabel: {
    ...textStyle.caption,
  },
  hint: {
    ...textStyle.caption,
    color: color.textSubtle,
  },
  controls: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
