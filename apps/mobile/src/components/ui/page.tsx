import { BackBar } from "@/components/ui/back-bar";
import { BottomActionBar } from "@/components/ui/bottom-action-bar";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import type { ReactNode } from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";

export type PageBack = {
  readonly accessibilityLabel?: string;
  readonly detail?: string;
  readonly label: string;
  readonly onPress: () => void;
};

export function Page({
  back,
  children,
  contentStyle,
  flush = false,
  footer,
  scroll = true,
  subtitle,
  title,
  titleAction,
}: {
  readonly back?: PageBack;
  readonly children: ReactNode;
  readonly contentStyle?: StyleProp<ViewStyle>;
  readonly flush?: boolean;
  readonly footer?: ReactNode;
  readonly scroll?: boolean;
  readonly subtitle?: string;
  readonly title: string;
  readonly titleAction?: ReactNode;
}) {
  const heading = (
    <View style={[styles.heading, flush ? styles.gutter : null]}>
      <View style={styles.titleRow}>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.4}
          numberOfLines={2}
          style={styles.title}
        >
          {title}
        </Text>
        {titleAction}
      </View>
      {subtitle === undefined ? null : (
        <Text style={styles.subtitle}>{subtitle}</Text>
      )}
    </View>
  );

  return (
    <SafeAreaView
      edges={footer === undefined ? ["top", "bottom"] : ["top"]}
      style={styles.screen}
    >
      {back === undefined ? null : (
        <View style={styles.bar}>
          <BackBar
            accessibilityLabel={back.accessibilityLabel}
            detail={back.detail}
            label={back.label}
            onPress={back.onPress}
          />
        </View>
      )}
      {scroll ? (
        <KeyboardAwareScrollView
          alwaysBounceVertical={false}
          bottomOffset={spacing.lg}
          contentContainerStyle={[styles.content, contentStyle]}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          style={styles.screen}
        >
          {heading}
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <View
          style={[
            styles.content,
            styles.fixed,
            flush ? styles.flush : null,
            contentStyle,
          ]}
        >
          {heading}
          {children}
        </View>
      )}
      {footer === undefined ? null : (
        <BottomActionBar>{footer}</BottomActionBar>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  bar: {
    width: "100%",
    maxWidth: layout.maxContentWidth + spacing.gutter * 2,
    alignSelf: "center",
    paddingHorizontal: spacing.gutter,
  },
  content: {
    width: "100%",
    maxWidth: layout.maxContentWidth + spacing.gutter * 2,
    flexGrow: 1,
    alignSelf: "center",
    gap: spacing.section,
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.huge,
  },
  fixed: {
    flex: 1,
    paddingBottom: 0,
  },
  flush: {
    gap: spacing.lg,
    paddingHorizontal: 0,
  },
  gutter: {
    paddingHorizontal: spacing.gutter,
  },
  heading: {
    gap: spacing.sm,
    paddingTop: spacing.lg,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  title: {
    ...textStyle.title,
    minWidth: 0,
    flexShrink: 1,
  },
  subtitle: {
    ...textStyle.small,
  },
});
