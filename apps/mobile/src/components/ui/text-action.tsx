import { color, layout, spacing, textStyle } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";

const toneColor = {
  accent: color.accent,
  danger: color.dangerText,
  muted: color.textMuted,
} as const;

export type TextActionTone = keyof typeof toneColor;

export function TextAction({
  accessibilityHint,
  accessibilityLabel,
  disabled = false,
  icon: Icon,
  label,
  loading = false,
  onPress,
  tone = "accent",
  trailingIcon: TrailingIcon,
}: {
  readonly accessibilityHint?: string;
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly icon?: LucideIcon;
  readonly label: string;
  readonly loading?: boolean;
  readonly onPress: () => void;
  readonly tone?: TextActionTone;
  readonly trailingIcon?: LucideIcon;
}) {
  const tint = toneColor[tone];
  const inactive = disabled || loading;

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: inactive }}
      disabled={inactive}
      hitSlop={spacing.xs}
      onPress={onPress}
      style={({ pressed }) => [
        styles.root,
        pressed ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {loading ? <ActivityIndicator color={tint} size="small" /> : null}
      {Icon === undefined || loading ? null : (
        <Icon color={tint} size={17} strokeWidth={2} />
      )}
      <Text numberOfLines={1} style={[styles.label, { color: tint }]}>
        {label}
      </Text>
      {TrailingIcon === undefined ? null : (
        <TrailingIcon color={tint} size={16} strokeWidth={2} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.minTapTarget,
    minWidth: layout.minTapTarget,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + 2,
  },
  label: {
    ...textStyle.action,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.45,
  },
});
