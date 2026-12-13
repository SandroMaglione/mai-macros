import { router } from "expo-router";
import { Match } from "effect";

import { todayDateKey } from "./date-keys.ts";

export type HomePeriod = "today" | "week" | "month";

export const openHomePeriod = ({
  anchorDateKey,
  period,
}: {
  readonly anchorDateKey: string;
  readonly period: HomePeriod;
}) =>
  Match.value(period).pipe(
    Match.when("today", () => {
      if (anchorDateKey === todayDateKey()) {
        router.replace("/");
        return;
      }

      router.replace({
        pathname: "/days/[dateKey]",
        params: { dateKey: anchorDateKey },
      });
    }),
    Match.when("week", () => {
      router.replace(
        anchorDateKey === todayDateKey()
          ? "/week"
          : { pathname: "/week", params: { dateKey: anchorDateKey } }
      );
    }),
    Match.when("month", () => {
      router.replace(
        anchorDateKey === todayDateKey()
          ? "/month"
          : { pathname: "/month", params: { dateKey: anchorDateKey } }
      );
    }),
    Match.exhaustive
  );

export type PeriodOrigin = "Week" | "Month";

export const openPeriodDetails = ({
  endDateKey,
  from,
  startDateKey,
  tab,
}: {
  readonly endDateKey: string;
  readonly from: PeriodOrigin;
  readonly startDateKey: string;
  readonly tab: "nutrition" | "weight";
}) => {
  router.push({
    pathname: "/insights",
    params: { endDateKey, from, startDateKey, tab },
  });
};

export const openMaintenance = ({
  rangeDayCount,
}: {
  readonly rangeDayCount: number;
}) => {
  router.push({
    pathname: "/maintenance",
    params: { rangeDayCount: String(rangeDayCount) },
  });
};

export const openDay = ({ dateKey }: { readonly dateKey: string }) => {
  router.push({ pathname: "/days/[dateKey]", params: { dateKey } });
};
