import { BottomActionBar } from "@/components/ui/bottom-action-bar";
import { color, radius, spacing, tokens } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import { router } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import { Apple, CalendarCheck, Settings } from "lucide-react-native";
import { Pressable, StyleSheet, Text } from "react-native";

export function HomeTabBar({ dateKey }: { readonly dateKey: Domain.DateKey }) {
  return (
    <BottomActionBar variant="tab">
      <HomeTab
        icon={CalendarCheck}
        label="Events"
        onPress={() => {
          router.push({ pathname: "/events", params: { dateKey } });
        }}
      />
      <HomeTab
        icon={Apple}
        label="Foods"
        onPress={() => {
          router.push({ pathname: "/foods", params: { dateKey } });
        }}
      />
      <HomeTab
        icon={Settings}
        label="Settings"
        onPress={() => {
          router.push({ pathname: "/settings", params: { dateKey } });
        }}
      />
    </BottomActionBar>
  );
}

function HomeTab({
  icon: Icon,
  label,
  onPress,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.tab, pressed ? styles.pressed : null]}
    >
      <Icon color={color.actionSheetText} size={20} strokeWidth={2.8} />
      <Text numberOfLines={1} style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tab: {
    minHeight: 52,
    minWidth: 0,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  label: {
    color: color.actionSheetText,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.xs,
  },
  pressed: {
    opacity: 0.82,
  },
});
