import { WeekPeriodRoute } from "@/components/home/week-period-view";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { todayDateKey } from "@/lib/date-keys";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";

const WeekRouteParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function WeekScreen() {
  const dateKey = useSchemaLocalSearchParams(WeekRouteParams).pipe(
    Option.flatMap(({ dateKey }) => Option.fromUndefinedOr(dateKey)),
    Option.getOrNull
  );

  return Option.match(Schema.decodeOption(Domain.DateKey)(todayDateKey()), {
    onNone: () => null,
    onSome: (today) => (
      <WeekPeriodRoute dateKey={dateKey} key={dateKey} todayDateKey={today} />
    ),
  });
}
