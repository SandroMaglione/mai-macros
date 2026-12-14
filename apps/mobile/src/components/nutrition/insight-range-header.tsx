import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { BackBar } from "@/components/ui/back-bar";
import { InputSelect } from "@/components/ui/input-select";
import { Notice } from "@/components/ui/notice";
import { shiftDateKey, todayDateKey } from "@/lib/date-keys";
import { formatDateRange } from "@/lib/period-labels";
import { color, radius, spacing, textStyle } from "@/theme/tokens";
import {
  InsightDateRange,
  insightRangeDayCount,
} from "@mai/machines/insight-range";
import { useMachine } from "@/hooks/use-machine";
import {
  InsightRangeEditorEvents,
  InsightRangeEditorMachine,
  InsightRangeEditorStates,
} from "@/machines/insight-range-editor-machine";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Option, Schema } from "effect";
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

const rangeOptions = [
  { label: "7 days", value: "7" },
  { label: "30 days", value: "30" },
  { label: "90 days", value: "90" },
  { label: "1 year", value: "365" },
  { label: "Choose dates…", value: "custom" },
] as const;

export function InsightRangeHeader({
  backLabel,
  dateRange,
  onBack,
  onSelect,
  rangeDayCount,
  title,
}: {
  readonly backLabel: string;
  readonly dateRange: InsightDateRange | null;
  readonly onBack: () => void;
  readonly onSelect: (
    rangeDayCount: number,
    dateRange: InsightDateRange | null
  ) => void;
  readonly rangeDayCount: number;
  readonly title: string;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(InsightRangeEditorMachine)
  );
  const editor = snapshot.value;
  const today = todayDateKey();
  const shown = dateRange ?? {
    endDateKey: today,
    startDateKey: shiftDateKey({ dateKey: today, days: -(rangeDayCount - 1) }),
  };
  const rangeLabel = formatDateRange(shown);

  return (
    <>
      <BackBar detail={rangeLabel} label={backLabel} onPress={onBack} />
      <View style={styles.headingRow}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={styles.heading}
        >
          {title}
        </Text>
        <InputSelect
          onSelect={(value) => {
            if (value === "custom") {
              send(
                InsightRangeEditorEvents.Open({
                  end: shown.endDateKey,
                  start: shown.startDateKey,
                })
              );
              return;
            }

            onSelect(Number(value), null);
          }}
          options={rangeOptions}
          selectedValue={dateRange === null ? String(rangeDayCount) : "custom"}
          title="Show"
          triggerLabel={
            dateRange === null
              ? rangeOptions.find(
                  (option) => option.value === String(rangeDayCount)
                )?.label
              : "Custom"
          }
          variant="button"
        />
      </View>
      <Modal
        transparent
        visible={InsightRangeEditorStates.matches(snapshot, "Open")}
        animationType="fade"
        onRequestClose={() => {
          send(InsightRangeEditorEvents.Close());
        }}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.keyboard}>
          <ScrollView
            contentContainerStyle={styles.backdrop}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.dialog}>
              <Text style={styles.title}>Custom range</Text>
              <Field
                label="From"
                accessibilityLabel="Range start date"
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
                value={editor.start}
                onChangeText={(value) => {
                  send(InsightRangeEditorEvents.ChangeStart({ value }));
                }}
              />
              <Field
                label="To"
                accessibilityLabel="Range end date"
                placeholder="YYYY-MM-DD"
                autoCapitalize="none"
                value={editor.end}
                onChangeText={(value) => {
                  send(InsightRangeEditorEvents.ChangeEnd({ value }));
                }}
              />
              <Button
                onPress={() => {
                  const range = Schema.decodeOption(InsightDateRange)({
                    startDateKey: editor.start.trim(),
                    endDateKey: editor.end.trim(),
                  });
                  if (Option.isNone(range)) {
                    send(InsightRangeEditorEvents.Invalid());
                    return;
                  }
                  onSelect(insightRangeDayCount(range.value), range.value);
                  send(InsightRangeEditorEvents.Close());
                }}
              >
                Apply
              </Button>
              {editor.message === null ? null : (
                <Notice message={editor.message} tone="danger" />
              )}
              <Button
                variant="secondary"
                onPress={() => {
                  send(InsightRangeEditorEvents.Close());
                }}
              >
                Cancel
              </Button>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  keyboard: { flex: 1, backgroundColor: color.overlay },
  backdrop: {
    flexGrow: 1,
    justifyContent: "center",
    padding: spacing.lg,
  },
  dialog: {
    backgroundColor: color.sheet,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { ...textStyle.heading },
  headingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  heading: {
    ...textStyle.title,
    minWidth: 0,
    flexShrink: 1,
  },
});
