import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { iconTileSize } from "@/components/ui/icon-tile";
import { ListRow } from "@/components/ui/list-row";
import { LoadingOverlay, LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page, type PageBack } from "@/components/ui/page";
import { TextAction } from "@/components/ui/text-action";
import { useMachine, useMachineValue } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dateKeyFromDate } from "@/lib/date-keys";
import { dayBackLabel } from "@/lib/date-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  EventTrackerEvents,
  EventTrackerMachine,
  EventTrackerStates,
  shiftEventDateKey,
  sortRecordableEvents,
  sortRecordedEvents,
  type PastEventSelection,
} from "@/machines/events-machine";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import * as EventDomain from "@mai/event-tracking/domain";
import * as NutritionDomain from "@mai/nutrition/domain";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, DateTime, Equal, HashMap, Option, Schema } from "effect";
import { Atom } from "effect/reactivity";
import { Redirect, router } from "expo-router";
import {
  ArchiveRestore,
  Minus,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
} from "lucide-react-native";
import { memo, useMemo } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

const EventsSearchParams = Schema.Struct({
  dateKey: Schema.optionalKey(NutritionDomain.DateKey),
  view: Schema.optionalKey(Schema.Literal("manage")),
});

const makeEventTrackerMachine = MachineAtoms.factory(EventTrackerMachine);

const eventTrackerDataAtom = Atom.family(
  (machine: ReturnType<typeof makeEventTrackerMachine>) =>
    Atom.mapResult(
      AtomMachine.select(machine, "Loaded"),
      Option.map(({ data }) => data)
    ).pipe(Atom.withEquality(Equal.equals))
);

export default function EventsScreen() {
  const search = useSchemaLocalSearchParams(EventsSearchParams);
  const today = Schema.decodeOption(EventDomain.DateKey)(
    dateKeyFromDate({ date: new Date() })
  );

  if (Option.isNone(search) || Option.isNone(today)) {
    return <Redirect href="/" />;
  }

  return (
    <EventTrackerRoute
      originDateKey={search.value.dateKey}
      todayDateKey={today.value}
      view={search.value.view}
    />
  );
}

