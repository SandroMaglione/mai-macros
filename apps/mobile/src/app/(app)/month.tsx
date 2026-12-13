import { MonthPeriodRoute } from "@/components/home/month-period-view";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { todayDateKey } from "@/lib/date-keys";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";

const MonthRouteParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function MonthScreen() {
  const dateKey = useSchemaLocalSearchParams(MonthRouteParams).pipe(
    Option.flatMap(({ dateKey }) => Option.fromUndefinedOr(dateKey)),
    Option.getOrNull
  );

  return Option.match(Schema.decodeOption(Domain.DateKey)(todayDateKey()), {
    onNone: () => null,
    onSome: (today) => (
      <MonthPeriodRoute dateKey={dateKey} key={dateKey} todayDateKey={today} />
    ),
  });
}
