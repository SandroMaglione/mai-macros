import { DayTimelineRoute } from "@/components/timeline/day-timeline-view";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { Domain } from "@mai/nutrition";
import { Option, Schema } from "effect";
import { Redirect } from "expo-router";

const DayTimelineRouteParams = Schema.Struct({
  dateKey: Domain.DateKey,
});

export default function DayTimelineScreen() {
  return useSchemaLocalSearchParams(DayTimelineRouteParams).pipe(
    Option.match({
      onNone: () => <Redirect href="/" />,
      onSome: ({ dateKey }) => (
        <DayTimelineRoute dateKey={dateKey} key={dateKey} />
      ),
    })
  );
}
