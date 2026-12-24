import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Field } from "@/components/ui/field";
import { Group } from "@/components/ui/group";
import { Row } from "@/components/ui/row";
import { LoadingOverlay, LoadingView } from "@/components/ui/loading-view";
import { Notice, RetryNotice } from "@/components/ui/notice";
import { Page, type PageBack } from "@/components/ui/page";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AttributeEditorForm } from "@/components/trackers/tracker-attributes";
import {
  TrackerEntryForm,
  TrackerHistory,
  TrackerWeekRow,
} from "@/components/trackers/tracker-views";
import { TextAction } from "@/components/ui/text-action";
import { useMachine, useMachineValue } from "@/hooks/use-machine";
import { useSchemaLocalSearchParams } from "@/hooks/use-schema-local-search-params";
import { dateKeyFromDate } from "@/lib/date-keys";
import { dayBackLabel } from "@/lib/date-labels";
import { MachineAtoms } from "@/lib/machine-runtime";
import {
  recentDateKeys,
  trackerCells,
  trackerColor,
  trackerDayText,
  trackerEntryDates,
  trackerEntryText,
  trackerEntryTimeText,
  trackerRangeText,
} from "@/lib/trackers";
import {
  EventTrackerEvents,
  EventTrackerMachine,
  EventTrackerStates,
  draftEntryInput,
  parseEntryAmount,
  shiftEventDateKey,
  sortRecordableEvents,
  sortRecordedEvents,
  type AttributeEditor,
  type EntryDraft,
  type PastEventSelection,
} from "@/machines/events-machine";
import {
  attributeFormDetail,
  type AttributeForm,
  type AttributeTextField,
  type EntryAttributeDraft,
} from "@/machines/tracker-attribute-drafts";
import { color, layout, radius, spacing, textStyle } from "@/theme/tokens";
import { activeAttributes } from "@mai/event-tracking/attributes";
import * as EventDomain from "@mai/event-tracking/domain";
import * as Trackers from "@mai/event-tracking/trackers";
import * as NutritionDomain from "@mai/nutrition/domain";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Array, Equal, HashMap, Option, Schema } from "effect";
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
  tracker: Schema.optionalKey(EventDomain.RecordableEventId),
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
      openRecordableEventId={search.value.tracker ?? null}
      originDateKey={search.value.dateKey}
      todayDateKey={today.value}
      view={search.value.view}
    />
  );
}

