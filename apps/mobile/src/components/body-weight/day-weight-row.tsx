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
import { color, radius, spacing, tokens } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import { Trash2 } from "lucide-react-native";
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
      <View style={styles.card}>
        <View style={styles.copy}>
          <Text style={styles.label}>Weight</Text>
          <Text style={styles.detail}>Loading</Text>
        </View>
      </View>
    );
  }

  if (DailyBodyWeightStates.matches(snapshot, "Failed")) {
    return (
      <View style={styles.card}>
        <View style={styles.copy}>
          <Text style={styles.label}>Weight</Text>
          <Text style={styles.error}>
            {message ?? "Could not load the weight for this day."}
          </Text>
        </View>
        <PillButton
          label="Retry"
          onPress={() => {
            send(DailyBodyWeightEvents.Retry());
          }}
        />
      </View>
    );
  }

  if (DailyBodyWeightStates.matches(snapshot, "Logged") && entry !== null) {
    return (
      <Pressable
        accessibilityHint="Edits the weight for this day"
        accessibilityLabel={`Weight ${formatNumber({ maximumFractionDigits: 2, value: entry.weightKilograms })} kilograms`}
        accessibilityRole="button"
        onPress={() => {
          send(DailyBodyWeightEvents.Edit());
        }}
        style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
      >
        <View style={styles.copy}>
          <Text style={styles.label}>Weight</Text>
          {message === null ? null : (
            <Text style={styles.error}>{message}</Text>
          )}
        </View>
        <Text style={styles.value}>
          {formatNumber({
            maximumFractionDigits: 2,
            value: entry.weightKilograms,
          })}{" "}
          <Text style={styles.detail}>kg</Text>
        </Text>
      </Pressable>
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
        <Text style={styles.label}>Weight</Text>
        <Text style={message === null ? styles.detail : styles.error}>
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
  card: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  label: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    letterSpacing: 0.7,
    lineHeight: tokens.type.lineHeight.xs,
    textTransform: "uppercase",
  },
  detail: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
  },
  error: {
    color: color.dangerText,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
  },
  value: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.bold,
    fontVariant: ["tabular-nums"],
  },
  inputShell: {
    minHeight: 34,
    width: 92,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: color.surfaceRaised,
    paddingHorizontal: spacing.md,
  },
  input: {
    minWidth: 0,
    flex: 1,
    color: color.text,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    fontVariant: ["tabular-nums"],
    padding: 0,
  },
  pressed: {
    opacity: 0.82,
  },
});
