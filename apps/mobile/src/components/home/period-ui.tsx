import { HomeTabBar } from "@/components/home/home-tab-bar";
import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { LoadingView } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { color, radius, spacing, tokens } from "@/theme/tokens";
import type * as Domain from "@mai/nutrition/domain";
import { openPeriodDetails } from "@/lib/home-navigation";
import { router } from "expo-router";
import type { LucideIcon } from "lucide-react-native";
import { ChevronRight, Plus } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function PeriodScreen({
  above,
  bottomDateKey,
  center,
  children,
  leading,
  trailing,
}: {
  readonly above: ReactNode;
  readonly bottomDateKey: Domain.DateKey;
  readonly center?: ReactNode;
  readonly children: ReactNode;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
}) {
  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top"]}
        scroll
        scrollProps={{ contentInsetAdjustmentBehavior: "never" }}
        style={styles.headerSafeArea}
      >
        <AppHeader
          above={above}
          center={center}
          embedded
          leading={leading}
          shadow
          style={styles.header}
          trailing={trailing}
        />
        <View style={styles.body}>{children}</View>
      </AppScreen>
      <HomeTabBar dateKey={bottomDateKey} />
    </View>
  );
}

export function PeriodLoading({ message }: { readonly message: string }) {
  return (
    <View style={styles.status}>
      <LoadingView message={message} />
    </View>
  );
}

export function PeriodFailed({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <View style={styles.status}>
      <Notice message={message} title="Could not load" tone="danger" />
      <Button onPress={onRetry} variant="secondary">
        Try again
      </Button>
    </View>
  );
}

export function PeriodNoPlans({ dateKey }: { readonly dateKey: string }) {
  return (
    <View style={styles.status}>
      <Notice
        message="Create a meal plan to see weekly and monthly trends."
        title="No meal plan yet"
        tone="neutral"
      />
      <Button
        icon={Plus}
        onPress={() => {
          router.push({ pathname: "/plans/new", params: { dateKey } });
        }}
      >
        Create plan
      </Button>
    </View>
  );
}

export function Card({
  children,
  onPress,
  accessibilityLabel,
}: {
  readonly accessibilityLabel?: string;
  readonly children: ReactNode;
  readonly onPress?: () => void;
}) {
  return onPress === undefined ? (
    <View style={styles.card}>{children}</View>
  ) : (
    <Pressable
      accessibilityHint="Opens the details"
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
    >
      {children}
    </Pressable>
  );
}

export function CardHeader({
  aside,
  asideMuted,
  title,
}: {
  readonly aside?: string;
  readonly asideMuted?: string;
  readonly title: string;
}) {
  return (
    <View style={styles.cardHeader}>
      <Text style={styles.cardTitle}>{title}</Text>
      {aside === undefined && asideMuted === undefined ? null : (
        <Text numberOfLines={1} style={styles.cardAside}>
          {aside === undefined ? null : (
            <Text style={styles.cardAsideValue}>{aside}</Text>
          )}
          {asideMuted === undefined ? null : ` ${asideMuted}`}
        </Text>
      )}
    </View>
  );
}

export function Caption({ children }: { readonly children: ReactNode }) {
  return <Text style={styles.caption}>{children}</Text>;
}

export function ValueRow({
  first = false,
  label,
  marker,
  value,
}: {
  readonly first?: boolean;
  readonly label: string;
  readonly marker?: ReactNode;
  readonly value: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      style={[styles.valueRow, first ? null : styles.divider]}
    >
      <Text style={styles.valueRowLabel}>
        {marker}
        {label}
      </Text>
      <Text style={styles.valueRowValue}>{value}</Text>
    </View>
  );
}

