import { radius, spacing } from "@/theme/tokens";
import { Array } from "effect";
import { StyleSheet, View } from "react-native";

export function PortionStrip({
  segments,
}: {
  readonly segments: readonly {
    readonly colorValue: string;
    readonly key: string;
    readonly weight: number;
  }[];
}) {
  const visible = segments.filter((segment) => segment.weight > 0);

  if (!Array.isReadonlyArrayNonEmpty(visible)) {
    return null;
  }

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.root}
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
    height: 10,
    flexDirection: "row",
    gap: spacing.xs,
    overflow: "hidden",
    borderRadius: radius.md,
  },
  segment: {
    borderRadius: radius.xs / 2,
  },
});