function EventTrackerRoute({
  openRecordableEventId,
  originDateKey,
  todayDateKey,
  view,
}: {
  readonly openRecordableEventId: EventDomain.RecordableEventId | null;
  readonly originDateKey: NutritionDomain.DateKey | undefined;
  readonly todayDateKey: EventDomain.DateKey;
  readonly view: "manage" | undefined;
}) {
  const [snapshot, send, machine] = useMachine(() =>
    makeEventTrackerMachine({ openRecordableEventId, todayDateKey })
  );
  const loadedData = useMachineValue(eventTrackerDataAtom(machine));
  const state = snapshot.state;
  const managing = view === "manage";

  const back: PageBack = managing
    ? {
        label: "Trackers",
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
  const title = managing ? "Manage trackers" : "Trackers";

  if (state.path === "Loading") {
    return (
      <Page back={back} title={title}>
        <LoadingView message="Loading trackers" />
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
          title="Trackers unavailable"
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
        {loaded.notice === null || loaded.entryDraft !== null ? null : (
          <View style={managing ? undefined : styles.gutter}>
            <Notice message={loaded.notice.message} tone={loaded.notice.tone} />
          </View>
        )}

        {managing ? (
          <ManageEventsPanel
            attributeEditor={loaded.attributeEditor}
            attributeForms={loaded.attributeForms}
            busy={busy}
            editingRecordableEventId={loaded.editingRecordableEventId}
            onAddAttributeOption={() => {
              send(EventTrackerEvents.AddAttributeOption());
            }}
            onChangeAttributeKind={(value) => {
              send(EventTrackerEvents.ChangeAttributeKind({ value }));
            }}
            onChangeAttributeText={(change) => {
              send(EventTrackerEvents.ChangeAttributeText(change));
            }}
            onCloseAttribute={() => {
              send(EventTrackerEvents.CloseAttribute());
            }}
            onOpenAttribute={(index) => {
              send(EventTrackerEvents.OpenAttribute({ index }));
            }}
            onRemoveAttribute={() => {
              send(EventTrackerEvents.RemoveAttribute());
            }}
            onRemoveAttributeOption={(index) => {
              send(EventTrackerEvents.RemoveAttributeOption({ index }));
            }}
            onSaveAttribute={() => {
              send(EventTrackerEvents.SaveAttribute());
            }}
            emojiInput={loaded.emojiInput}
            kindInput={loaded.kindInput}
            nameInput={loaded.nameInput}
            onChangeKind={(value) => {
              send(EventTrackerEvents.ChangeKind({ value }));
            }}
            onChangeUnit={(value) => {
              send(EventTrackerEvents.ChangeUnit({ value }));
            }}
            onChangeTapAmount={(value) => {
              send(EventTrackerEvents.ChangeTapAmount({ value }));
            }}
            tapAmountInput={loaded.tapAmountInput}
            unitInput={loaded.unitInput}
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
            entryDraft={loaded.entryDraft}
            entryMessage={loaded.notice?.message ?? null}
            focusRecordableEventId={loaded.focusRecordableEventId}
            onChangeEntryAmount={(value) => {
              send(EventTrackerEvents.ChangeEntryAmount({ value }));
            }}
            onChangeEntryAttribute={(change) => {
              send(EventTrackerEvents.ChangeEntryAttribute({ change }));
            }}
            onEditEntry={(recordedEvent) => {
              send(EventTrackerEvents.EditEntry({ recordedEvent }));
            }}
            onChangeEntryNote={(value) => {
              send(EventTrackerEvents.ChangeEntryNote({ value }));
            }}
            onChangeEntryScore={(value) => {
              send(EventTrackerEvents.ChangeEntryScore({ value }));
            }}
            onCloseEntry={() => {
              send(EventTrackerEvents.CloseEntry());
            }}
            onCloseTracker={() => {
              send(EventTrackerEvents.CloseTracker());
            }}
            onEndPeriod={(recordedEvent) => {
              send(EventTrackerEvents.EndPeriod({ recordedEvent }));
            }}
            onOpenEntry={(recordableEventId) => {
              send(EventTrackerEvents.OpenEntry({ recordableEventId }));
            }}
            onOpenTracker={(recordableEventId) => {
              send(EventTrackerEvents.OpenTracker({ recordableEventId }));
            }}
            onSaveEntry={() => {
              send(EventTrackerEvents.SaveEntry());
            }}
            onToggleEntryOngoing={() => {
              send(EventTrackerEvents.ToggleEntryOngoing());
            }}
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
  entryDraft,
  entryMessage,
  focusRecordableEventId,
  onChangeEntryAmount,
  onChangeEntryAttribute,
  onEditEntry,
  onChangeEntryNote,
  onChangeEntryScore,
  onCloseEntry,
  onCloseTracker,
  onEndPeriod,
  onOpenEntry,
  onOpenTracker,
  onSaveEntry,
  onToggleEntryOngoing,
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
  readonly entryDraft: EntryDraft | null;
  readonly entryMessage: string | null;
  readonly focusRecordableEventId: EventDomain.RecordableEventId | null;
  readonly onChangeEntryAmount: (value: string) => void;
  readonly onChangeEntryAttribute: (change: EntryAttributeDraft) => void;
  readonly onEditEntry: (recordedEvent: EventDomain.RecordedEvent) => void;
  readonly onChangeEntryNote: (value: string) => void;
  readonly onChangeEntryScore: (value: number) => void;
  readonly onCloseEntry: () => void;
  readonly onCloseTracker: () => void;
  readonly onEndPeriod: (recordedEvent: EventDomain.RecordedEvent) => void;
  readonly onOpenEntry: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onOpenTracker: (
    recordableEventId: EventDomain.RecordableEventId
  ) => void;
  readonly onSaveEntry: () => void;
  readonly onToggleEntryOngoing: () => void;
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
        todayDateKey,
      }),
    [loadedStartDateKey, recordedEvents, todayDateKey]
  );
  const weekDateKeys = recentDateKeys({ todayDateKey, days: 7 });
  const monthDateKeys = recentDateKeys({ todayDateKey, days: 30 });
  const countRecordableEvents = activeRecordableEvents.filter(
    (recordableEvent) => recordableEvent.kind === "count"
  );
  const entryTracker =
    entryDraft === null
      ? undefined
      : recordableEvents.find(
          (recordableEvent) =>
            recordableEvent.id === entryDraft.recordableEventId
        );
  const focusIndex = activeRecordableEvents.findIndex(
    (recordableEvent) => recordableEvent.id === focusRecordableEventId
  );
  const focusTracker = activeRecordableEvents[focusIndex];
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
            Trackers.entryCoversDate({
              entry: recordedEvent,
              dateKey: detailDateKey,
              todayDateKey,
            }) && recordedEvent.recordableEventId === detailRecordableEventId
        );

  return (
    <View style={styles.timelinePanel}>
      <FlatList
        contentContainerStyle={styles.timelineListContent}
        data={timelineDays}
        keyExtractor={(day) => day.dateKey}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          Array.isReadonlyArrayNonEmpty(activeRecordableEvents) ? (
            <View style={styles.weekPanel}>
              <Text style={styles.weekHeading}>Last 7 days</Text>
              {activeRecordableEvents.map((recordableEvent, index) => (
                <TrackerWeekRow
                  barColor={trackerColor({ index })}
                  cells={trackerCells({
                    dateKeys: weekDateKeys,
                    entries: recordedEvents,
                    todayDateKey,
                    tracker: recordableEvent,
                  })}
                  disabled={busy}
                  divider={index > 0}
                  key={recordableEvent.id}
                  onPress={() => {
                    onOpenTracker(recordableEvent.id);
                  }}
                  ongoingNote={trackerDayText({
                    entries: recordedEvents.filter(
                      (entry) =>
                        entry.recordableEventId === recordableEvent.id &&
                        recordableEvent.kind === "note" &&
                        entry.ongoing
                    ),
                    tracker: recordableEvent,
                  })}
                  summary={trackerRangeText({
                    endDateKey: todayDateKey,
                    entries: recordedEvents,
                    startDateKey: weekDateKeys[0] ?? todayDateKey,
                    todayDateKey,
                    totalDays: 7,
                    tracker: recordableEvent,
                  })}
                  tracker={recordableEvent}
                />
              ))}
              <Text style={styles.weekHeading}>Days</Text>
            </View>
          ) : undefined
        }
        ListFooterComponent={
          <View style={styles.timelineFooter}>
            {loadingOlder ? (
              <>
                <ActivityIndicator color={color.accent} size="small" />
                <Text style={styles.timelineFooterText}>
                  Loading earlier days
                </Text>
              </>
            ) : null}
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
                  if (
                    recordableEvent.kind === "count" &&
                    recordableEvent.unit === undefined &&
                    !Array.isReadonlyArrayNonEmpty(
                      activeAttributes(recordableEvent.attributes)
                    )
                  ) {
                    onRecordNow(recordableEvent.id);
                    return;
                  }

                  onOpenEntry(recordableEvent.id);
                }}
                recordableEvent={recordableEvent}
              />
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.emptyText}>No trackers yet</Text>
        )}
      </View>

      {entryDraft !== null && entryTracker !== undefined ? (
        <Sheet
          actions={
            <Button
              disabled={
                busy ||
                Option.isNone(
                  draftEntryInput({
                    draft: entryDraft,
                    recordableEvent: entryTracker,
                    todayDateKey,
                  })
                )
              }
              loading={busy}
              onPress={onSaveEntry}
            >
              Save
            </Button>
          }
          dismissLabel={`Close ${entryTracker.name}`}
          key="tracker"
          onDismiss={busy ? null : onCloseEntry}
          subtitle={
            entryDraft.recordedEvent === null
              ? "Today"
              : [
                  trackerEntryDates({
                    entry: entryDraft.recordedEvent,
                    todayDateKey,
                  }),
                  trackerEntryTimeText(entryDraft.recordedEvent),
                ]
                  .filter((part) => part !== null)
                  .join(" · ")
          }
          title={`${entryTracker.emoji} ${entryTracker.name}`}
        >
          <TrackerEntryForm
            busy={busy}
            draft={entryDraft}
            message={entryMessage}
            onChangeAmount={onChangeEntryAmount}
            onChangeAttribute={onChangeEntryAttribute}
            onChangeNote={onChangeEntryNote}
            onChangeScore={onChangeEntryScore}
            onToggleOngoing={onToggleEntryOngoing}
            tracker={entryTracker}
          />
        </Sheet>
      ) : focusTracker !== undefined ? (
        <Sheet
          dismissLabel={`Close ${focusTracker.name}`}
          key="tracker"
          onDismiss={busy ? null : onCloseTracker}
          subtitle={`Last 30 days · ${trackerRangeText({
            endDateKey: todayDateKey,
            entries: recordedEvents,
            startDateKey: monthDateKeys[0] ?? todayDateKey,
            todayDateKey,
            totalDays: 30,
            tracker: focusTracker,
          })}`}
          title={`${focusTracker.emoji} ${focusTracker.name}`}
        >
          <TrackerHistory
            barColor={trackerColor({ index: focusIndex })}
            busy={busy}
            cells={trackerCells({
              dateKeys: monthDateKeys,
              entries: recordedEvents,
              todayDateKey,
              tracker: focusTracker,
            })}
            entries={sortRecordedEvents({
              recordedEvents: recordedEvents.filter(
                (entry) =>
                  entry.recordableEventId === focusTracker.id &&
                  Trackers.entryLastDateKey({ entry, todayDateKey }) >=
                    (monthDateKeys[0] ?? todayDateKey)
              ),
            })}
            onDelete={(entry) => {
              _confirmRemoveRecording({
                dateKey: entry.dateKey,
                onConfirm: () => {
                  onDeleteRecordedEvent(entry.id);
                },
                recordableEvent: focusTracker,
              });
            }}
            onEdit={onEditEntry}
            onEnd={onEndPeriod}
            todayDateKey={todayDateKey}
            tracker={focusTracker}
          />
        </Sheet>
      ) : detailDateKey !== null &&
        detailRecordableEvent !== undefined &&
        Array.isReadonlyArrayNonEmpty(detailRecordedEvents) ? (
        <Sheet
          dismissLabel="Close event details"
          key="tracker"
          onDismiss={busy ? null : onCloseEventDetails}
          subtitle={EventTrackerViewModel.formatShortDate({
            dateKey: detailDateKey,
          })}
          title={`${detailRecordableEvent.emoji} ${detailRecordableEvent.name}`}
        >
          <EventDetails
            busy={busy}
            dateKey={detailDateKey}
            onDelete={onDeleteRecordedEvent}
            onEdit={onEditEntry}
            onEnd={onEndPeriod}
            recordableEvent={detailRecordableEvent}
            recordedEvents={detailRecordedEvents}
            todayDateKey={todayDateKey}
          />
        </Sheet>
      ) : null}

      {editingDateKey === null ? null : (
        <DayEventPickerDialog
          activeRecordableEvents={countRecordableEvents}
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
        accessibilityLabel={isToday ? dayLabel.full : `Add to ${dayLabel.full}`}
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
              const chipText =
                recordableEvent === undefined
                  ? ""
                  : trackerDayText({
                      entries: group.recordedEvents,
                      tracker: recordableEvent,
                    });

              return (
                <Pressable
                  accessibilityLabel={`${recordableEvent?.name ?? "Tracker"}${chipText === "" ? "" : `, ${chipText}`}`}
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
                  {chipText === "" ? null : (
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.timelineEventCountText,
                        recordableEvent?.kind === "note"
                          ? styles.timelineEventNote
                          : null,
                      ]}
                    >
                      {chipText}
                    </Text>
                  )}
                </Pressable>
              );
            })
          ) : (
            <Text style={styles.timelineEmpty}>
              {dayDisabled ? "Nothing recorded" : "Nothing yet"}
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
    <Sheet
      actions={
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
        >
          {total === 0 ? "Add" : `Add ${total}`}
        </Button>
      }
      dismissLabel="Close day"
      onDismiss={busy ? null : onClose}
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
    </Sheet>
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
      accessibilityLabel={`Record ${recordableEvent.name}`}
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

function EventDetails({
  busy,
  dateKey,
  onDelete,
  onEdit,
  onEnd,
  recordableEvent,
  recordedEvents,
  todayDateKey,
}: {
  readonly busy: boolean;
  readonly dateKey: EventDomain.DateKey;
  readonly onDelete: (recordedEventId: EventDomain.RecordedEventId) => void;
  readonly onEdit: (recordedEvent: EventDomain.RecordedEvent) => void;
  readonly onEnd: (recordedEvent: EventDomain.RecordedEvent) => void;
  readonly recordableEvent: EventDomain.RecordableEvent;
  readonly recordedEvents: readonly EventDomain.RecordedEvent[];
  readonly todayDateKey: EventDomain.DateKey;
}) {
  return (
    <View>
      {recordedEvents.map((recordedEvent, index) => (
        <Row
          accessibilityHint="Edits this entry"
          detail={EventTrackerViewModel.entryDetail({
            recordableEvent,
            recordedEvent,
            todayDateKey,
          })}
          detailLines={4}
          disabled={busy}
          divider={index > 0}
          key={recordedEvent.id}
          onPress={() => {
            onEdit(recordedEvent);
          }}
          title={EventTrackerViewModel.entryTitle({
            index,
            recordableEvent,
            recordedEvent,
          })}
          trailing={
            recordedEvent.ongoing ? (
              <TextAction
                disabled={busy}
                label="End"
                onPress={() => {
                  onEnd(recordedEvent);
                }}
                tone="accent"
              />
            ) : (
              <TextAction
                accessibilityLabel={`Remove recording ${index + 1} of ${recordableEvent.name}`}
                disabled={busy}
                icon={Trash2}
                label=""
                onPress={() => {
                  _confirmRemoveRecording({
                    dateKey,
                    onConfirm: () => {
                      onDelete(recordedEvent.id);
                    },
                    recordableEvent,
                  });
                }}
                tone="muted"
              />
            )
          }
        />
      ))}
    </View>
  );
}

function _confirmRemoveRecording({
  dateKey,
  onConfirm,
  recordableEvent,
}: {
  readonly dateKey: EventDomain.DateKey;
  readonly onConfirm: () => void;
  readonly recordableEvent: EventDomain.RecordableEvent;
}) {
  Alert.alert(
    "Remove this entry?",
    `${recordableEvent.emoji} ${recordableEvent.name} will be removed from ${EventTrackerViewModel.formatDateHeading({ dateKey })}.`,
    [
      { style: "cancel", text: "Cancel" },
      { onPress: onConfirm, style: "destructive", text: "Remove" },
    ]
  );
}

function ManageEventsPanel({
  attributeEditor,
  attributeForms,
  busy,
  onAddAttributeOption,
  onChangeAttributeKind,
  onChangeAttributeText,
  onCloseAttribute,
  onOpenAttribute,
  onRemoveAttribute,
  onRemoveAttributeOption,
  onSaveAttribute,
  editingRecordableEventId,
  emojiInput,
  kindInput,
  nameInput,
  onChangeKind,
  onChangeUnit,
  onChangeTapAmount,
  tapAmountInput,
  unitInput,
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
  readonly attributeEditor: AttributeEditor | null;
  readonly attributeForms: readonly AttributeForm[];
  readonly onAddAttributeOption: () => void;
  readonly onChangeAttributeKind: (value: AttributeForm["kind"]) => void;
  readonly onChangeAttributeText: (change: {
    readonly field: typeof AttributeTextField.Type;
    readonly value: string;
  }) => void;
  readonly onCloseAttribute: () => void;
  readonly onOpenAttribute: (index: number | null) => void;
  readonly onRemoveAttribute: () => void;
  readonly onRemoveAttributeOption: (index: number) => void;
  readonly onSaveAttribute: () => void;
  readonly busy: boolean;
  readonly editingRecordableEventId: EventDomain.RecordableEventId | null;
  readonly emojiInput: string;
  readonly kindInput: EventDomain.TrackerKind;
  readonly nameInput: string;
  readonly onChangeKind: (value: EventDomain.TrackerKind) => void;
  readonly onChangeUnit: (value: string) => void;
  readonly onChangeTapAmount: (value: string) => void;
  readonly tapAmountInput: string;
  readonly unitInput: string;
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
  const unitValid =
    unitInput.trim() === "" ||
    Option.isSome(Schema.decodeOption(EventDomain.TrackerUnit)(unitInput));
  const tapAmountValid =
    tapAmountInput.trim() === "" ||
    Option.isSome(parseEntryAmount(tapAmountInput));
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
        title={editing ? "Edit tracker" : "New tracker"}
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
              placeholder="Stretching"
              style={styles.nameField}
              value={nameInput}
            />
          </View>
          {editing ? null : (
            <SegmentedControl
              accessibilityRole="radiogroup"
              disabled={busy}
              onSelect={onChangeKind}
              options={[
                { label: "Count", value: "count" },
                { label: "Score 1–5", value: "score" },
                { label: "Note", value: "note" },
              ]}
              selected={kindInput}
            />
          )}
          {kindInput === "count" ? (
            <Field
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              error={unitValid ? undefined : "At most 16 characters"}
              helperText="Leave empty to count taps. min shows as hours."
              label="Unit"
              onChangeText={onChangeUnit}
              placeholder="cups, km, min"
              value={unitInput}
            />
          ) : null}
          {kindInput === "count" && unitInput.trim() !== "" ? (
            <Field
              editable={!busy}
              error={tapAmountValid ? undefined : "A number above 0"}
              helperText="A tap on Today adds this. Leave empty to open the tracker instead."
              keyboardType="decimal-pad"
              label="Tap adds"
              onChangeText={onChangeTapAmount}
              placeholder="0.25"
              value={tapAmountInput}
            />
          ) : null}
          <View>
            {attributeForms.map((form, index) => (
              <Row
                accessibilityHint="Edits this detail"
                detail={attributeFormDetail(form)}
                detailLines={2}
                disabled={busy}
                divider={index > 0}
                key={form.id ?? form.name}
                onPress={() => {
                  onOpenAttribute(index);
                }}
                title={form.name}
              />
            ))}
            <TextAction
              accessibilityHint="Adds a choice, a yes or no, or a number to fill in on each entry"
              disabled={busy}
              icon={Plus}
              label="Add a detail"
              onPress={() => {
                onOpenAttribute(null);
              }}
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
              disabled={
                busy ||
                !nameValid ||
                !emojiValid ||
                !unitValid ||
                !tapAmountValid
              }
              icon={editing ? Save : Plus}
              onPress={onSave}
              style={styles.formAction}
            >
              {editing ? "Save changes" : "Add tracker"}
            </Button>
          </View>
        </View>
      </Group>

      <Group lined title="Active">
        {!Array.isReadonlyArrayNonEmpty(activeRecordableEvents) ? (
          <Text style={styles.emptyText}>No active trackers</Text>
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

      <Group lined title="Archived">
        {!Array.isReadonlyArrayNonEmpty(archivedRecordableEvents) ? (
          <Text style={styles.emptyText}>No archived trackers</Text>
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

      {attributeEditor === null ? null : (
        <Sheet
          actions={
            <View style={styles.formActions}>
              {attributeEditor.index === null ? null : (
                <Button
                  onPress={onRemoveAttribute}
                  style={styles.formAction}
                  variant="danger"
                >
                  Remove
                </Button>
              )}
              <Button
                disabled={attributeEditor.form.name.trim() === ""}
                onPress={onSaveAttribute}
                style={styles.formAction}
              >
                Done
              </Button>
            </View>
          }
          onDismiss={onCloseAttribute}
          title={attributeEditor.index === null ? "New detail" : "Edit detail"}
        >
          <AttributeEditorForm
            disabled={busy}
            editor={attributeEditor}
            onAddOption={onAddAttributeOption}
            onChangeKind={onChangeAttributeKind}
            onChangeText={onChangeAttributeText}
            onRemoveOption={onRemoveAttributeOption}
          />
        </Sheet>
      )}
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
    <Row
      accessibilityHint={`Edits ${recordableEvent.name}`}
      accessibilityLabel={`${recordableEvent.name}, ${archived ? "archived" : "active"}${selected ? ", editing" : ""}`}
      dimmed={archived}
      disabled={busy}
      divider={divider}
      leading={
        <Text style={styles.definitionEmoji}>{recordableEvent.emoji}</Text>
      }
      detail={[
        EventTrackerViewModel.kindDetail({ recordableEvent }),
        ...activeAttributes(recordableEvent.attributes).map(({ name }) => name),
      ].join(" · ")}
      onPress={onEdit}
      title={recordableEvent.name}
      titleColor={selected ? color.accent : undefined}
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
  entryDetail({
    recordableEvent,
    recordedEvent,
    todayDateKey,
  }: {
    readonly recordableEvent: EventDomain.RecordableEvent;
    readonly recordedEvent: EventDomain.RecordedEvent;
    readonly todayDateKey: EventDomain.DateKey;
  }) {
    const span = Trackers.isPeriodEntry(recordedEvent)
      ? trackerEntryDates({ entry: recordedEvent, todayDateKey })
      : trackerEntryTimeText(recordedEvent);
    const detail = [
      span,
      trackerEntryText({ entry: recordedEvent, tracker: recordableEvent }),
    ]
      .filter((part) => part !== null && part !== "")
      .join("\n");

    return detail === "" ? null : detail;
  },
  entryTitle({
    index,
    recordableEvent,
    recordedEvent,
  }: {
    readonly index: number;
    readonly recordableEvent: EventDomain.RecordableEvent;
    readonly recordedEvent: EventDomain.RecordedEvent;
  }) {
    const value = Trackers.formatEntryValue({
      entry: recordedEvent,
      tracker: recordableEvent,
    });

    return value === "" ? `Entry ${index + 1}` : value;
  },
  kindDetail({
    recordableEvent,
  }: {
    readonly recordableEvent: EventDomain.RecordableEvent;
  }) {
    if (recordableEvent.kind === "score") {
      return "Score 1–5";
    }

    if (recordableEvent.kind === "note") {
      return "Note";
    }

    return recordableEvent.unit === undefined
      ? "Count"
      : `Count in ${recordableEvent.unit}`;
  },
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
    todayDateKey,
  }: {
    readonly endDateKey: EventDomain.DateKey;
    readonly recordedEvents: readonly EventDomain.RecordedEvent[];
    readonly startDateKey: EventDomain.DateKey;
    readonly todayDateKey: EventDomain.DateKey;
  }): readonly EventTimelineDay[] {
    const recordedEventsByDate = recordedEvents.reduce(
      (eventsByDate, recordedEvent) =>
        Trackers.entryDateKeysInRange({
          entry: recordedEvent,
          startDateKey,
          endDateKey,
          todayDateKey,
        }).reduce(
          (byDate, dateKey) =>
            HashMap.modifyAt(
              byDate,
              dateKey,
              Option.match({
                onNone: () => Option.some([recordedEvent]),
                onSome: (dayEvents) =>
                  Option.some([...dayEvents, recordedEvent]),
              })
            ),
          eventsByDate
        ),
      HashMap.empty<string, readonly EventDomain.RecordedEvent[]>()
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
      return "Saving";
    }

    if (path === "Loaded.RecordingPastEvents") {
      return "Saving";
    }

    if (path === "Loaded.DeletingRecordedEvent") {
      return "Removing";
    }

    if (path === "Loaded.EndingPeriod") {
      return "Ending";
    }

    if (path === "Loaded.SavingRecordableEvent") {
      return "Saving tracker";
    }

    return "Updating tracker";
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
    alignItems: "flex-start",
    gap: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: color.rule,
  },
  timelineDate: {
    width: spacing.huge * 1.6,
    minHeight: layout.minTapTarget,
    justifyContent: "center",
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
    minHeight: layout.minTapTarget,
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "flex-start",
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
  timelineEventNote: {
    maxWidth: 150,
    fontWeight: textStyle.caption.fontWeight,
    color: color.textMuted,
  },
  weekPanel: {
    paddingTop: spacing.sm,
  },
  weekHeading: {
    ...textStyle.micro,
    color: color.textSubtle,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.lg,
    marginBottom: spacing.xs,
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
  definitionEmoji: {
    ...textStyle.heading,
    width: 28,
    textAlign: "center",
  },
});
