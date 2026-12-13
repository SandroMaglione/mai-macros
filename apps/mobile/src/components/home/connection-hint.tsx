import { Notice } from "@/components/ui/notice";
import { useMachine } from "@/hooks/use-machine";
import { ConnectionHintMachineAtom } from "@/lib/connection-hint-machine-atom";
import {
  ConnectionHintStates,
  connectionHintMessage,
} from "@/machines/connection-hint-machine";
import { spacing } from "@/theme/tokens";
import { StyleSheet } from "react-native";

export function ConnectionHint() {
  const [snapshot] = useMachine(() => ConnectionHintMachineAtom);

  return ConnectionHintStates.matches(snapshot, "Outdated") ? (
    <Notice message={connectionHintMessage} style={styles.hint} />
  ) : null;
}

const styles = StyleSheet.create({
  hint: {
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
});
