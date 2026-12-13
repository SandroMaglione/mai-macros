import { Group } from "@/components/ui/group";
import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine } from "@/hooks/use-machine";
import {
  activityHeadline,
  actorLabel,
  groupByDay,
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
import { color, layout, spacing, textStyle } from "@/theme/tokens";
import type { ActivityEntry } from "@mai/api/activity";
import { Array, Match, Option } from "effect";
import { router } from "expo-router";
import {
  BellRing,
  ChevronDown,
  History,
  KeyRound,
  Smartphone,
  Sparkles,
  type LucideIcon,
} from "lucide-react-native";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

export default function ActivityScreen() {
  return (
    <Page
      back={{
        label: "Settings",
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }
          router.replace("/settings");
        },
      }}
      title="Activity"
    >
      <ActivityContent />
    </Page>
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
      <RetryNotice
        message={failed.value.message}
        onRetry={() => send(ActivityEvents.Retry())}
        title="Activity unavailable"
      />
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

  if (!Array.isReadonlyArrayNonEmpty(activity.entries)) {
    return (
      <View style={styles.empty}>
        <IconTile icon={History} tone="violet" />
        <Text style={styles.emptyTitle}>Nothing changed yet</Text>
        <Text style={styles.emptyText}>
          What this phone, your tokens and connected apps write shows up here,
          with undo.
        </Text>
      </View>
    );
  }

  return (
    <>
      {groupByDay({ entries: activity.entries, today: todayDateKey() }).map(
        (group) => (
          <Group
            key={`${group.heading}-${group.entries[0]?.id ?? 0}`}
            title={group.heading}
          >
            <View>
              {group.entries.map((entry, index) => (
                <ActivityRow
                  canUndo={idle}
                  divider={index > 0}
                  entry={entry}
                  identity={activity.identity}
                  key={entry.id}
                  notice={
                    activity.undoNotice?.activityId === entry.id
                      ? activity.undoNotice.message
                      : null
                  }
                  onUndo={() =>
                    send(ActivityEvents.Undo({ activityId: entry.id }))
                  }
                  undoing={undoingId === entry.id}
                />
              ))}
            </View>
          </Group>
        )
      )}
      {activity.moreFailed === null ? null : (
        <Notice message={activity.moreFailed} tone="danger" />
      )}
      {activity.nextBefore === null ? null : (
        <View style={styles.more}>
          {loadingMore ? (
            <ActivityIndicator color={color.accent} size="small" />
          ) : (
            <TextAction
              disabled={!idle}
              label="Earlier activity"
              onPress={() => send(ActivityEvents.LoadMore())}
              trailingIcon={ChevronDown}
            />
          )}
        </View>
      )}
    </>
  );
}

function ActivityRow({
  canUndo,
  divider,
  entry,
  identity,
  notice,
  onUndo,
  undoing,
}: {
  readonly canUndo: boolean;
  readonly divider: boolean;
  readonly entry: ActivityEntry;
  readonly identity: ActivityIdentity;
  readonly notice: string | null;
  readonly onUndo: () => void;
  readonly undoing: boolean;
}) {
  const actor = actorLabel({ actor: entry.actor, identity });
  const headline = activityHeadline(entry.summary);
  const source: { readonly icon: LucideIcon; readonly tone: IconTileTone } =
    Match.valueTags(entry.actor, {
      Session: () => ({ icon: Smartphone, tone: "cool" as const }),
      Token: (token) =>
        identity.connectionIds.includes(token.credentialId)
          ? { icon: Sparkles, tone: "violet" as const }
          : identity.tokenIds.includes(token.credentialId)
            ? { icon: KeyRound, tone: "warm" as const }
            : { icon: KeyRound, tone: "neutral" as const },
      ReminderAction: () => ({ icon: BellRing, tone: "neutral" as const }),
    });
  const state = undoStateLabel(entry.undo);
  const who = [actor.name, actor.kind, timeOfDay(entry.at)]
    .filter((part): part is string => part !== null)
    .join(" · ");

  return (
    <ListRow
      accessibilityLabel={`${headline.title}. ${headline.detail ?? ""}. ${who}.${state === null ? "" : ` ${state}.`}`}
      below={
        notice === null ? null : (
          <Notice message={notice} title="Not undone" tone="danger" />
        )
      }
      detail={headline.detail}
      dimmed={entry.undo._tag === "Undone"}
      divider={divider}
      leading={<IconTile icon={source.icon} tone={source.tone} />}
      meta={who}
      title={headline.title}
      topAligned
      trailing={
        entry.undo._tag === "UndoAvailable" ? (
          <TextAction
            accessibilityLabel={`${undoButtonLabel(entry.summary)}: ${headline.title}`}
            disabled={!canUndo && !undoing}
            label={undoButtonLabel(entry.summary)}
            loading={undoing}
            onPress={onUndo}
          />
        ) : (
          <Text style={styles.state}>{state}</Text>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  empty: {
    alignItems: "flex-start",
    gap: spacing.md,
    paddingTop: spacing.xl,
  },
  emptyTitle: {
    ...textStyle.heading,
  },
  emptyText: {
    ...textStyle.small,
  },
  more: {
    minHeight: layout.rowHeight,
    alignItems: "flex-start",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
  },
  state: {
    ...textStyle.caption,
    maxWidth: layout.minTapTarget * 2,
    paddingTop: spacing.md,
    textAlign: "right",
  },
});
