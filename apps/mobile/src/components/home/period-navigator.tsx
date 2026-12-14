import { DateGrid } from "@/components/ui/date-grid";
import { PeriodHeader, type PeriodStep } from "@/components/ui/period-header";
import { Row } from "@/components/ui/row";
import { Sheet } from "@/components/ui/sheet";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import { shiftMonthStart, todayDateKey } from "@/lib/date-keys";
import { type HomePeriod, openHomePeriod } from "@/lib/home-navigation";
import {
  PeriodMenuEvents,
  PeriodMenuMachine,
  PeriodMenuStates,
} from "@/machines/period-menu-machine";
import { color, spacing } from "@/theme/tokens";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Option } from "effect";
import { Check } from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

const views = [
  { detail: "Selected date", label: "Day", period: "today" },
  { detail: "Monday to Sunday", label: "Week", period: "week" },
  { detail: "Last 30, 90 or 365 days", label: "Month", period: "month" },
] as const satisfies readonly {
  readonly detail: string;
  readonly label: string;
  readonly period: HomePeriod;
}[];

export function PeriodNavigator({
  anchorDateKey,
  detail,
  next,
  onShowDate,
  period,
  previous,
  title,
  trailing,
}: {
  readonly anchorDateKey: string;
  readonly detail?: string;
  readonly next?: PeriodStep;
  readonly onShowDate?: (dateKey: string) => void;
  readonly period: HomePeriod;
  readonly previous?: PeriodStep;
  readonly title: string;
  readonly trailing?: ReactNode;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(PeriodMenuMachine)
  );
  const monthOffset = PeriodMenuStates.get(snapshot, "Calendar").pipe(
    Option.map(({ monthOffset }) => monthOffset),
    Option.getOrNull
  );
  const close = (
    <TextAction
      label="Close"
      onPress={() => {
        send(PeriodMenuEvents.Close());
      }}
    />
  );

  return (
    <>
      <PeriodHeader
        detail={detail}
        next={next}
        onPressTitle={() => {
          send(PeriodMenuEvents.Open());
        }}
        previous={previous}
        title={title}
        trailing={trailing}
      />
      <Sheet
        dismissLabel="Close the view menu"
        onDismiss={() => {
          send(PeriodMenuEvents.Close());
        }}
        title={monthOffset === null ? "View" : "Choose a date"}
        trailing={close}
        visible={!PeriodMenuStates.matches(snapshot, "Closed")}
      >
        {monthOffset === null ? (
          <View>
            {views.map((view, index) => (
              <Row
                accessibilityLabel={`${view.label}, ${view.detail}`}
                chevron="none"
                detail={view.detail}
                divider={index > 0}
                key={view.period}
                onPress={() => {
                  send(PeriodMenuEvents.Close());
                  if (view.period !== period) {
                    openHomePeriod({ anchorDateKey, period: view.period });
                  }
                }}
                title={view.label}
                trailing={
                  view.period === period ? (
                    <Check color={color.accent} size={20} strokeWidth={2.2} />
                  ) : undefined
                }
              />
            ))}
            <View style={styles.shortcuts}>
              <Row
                divider={false}
                onPress={() => {
                  send(PeriodMenuEvents.Close());
                  if (onShowDate === undefined) {
                    openHomePeriod({ anchorDateKey: todayDateKey(), period });
                    return;
                  }
                  onShowDate(todayDateKey());
                }}
                title="Go to today"
              />
              <Row
                divider
                onPress={() => {
                  send(PeriodMenuEvents.ChooseDate());
                }}
                title="Choose a date"
              />
            </View>
          </View>
        ) : (
          <DateGrid
            monthStartDateKey={shiftMonthStart({
              dateKey: anchorDateKey,
              months: monthOffset,
            })}
            onNextMonth={() => {
              send(PeriodMenuEvents.NextMonth());
            }}
            onPreviousMonth={() => {
              send(PeriodMenuEvents.PreviousMonth());
            }}
            onSelect={(dateKey) => {
              send(PeriodMenuEvents.Close());
              if (onShowDate !== undefined && period !== "month") {
                onShowDate(dateKey);
                return;
              }
              openHomePeriod({
                anchorDateKey: dateKey,
                period: period === "month" ? "today" : period,
              });
            }}
            selectedDateKey={anchorDateKey}
            todayDateKey={todayDateKey()}
          />
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  shortcuts: {
    marginTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
});
