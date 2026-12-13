export const trendChartLayout = {
  height: 220,
  padding: { bottom: 8, left: 2, right: 40, top: 10 },
} as const;

export const trendChartPressConfig = {
  pan: {
    activateAfterLongPress: 80,
    failOffsetY: [-12, 12],
  },
} as const;

export const chartShortDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const longDateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
  weekday: "short",
});

export const formatChartShortDate = (dateKey: string) =>
  chartShortDateFormatter.format(new Date(`${dateKey}T12:00:00Z`));

export const formatChartLongDate = (dateKey: string) =>
  longDateFormatter.format(new Date(`${dateKey}T12:00:00Z`));

export const trendChartScaleSteps = (domain: readonly [number, number]) => {
  const plotHeight =
    trendChartLayout.height -
    trendChartLayout.padding.top -
    trendChartLayout.padding.bottom;

  return [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    ratio,
    top: trendChartLayout.padding.top + (1 - ratio) * plotHeight,
    value: domain[0] + (domain[1] - domain[0]) * ratio,
  }));
};
