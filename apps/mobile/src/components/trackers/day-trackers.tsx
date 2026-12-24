import { useMachine } from "@/hooks/use-machine";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  trackerColor,
  trackerDayEntries,
  trackerDayText,
  trackerShortDate,
} from "@/lib/trackers";
import {
  DayTrackersEvents,
  DayTrackersMachine,
  DayTrackersStates,
} from "@/machines/day-trackers-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import type * as EventDomain from "@mai/event-tracking/domain";
import { Array } from "effect";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function DayTrackers({
  dateKey,
  todayDateKey,
}: {
  readonly dateKey: EventDomain.DateKey;
  readonly todayDateKey: EventDomain.DateKey;
}) {
  const [snapshot, send] = useMachine(() =>
    MachineAtoms.make(DayTrackersMachine, { dateKey, todayDateKey })
  );
  const { data, message } = snapshot.value;
  const adding = DayTrackersStates.matches(snapshot, "Adding");
  const canAdd = !adding;

  if (!Array.isReadonlyArrayNonEmpty(data.recordableEvents)) {
    return null;
  }

  const rows = data.recordableEvents.map((tracker, index) => ({
    tracker,
    tint: trackerColor({ index }),
    entries: trackerDayEntries({
      dateKey,
      entries: data.recordedEvents,
      todayDateKey,
      tracker,
    }),
  }));
  const notes = rows.filter(
    ({ tracker, entries }) =>
      tracker.kind === "note" && Array.isReadonlyArrayNonEmpty(entries)
  );
  const chips = rows.filter(
    ({ tracker, entries }) =>
      tracker.kind !== "note" || !Array.isReadonlyArrayNonEmpty(entries)
  );

  return (
    <View style={styles.section}>
      {notes.map(({ tracker, entries, tint }) => {
        const entry = entries[0];
        const since =
          entry !== undefined && entry.dateKey < dateKey
            ? `since ${trackerShortDate({ dateKey: entry.dateKey })}`
            : null;
        const text = trackerDayText({ entries, tracker });

        return (
          <Pressable
            accessibilityHint="Opens the tracker"
            accessibilityLabel={`${tracker.name}: ${text}`}
            accessibilityRole="button"
            key={tracker.id}
            onPress={() => {
              router.push({
                pathname: "/events",
                params: { tracker: tracker.id },
              });
            }}
            style={({ pressed }) => [
              styles.note,
              { borderLeftColor: tint },
              pressed ? styles.pressed : null,
            ]}
          >
            <Text style={styles.emoji}>{tracker.emoji}</Text>
            <Text numberOfLines={1} style={styles.noteText}>
              {text === "" ? tracker.name : text}
            </Text>
            {since === null ? null : (
              <Text style={styles.noteSince}>{since}</Text>
            )}
          </Pressable>
        );
      })}

      <View style={styles.chips}>
        {chips.map(({ tracker, entries, tint }) => {
          const logged = Array.isReadonlyArrayNonEmpty(entries);
          const quick =
            tracker.kind === "count" &&
            (tracker.unit === undefined || tracker.tapAmount !== undefined);
          const value = trackerDayText({ entries, tracker });

          return (
            <Pressable
              accessibilityHint={
                quick
                  ? tracker.tapAmount === undefined
                    ? "Adds one for this day"
                    : `Adds ${tracker.tapAmount} ${tracker.unit ?? ""} for this day`
                  : "Opens the tracker"
              }
              accessibilityLabel={
                logged
                  ? `${tracker.name}, ${value === "" ? "logged" : value}`
                  : `${tracker.name}, nothing logged`
              }
              accessibilityRole="button"
              disabled={quick && !canAdd}
              key={tracker.id}
              onLongPress={
                quick
                  ? () => {
                      router.push({
                        pathname: "/events",
                        params: { tracker: tracker.id },
                      });
                    }
                  : undefined
              }
              onPress={() => {
                if (quick) {
                  send(
                    DayTrackersEvents.AddOne({ recordableEventId: tracker.id })
                  );
                  return;
                }

                router.push({
                  pathname: "/events",
                  params: { tracker: tracker.id },
                });
              }}
              style={({ pressed }) => [
                styles.chip,
                logged ? { backgroundColor: `${tint}2e` } : null,
                pressed ? styles.pressed : null,
              ]}
            >
              <Text style={styles.emoji}>{tracker.emoji}</Text>
              <Text
                numberOfLines={1}
                style={[styles.chipName, logged ? styles.chipNameLogged : null]}
              >
                {tracker.name}
              </Text>
              {logged && value !== "" ? (
                <Text style={[styles.chipValue, { color: tint }]}>{value}</Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {message === null ? null : <Text style={styles.message}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  chip: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    backgroundColor: color.surface,
  },
  emoji: {
    fontSize: 16,
  },
  chipName: {
    ...textStyle.small,
    maxWidth: 140,
    color: color.textSubtle,
  },
  chipNameLogged: {
    color: color.text,
  },
  chipValue: {
    ...textStyle.small,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  note: {
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: spacing.md,
    borderLeftWidth: 3,
  },
  noteText: {
    ...textStyle.body,
    minWidth: 0,
    flex: 1,
  },
  noteSince: {
    ...textStyle.caption,
    color: color.textSubtle,
  },
  message: {
    ...textStyle.caption,
    color: color.dangerText,
  },
  pressed: {
    opacity: 0.72,
  },
});