function EventTrackerRoute({
  originDateKey,
  todayDateKey,
  view,
}: {
  readonly originDateKey: NutritionDomain.DateKey | undefined;
  readonly todayDateKey: EventDomain.DateKey;
  readonly view: "manage" | undefined;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    makeEventTrackerMachine({ todayDateKey })
  );
  const loadedData = useMachineValue(eventTrackerDataAtom(machine));
  const state = snapshot.state;
  const managing = view === "manage";

  const back: PageBack = managing
    ? {
        label: "Events",
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }

          router.replace({
            pathname: "/events",
            params:
              originDateKey === undefined ? {} : { dateKey: originDateKey },
          });
        },
      }
    : {
        label:
          originDateKey === undefined
            ? "Today"
            : dayBackLabel({ dateKey: originDateKey }),
        onPress: () => {
          if (router.canGoBack()) {
            router.back();
            return;
          }

          if (originDateKey === undefined) {
            router.replace("/");
            return;
          }

          router.replace({
            pathname: "/days/[dateKey]",
            params: { dateKey: originDateKey },
          });
        },
      };
  const title = managing ? "Manage events" : "Events";

  if (state.path === "Loading") {
    return (
      <Page back={back} title={title}>
        <LoadingView message="Loading events" />
      </Page>
    );
  }

  if (state.path === "Failure") {
    return (
      <Page back={back} title={title}>
        <RetryNotice
          message={state.value.message}
          onRetry={() => {
            send(EventTrackerEvents.Reload());
          }}
          title="Events unavailable"
        />
      </Page>
    );
  }

  const loaded = state.value;
  const data = Option.getOrElse(loadedData, () => loaded.data);
  const loadingOlder = EventTrackerStates.matches(
    snapshot,
    "Loaded.LoadingOlder"
  );
  const busy =
    !EventTrackerStates.matches(snapshot, "Loaded.Ready") && !loadingOlder;
  const activeRecordableEvents = sortRecordableEvents({
    recordableEvents: data.recordableEvents,
  }).filter((recordableEvent) => recordableEvent.archivedAt === undefined);

  return (
    <View style={styles.screen}>
      <Page
        back={back}
        flush={!managing}
        scroll={managing}
        subtitle={
          managing
            ? "The events you can record, in the order they appear."
            : undefined
        }
        title={title}
        titleAction={
          managing ? undefined : (
            <TextAction
              icon={SlidersHorizontal}
              label="Manage"
              onPress={() => {
                router.push({
                  pathname: "/events",
                  params: {
                    ...(originDateKey === undefined
                      ? {}
                      : { dateKey: originDateKey }),
                    view: "manage",
                  },
                });
              }}
            />
          )
        }
      >
        {loaded.notice === null ? null : (
          <View style={managing ? undefined : styles.gutter}>
            <Notice message={loaded.notice.message} tone={loaded.notice.tone} />
          </View>
        )}

        {managing ? (
          <ManageEventsPanel
            busy={busy}
            editingRecordableEventId={loaded.editingRecordableEventId}
            emojiInput={loaded.emojiInput}
            nameInput={loaded.nameInput}
            onArchive={(recordableEventId) => {
              send(
                EventTrackerEvents.ArchiveRecordableEvent({ recordableEventId })
              );
            }}
            onBeginCreate={() => {
              send(EventTrackerEvents.BeginCreate());
            }}
            onCancelEdit={() => {
              send(EventTrackerEvents.CancelEdit());
            }}
            onChangeEmoji={(value) => {
              send(EventTrackerEvents.ChangeEmoji({ value }));
            }}
            onChangeName={(value) => {
              send(EventTrackerEvents.ChangeName({ value }));
            }}
            onEdit={(recordableEventId) => {
              send(
                EventTrackerEvents.EditRecordableEvent({ recordableEventId })
              );
            }}
            onSave={() => {
              send(EventTrackerEvents.SaveRecordableEvent());
            }}
            onUnarchive={(recordableEventId) => {
              send(
                EventTrackerEvents.UnarchiveRecordableEvent({
                  recordableEventId,
                })
              );
            }}
            recordableEvents={data.recordableEvents}
          />
        ) : (
          <RecordEventsPanel
            activeRecordableEvents={activeRecordableEvents}
            busy={busy}
            detailDateKey={loaded.detailDateKey}
            detailRecordableEventId={loaded.detailRecordableEventId}
            editingDateKey={loaded.editingDateKey}
            loadedStartDateKey={data.loadedStartDateKey}
            loadingOlder={loadingOlder}
            onCloseDayEditor={() => {
              send(EventTrackerEvents.CloseDayEditor());
            }}
            onCloseEventDetails={() => {
              send(EventTrackerEvents.CloseEventDetails());
            }}
            onDecrementPastEvent={(recordableEventId) => {
              send(
                EventTrackerEvents.DecrementPastEvent({ recordableEventId })
              );
            }}
            onDeleteRecordedEvent={(recordedEventId) => {
              send(EventTrackerEvents.DeleteRecordedEvent({ recordedEventId }));
            }}
            onLoadOlder={() => {
              send(EventTrackerEvents.LoadOlder());
            }}
            onIncrementPastEvent={(recordableEventId) => {
              send(
                EventTrackerEvents.IncrementPastEvent({ recordableEventId })
              );
            }}
            onOpenDayEditor={(dateKey) => {
              send(EventTrackerEvents.OpenDayEditor({ dateKey }));
            }}
            onOpenEventDetails={(input) => {
              send(EventTrackerEvents.OpenEventDetails(input));
            }}
            onRecordNow={(recordableEventId) => {
              send(EventTrackerEvents.RecordNow({ recordableEventId }));
            }}
            onRecordPastEvents={(input) => {
              send(EventTrackerEvents.RecordPastEvents(input));
            }}
            pastEventSelections={loaded.pastEventSelections}
            recordableEvents={data.recordableEvents}
            recordedEvents={data.recordedEvents}
            todayDateKey={snapshot.value.todayDateKey}
          />
        )}
      </Page>

      <LoadingOverlay
        message={EventTrackerViewModel.pendingMessage({
          path: state.state.path,
        })}
        visible={busy}
      />
    </View>
  );
}

