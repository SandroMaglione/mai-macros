import { MonthPeriodRoute } from "@/components/home/month-period-view";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { todayDateKey } from "@/lib/date-keys";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";

const MonthRouteParams = Schema.Struct({
  dateKey: Schema.optionalKey(Domain.DateKey),
});

export default function MonthScreen() {
  const anchorDateKey = useSchemaLocalSearchParams(MonthRouteParams).pipe(
    Option.flatMap(({ dateKey }) => Option.fromUndefinedOr(dateKey)),
    Option.orElse(() => Schema.decodeOption(Domain.DateKey)(todayDateKey()))
  );

  return Option.match(anchorDateKey, {
    onNone: () => null,
    onSome: (dateKey) => (
      <MonthPeriodRoute anchorDateKey={dateKey} key={dateKey} />
    ),
  });
}
