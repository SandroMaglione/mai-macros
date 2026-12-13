import { color, layout, radius, shadow, spacing } from "@/theme/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function BottomActionBar({
  children,
  style,
  variant = "footer",
}: {
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly variant?: "footer" | "floating" | "tab";
}) {
  const insets = useSafeAreaInsets();
  const isFloating = variant === "floating";
  const isTab = variant === "tab";

  return (
    <View
      style={[
        isFloating
          ? styles.floatingRoot
          : isTab
            ? styles.tabRoot
            : styles.footerRoot,
        {
          paddingBottom:
            insets.bottom +
            (isFloating ? spacing.md : isTab ? spacing.xs : spacing.lg),
        },
        style,
      ]}
    >
      <View
        style={
          isFloating
            ? styles.floatingInner
            : isTab
              ? styles.tabInner
              : styles.footerInner
        }
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  footerRoot: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.md,
    backgroundColor: color.bg,
  },
  footerInner: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
    flexDirection: "row",
    gap: spacing.md,
  },
  floatingRoot: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  floatingInner: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    flexDirection: "row",
    gap: 6,
    borderWidth: 1,
    borderColor: color.actionSheetBorder,
    borderRadius: radius.lg,
    padding: 6,
    backgroundColor: color.bottomNav,
    ...shadow.bottomNav,
  },
  tabRoot: {
    borderTopWidth: 1,
    borderTopColor: color.sheetBorder,
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.xs,
    backgroundColor: color.bottomNav,
    ...shadow.bottomNav,
  },
  tabInner: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    flexDirection: "row",
    gap: spacing.xs,
  },
});
