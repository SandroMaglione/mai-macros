import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function Sheet({
  actions,
  children,
  dismissLabel = "Close",
  onDismiss,
  subtitle,
  title,
  trailing,
  visible = true,
}: {
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
  readonly dismissLabel?: string;
  readonly onDismiss: (() => void) | null;
  readonly subtitle?: string;
  readonly title: string;
  readonly trailing?: ReactNode;
  readonly visible?: boolean;
}) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      animationType="slide"
      onRequestClose={() => {
        onDismiss?.();
      }}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.shade}>
        <Pressable
          accessibilityLabel={dismissLabel}
          accessibilityRole="button"
          disabled={onDismiss === null}
          onPress={() => {
            onDismiss?.();
          }}
          style={StyleSheet.absoluteFill}
        />
        <KeyboardAvoidingView
          accessibilityViewIsModal
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.sheet}
        >
          <View
            style={[
              styles.inner,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
            ]}
          >
            <View style={styles.handle} />
            <View style={styles.header}>
              <View style={styles.titles}>
                <Text
                  accessibilityRole="header"
                  numberOfLines={2}
                  style={styles.title}
                >
                  {title}
                </Text>
                {subtitle === undefined ? null : (
                  <Text style={styles.subtitle}>{subtitle}</Text>
                )}
              </View>
              {trailing}
            </View>
            <ScrollView
              alwaysBounceVertical={false}
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={styles.scroll}
            >
              {children}
              {actions === undefined ? null : (
                <View style={styles.actions}>{actions}</View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: color.overlay,
  },
  sheet: {
    width: "100%",
    maxWidth: layout.maxContentWidth + spacing.gutter * 2,
    maxHeight: "88%",
    alignSelf: "center",
    borderTopLeftRadius: radius.segment,
    borderTopRightRadius: radius.segment,
    backgroundColor: color.sheet,
  },
  inner: {
    flexShrink: 1,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.sm + 2,
  },
  handle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    borderRadius: 3,
    marginBottom: spacing.xs + 2,
    backgroundColor: color.sheetHandle,
  },
  header: {
    minHeight: layout.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  titles: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  title: {
    ...textStyle.title2,
  },
  subtitle: {
    ...textStyle.small,
  },
  scroll: {
    flexGrow: 0,
  },
  body: {
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  actions: {
    gap: spacing.md,
    paddingTop: spacing.xs,
  },
});
