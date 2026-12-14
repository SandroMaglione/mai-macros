import { WeightSheet } from "@/components/body-weight/weight-sheet";
import { MetricChip } from "@/components/ui/metric-chip";
import { useMachine } from "@/hooks/use-machine";
import { formatNumber } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  DailyBodyWeightEvents,
  DailyBodyWeightMachine,
  DailyBodyWeightStates,
} from "@/machines/daily-body-weight-machine";
import type * as Domain from "@mai/nutrition/domain";
import { Plus, Weight } from "lucide-react-native";
import type { StyleProp, ViewStyle } from "react-native";

export function DayWeightChip({
  dateKey,
  style,
}: {
  readonly dateKey: Domain.DateKey;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(DailyBodyWeightMachine, { dateKey })
  );
  const { entry, message, previousEntry, weightInput } = snapshot.value;
  const saving = DailyBodyWeightStates.matches(snapshot, "Saving");
  const deleting = DailyBodyWeightStates.matches(snapshot, "Deleting");
  const sheetOpen =
    DailyBodyWeightStates.matches(snapshot, "Editing") || saving || deleting;
  const amount =
    entry === null
      ? null
      : formatNumber({
          maximumFractionDigits: 2,
          value: entry.weightKilograms,
        });

  if (DailyBodyWeightStates.matches(snapshot, "Loading")) {
    return (
      <MetricChip
        accessibilityLabel="Weight loading"
        icon={Weight}
        label="Weight"
        style={style}
        tone="warm"
      />
    );
  }

  if (DailyBodyWeightStates.matches(snapshot, "Failed")) {
    return (
      <MetricChip
        accessibilityHint={message ?? "Could not load the weight for this day."}
        accessibilityLabel="Weight unavailable, try again"
        icon={Weight}
        label="Weight · Retry"
        onPress={() => {
          send(DailyBodyWeightEvents.Retry());
        }}
        style={style}
        tone="warm"
      />
    );
  }

  return (
    <>
      <MetricChip
        accessibilityHint={
          amount === null
            ? "Opens a sheet to add the weight for this day"
            : "Opens a sheet to edit the weight for this day"
        }
        accessibilityLabel={
          amount === null ? "Add weight" : `Weight ${amount} kilograms`
        }
        icon={amount === null ? Plus : Weight}
        label={amount === null ? "Add weight" : `${amount} kg`}
        onPress={() => {
          send(DailyBodyWeightEvents.Edit());
        }}
        style={style}
        tone="warm"
      />
      <WeightSheet
        dateKey={dateKey}
        deleting={deleting}
        hasEntry={entry !== null}
        message={message}
        onCancel={() => {
          send(DailyBodyWeightEvents.CancelEdit());
        }}
        onChange={(value) => {
          send(DailyBodyWeightEvents.ChangeWeight({ value }));
        }}
        onDelete={() => {
          send(DailyBodyWeightEvents.DeleteWeight());
        }}
        onSave={() => {
          send(DailyBodyWeightEvents.Save());
        }}
        placeholder={
          previousEntry === null
            ? undefined
            : formatNumber({
                maximumFractionDigits: 2,
                value: previousEntry.weightKilograms,
              })
        }
        saving={saving}
        value={weightInput}
        visible={sheetOpen}
      />
    </>
  );
}
