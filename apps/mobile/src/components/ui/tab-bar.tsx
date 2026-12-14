import { color, layout, spacing, textStyle } from "@/theme/tokens";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export type TabBarItem<Key extends string> = {
  readonly icon: (input: { readonly colorValue: string }) => ReactNode;
  readonly key: Key;
  readonly label: string;
  readonly onPress: () => void;
};

export function TabBar<Key extends string>({
  items,
  selected,
}: {
  readonly items: readonly TabBarItem<Key>[];
  readonly selected: Key | null;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.root,
        { paddingBottom: Math.max(insets.bottom, spacing.sm) },
      ]}
    >
      <View style={styles.inner}>
        {items.map((item) => {
          const active = item.key === selected;
          const tint = active ? color.accent : color.textMuted;

          return (
            <Pressable
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              key={item.key}
              onPress={() => {
                if (!active) item.onPress();
              }}
              style={({ pressed }) => [
                styles.tab,
                pressed ? styles.pressed : null,
              ]}
            >
              {item.icon({ colorValue: tint })}
              <Text
                maxFontSizeMultiplier={1.3}
                numberOfLines={1}
                style={[styles.label, { color: tint }]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: color.bottomNav,
  },
  inner: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
    flexDirection: "row",
  },
  tab: {
    minHeight: layout.controlHeight,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + 2,
  },
  label: {
    ...textStyle.micro,
  },
  pressed: {
    opacity: 0.72,
  },
});
