import { Card, periodStyles } from "@/components/home/period-ui";
import { AppScreen } from "@/components/ui/app-screen";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { LoadingView } from "@/components/ui/loading-view";
import { AppHeader } from "@/components/ui/mai-header";
import { Notice } from "@/components/ui/notice";
import { PillButton } from "@/components/ui/pill-button";
import { useMachine } from "@/hooks/use-machine";
import {
  actorLabel,
  groupByDay,
  summaryDetail,
  summaryLine,
  timeOfDay,
  undoButtonLabel,
  undoStateLabel,
} from "@/lib/activity-labels";
import { todayDateKey } from "@/lib/date-keys";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  ActivityEvents,
  ActivityMachine,
  ActivityStates,
} from "@/machines/activity-machine";
import type { ActivityIdentity } from "@/machines/activity-machine";
import { color, spacing, tokens } from "@/theme/tokens";
import type { ActivityEntry, ActivityId } from "@mai/api/activity";
import { Array, Option } from "effect";
import { router } from "expo-router";
import { ChevronLeft, History, RefreshCw } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";

export default function ActivityScreen() {
  return (
    <View style={styles.screen}>
      <AppScreen
        contentStyle={styles.content}
        safeAreaEdges={["top", "bottom"]}
        scroll
        topSafeAreaColor={color.header}
      >
        <AppHeader
          embedded
          eyebrow="Settings"
          leading={
            <IconButton
              accessibilityLabel="Back"
              icon={ChevronLeft}
              onPress={() => {
                router.back();
              }}
              variant="ghost"
            />
          }
          shadow
          title="Activity"
        />
        <ActivityContent />
      </AppScreen>
    </View>
  );
}

function ActivityContent() {
  const [snapshot, send] = useMachine(() => MachineAtoms.make(ActivityMachine));
  const failed = ActivityStates.get(snapshot, "Failed");
  const ready = ActivityStates.get(snapshot, "Ready");
  const undoing = ActivityStates.get(snapshot, "Ready.Undoing");
  const loadingMore = ActivityStates.matches(snapshot, "Ready.LoadingMore");
  const idle = ActivityStates.matches(snapshot, "Ready.Idle");

  if (Option.isSome(failed)) {
    return (
      <View style={styles.body}>
        <Notice
          message={failed.value.message}
          title="Activity unavailable"
          tone="danger"
        />
        <Button
          icon={RefreshCw}
          onPress={() => send(ActivityEvents.Retry())}
          variant="secondary"
        >
          Try again
        </Button>
      </View>
    );
  }

  if (Option.isNone(ready)) {
    return <LoadingView message="Loading activity" />;
  }

  const activity = ready.value;
  const undoingId = Option.match(undoing, {
    onNone: () => null,
    onSome: (state) => state.activityId,
  });

  return (
    <View style={styles.body}>
      <Text style={styles.intro}>
        Every change to your data, newest first: what this phone, your API
        tokens and connected apps wrote.
      </Text>
      {Array.isReadonlyArrayNonEmpty(activity.entries) ? null : (
        <Notice
          message="Nothing has been written to the server yet."
          title="No activity"
          tone="neutral"
        />
      )}
      {groupByDay({ entries: activity.entries, today: todayDateKey() }).map(
        (group) => (
          <View key={`${group.heading}-${group.entries[0]?.id ?? 0}`}>
            <Text style={styles.dayHeading}>{group.heading}</Text>
            <Card>
              {group.entries.map((entry, index) => (
                <View
                  key={entry.id}
                  style={index === 0 ? null : periodStyles.divider}
                >
                  <ActivityRow
                    canUndo={idle}
                    entry={entry}
                    identity={activity.identity}
                    notice={
                      activity.undoNotice?.activityId === entry.id
                        ? activity.undoNotice.message
                        : null
                    }
                    undoing={undoingId === entry.id}
                    onUndo={(activityId) =>
                      send(ActivityEvents.Undo({ activityId }))
                    }
                  />
                </View>
              ))}
            </Card>
          </View>
        )
      )}
      {activity.moreFailed === null ? null : (
        <Notice message={activity.moreFailed} tone="danger" />
      )}
      {activity.nextBefore === null ? null : (
        <Button
          disabled={!idle && !loadingMore}
          icon={History}
          loading={loadingMore}
          onPress={() => send(ActivityEvents.LoadMore())}
          variant="secondary"
        >
          Show older
        </Button>
      )}
    </View>
  );
}

function ActivityRow({
  canUndo,
  entry,
  identity,
  notice,
  onUndo,
  undoing,
}: {
  readonly canUndo: boolean;
  readonly entry: ActivityEntry;
  readonly identity: ActivityIdentity;
  readonly notice: string | null;
  readonly onUndo: (activityId: ActivityId) => void;
  readonly undoing: boolean;
}) {
  const actor = actorLabel({ actor: entry.actor, identity });
  const detail = summaryDetail(entry.summary);
  const state = undoStateLabel(entry.undo);
  const undone = entry.undo._tag === "Undone";
  return (
    <View style={styles.row}>
      <View style={styles.rowMain}>
        <View style={[styles.rowText, undone ? styles.undone : null]}>
          <Text numberOfLines={1} style={styles.meta}>
            {timeOfDay(entry.at)}
            {" · "}
            <Text style={styles.actor}>{actor.name}</Text>
            {actor.kind === null ? null : ` · ${actor.kind}`}
          </Text>
          <Text style={[styles.summary, undone ? styles.struck : null]}>
            {summaryLine(entry.summary)}
          </Text>
          {detail === null ? null : (
            <Text style={periodStyles.mutedSmall}>{detail}</Text>
          )}
        </View>
        {entry.undo._tag === "UndoAvailable" ? (
          <PillButton
            accessibilityLabel={`${undoButtonLabel(entry.summary)}: ${summaryLine(entry.summary)}`}
            disabled={!canUndo}
            label={undoButtonLabel(entry.summary)}
            loading={undoing}
            onPress={() => onUndo(entry.id)}
          />
        ) : (
          <Text style={undone ? styles.undoneTag : styles.stateTag}>
            {state}
          </Text>
        )}
      </View>
      {notice === null ? null : (
        <Notice message={notice} title="Not undone" tone="danger" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  content: {
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  body: {
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  intro: {
    color: color.textMuted,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.md,
  },
  dayHeading: {
    color: color.text,
    fontSize: tokens.type.size.md,
    fontWeight: tokens.type.weight.semibold,
    marginBottom: spacing.sm,
  },
  row: {
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  rowMain: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  undone: {
    opacity: 0.55,
  },
  meta: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    lineHeight: tokens.type.lineHeight.xs,
    fontVariant: ["tabular-nums"],
  },
  actor: {
    color: color.text,
    fontWeight: tokens.type.weight.semibold,
  },
  summary: {
    color: color.text,
    fontSize: tokens.type.size.sm,
    lineHeight: tokens.type.lineHeight.sm,
  },
  struck: {
    textDecorationLine: "line-through",
  },
  undoneTag: {
    color: color.textMuted,
    fontSize: tokens.type.size.xs,
    fontWeight: tokens.type.weight.semibold,
    paddingTop: spacing.xs,
  },
  stateTag: {
    maxWidth: 110,
    color: color.textSubtle,
    fontSize: tokens.type.size.xs,
    textAlign: "right",
    paddingTop: spacing.xs,
  },
});
