import { useMachine } from "@/hooks/use-machine";
import { ConnectionHintMachineAtom } from "@/lib/connection-hint-machine-atom";
import {
  ConnectionHintStates,
  connectionHintMessage,
} from "@/machines/connection-hint-machine";
import { color, spacing, textStyle } from "@/theme/tokens";
import { StyleSheet, Text, View } from "react-native";

export function ConnectionHint() {
  const [snapshot] = useMachine(() => ConnectionHintMachineAtom);

  return ConnectionHintStates.matches(snapshot, "Outdated") ? (
    <View accessibilityRole="text" style={styles.root}>
      <View style={styles.dot} />
      <Text numberOfLines={1} style={styles.message}>
        {connectionHintMessage}
      </Text>
    </View>
  ) : null;
}

const styles = StyleSheet.create({
  root: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + 2,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: color.warningText,
  },
  message: {
    ...textStyle.caption,
  },
});
