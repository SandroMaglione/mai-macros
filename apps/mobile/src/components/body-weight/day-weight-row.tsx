import { MetricChip } from "@/components/ui/metric-chip";
import { PillButton } from "@/components/ui/pill-button";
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
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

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
          <Text style={styles.label}>Weight</Text>
        </View>
        <Text
          numberOfLines={2}
          style={message === null ? styles.detail : styles.error}
        >
          {message ??
            (entry === null
              ? previousEntry === null
                ? notLoggedLabel
                : `${notLoggedLabel} · last ${formatNumber({ maximumFractionDigits: 2, value: previousEntry.weightKilograms })} kg`
              : "Tap here to cancel")}
        </Text>
      </Pressable>
      <View style={styles.inputShell}>
        <TextInput
          accessibilityLabel="Body weight in kilograms"
          editable={!busy}
          inputMode="decimal"
          keyboardType="decimal-pad"
          onChangeText={(value) => {
            send(DailyBodyWeightEvents.ChangeWeight({ value }));
          }}
          onSubmitEditing={() => {
            send(DailyBodyWeightEvents.Save());
          }}
          placeholder={
            previousEntry === null
              ? "0.0"
              : formatNumber({
                  maximumFractionDigits: 2,
                  value: previousEntry.weightKilograms,
                })
          }
          placeholderTextColor={color.textSubtle}
          returnKeyType="done"
          selectionColor={color.primary}
          style={styles.input}
          value={weightInput}
        />
        <Text style={styles.detail}>kg</Text>
      </View>
      {entry === null ? null : (
        <PillButton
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
      <PillButton
        accessibilityLabel="Save body weight"
        disabled={busy || weightInput.trim() === ""}
        label={entry === null ? "Add" : "Save"}
        loading={DailyBodyWeightStates.matches(snapshot, "Saving")}
        onPress={() => {
          send(DailyBodyWeightEvents.Save());
        }}
        variant="primary"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexBasis: "40%",
    flexGrow: 1,
  },
  card: {
    minHeight: layout.chipHeight,
    flexBasis: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.chip,
    backgroundColor: color.warmSoft,
    paddingHorizontal: spacing.md,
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
  inputShell: {
    minHeight: layout.minTapTarget,
    width: 96,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderRadius: radius.field,
    backgroundColor: color.field,
    paddingHorizontal: spacing.md,
  },
  input: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
    fontVariant: ["tabular-nums"],
    padding: 0,
  },
});
