import { SegmentedControl } from "@/components/ui/segmented-control";
import { type HomePeriod, openHomePeriod } from "@/lib/home-navigation";

const periods = [
  { label: "Today", value: "today" },
  { label: "Week", value: "week" },
  { label: "Month", value: "month" },
] as const satisfies readonly {
  readonly label: string;
  readonly value: HomePeriod;
}[];

export function PeriodSwitch({
  anchorDateKey,
  selected,
}: {
  readonly anchorDateKey: string;
  readonly selected: HomePeriod;
}) {
  return (
    <SegmentedControl
      onSelect={(period) => {
        openHomePeriod({ anchorDateKey, period });
      }}
      options={periods}
      selected={selected}
    />
  );
}
