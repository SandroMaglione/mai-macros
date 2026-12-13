import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";
import { useMachine } from "@/hooks/use-machine";
import {
  DisclosureCardEvents,
  DisclosureCardMachine,
  DisclosureCardStates,
} from "@/machines/disclosure-card-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import type { LucideIcon } from "lucide-react-native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export function DisclosureCard({
  children,
  detail,
  icon,
  style,
  title,
  tone = "neutral",
}: {
  readonly children: ReactNode;
  readonly detail?: string;
  readonly icon?: LucideIcon;
  readonly style?: StyleProp<ViewStyle>;
  readonly title: string;
  readonly tone?: IconTileTone;
}) {
  const [snapshot, send] = useMachine(() =>
    AtomMachine.make(DisclosureCardMachine)
  );
  const isExpanded = DisclosureCardStates.matches(snapshot, "Expanded");
  const ToggleIcon = isExpanded ? ChevronUp : ChevronDown;

  return (
    <View style={[styles.root, style]}>
      <Pressable
        accessibilityLabel={`${isExpanded ? "Hide" : "Show"} ${title.toLocaleLowerCase()}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        onPress={() => {
          send(DisclosureCardEvents.Toggle());
        }}
        style={({ pressed }) => [
          styles.header,
          pressed ? styles.headerPressed : null,
        ]}
      >
        {icon === undefined ? null : <IconTile icon={icon} tone={tone} />}
        <View style={styles.copy}>
          <Text style={styles.title}>{title}</Text>
          {detail === undefined ? null : (
            <Text style={styles.detail}>{detail}</Text>
          )}
        </View>
        <ToggleIcon color={color.textMuted} size={20} strokeWidth={2.4} />
      </Pressable>
      {isExpanded ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: "hidden",
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  header: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerPressed: {
    backgroundColor: color.surfaceRaised,
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xxs,
  },
  title: {
    ...textStyle.bodyStrong,
  },
  detail: {
    ...textStyle.caption,
  },
  body: {
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
});
