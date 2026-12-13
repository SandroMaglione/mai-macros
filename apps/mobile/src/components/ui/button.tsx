import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "safe";

export function Button({
  children,
  disabled,
  icon: Icon,
  loading = false,
  style,
  variant = "primary",
  ...pressableProps
}: Omit<PressableProps, "children" | "style"> & {
  readonly children: ReactNode;
  readonly icon?: LucideIcon;
  readonly loading?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly variant?: ButtonVariant;
}) {
  const isDisabled = disabled === true || loading;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={isDisabled}
      {...pressableProps}
      style={({ pressed }) => [
        styles.root,
        variantStyles[variant],
        pressed && !isDisabled ? styles.pressed : null,
        isDisabled ? styles.disabled : null,
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator color={textColor[variant]} size="small" />
        ) : null}
        {Icon === undefined || loading ? null : (
          <Icon color={textColor[variant]} size={17} strokeWidth={2} />
        )}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.label, { color: textColor[variant] }]}
        >
          {children}
        </Text>
      </View>
    </Pressable>
  );
}

const textColor: Record<ButtonVariant, string> = {
  danger: color.dangerText,
  ghost: color.textMuted,
  primary: color.primaryForeground,
  safe: color.safeText,
  secondary: color.text,
};

const styles = StyleSheet.create({
  root: {
    minHeight: layout.fieldHeight,
    minWidth: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.field,
    paddingHorizontal: spacing.lg,
  },
  content: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  label: {
    ...textStyle.bodyStrong,
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.5,
  },
});

const variantStyles = StyleSheet.create({
  primary: {
    backgroundColor: color.accent,
  },
  safe: {
    backgroundColor: color.safeBg,
  },
  secondary: {
    backgroundColor: color.surface,
  },
  danger: {
    backgroundColor: color.dangerBg,
  },
  ghost: {
    backgroundColor: color.transparent,
  },
});
