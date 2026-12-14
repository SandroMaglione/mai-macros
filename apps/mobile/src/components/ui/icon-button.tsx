import {
  buttonForeground,
  variantStyles,
  type ControlSize,
} from "@/components/ui/button";
import { control, layout, radius } from "@/theme/tokens";
import type { LucideIcon } from "lucide-react-native";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type IconButtonVariant = "primary" | "secondary" | "ghost";

export function IconButton({
  disabled,
  icon: Icon,
  iconColor,
  loading = false,
  size = "compact",
  style,
  strokeWidth = 2,
  variant = "secondary",
  ...pressableProps
}: Omit<PressableProps, "children" | "style"> & {
  readonly accessibilityLabel: string;
  readonly icon: LucideIcon;
  readonly iconColor?: string;
  readonly loading?: boolean;
  readonly size?: ControlSize;
  readonly style?: StyleProp<ViewStyle>;
  readonly strokeWidth?: number;
  readonly variant?: IconButtonVariant;
}) {
  const isDisabled = disabled === true || loading;
  const foreground = iconColor ?? iconForeground[variant];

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
        disabled === true ? styles.disabled : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} size="small" />
      ) : (
        <Icon
          color={foreground}
          size={control.iconSize[size] + (size === "regular" ? 2 : 0)}
          strokeWidth={strokeWidth}
        />
      )}
    </Pressable>
  );
}

const iconForeground: Record<IconButtonVariant, string> = {
  ghost: buttonForeground.secondary,
  primary: buttonForeground.primary,
  secondary: buttonForeground.secondary,
};

const styles = StyleSheet.create({
  root: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: control.borderWidth,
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
    width: layout.controlHeight,
    height: layout.controlHeight,
  },
  compact: {
    width: layout.compactControlHeight,
    height: layout.compactControlHeight,
  },
});
