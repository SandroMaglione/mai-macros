import { color, radius, spacing, textStyle } from "@/theme/tokens";
import type { DataCounts } from "@/machines/services/device-data";
import { StyleSheet, Text, View } from "react-native";

const CountRows: readonly {
  readonly key: keyof DataCounts;
  readonly label: string;
}[] = [
  { key: "foods", label: "Foods" },
  { key: "mealEntries", label: "Meal entries" },
  { key: "bodyWeightEntries", label: "Weights" },
  { key: "dailyLogs", label: "Logged days" },
  { key: "plans", label: "Plans" },
  { key: "recordedEvents", label: "Events" },
];

export function DataReplacementSummary({
  incoming,
  incomingLabel,
  server,
}: {
  readonly incoming: DataCounts;
  readonly incomingLabel: string;
  readonly server: DataCounts;
}) {
  return (
    <View style={styles.table}>
      <Text style={styles.explanation}>
        Everything on the server is replaced. The server&apos;s current data is
        deleted and {incomingLabel.toLowerCase()} takes its place. Other devices
        see the new data.
      </Text>
      <View style={styles.row}>
        <Text style={[styles.cell, styles.head, styles.labelCell]} />
        <Text style={[styles.cell, styles.head]}>Server now</Text>
        <Text style={[styles.cell, styles.head]}>{incomingLabel}</Text>
      </View>
      {CountRows.map((row) => (
        <View key={row.key} style={styles.row}>
          <Text style={[styles.cell, styles.labelCell]}>{row.label}</Text>
          <Text style={[styles.cell, styles.removed]}>{server[row.key]}</Text>
          <Text style={styles.cell}>{incoming[row.key]}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  table: {
    gap: spacing.sm,
    borderRadius: radius.card,
    padding: spacing.lg,
    backgroundColor: color.surface,
  },
  explanation: {
    ...textStyle.small,
    color: color.warningText,
    marginBottom: spacing.xs,
  },
  row: {
    minHeight: spacing.xxl,
    flexDirection: "row",
    alignItems: "center",
  },
  cell: {
    ...textStyle.small,
    flex: 1,
    color: color.text,
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  labelCell: {
    flex: 1.4,
    textAlign: "left",
  },
  head: {
    ...textStyle.caption,
  },
  removed: {
    color: color.dangerText,
  },
});
