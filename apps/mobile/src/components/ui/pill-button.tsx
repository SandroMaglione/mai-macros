import { color, radius, spacing, tokens } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
} from "react-native";

export function PillButton({
  disabled,
  icon: Icon,
  label,
  loading = false,
  variant = "secondary",
  ...pressableProps
}: Omit<PressableProps, "children" | "style"> & {
  readonly icon?: LucideIcon;
  readonly label?: string;
  readonly loading?: boolean;
  readonly variant?: "primary" | "secondary";
}) {
  const isDisabled = disabled === true || loading;
  const foreground =
    variant === "primary" ? color.primaryForeground : color.text;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={isDisabled}
      hitSlop={6}
      {...pressableProps}
      style={({ pressed }) => [
        styles.root,
        label === undefined ? styles.iconOnly : null,
        variant === "primary" ? styles.primary : styles.secondary,
        pressed && !isDisabled ? styles.pressed : null,
        isDisabled ? styles.disabled : null,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} size="small" />
      ) : Icon === undefined ? null : (
        <Icon color={foreground} size={16} strokeWidth={2.6} />
      )}
      {label === undefined ? null : (
        <Text numberOfLines={1} style={[styles.label, { color: foreground }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: 34,
    minWidth: 34,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
  },
  iconOnly: {
    paddingHorizontal: 0,
  },
  primary: {
    backgroundColor: color.primary,
  },
  secondary: {
    backgroundColor: color.surfaceRaised,
  },
  label: {
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.5,
  },
});
