import { IconButton } from "@/components/ui/icon-button";
import { layout, spacing, textStyle } from "@/theme/tokens";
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
      <IconButton
        accessibilityLabel={previousLabel}
        icon={ChevronLeft}
        onPress={onPrevious}
        size="regular"
      />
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
      <IconButton
        accessibilityLabel={nextLabel}
        icon={ChevronRight}
        onPress={onNext}
        size="regular"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  center: {
    minHeight: layout.controlHeight,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  label: {
    ...textStyle.heading,
  },
  pressed: {
    opacity: 0.72,
  },
});
