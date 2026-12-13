import { HomeTabBar } from "@/components/home/home-tab-bar";
import { PeriodSwitch } from "@/components/home/period-switch";
import type { HomePeriod } from "@/lib/home-navigation";
import { color, layout, spacing } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";

export function HomeScreen({
  anchorDateKey,
  children,
  period,
}: {
  readonly anchorDateKey: Domain.DateKey;
  readonly children: ReactNode;
  readonly period: HomePeriod;
}) {
  return (
    <View style={styles.screen}>
      <SafeAreaView edges={["top"]} style={styles.header}>
        <View style={styles.headerInner}>
          <PeriodSwitch anchorDateKey={anchorDateKey} selected={period} />
        </View>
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
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.xs,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.xxxl,
  },
  inner: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    flexGrow: 1,
    alignSelf: "center",
  },
});
