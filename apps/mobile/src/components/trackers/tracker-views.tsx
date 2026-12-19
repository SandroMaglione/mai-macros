import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { TextAction } from "@/components/ui/text-action";
import { trackerShortDate, type TrackerCell } from "@/lib/trackers";
import type { EntryDraft } from "@/machines/events-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import * as EventDomain from "@mai/event-tracking/domain";
import * as Trackers from "@mai/event-tracking/trackers";
import { Array } from "effect";
import { Check, Trash2 } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

const ScoreOptions = [1, 2, 3, 4, 5] as const;

export function TrackerBars({
  barColor,
  cells,
  height,
}: {
  readonly barColor: string;
  readonly cells: readonly TrackerCell[];
  readonly height: number;
}) {
  return (
    <View style={[styles.bars, { height }]}>
      {cells.map((cell) => (
        <View key={cell.dateKey} style={styles.barSlot}>
          <View
            style={[
              styles.bar,
              cell.covered
                ? {
                    backgroundColor: barColor,
                    height: Math.max(height * cell.fill, 4),
                  }
                : styles.barEmpty,
            ]}
          />
        </View>
      ))}
    </View>
  );
}

export function TrackerWeekRow({
  barColor,
  cells,
  divider,
  disabled,
  onPress,
  ongoingNote,
  summary,
  tracker,
}: {
  readonly barColor: string;
  readonly cells: readonly TrackerCell[];
  readonly divider: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly ongoingNote: string | null;
  readonly summary: string;
  readonly tracker: EventDomain.RecordableEvent;
}) {
  return (
    <Pressable
      accessibilityLabel={`${tracker.name}, ${summary}`}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.weekRow,
        divider ? styles.weekRowDivider : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <Text style={styles.weekEmoji}>{tracker.emoji}</Text>
      <View style={styles.weekName}>
        <Text numberOfLines={1} style={styles.weekTitle}>
          {tracker.name}
        </Text>
        {ongoingNote === null ? null : (
          <Text
            numberOfLines={1}
            style={[styles.weekNote, { color: barColor }]}
          >
            {ongoingNote}
          </Text>
        )}
      </View>
      <TrackerBars barColor={barColor} cells={cells} height={26} />
      <Text numberOfLines={1} style={styles.weekSummary}>
        {summary}
      </Text>
    </Pressable>
  );
}

