import { layout, radius, spacing } from "@/theme/tokens";
import { Array } from "effect";
import { StyleSheet, View } from "react-native";

export function PortionStrip({
  segments,
  size = "regular",
}: {
  readonly segments: readonly {
    readonly colorValue: string;
    readonly key: string;
    readonly weight: number;
  }[];
  readonly size?: "regular" | "thin";
}) {
  const visible = segments.filter((segment) => segment.weight > 0);

  if (!Array.isReadonlyArrayNonEmpty(visible)) {
    return null;
  }

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.root, size === "thin" ? styles.thin : null]}
    >
      {visible.map((segment) => (
        <View
          key={segment.key}
          style={[
            styles.segment,
            { backgroundColor: segment.colorValue, flex: segment.weight },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    height: layout.portionStripHeight,
    flexDirection: "row",
    gap: spacing.xs,
  },
  thin: {
    height: layout.portionStripThinHeight,
  },
  segment: {
    borderRadius: radius.xs,
  },
});
