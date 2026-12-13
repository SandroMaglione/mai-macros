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
      router.replace({ pathname: "/week", params: { dateKey: anchorDateKey } });
    }),
    Match.when("month", () => {
      router.replace({
        pathname: "/month",
        params: { dateKey: anchorDateKey },
      });
    }),
    Match.exhaustive
  );

export const openPeriodDetails = ({
  endDateKey,
  startDateKey,
  tab,
}: {
  readonly endDateKey: string;
  readonly startDateKey: string;
  readonly tab: "nutrition" | "weight";
}) => {
  router.push({
    pathname: "/insights",
    params: { endDateKey, startDateKey, tab },
  });
};

export const openDay = ({ dateKey }: { readonly dateKey: string }) => {
  router.push({ pathname: "/days/[dateKey]", params: { dateKey } });
};
