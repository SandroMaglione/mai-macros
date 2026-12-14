import { color, radius, spacing } from "@/theme/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

const surfaceTones = {
  default: color.surface,
  warm: color.warmSoft,
  cool: color.coolSoft,
  accent: color.accentSoft,
} as const;

export type SurfaceTone = keyof typeof surfaceTones;

export function Surface({
  children,
  padded = true,
  style,
  tone = "default",
}: {
  readonly children: ReactNode;
  readonly padded?: boolean | "rows";
  readonly style?: StyleProp<ViewStyle>;
  readonly tone?: SurfaceTone;
}) {
  return (
    <View
      style={[
        styles.root,
        padded === "rows" ? styles.rows : padded ? styles.padded : null,
        { backgroundColor: surfaceTones[tone] },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: "hidden",
    borderRadius: radius.card,
  },
  padded: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rows: {
    paddingHorizontal: spacing.lg,
  },
});