export function StatTile({
  caption,
  label,
  onPress,
  value,
}: {
  readonly caption: string;
  readonly label: string;
  readonly onPress: () => void;
  readonly value: string;
}) {
  return (
    <Pressable
      accessibilityHint="Opens the details"
      accessibilityLabel={`${label}, ${value}, ${caption}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed ? styles.pressed : null]}
    >
      <Text numberOfLines={1} style={styles.tileLabel}>
        {label}
      </Text>
      <Text adjustsFontSizeToFit numberOfLines={1} style={styles.tileValue}>
        {value}
      </Text>
      <Text numberOfLines={1} style={styles.tileCaption}>
        {caption}
      </Text>
    </Pressable>
  );
}

export function TileRow({ children }: { readonly children: ReactNode }) {
  return <View style={styles.tileRow}>{children}</View>;
}

export function DetailLinks({
  endDateKey,
  startDateKey,
}: {
  readonly endDateKey: string;
  readonly startDateKey: string;
}) {
  return (
    <View style={styles.card}>
      <LinkRow
        first
        label="Nutrients, foods and spending"
        onPress={() => {
          openPeriodDetails({ endDateKey, startDateKey, tab: "nutrition" });
        }}
      />
      <LinkRow
        label="Weight log and import"
        onPress={() => {
          openPeriodDetails({ endDateKey, startDateKey, tab: "weight" });
        }}
      />
    </View>
  );
}

export function LinkRow({
  first = false,
  label,
  onPress,
}: {
  readonly first?: boolean;
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.linkRow,
        first ? null : styles.divider,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text style={styles.linkLabel}>{label}</Text>
      <ChevronRight color={color.textMuted} size={16} />
    </Pressable>
  );
}

export function HeaderIconButton({
  accessibilityLabel,
  icon: Icon,
  onPress,
}: {
  readonly accessibilityLabel: string;
  readonly icon: LucideIcon;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerIconButton,
        pressed ? styles.pressed : null,
      ]}
    >
      <Icon color={color.white} size={22} strokeWidth={3} />
    </Pressable>
  );
}

export const periodStyles = StyleSheet.create({
  headerTitle: {
    color: color.text,
    fontSize: tokens.type.size.lg,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.lg,
    fontVariant: ["tabular-nums"],
  },
  headerMuted: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  sectionLabel: {
    color: color.textMuted,
    fontSize: 11,
    fontWeight: tokens.type.weight.semibold,
    letterSpacing: 0.6,
    lineHeight: tokens.type.lineHeight.xs,
    textTransform: "uppercase",
  },
  rowTitle: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  mutedSmall: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  body: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.sm,
  },
  divider: {
    borderTopColor: color.hairline,
    borderTopWidth: 1,
  },
  pressed: {
    opacity: 0.82,
  },
});

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  content: {
    gap: 0,
    paddingBottom: spacing.xl,
    backgroundColor: color.bg,
  },
  headerSafeArea: {
    backgroundColor: color.header,
  },
  header: {
    marginBottom: 0,
  },
  body: {
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  status: {
    minHeight: 260,
    justifyContent: "center",
    gap: spacing.lg,
  },
  card: {
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    padding: spacing.md,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  cardTitle: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  cardAside: {
    flexShrink: 1,
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  cardAsideValue: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.bold,
  },
  caption: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
  },
  valueRow: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  valueRowLabel: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.sm,
  },
  valueRowValue: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.bold,
    lineHeight: tokens.type.lineHeight.sm,
    fontVariant: ["tabular-nums"],
  },
  divider: {
    borderTopColor: color.hairline,
    borderTopWidth: 1,
  },
  tileRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  tile: {
    minWidth: 0,
    flex: 1,
    gap: 2,
    borderRadius: radius.lg,
    backgroundColor: color.surface,
    padding: spacing.md,
  },
  tileLabel: {
    color: color.textMuted,
    fontSize: 11,
    fontWeight: tokens.type.weight.semibold,
    letterSpacing: 0.6,
    lineHeight: tokens.type.lineHeight.xs,
    textTransform: "uppercase",
  },
  tileValue: {
    color: color.text,
    fontSize: tokens.type.size.xl,
    fontWeight: tokens.type.weight.bold,
    lineHeight: tokens.type.lineHeight.xl,
    fontVariant: ["tabular-nums"],
  },
  tileCaption: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  linkRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  linkLabel: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    fontWeight: tokens.type.weight.semibold,
    lineHeight: tokens.type.lineHeight.sm,
  },
  headerIconButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
  },
  pressed: {
    opacity: 0.82,
  },
});
