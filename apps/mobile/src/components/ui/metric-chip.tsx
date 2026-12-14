import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

const chipTones = {
  neutral: { background: color.surface, icon: color.cool, text: color.text },
  warm: { background: color.warmSoft, icon: color.warm, text: color.warm },
  cool: { background: color.coolSoft, icon: color.cool, text: color.text },
  violet: {
    background: color.notRecordedBg,
    icon: color.notRecordedText,
    text: color.notRecordedText,
  },
  ok: { background: color.okSoft, icon: color.ok, text: color.ok },
} as const;

export type MetricChipTone = keyof typeof chipTones;

export function MetricChip({
  accessibilityHint,
  accessibilityLabel,
  disabled = false,
  icon: Icon,
  label,
  onPress,
  style,
  tone = "neutral",
  trailing,
}: {
  readonly accessibilityHint?: string;
  readonly accessibilityLabel: string;
  readonly disabled?: boolean;
  readonly icon: LucideIcon;
  readonly label: string;
  readonly onPress?: () => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly tone?: MetricChipTone;
  readonly trailing?: ReactNode;
}) {
  const palette = chipTones[tone];
  const content = (
    <>
      <Icon color={palette.icon} size={18} strokeWidth={1.9} />
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        style={[styles.label, { color: palette.text }]}
      >
        {label}
      </Text>
    </>
  );

  return (
    <View style={[styles.root, { backgroundColor: palette.background }, style]}>
      {onPress === undefined ? (
        <View
          accessible
          accessibilityLabel={accessibilityLabel}
          style={styles.main}
        >
          {content}
        </View>
      ) : (
        <Pressable
          accessibilityHint={accessibilityHint}
          accessibilityLabel={accessibilityLabel}
          accessibilityRole="button"
          disabled={disabled}
          onPress={onPress}
          style={({ pressed }) => [
            styles.main,
            pressed ? styles.pressed : null,
          ]}
        >
          {content}
        </Pressable>
      )}
      {trailing}
    </View>
  );
}

export function MetricChipAction({
  accessibilityLabel,
  disabled,
  icon: Icon,
  onPress,
  tone = "neutral",
}: {
  readonly accessibilityLabel: string;
  readonly disabled: boolean;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
  readonly tone?: MetricChipTone;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        pressed ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <Icon color={chipTones[tone].icon} size={20} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.controlHeight,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "stretch",
    overflow: "hidden",
    borderRadius: radius.chip,
  },
  main: {
    minHeight: layout.controlHeight,
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  label: {
    ...textStyle.small,
    flexShrink: 1,
    fontWeight: textStyle.bodyStrong.fontWeight,
    fontVariant: ["tabular-nums"],
  },
  action: {
    width: layout.minTapTarget + spacing.xs,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: StyleSheet.hairlineWidth * 2,
    borderLeftColor: color.bg,
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.4,
  },
});
