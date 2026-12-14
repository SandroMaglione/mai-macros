import { color, control, layout, spacing, textStyle } from "@/theme/tokens";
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

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

export type ControlSize = "regular" | "compact";

export function Button({
  children,
  disabled,
  icon: Icon,
  loading = false,
  size = "regular",
  style,
  trailingIcon: TrailingIcon,
  variant = "primary",
  ...pressableProps
}: Omit<PressableProps, "children" | "style"> & {
  readonly children: ReactNode;
  readonly icon?: LucideIcon;
  readonly loading?: boolean;
  readonly size?: ControlSize;
  readonly style?: StyleProp<ViewStyle>;
  readonly trailingIcon?: LucideIcon;
  readonly variant?: ButtonVariant;
}) {
  const isDisabled = disabled === true || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: isDisabled }}
      disabled={isDisabled}
      {...pressableProps}
      style={({ pressed }) => [
        styles.root,
        sizeStyles[size],
        variantStyles[variant],
        pressed && !isDisabled ? styles.pressed : null,
        isDisabled ? styles.disabled : null,
        style,
      ]}
    >
      <View style={styles.content}>
        {loading ? (
          <ActivityIndicator color={buttonForeground[variant]} size="small" />
        ) : null}
        {Icon === undefined || loading ? null : (
          <Icon
            color={buttonForeground[variant]}
            size={control.iconSize[size]}
            strokeWidth={2}
          />
        )}
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[
            styles.label,
            size === "compact" ? styles.labelCompact : null,
            { color: buttonForeground[variant] },
          ]}
        >
          {children}
        </Text>
        {TrailingIcon === undefined || loading ? null : (
          <TrailingIcon
            color={buttonForeground[variant]}
            size={16}
            strokeWidth={2}
          />
        )}
      </View>
    </Pressable>
  );
}

export const buttonForeground: Record<ButtonVariant, string> = {
  danger: color.dangerText,
  ghost: color.textMuted,
  primary: color.primaryForeground,
  secondary: color.text,
};

const styles = StyleSheet.create({
  root: {
    minWidth: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: control.borderWidth,
    borderRadius: control.radius,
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
  labelCompact: {
    fontSize: textStyle.small.fontSize,
    lineHeight: textStyle.small.lineHeight,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.5,
  },
});

const sizeStyles = StyleSheet.create({
  regular: {
    minHeight: layout.controlHeight,
    paddingHorizontal: spacing.lg,
  },
  compact: {
    minHeight: layout.compactControlHeight,
    paddingHorizontal: spacing.md,
  },
});

export const variantStyles = StyleSheet.create({
  primary: {
    borderColor: color.primaryHover,
    backgroundColor: color.accent,
  },
  secondary: {
    borderColor: color.controlBorder,
    backgroundColor: color.surface,
  },
  danger: {
    borderColor: color.dangerBorder,
    backgroundColor: color.dangerBg,
  },
  ghost: {
    borderColor: color.transparent,
    backgroundColor: color.transparent,
  },
});
