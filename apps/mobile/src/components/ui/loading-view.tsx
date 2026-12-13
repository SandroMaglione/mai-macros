import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { ActivityIndicator, Modal, StyleSheet, Text, View } from "react-native";

type LoadingViewProps = {
  readonly message?: string;
};

export function LoadingView({ message = "Loading" }: LoadingViewProps) {
  return (
    <View accessibilityRole="progressbar" style={styles.view}>
      <ActivityIndicator color={color.primary} size="large" />
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

export function LoadingOverlay({
  message,
  visible,
}: LoadingViewProps & {
  readonly visible: boolean;
}) {
  return (
    <Modal animationType="fade" transparent visible={visible}>
      <View style={styles.overlay}>
        <View style={styles.overlayPanel}>
          <LoadingView message={message} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  view: {
    minHeight: layout.rowHeight * 2.5,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
  },
  message: {
    ...textStyle.small,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  overlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: color.overlay,
  },
  overlayPanel: {
    minWidth: spacing.huge * 4.5,
    borderRadius: radius.card,
    paddingHorizontal: spacing.xl,
    backgroundColor: color.sheet,
  },
});
