import { color, spacing, textStyle } from "@/theme/tokens";
import type { ReactNode } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export function Group({
  action,
  children,
  lined = false,
  style,
  title,
}: {
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly lined?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly title?: string;
}) {
  return (
    <View style={[styles.root, lined ? styles.lined : null, style]}>
      {title === undefined && action === undefined ? null : (
        <View style={styles.header}>
          {title === undefined ? null : (
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
          )}
          {action}
        </View>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  lined: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
    paddingTop: spacing.xl,
  },
  header: {
    minHeight: spacing.xxxl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  title: {
    ...textStyle.heading,
    minWidth: 0,
    flex: 1,
  },
});
