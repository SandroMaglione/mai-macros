import { HomeTabBar } from "@/components/home/home-tab-bar";
import { color, layout, spacing } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";

export function HomeScreen({
  anchorDateKey,
  children,
  header,
}: {
  readonly anchorDateKey: Domain.DateKey;
  readonly children: ReactNode;
  readonly header: ReactNode;
}) {
  return (
    <View style={styles.screen}>
      <SafeAreaView edges={["top"]} style={styles.header}>
        <View style={styles.headerInner}>{header}</View>
      </SafeAreaView>
      <KeyboardAwareScrollView
        alwaysBounceVertical={false}
        bottomOffset={spacing.lg}
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
      >
        <View style={styles.inner}>{children}</View>
      </KeyboardAwareScrollView>
      <HomeTabBar dateKey={anchorDateKey} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  header: {
    backgroundColor: color.bg,
  },
  headerInner: {
    width: "100%",
    maxWidth: layout.maxContentWidth + spacing.gutter * 2,
    alignSelf: "center",
    paddingHorizontal: spacing.gutter,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.section,
  },
  inner: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    flexGrow: 1,
    alignSelf: "center",
  },
});
