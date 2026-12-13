import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

export function Dialog({
  actions,
  children,
  dismissLabel = "Close",
  icon,
  onDismiss,
  subtitle,
  title,
  titleAccessory,
  visible = true,
}: {
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
  readonly dismissLabel?: string;
  readonly icon?: { readonly icon: LucideIcon; readonly tone: IconTileTone };
  readonly onDismiss: (() => void) | null;
  readonly subtitle?: string;
  readonly title: string;
  readonly titleAccessory?: ReactNode;
  readonly visible?: boolean;
}) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {
        onDismiss?.();
      }}
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel={dismissLabel}
          accessibilityRole="button"
          disabled={onDismiss === null}
          onPress={() => {
            onDismiss?.();
          }}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.card}>
          <View style={styles.header}>
            {icon === undefined ? null : (
              <IconTile icon={icon.icon} tone={icon.tone} />
            )}
            <View style={styles.titles}>
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              {subtitle === undefined ? null : (
                <Text style={styles.subtitle}>{subtitle}</Text>
              )}
            </View>
            {titleAccessory}
          </View>
          {children}
          {actions === undefined ? null : (
            <View style={styles.actions}>{actions}</View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: color.overlay,
  },
  card: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    maxHeight: "86%",
    gap: spacing.xl,
    borderRadius: radius.card + spacing.xs,
    padding: spacing.xl,
    backgroundColor: color.sheet,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  titles: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    ...textStyle.title2,
  },
  subtitle: {
    ...textStyle.small,
  },
  actions: {
    flexDirection: "row",
    gap: spacing.md,
  },
});
