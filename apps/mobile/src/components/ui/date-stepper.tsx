import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function DateStepper({
  accessibilityHint,
  label,
  nextLabel,
  onNext,
  onPressLabel,
  onPrevious,
  previousLabel,
}: {
  readonly accessibilityHint?: string;
  readonly label: string;
  readonly nextLabel: string;
  readonly onNext: () => void;
  readonly onPressLabel: () => void;
  readonly onPrevious: () => void;
  readonly previousLabel: string;
}) {
  return (
    <View style={styles.root}>
      <Pressable
        accessibilityLabel={previousLabel}
        accessibilityRole="button"
        onPress={onPrevious}
        style={({ pressed }) => [styles.step, pressed ? styles.pressed : null]}
      >
        <ChevronLeft color={color.textMuted} size={20} strokeWidth={2} />
      </Pressable>
      <Pressable
        accessibilityHint={accessibilityHint}
        accessibilityRole="button"
        onPress={onPressLabel}
        style={({ pressed }) => [
          styles.center,
          pressed ? styles.pressed : null,
        ]}
      >
        <Text
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          numberOfLines={1}
          style={styles.label}
        >
          {label}
        </Text>
      </Pressable>
      <Pressable
        accessibilityLabel={nextLabel}
        accessibilityRole="button"
        onPress={onNext}
        style={({ pressed }) => [styles.step, pressed ? styles.pressed : null]}
      >
        <ChevronRight color={color.textMuted} size={20} strokeWidth={2} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
  },
  step: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    minHeight: layout.minTapTarget,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  label: {
    ...textStyle.body,
  },
  pressed: {
    opacity: 0.72,
  },
});
