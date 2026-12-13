import { WeekPeriodRoute } from "@/components/home/week-period-view";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { todayDateKey } from "@/lib/date-keys";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";

const WeekRouteParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function WeekScreen() {
  const anchorDateKey = useSchemaLocalSearchParams(WeekRouteParams).pipe(
    Option.flatMap(({ dateKey }) => Option.fromUndefinedOr(dateKey)),
    Option.orElse(() => Schema.decodeOption(Domain.DateKey)(todayDateKey()))
  );

  return Option.match(anchorDateKey, {
    onNone: () => null,
    onSome: (dateKey) => (
      <WeekPeriodRoute anchorDateKey={dateKey} key={dateKey} />
    ),
  });
}