export function TrackerEntrySheet({
  busy,
  draft,
  onChangeAmount,
  onChangeNote,
  onChangeScore,
  onClose,
  onSave,
  onToggleOngoing,
  saveEnabled,
  tracker,
}: {
  readonly busy: boolean;
  readonly draft: EntryDraft;
  readonly onChangeAmount: (value: string) => void;
  readonly onChangeNote: (value: string) => void;
  readonly onChangeScore: (value: number) => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
  readonly onToggleOngoing: () => void;
  readonly saveEnabled: boolean;
  readonly tracker: EventDomain.RecordableEvent;
}) {
  return (
    <Sheet
      actions={
        <Button disabled={busy || !saveEnabled} onPress={onSave}>
          Save
        </Button>
      }
      dismissLabel={`Close ${tracker.name}`}
      onDismiss={busy ? null : onClose}
      subtitle="Today"
      title={`${tracker.emoji} ${tracker.name}`}
    >
      <View style={styles.entryForm}>
        {tracker.kind === "score" ? (
          <View accessibilityRole="radiogroup" style={styles.scoreRow}>
            {ScoreOptions.map((score) => {
              const active = draft.score === score;

              return (
                <Pressable
                  accessibilityLabel={`Score ${score}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, disabled: busy }}
                  disabled={busy}
                  key={score}
                  onPress={() => {
                    onChangeScore(score);
                  }}
                  style={({ pressed }) => [
                    styles.scoreOption,
                    active ? styles.scoreOptionActive : null,
                    pressed ? styles.pressed : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.scoreText,
                      active ? styles.scoreTextActive : null,
                    ]}
                  >
                    {score}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {tracker.kind === "count" ? (
          <Field
            editable={!busy}
            keyboardType="decimal-pad"
            label={
              tracker.unit === EventDomain.MinutesUnit
                ? "Minutes"
                : (tracker.unit ?? "Times")
            }
            onChangeText={onChangeAmount}
            placeholder="1"
            value={draft.amountInput}
          />
        ) : null}

        <Field
          editable={!busy}
          label="Note"
          maxLength={500}
          multiline
          onChangeText={onChangeNote}
          placeholder={tracker.kind === "note" ? "What happened" : "Optional"}
          value={draft.noteInput}
        />

        {tracker.kind === "note" ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: draft.ongoing, disabled: busy }}
            disabled={busy}
            onPress={onToggleOngoing}
            style={({ pressed }) => [
              styles.ongoingToggle,
              pressed ? styles.pressed : null,
            ]}
          >
            <View
              style={[
                styles.checkbox,
                draft.ongoing ? styles.checkboxOn : null,
              ]}
            >
              {draft.ongoing ? (
                <Check color={color.primaryForeground} size={16} />
              ) : null}
            </View>
            <Text style={styles.ongoingText}>Still going on</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

export function TrackerSheet({
  barColor,
  busy,
  cells,
  entries,
  onClose,
  onDelete,
  onEnd,
  summary,
  todayDateKey,
  tracker,
}: {
  readonly barColor: string;
  readonly busy: boolean;
  readonly cells: readonly TrackerCell[];
  readonly entries: readonly EventDomain.RecordedEvent[];
  readonly onClose: () => void;
  readonly onDelete: (entry: EventDomain.RecordedEvent) => void;
  readonly onEnd: (entry: EventDomain.RecordedEvent) => void;
  readonly summary: string;
  readonly todayDateKey: EventDomain.DateKey;
  readonly tracker: EventDomain.RecordableEvent;
}) {
  return (
    <Sheet
      dismissLabel={`Close ${tracker.name}`}
      onDismiss={busy ? null : onClose}
      subtitle={`Last 30 days · ${summary}`}
      title={`${tracker.emoji} ${tracker.name}`}
    >
      <ScrollView
        contentContainerStyle={styles.sheetContent}
        showsVerticalScrollIndicator={false}
        style={styles.sheetScroll}
      >
        <TrackerBars barColor={barColor} cells={cells} height={72} />
        <View style={styles.axis}>
          <Text style={styles.axisText}>30 days ago</Text>
          <Text style={styles.axisText}>Today</Text>
        </View>

        {!Array.isReadonlyArrayNonEmpty(entries) ? (
          <Text style={styles.emptyText}>Nothing in the last 30 days</Text>
        ) : (
          entries.map((entry, index) => {
            const value = Trackers.formatEntryValue({ entry, tracker });
            const last = Trackers.entryLastDateKey({ entry, todayDateKey });

            return (
              <View
                key={entry.id}
                style={[
                  styles.entryRow,
                  index > 0 ? styles.entryDivider : null,
                ]}
              >
                <View style={styles.entryMain}>
                  <Text style={styles.entryDate}>
                    {entry.ongoing
                      ? `Since ${trackerShortDate({ dateKey: entry.dateKey })}`
                      : last === entry.dateKey
                        ? trackerShortDate({ dateKey: entry.dateKey })
                        : `${trackerShortDate({ dateKey: entry.dateKey })} – ${trackerShortDate({ dateKey: last })}`}
                    {value === "" ? "" : `  ·  ${value}`}
                  </Text>
                  {entry.note === undefined ? null : (
                    <Text style={styles.entryNote}>{entry.note}</Text>
                  )}
                </View>
                {entry.ongoing ? (
                  <TextAction
                    disabled={busy}
                    label="End"
                    onPress={() => {
                      onEnd(entry);
                    }}
                    tone="accent"
                  />
                ) : (
                  <TextAction
                    accessibilityLabel={`Remove ${tracker.name} of ${entry.dateKey}`}
                    disabled={busy}
                    icon={Trash2}
                    label=""
                    onPress={() => {
                      onDelete(entry);
                    }}
                    tone="muted"
                  />
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  bars: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
  },
  barSlot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    height: "100%",
  },
  bar: {
    width: "100%",
    minWidth: 4,
    maxWidth: 14,
    borderRadius: radius.xs,
  },
  barEmpty: {
    height: 4,
    backgroundColor: color.progressTrack,
  },
  weekRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: layout.rowHeight,
    paddingVertical: spacing.sm,
  },
  weekRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.hairline,
  },
  weekEmoji: {
    fontSize: 22,
    width: 30,
    textAlign: "center",
  },
  weekName: {
    flex: 1,
    minWidth: 0,
  },
  weekTitle: {
    ...textStyle.bodyStrong,
  },
  weekNote: {
    ...textStyle.caption,
  },
  weekSummary: {
    ...textStyle.caption,
    width: 84,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  pressed: {
    opacity: 0.7,
  },
  entryForm: {
    gap: spacing.lg,
    paddingBottom: spacing.sm,
  },
  scoreRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  scoreOption: {
    flex: 1,
    height: layout.controlHeight,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.field,
    backgroundColor: color.field,
    borderWidth: 1,
    borderColor: color.fieldBorder,
  },
  scoreOptionActive: {
    backgroundColor: color.primary,
    borderColor: color.primary,
  },
  scoreText: {
    ...textStyle.heading,
  },
  scoreTextActive: {
    color: color.primaryForeground,
  },
  ongoingToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: layout.minTapTarget,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: radius.xs,
    borderWidth: 1.5,
    borderColor: color.controlBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxOn: {
    backgroundColor: color.primary,
    borderColor: color.primary,
  },
  ongoingText: {
    ...textStyle.body,
  },
  sheetScroll: {
    maxHeight: 460,
  },
  sheetContent: {
    gap: spacing.sm,
    paddingBottom: spacing.lg,
  },
  axis: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  axisText: {
    ...textStyle.micro,
    color: color.textSubtle,
  },
  emptyText: {
    ...textStyle.small,
    color: color.textSubtle,
  },
  entryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  entryDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.hairline,
  },
  entryMain: {
    flex: 1,
    gap: spacing.xxs,
  },
  entryDate: {
    ...textStyle.bodyStrong,
  },
  entryNote: {
    ...textStyle.small,
  },
});
