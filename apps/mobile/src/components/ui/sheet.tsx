import { useMachine } from "@/hooks/use-machine";
import { SheetPresenceMachine } from "@/machines/sheet-presence-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import type { ReactNode } from "react";
import {
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

const OpenTiming = { duration: 280, easing: Easing.out(Easing.cubic) };
const CloseTiming = { duration: 220, easing: Easing.in(Easing.cubic) };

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
  const [presence, send] = useMachine(() =>
    AtomMachine.make(SheetPresenceMachine)
  );
  const progress = useSharedValue(0);
  const sheetHeight = useSharedValue(Dimensions.get("window").height);
  useAnimatedReaction(
    () => visible,
    (shown, previous) => {
      if (shown === previous) {
        return;
      }
      if (shown) {
        scheduleOnRN(send, { _tag: "Shown" });
        progress.value = withTiming(1, OpenTiming);
        return;
      }
      progress.value = withTiming(0, CloseTiming, (finished) => {
        if (finished === true) {
          scheduleOnRN(send, { _tag: "Hidden" });
        }
      });
    }
  );
  const shadeStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * sheetHeight.value }],
  }));

  return (
    <Modal
      animationType="none"
      onRequestClose={() => {
        onDismiss?.();
      }}
      statusBarTranslucent
      transparent
      visible={visible || presence.value.mounted}
    >
      <View style={styles.root}>
        <Animated.View
          pointerEvents="none"
          style={[styles.shade, shadeStyle]}
        />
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
          style={styles.keyboard}
        >
          <Animated.View
            onLayout={(event) => {
              sheetHeight.value = event.nativeEvent.layout.height;
            }}
            style={[styles.sheet, sheetStyle]}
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
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  shade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: color.overlay,
  },
  keyboard: {
    width: "100%",
    maxWidth: layout.maxContentWidth + spacing.gutter * 2,
    maxHeight: "88%",
    alignSelf: "center",
  },
  sheet: {
    flexShrink: 1,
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