function RecordEventsPanel({
  activeRecordableEvents,
  busy,
  detailDateKey,
  detailRecordableEventId,
  editingDateKey,
  loadedStartDateKey,
  loadingOlder,
  onCloseDayEditor,
  onCloseEventDetails,
  onDecrementPastEvent,
  onDeleteRecordedEvent,
  onIncrementPastEvent,
  onLoadOlder,
  onOpenDayEditor,
  onOpenEventDetails,
  onRecordNow,
  onRecordPastEvents,
  pastEventSelections,
  recordableEvents,
  recordedEvents,
  todayDateKey,
}: {
  readonly activeRecordableEvents: readonly EventDomain.RecordableEvent[];
  readonly busy: boolean;
  readonly detailDateKey: EventDomain.DateKey | null;
  readonly detailRecordableEventId: EventDomain.RecordableEventId | null;
  readonly editingDateKey: EventDomain.DateKey | null;
  readonly loadedStartDateKey: EventDomain.DateKey;
  readonly loadingOlder: boolean;
  readonly onCloseDayEditor: () => void;
  readonly onCloseEventDetails: () => void;
  readonly onDecrementPastEvent: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onDeleteRecordedEvent: (
    recordedEventId: EventDomain.RecordedEventId
  ) => void;
  readonly onIncrementPastEvent: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onLoadOlder: () => void;
  readonly onOpenDayEditor: (dateKey: EventDomain.DateKey) => void;
  readonly onOpenEventDetails: (input: {
    readonly dateKey: EventDomain.DateKey;
    readonly recordableEventId: EventDomain.RecordableEventId;
  }) => void;
  readonly onRecordNow: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onRecordPastEvents: (input: {
    readonly dateKey: EventDomain.DateKey;
    readonly recordableEventIds: readonly EventDomain.RecordableEventId[];
  }) => void;
  readonly pastEventSelections: readonly PastEventSelection[];
  readonly recordableEvents: readonly EventDomain.RecordableEvent[];
  readonly recordedEvents: readonly EventDomain.RecordedEvent[];
  readonly todayDateKey: EventDomain.DateKey;
}) {
  const timelineDays = useMemo(
    () =>
      EventTrackerViewModel.makeTimelineDays({
        endDateKey: todayDateKey,
        recordedEvents,
        startDateKey: loadedStartDateKey,
      }),
    [loadedStartDateKey, recordedEvents, todayDateKey]
  );
  const detailRecordableEvent =
    detailRecordableEventId === null
      ? undefined
      : recordableEvents.find(
          (recordableEvent) => recordableEvent.id === detailRecordableEventId
        );
  const detailRecordedEvents =
    detailDateKey === null || detailRecordableEventId === null
      ? []
      : recordedEvents.filter(
          (recordedEvent) =>
            recordedEvent.dateKey === detailDateKey &&
            recordedEvent.recordableEventId === detailRecordableEventId
        );

  return (
    <View style={styles.timelinePanel}>
      <FlatList
        contentContainerStyle={styles.timelineListContent}
        data={timelineDays}
        keyExtractor={(day) => day.dateKey}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={
          <View style={styles.timelineFooter}>
            {loadingOlder ? (
              <>
                <ActivityIndicator color={color.accent} size="small" />
                <Text style={styles.timelineFooterText}>
                  Loading earlier days
                </Text>
              </>
            ) : (
              <Text style={styles.timelineFooterText}>
                Scroll for earlier days
              </Text>
            )}
          </View>
        }
        onEndReached={() => {
          if (!busy && !loadingOlder) {
            onLoadOlder();
          }
        }}
        onEndReachedThreshold={0.45}
        renderItem={({ item }) => (
          <EventTimelineDayRow
            busy={busy}
            day={item}
            hasActiveRecordableEvents={Array.isReadonlyArrayNonEmpty(
              activeRecordableEvents
            )}
            onOpenDay={() => {
              onOpenDayEditor(item.dateKey);
            }}
            onOpenEvent={(recordableEventId) => {
              onOpenEventDetails({
                dateKey: item.dateKey,
                recordableEventId,
              });
            }}
            recordableEvents={recordableEvents}
            todayDateKey={todayDateKey}
          />
        )}
        showsVerticalScrollIndicator={false}
        style={styles.timelineList}
      />

      <View style={styles.quickRecordDock}>
        {Array.isReadonlyArrayNonEmpty(activeRecordableEvents) ? (
          <ScrollView
            contentContainerStyle={styles.quickEventRow}
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
          >
            {activeRecordableEvents.map((recordableEvent) => (
              <QuickRecordEventButton
                disabled={busy}
                key={recordableEvent.id}
                onPress={() => {
                  onRecordNow(recordableEvent.id);
                }}
                recordableEvent={recordableEvent}
              />
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.emptyText}>
            Add an event in Manage to start recording.
          </Text>
        )}
      </View>

      {editingDateKey === null ? null : (
        <DayEventPickerDialog
          activeRecordableEvents={activeRecordableEvents}
          busy={busy}
          dateKey={editingDateKey}
          key={editingDateKey}
          onClose={onCloseDayEditor}
          onCommit={(recordableEventIds) => {
            onRecordPastEvents({
              dateKey: editingDateKey,
              recordableEventIds,
            });
          }}
          onDecrement={onDecrementPastEvent}
          onIncrement={onIncrementPastEvent}
          selections={pastEventSelections}
        />
      )}

      {detailDateKey === null ||
      detailRecordableEvent === undefined ||
      !Array.isReadonlyArrayNonEmpty(detailRecordedEvents) ? null : (
        <EventDetailsDialog
          busy={busy}
          dateKey={detailDateKey}
          onClose={onCloseEventDetails}
          onDelete={onDeleteRecordedEvent}
          recordableEvent={detailRecordableEvent}
          recordedEvents={detailRecordedEvents}
        />
      )}
    </View>
  );
}

type EventTimelineDay = {
  readonly dateKey: EventDomain.DateKey;
  readonly recordedEvents: readonly EventDomain.RecordedEvent[];
};

type EventTimelineDayRowProps = {
  readonly busy: boolean;
  readonly day: EventTimelineDay;
  readonly hasActiveRecordableEvents: boolean;
  readonly onOpenDay: () => void;
  readonly onOpenEvent: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly recordableEvents: readonly EventDomain.RecordableEvent[];
  readonly todayDateKey: EventDomain.DateKey;
};

const EventTimelineDayRow = memo(
  function EventTimelineDayRow({
    busy,
    day,
    hasActiveRecordableEvents,
    onOpenDay,
    onOpenEvent,
    recordableEvents,
    todayDateKey,
  }: EventTimelineDayRowProps) {
    const isToday = day.dateKey === todayDateKey;
    const eventGroups = [
      ...EventTrackerViewModel.groupDayEvents({
        recordedEvents: day.recordedEvents,
      }),
    ].sort((left, right) => {
      const leftPosition =
        recordableEvents.find(
          (recordableEvent) => recordableEvent.id === left.recordableEventId
        )?.position ?? Number.MAX_SAFE_INTEGER;
      const rightPosition =
        recordableEvents.find(
          (recordableEvent) => recordableEvent.id === right.recordableEventId
        )?.position ?? Number.MAX_SAFE_INTEGER;

      return leftPosition - rightPosition;
    });
    const dayLabel = EventTrackerViewModel.formatTimelineDay({
      dateKey: day.dateKey,
      todayDateKey,
    });
    const dayDisabled = busy || isToday || !hasActiveRecordableEvents;

    return (
      <Pressable
        accessibilityLabel={
          isToday ? dayLabel.full : `Add events to ${dayLabel.full}`
        }
        accessibilityRole="button"
        accessibilityState={{ disabled: dayDisabled }}
        disabled={busy}
        onPress={() => {
          if (!dayDisabled) {
            onOpenDay();
          }
        }}
        style={({ pressed }) => [
          styles.timelineDay,
          pressed && !dayDisabled ? styles.pressed : null,
        ]}
      >
        <View style={styles.timelineDate}>
          <Text
            style={[
              styles.timelineWeekday,
              isToday ? styles.timelineToday : null,
            ]}
          >
            {isToday ? "Today" : dayLabel.weekday}
          </Text>
          <Text style={styles.timelineDateLabel}>{dayLabel.date}</Text>
        </View>

        <View style={styles.timelineEvents}>
          {Array.isReadonlyArrayNonEmpty(eventGroups) ? (
            eventGroups.map((group) => {
              const recordableEvent = recordableEvents.find(
                (candidate) => candidate.id === group.recordableEventId
              );

              return (
                <Pressable
                  accessibilityLabel={`${recordableEvent?.name ?? "Event"}, recorded ${group.recordedEvents.length} ${group.recordedEvents.length === 1 ? "time" : "times"}`}
                  accessibilityRole="button"
                  disabled={busy}
                  key={group.recordableEventId}
                  onPress={(event) => {
                    event.stopPropagation();
                    onOpenEvent(group.recordableEventId);
                  }}
                  style={({ pressed }) => [
                    styles.timelineEvent,
                    pressed && !busy ? styles.pressed : null,
                    busy ? styles.disabled : null,
                  ]}
                >
                  <Text style={styles.timelineEventEmoji}>
                    {recordableEvent?.emoji ?? "•"}
                  </Text>
                  {group.recordedEvents.length > 1 ? (
                    <Text style={styles.timelineEventCountText}>
                      {group.recordedEvents.length}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })
          ) : (
            <Text style={styles.timelineEmpty}>
              {dayDisabled ? "Nothing recorded" : "Nothing yet · tap to add"}
            </Text>
          )}
        </View>
      </Pressable>
    );
  },
  (...[previous, next]: [EventTimelineDayRowProps, EventTimelineDayRowProps]) =>
    previous.busy === next.busy &&
    previous.day === next.day &&
    previous.hasActiveRecordableEvents === next.hasActiveRecordableEvents &&
    previous.recordableEvents === next.recordableEvents &&
    previous.todayDateKey === next.todayDateKey
);

function DayEventPickerDialog({
  activeRecordableEvents,
  busy,
  dateKey,
  onClose,
  onCommit,
  onDecrement,
  onIncrement,
  selections,
}: {
  readonly activeRecordableEvents: readonly EventDomain.RecordableEvent[];
  readonly busy: boolean;
  readonly dateKey: EventDomain.DateKey;
  readonly onClose: () => void;
  readonly onCommit: (
    recordableEventIds: readonly EventDomain.RecordableEventId[]
  ) => void;
  readonly onDecrement: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onIncrement: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly selections: readonly PastEventSelection[];
}) {
  const total = selections.reduce((sum, selection) => sum + selection.count, 0);

  return (
    <Dialog
      actions={
        <>
          <Button
            disabled={busy}
            onPress={onClose}
            style={styles.dialogAction}
            variant="secondary"
          >
            Cancel
          </Button>
          <Button
            disabled={busy || total === 0}
            onPress={() => {
              const recordableEventIds = activeRecordableEvents.flatMap(
                (recordableEvent) =>
                  globalThis.Array.from(
                    {
                      length:
                        selections.find(
                          (selection) =>
                            selection.recordableEventId === recordableEvent.id
                        )?.count ?? 0,
                    },
                    () => recordableEvent.id
                  )
              );

              onCommit(recordableEventIds);
            }}
            style={styles.dialogAction}
          >
            {total === 0 ? "Add events" : `Add ${total}`}
          </Button>
        </>
      }
      dismissLabel="Close event picker"
      onDismiss={busy ? null : onClose}
      subtitle="Use + more than once to record repeats."
      title={EventTrackerViewModel.formatDateHeading({ dateKey })}
    >
      <ScrollView
        contentContainerStyle={styles.eventPickerList}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.dialogScroll}
      >
        {activeRecordableEvents.map((recordableEvent) => {
          const count =
            selections.find(
              (selection) => selection.recordableEventId === recordableEvent.id
            )?.count ?? 0;

          return (
            <View
              key={recordableEvent.id}
              style={[
                styles.eventPickerTile,
                count > 0 ? styles.eventPickerTileSelected : null,
                busy ? styles.disabled : null,
              ]}
            >
              <Text style={styles.eventPickerEmoji}>
                {recordableEvent.emoji}
              </Text>
              <Text numberOfLines={2} style={styles.eventPickerName}>
                {recordableEvent.name}
              </Text>
              <View style={styles.eventPickerActions}>
                <Pressable
                  accessibilityLabel={`Remove one ${recordableEvent.name}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy || count === 0 }}
                  disabled={busy || count === 0}
                  onPress={() => {
                    onDecrement(recordableEvent.id);
                  }}
                  style={({ pressed }) => [
                    styles.eventPickerAction,
                    pressed && !busy && count > 0 ? styles.pressed : null,
                    count === 0 ? styles.disabled : null,
                  ]}
                >
                  <Minus color={color.text} size={18} />
                </Pressable>
                <Text style={styles.eventPickerCount}>{count}</Text>
                <Pressable
                  accessibilityLabel={`Add one ${recordableEvent.name}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy }}
                  disabled={busy}
                  onPress={() => {
                    onIncrement(recordableEvent.id);
                  }}
                  style={({ pressed }) => [
                    styles.eventPickerAction,
                    styles.eventPickerAdd,
                    pressed && !busy ? styles.pressed : null,
                  ]}
                >
                  <Plus color={color.accent} size={18} />
                </Pressable>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </Dialog>
  );
}

function QuickRecordEventButton({
  disabled,
  onPress,
  recordableEvent,
}: {
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly recordableEvent: EventDomain.RecordableEvent;
}) {
  return (
    <Pressable
      accessibilityLabel={`Record ${recordableEvent.name} now`}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quickEvent,
        pressed && !disabled ? styles.quickEventPressed : null,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <Text style={styles.quickEventEmoji}>{recordableEvent.emoji}</Text>
      <Text numberOfLines={1} style={styles.quickEventName}>
        {recordableEvent.name}
      </Text>
    </Pressable>
  );
}

function EventDetailsDialog({
  busy,
  dateKey,
  onClose,
  onDelete,
  recordableEvent,
  recordedEvents,
}: {
  readonly busy: boolean;
  readonly dateKey: EventDomain.DateKey;
  readonly onClose: () => void;
  readonly onDelete: (recordedEventId: EventDomain.RecordedEventId) => void;
  readonly recordableEvent: EventDomain.RecordableEvent;
  readonly recordedEvents: readonly EventDomain.RecordedEvent[];
}) {
  return (
    <Dialog
      actions={
        <Button
          disabled={busy}
          onPress={onClose}
          style={styles.dialogAction}
          variant="secondary"
        >
          Close
        </Button>
      }
      dismissLabel="Close event details"
      onDismiss={busy ? null : onClose}
      subtitle={`Recorded ${recordedEvents.length} ${recordedEvents.length === 1 ? "time" : "times"} on ${EventTrackerViewModel.formatShortDate({ dateKey })}`}
      title={`${recordableEvent.emoji} ${recordableEvent.name}`}
    >
      <ScrollView style={styles.dialogScroll}>
        {recordedEvents.map((recordedEvent, index) => (
          <ListRow
            detail={
              EventTrackerViewModel.formatOccurrenceTime({ recordedEvent }) ??
              "No exact time"
            }
            divider={index > 0}
            key={recordedEvent.id}
            title={`Recording ${index + 1}`}
            trailing={
              <TextAction
                accessibilityLabel={`Remove recording ${index + 1} of ${recordableEvent.name}`}
                disabled={busy}
                icon={Trash2}
                label="Remove"
                onPress={() => {
                  Alert.alert(
                    "Remove this recording?",
                    `${recordableEvent.emoji} ${recordableEvent.name} will be removed from ${EventTrackerViewModel.formatDateHeading({ dateKey })}.`,
                    [
                      { style: "cancel", text: "Cancel" },
                      {
                        onPress: () => {
                          onDelete(recordedEvent.id);
                        },
                        style: "destructive",
                        text: "Remove",
                      },
                    ]
                  );
                }}
                tone="danger"
              />
            }
          />
        ))}
      </ScrollView>
    </Dialog>
  );
}

function ManageEventsPanel({
  busy,
  editingRecordableEventId,
  emojiInput,
  nameInput,
  onArchive,
  onBeginCreate,
  onCancelEdit,
  onChangeEmoji,
  onChangeName,
  onEdit,
  onSave,
  onUnarchive,
  recordableEvents,
}: {
  readonly busy: boolean;
  readonly editingRecordableEventId: EventDomain.RecordableEventId | null;
  readonly emojiInput: string;
  readonly nameInput: string;
  readonly onArchive: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onBeginCreate: () => void;
  readonly onCancelEdit: () => void;
  readonly onChangeEmoji: (value: string) => void;
  readonly onChangeName: (value: string) => void;
  readonly onEdit: (recordableEventId: EventDomain.RecordableEventId) => void;
  readonly onSave: () => void;
  readonly onUnarchive: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly recordableEvents: readonly EventDomain.RecordableEvent[];
}) {
  const sortedRecordableEvents = sortRecordableEvents({ recordableEvents });
  const activeRecordableEvents = sortedRecordableEvents.filter(
    (recordableEvent) => recordableEvent.archivedAt === undefined
  );
  const archivedRecordableEvents = sortedRecordableEvents.filter(
    (recordableEvent) => recordableEvent.archivedAt !== undefined
  );
  const nameValid = Option.isSome(
    Schema.decodeOption(EventDomain.RecordableEventName)(nameInput)
  );
  const emojiValid = Option.isSome(
    Schema.decodeOption(EventDomain.EventEmoji)(emojiInput)
  );
  const editing = editingRecordableEventId !== null;

  return (
    <>
      <Group
        action={
          editing ? (
            <TextAction
              disabled={busy}
              icon={Plus}
              label="New"
              onPress={onBeginCreate}
            />
          ) : undefined
        }
        description={
          editing
            ? "Names must be unique. Use exactly one emoji from your keyboard."
            : undefined
        }
        title={editing ? "Edit event" : "New event"}
      >
        <View style={styles.formStack}>
          <View style={styles.formRow}>
            <Field
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              error={
                emojiInput.length > 0 && !emojiValid ? "One emoji" : undefined
              }
              label="Emoji"
              onChangeText={onChangeEmoji}
              placeholder="🚶"
              style={styles.emojiField}
              value={emojiInput}
            />
            <Field
              autoCapitalize="words"
              autoCorrect={false}
              editable={!busy}
              label="Name"
              onChangeText={onChangeName}
              placeholder="Morning walk"
              style={styles.nameField}
              value={nameInput}
            />
          </View>
          <View style={styles.formActions}>
            {editing ? (
              <Button
                disabled={busy}
                onPress={onCancelEdit}
                style={styles.formAction}
                variant="secondary"
              >
                Cancel
              </Button>
            ) : null}
            <Button
              disabled={busy || !nameValid || !emojiValid}
              icon={editing ? Save : Plus}
              onPress={onSave}
              style={styles.formAction}
            >
              {editing ? "Save changes" : "Add event"}
            </Button>
          </View>
        </View>
      </Group>

      <Group lined title="Active">
        {!Array.isReadonlyArrayNonEmpty(activeRecordableEvents) ? (
          <Text style={styles.emptyText}>
            Add an event above or restore one from the archive.
          </Text>
        ) : (
          <View>
            {activeRecordableEvents.map((recordableEvent, index) => (
              <RecordableEventRow
                archived={false}
                busy={busy}
                divider={index > 0}
                key={recordableEvent.id}
                onArchive={() => {
                  onArchive(recordableEvent.id);
                }}
                onEdit={() => {
                  onEdit(recordableEvent.id);
                }}
                onUnarchive={() => {
                  onUnarchive(recordableEvent.id);
                }}
                recordableEvent={recordableEvent}
                selected={editingRecordableEventId === recordableEvent.id}
              />
            ))}
          </View>
        )}
      </Group>

      <Group
        description="Archived events stay in history and can be restored."
        lined
        title="Archived"
      >
        {!Array.isReadonlyArrayNonEmpty(archivedRecordableEvents) ? (
          <Text style={styles.emptyText}>No archived events.</Text>
        ) : (
          <View>
            {archivedRecordableEvents.map((recordableEvent, index) => (
              <RecordableEventRow
                archived
                busy={busy}
                divider={index > 0}
                key={recordableEvent.id}
                onArchive={() => {
                  onArchive(recordableEvent.id);
                }}
                onEdit={() => {
                  onEdit(recordableEvent.id);
                }}
                onUnarchive={() => {
                  onUnarchive(recordableEvent.id);
                }}
                recordableEvent={recordableEvent}
                selected={editingRecordableEventId === recordableEvent.id}
              />
            ))}
          </View>
        )}
      </Group>
    </>
  );
}

function RecordableEventRow({
  archived,
  busy,
  divider,
  onArchive,
  onEdit,
  onUnarchive,
  recordableEvent,
  selected,
}: {
  readonly archived: boolean;
  readonly busy: boolean;
  readonly divider: boolean;
  readonly onArchive: () => void;
  readonly onEdit: () => void;
  readonly onUnarchive: () => void;
  readonly recordableEvent: EventDomain.RecordableEvent;
  readonly selected: boolean;
}) {
  return (
    <ListRow
      accessibilityHint={`Edits ${recordableEvent.name}`}
      accessibilityLabel={`${recordableEvent.name}, ${archived ? "archived" : "active"}${selected ? ", editing" : ""}`}
      detail={selected ? "Editing above" : undefined}
      dimmed={archived}
      disabled={busy}
      divider={divider}
      leading={
        <View
          style={[styles.emojiTile, selected ? styles.emojiTileSelected : null]}
        >
          <Text style={styles.definitionEmoji}>{recordableEvent.emoji}</Text>
        </View>
      }
      onPress={onEdit}
      title={recordableEvent.name}
      trailing={
        <TextAction
          accessibilityLabel={`${archived ? "Restore" : "Archive"} ${recordableEvent.name}`}
          disabled={busy}
          icon={archived ? ArchiveRestore : undefined}
          label={archived ? "Restore" : "Archive"}
          onPress={archived ? onUnarchive : onArchive}
          tone={archived ? "accent" : "muted"}
        />
      }
    />
  );
}

const EventTrackerViewModel = {
  dateFromDateKey({ dateKey }: { readonly dateKey: EventDomain.DateKey }) {
    const [yearString, monthString, dayString] = dateKey.split("-");

    return new Date(
      Number(yearString),
      Number(monthString) - 1,
      Number(dayString)
    );
  },
  formatDateHeading({ dateKey }: { readonly dateKey: EventDomain.DateKey }) {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "long",
      weekday: "long",
      year: "numeric",
    }).format(EventTrackerViewModel.dateFromDateKey({ dateKey }));
  },
  formatOccurrenceTime({
    recordedEvent,
  }: {
    readonly recordedEvent: EventDomain.RecordedEvent;
  }) {
    if (recordedEvent.occurredAt === undefined) {
      return null;
    }

    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(DateTime.toEpochMillis(recordedEvent.occurredAt)));
  },
  formatShortDate({ dateKey }: { readonly dateKey: EventDomain.DateKey }) {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
    }).format(EventTrackerViewModel.dateFromDateKey({ dateKey }));
  },
  formatTimelineDay({
    dateKey,
    todayDateKey,
  }: {
    readonly dateKey: EventDomain.DateKey;
    readonly todayDateKey: EventDomain.DateKey;
  }) {
    const date = EventTrackerViewModel.dateFromDateKey({ dateKey });

    return {
      date: new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
      }).format(date),
      full: EventTrackerViewModel.formatDateHeading({ dateKey }),
      isToday: dateKey === todayDateKey,
      weekday: new Intl.DateTimeFormat(undefined, {
        weekday: "short",
      }).format(date),
    };
  },
  groupDayEvents({
    recordedEvents,
  }: {
    readonly recordedEvents: readonly EventDomain.RecordedEvent[];
  }): readonly {
    readonly recordableEventId: EventDomain.RecordableEventId;
    readonly recordedEvents: readonly EventDomain.RecordedEvent[];
  }[] {
    return sortRecordedEvents({ recordedEvents }).reduce<
      readonly {
        readonly recordableEventId: EventDomain.RecordableEventId;
        readonly recordedEvents: readonly EventDomain.RecordedEvent[];
      }[]
    >((groups, recordedEvent) => {
      const existingGroup = groups.find(
        (group) => group.recordableEventId === recordedEvent.recordableEventId
      );

      return existingGroup === undefined
        ? [
            ...groups,
            {
              recordableEventId: recordedEvent.recordableEventId,
              recordedEvents: [recordedEvent],
            },
          ]
        : groups.map((group) =>
            group.recordableEventId === recordedEvent.recordableEventId
              ? {
                  ...group,
                  recordedEvents: [...group.recordedEvents, recordedEvent],
                }
              : group
          );
    }, []);
  },
  makeTimelineDays({
    endDateKey,
    recordedEvents,
    startDateKey,
  }: {
    readonly endDateKey: EventDomain.DateKey;
    readonly recordedEvents: readonly EventDomain.RecordedEvent[];
    readonly startDateKey: EventDomain.DateKey;
  }): readonly EventTimelineDay[] {
    const recordedEventsByDate = recordedEvents.reduce(
      (eventsByDate, recordedEvent) =>
        HashMap.modifyAt(
          eventsByDate,
          recordedEvent.dateKey,
          Option.match({
            onNone: () => Option.some([recordedEvent]),
            onSome: (dayEvents) => Option.some([...dayEvents, recordedEvent]),
          })
        ),
      HashMap.empty<EventDomain.DateKey, readonly EventDomain.RecordedEvent[]>()
    );

    const days: EventTimelineDay[] = [];
    let currentDateKey = endDateKey;

    while (currentDateKey >= startDateKey) {
      days.push({
        dateKey: currentDateKey,
        recordedEvents: sortRecordedEvents({
          recordedEvents: HashMap.get(
            recordedEventsByDate,
            currentDateKey
          ).pipe(Option.getOrElse(() => [])),
        }),
      });

      const previousDateKey = shiftEventDateKey({
        dateKey: currentDateKey,
        days: -1,
      });

      if (previousDateKey === currentDateKey) {
        break;
      }

      currentDateKey = previousDateKey;
    }

    return days;
  },
  pendingMessage({ path }: { readonly path: string }) {
    if (path === "Loaded.RecordingNow") {
      return "Recording event";
    }

    if (path === "Loaded.RecordingPastEvents") {
      return "Recording past events";
    }

    if (path === "Loaded.DeletingRecordedEvent") {
      return "Deleting recorded event";
    }

    if (path === "Loaded.SavingRecordableEvent") {
      return "Saving event";
    }

    return "Updating event";
  },
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: color.bg,
  },
  gutter: {
    paddingHorizontal: spacing.gutter,
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.7,
  },
  emptyText: {
    ...textStyle.small,
  },
  timelinePanel: {
    minHeight: 0,
    flex: 1,
  },
  timelineList: {
    flex: 1,
  },
  timelineListContent: {
    paddingHorizontal: spacing.gutter,
    paddingBottom: spacing.lg,
  },
  timelineDay: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: color.rule,
  },
  timelineDate: {
    width: spacing.huge * 1.6,
    gap: spacing.xxs,
  },
  timelineWeekday: {
    ...textStyle.caption,
  },
  timelineToday: {
    color: color.accent,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  timelineDateLabel: {
    ...textStyle.bodyStrong,
  },
  timelineEvents: {
    minWidth: 0,
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  timelineEmpty: {
    ...textStyle.caption,
  },
  timelineEvent: {
    minWidth: layout.minTapTarget,
    minHeight: layout.minTapTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xxs,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.sm,
    backgroundColor: color.surface,
  },
  timelineEventEmoji: {
    ...textStyle.heading,
  },
  timelineEventCountText: {
    ...textStyle.caption,
    color: color.text,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  timelineFooter: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  timelineFooterText: {
    ...textStyle.caption,
  },
  quickRecordDock: {
    gap: spacing.sm,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: color.rule,
    backgroundColor: color.bg,
  },
  quickEventRow: {
    gap: spacing.sm,
  },
  quickEvent: {
    minHeight: layout.controlHeight,
    maxWidth: spacing.huge * 4,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
    backgroundColor: color.surface,
  },
  quickEventPressed: {
    backgroundColor: color.accentSoft,
  },
  quickEventEmoji: {
    ...textStyle.heading,
  },
  quickEventName: {
    ...textStyle.small,
    flexShrink: 1,
    color: color.text,
    fontWeight: textStyle.bodyStrong.fontWeight,
  },
  dialogScroll: {
    flexShrink: 1,
  },
  dialogAction: {
    minWidth: 0,
    flex: 1,
  },
  eventPickerList: {
    gap: spacing.sm,
  },
  eventPickerTile: {
    minHeight: layout.rowHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: color.bg,
  },
  eventPickerTileSelected: {
    backgroundColor: color.accentSoft,
  },
  eventPickerEmoji: {
    ...textStyle.heading,
  },
  eventPickerName: {
    ...textStyle.bodyStrong,
    minWidth: 0,
    flex: 1,
  },
  eventPickerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  eventPickerAction: {
    width: layout.minTapTarget,
    height: layout.minTapTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.chip,
    backgroundColor: color.surface,
  },
  eventPickerAdd: {
    backgroundColor: color.accentSoft,
  },
  eventPickerCount: {
    ...textStyle.number,
    minWidth: spacing.xl,
    textAlign: "center",
  },
  formStack: {
    gap: spacing.lg,
  },
  formRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  emojiField: {
    width: spacing.huge * 2.2,
  },
  nameField: {
    minWidth: 0,
    flex: 1,
  },
  formActions: {
    flexDirection: "row",
    gap: spacing.md,
  },
  formAction: {
    minWidth: 0,
    flex: 1,
  },
  emojiTile: {
    width: iconTileSize,
    height: iconTileSize,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.chip,
    backgroundColor: color.surface,
  },
  emojiTileSelected: {
    backgroundColor: color.accentSoft,
  },
  definitionEmoji: {
    ...textStyle.heading,
  },
});
