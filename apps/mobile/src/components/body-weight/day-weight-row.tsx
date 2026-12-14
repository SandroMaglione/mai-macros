import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { MetricChip } from "@/components/ui/metric-chip";
import { useMachine } from "@/hooks/use-machine";
import { todayDateKey } from "@/lib/date-keys";
import { formatNumber } from "@/lib/format";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  DailyBodyWeightEvents,
  DailyBodyWeightMachine,
  DailyBodyWeightStates,
} from "@/machines/daily-body-weight-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import { Trash2, Weight } from "lucide-react-native";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

export function DayWeightRow({
  dateKey,
}: {
  readonly dateKey: Domain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(DailyBodyWeightMachine, { dateKey })
  );
  const { entry, message, previousEntry, weightInput } = snapshot.value;
  const busy =
    DailyBodyWeightStates.matches(snapshot, "Saving") ||
    DailyBodyWeightStates.matches(snapshot, "Deleting");
  const notLoggedLabel =
    dateKey === todayDateKey() ? "Not logged today" : "Not logged";

  if (DailyBodyWeightStates.matches(snapshot, "Loading")) {
    return (
      <MetricChip
        accessibilityLabel="Weight loading"
        icon={Weight}
        label="Weight"
        style={styles.chip}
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
        style={styles.chip}
        tone="warm"
      />
    );
  }

  if (DailyBodyWeightStates.matches(snapshot, "Logged") && entry !== null) {
    const amount = formatNumber({
      maximumFractionDigits: 2,
      value: entry.weightKilograms,
    });

    return (
      <MetricChip
        accessibilityHint={message ?? "Edits the weight for this day"}
        accessibilityLabel={`Weight ${amount} kilograms`}
        icon={Weight}
        label={message === null ? `${amount} kg` : `${amount} kg · failed`}
        onPress={() => {
          send(DailyBodyWeightEvents.Edit());
        }}
        style={styles.chip}
        tone="warm"
      />
    );
  }

  const previousAmount =
    previousEntry === null
      ? null
      : formatNumber({
          maximumFractionDigits: 2,
          value: previousEntry.weightKilograms,
        });
  const detail = message ?? (entry === null ? null : "Tap to cancel");

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityLabel={
          entry === null ? undefined : "Cancel editing weight"
        }
        accessibilityRole={entry === null ? undefined : "button"}
        disabled={entry === null || busy}
        onPress={() => {
          send(DailyBodyWeightEvents.CancelEdit());
        }}
        style={styles.copy}
      >
        <View style={styles.labelRow}>
          <Weight color={color.warm} size={18} strokeWidth={1.9} />
          <Text numberOfLines={1} style={styles.label}>
            Weight
          </Text>
        </View>
        {detail === null ? null : (
          <Text
            numberOfLines={message === null ? 1 : 2}
            style={message === null ? styles.detail : styles.error}
          >
            {detail}
          </Text>
        )}
      </Pressable>
      <Field
        accessibilityHint={
          previousAmount === null
            ? notLoggedLabel
            : `${notLoggedLabel}, last ${previousAmount} kilograms`
        }
        accessibilityLabel="Body weight in kilograms"
        editable={!busy}
        inputMode="decimal"
        inputStyle={styles.input}
        keyboardType="decimal-pad"
        onChangeText={(value) => {
          send(DailyBodyWeightEvents.ChangeWeight({ value }));
        }}
        onSubmitEditing={() => {
          send(DailyBodyWeightEvents.Save());
        }}
        placeholder={previousAmount ?? "0.0"}
        returnKeyType="done"
        rightElement={<Text style={styles.unit}>kg</Text>}
        size="compact"
        style={styles.field}
        value={weightInput}
      />
      {entry === null ? null : (
        <IconButton
          accessibilityLabel="Delete body weight"
          disabled={busy}
          icon={Trash2}
          onPress={() => {
            Alert.alert(
              "Delete body weight?",
              "This will permanently remove the weight recorded for this day.",
              [
                { style: "cancel", text: "Cancel" },
                {
                  onPress: () => {
                    send(DailyBodyWeightEvents.DeleteWeight());
                  },
                  style: "destructive",
                  text: "Delete",
                },
              ]
            );
          }}
        />
      )}
      <Button
        accessibilityLabel="Save body weight"
        disabled={busy || weightInput.trim() === ""}
        loading={DailyBodyWeightStates.matches(snapshot, "Saving")}
        onPress={() => {
          send(DailyBodyWeightEvents.Save());
        }}
        size="compact"
      >
        {entry === null ? "Add" : "Save"}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexBasis: "40%",
    flexGrow: 1,
  },
  card: {
    minHeight: layout.controlHeight,
    flexBasis: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.chip,
    backgroundColor: color.warmSoft,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.sm,
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  label: {
    ...textStyle.small,
    flexShrink: 1,
    color: color.warm,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  detail: {
    ...textStyle.caption,
  },
  error: {
    ...textStyle.caption,
    color: color.dangerText,
  },
  field: {
    width: 104,
  },
  input: {
    ...textStyle.bodyStrong,
    fontVariant: ["tabular-nums"],
  },
  unit: {
    ...textStyle.caption,
  },
});
