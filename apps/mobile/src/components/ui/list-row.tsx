import { iconTileSize } from "@/components/ui/icon-tile";
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import { ChevronRight } from "lucide-react-native";
import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";

export function ListRow({
  accessibilityHint,
  accessibilityLabel,
  below,
  detail,
  dimmed = false,
  disabled = false,
  divider,
  leading,
  meta,
  onPress,
  title,
  titleStyle,
  topAligned = false,
  trailing,
}: {
  readonly accessibilityHint?: string;
  readonly accessibilityLabel?: string;
  readonly below?: ReactNode;
  readonly detail?: string | null;
  readonly dimmed?: boolean;
  readonly disabled?: boolean;
  readonly divider: boolean;
  readonly leading?: ReactNode;
  readonly meta?: string | null;
  readonly onPress?: () => void;
  readonly title: string;
  readonly titleStyle?: StyleProp<TextStyle>;
  readonly topAligned?: boolean;
  readonly trailing?: ReactNode;
}) {
  const body = (
    <>
      {leading}
      <View style={[styles.copy, dimmed ? styles.dimmed : null]}>
        <Text style={[styles.title, titleStyle]}>{title}</Text>
        {detail === undefined || detail === null ? null : (
          <Text style={styles.detail}>{detail}</Text>
        )}
        {meta === undefined || meta === null ? null : (
          <Text style={styles.meta}>{meta}</Text>
        )}
      </View>
      {trailing}
      {onPress === undefined || trailing !== undefined ? null : (
        <ChevronRight color={color.textMuted} size={16} strokeWidth={2} />
      )}
    </>
  );

  return (
    <View style={[styles.root, divider ? styles.divider : null]}>
      {onPress === undefined ? (
        <View
          accessibilityLabel={accessibilityLabel}
          accessible={accessibilityLabel !== undefined}
          style={[styles.main, topAligned ? styles.top : null]}
        >
          {body}
        </View>
      ) : (
        <Pressable
          accessibilityHint={accessibilityHint}
          accessibilityLabel={accessibilityLabel ?? title}
          accessibilityRole="button"
          disabled={disabled}
          onPress={onPress}
          style={({ pressed }) => [
            styles.main,
            topAligned ? styles.top : null,
            pressed ? styles.pressed : null,
          ]}
        >
          {body}
        </Pressable>
      )}
      {below === undefined || below === null ? null : (
        <View
          style={[
            styles.below,
            leading === undefined ? null : styles.belowIndented,
          ]}
        >
          {below}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingVertical: spacing.lg,
    gap: spacing.md,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  main: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  top: {
    alignItems: "flex-start",
  },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: spacing.xs,
  },
  dimmed: {
    opacity: 0.55,
  },
  title: {
    ...textStyle.bodyStrong,
  },
  detail: {
    ...textStyle.caption,
  },
  meta: {
    ...textStyle.small,
    color: color.text,
  },
  below: {
    gap: spacing.md,
  },
  belowIndented: {
    marginLeft: iconTileSize + spacing.md,
  },
  pressed: {
    opacity: 0.72,
  },
});
