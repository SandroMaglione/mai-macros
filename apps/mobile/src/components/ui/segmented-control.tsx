import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export function SegmentedControl<Value extends string>({
  accessibilityRole = "tablist",
  disabled = false,
  onSelect,
  options,
  selected,
  style,
  tone = "accent",
}: {
  readonly accessibilityRole?: "tablist" | "radiogroup";
  readonly disabled?: boolean;
  readonly onSelect: (value: Value) => void;
  readonly options: readonly {
    readonly label: string;
    readonly value: Value;
  }[];
  readonly selected: Value;
  readonly style?: StyleProp<ViewStyle>;
  readonly tone?: "accent" | "neutral" | "quiet";
}) {
  return (
    <View
      accessibilityRole={accessibilityRole}
      style={[styles.root, tone === "quiet" ? styles.rootQuiet : null, style]}
    >
      {options.map((option) => {
        const active = option.value === selected;

        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole={
              accessibilityRole === "tablist" ? "tab" : "radio"
            }
            accessibilityState={{ disabled, selected: active }}
            disabled={disabled}
            key={option.value}
            onPress={() => {
              if (!active) onSelect(option.value);
            }}
            style={({ pressed }) => [
              styles.segment,
              active
                ? tone === "accent"
                  ? styles.activeAccent
                  : styles.activeNeutral
                : null,
              pressed && !active ? styles.pressed : null,
            ]}
          >
            <Text
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              numberOfLines={1}
              style={[
                styles.label,
                active
                  ? tone === "accent"
                    ? styles.labelAccent
                    : styles.labelNeutral
                  : null,
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    gap: spacing.xs,
    borderRadius: radius.field,
    backgroundColor: color.segmentTrack,
    padding: spacing.xs,
  },
  rootQuiet: {
    backgroundColor: color.transparent,
  },
  segment: {
    minHeight: layout.minTapTarget,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.field - spacing.xs + 1,
    paddingHorizontal: spacing.sm,
  },
  activeAccent: {
    backgroundColor: color.accentSoft,
  },
  activeNeutral: {
    backgroundColor: color.surfaceRaised,
  },
  label: {
    ...textStyle.body,
    color: color.textMuted,
    fontSize: textStyle.small.fontSize,
  },
  labelAccent: {
    color: color.accentOnSoft,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  labelNeutral: {
    color: color.text,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  pressed: {
    opacity: 0.72,
  },
});
