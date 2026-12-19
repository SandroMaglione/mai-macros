import * as EventDomain from "@mai/event-tracking/domain";
import { Effect, Schema } from "effect";

import { DailyLog } from "../domain.ts";

export const WaterServingCount = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(0)
).pipe(Schema.brand("WaterServingCount"));

export class DailyLogBeforeWaterTracker extends Schema.Class<DailyLogBeforeWaterTracker>(
  "DailyLogBeforeWaterTracker"
)({
  ...DailyLog.fields,
  waterServings: Schema.NullOr(WaterServingCount).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null))
  ),
}) {}

export const waterEntryId = ({ dateKey }: { readonly dateKey: string }) =>
  `${EventDomain.WaterTracker.entryIdPrefix}${dateKey.replaceAll("-", "").padStart(12, "0")}`;

export const migrateWaterToTracker = Effect.fn("migrateWaterToTracker")(
  function* ({
    dailyLogs,
    exportedAt,
    recordableEvents,
    recordedEvents,
  }: {
    readonly dailyLogs: readonly DailyLogBeforeWaterTracker[];
    readonly exportedAt: number;
    readonly recordableEvents: readonly EventDomain.RecordableEvent[];
    readonly recordedEvents: readonly EventDomain.RecordedEvent[];
  }) {
    const nameKey = EventDomain.recordableEventNameKey({
      name: EventDomain.WaterTracker.name,
    });
    const keepsTrackers =
      recordableEvents.some(
        (tracker) => tracker.id === EventDomain.WaterTracker.id
      ) || !dailyLogs.some((dailyLog) => (dailyLog.waterServings ?? 0) > 0);
    const encodedTrackers = yield* Schema.encodeEffect(
      Schema.Array(EventDomain.RecordableEvent)
    )(recordableEvents);
    const trackers = keepsTrackers
      ? encodedTrackers
      : [
          {
            id: EventDomain.WaterTracker.id,
            name: EventDomain.WaterTracker.name,
            emoji: EventDomain.WaterTracker.emoji,
            position: 0,
            kind: "count" as const,
            unit: EventDomain.WaterTracker.unit,
            tapAmount: EventDomain.WaterTracker.tapAmount,
            createdAt: exportedAt,
            updatedAt: exportedAt,
          },
          ...encodedTrackers.map((tracker) => ({
            ...tracker,
            position: tracker.position + 1,
            ...(EventDomain.recordableEventNameKey({ name: tracker.name }) ===
            nameKey
              ? {
                  name: encodedTrackers.some(
                    (other) =>
                      EventDomain.recordableEventNameKey({
                        name: other.name,
                      }) ===
                      EventDomain.recordableEventNameKey({
                        name: `${tracker.name} (old)`,
                      })
                  )
                    ? `${tracker.name} (old ${tracker.id.slice(0, 8)})`
                    : `${tracker.name} (old)`,
                }
              : {}),
          })),
        ];
    const encodedDailyLogs = yield* Schema.encodeEffect(
      Schema.Array(DailyLogBeforeWaterTracker)
    )(dailyLogs);
    const waterEntries = encodedDailyLogs.flatMap((dailyLog) => {
      const servings = dailyLog.waterServings ?? 0;

      return servings <= 0
        ? []
        : [
            {
              id: waterEntryId({ dateKey: dailyLog.dateKey }),
              recordableEventId: EventDomain.WaterTracker.id,
              dateKey: dailyLog.dateKey,
              value: servings * EventDomain.WaterTracker.litresPerLegacyServing,
              ongoing: false,
              createdAt: dailyLog.createdAt,
              updatedAt: Math.max(dailyLog.createdAt, dailyLog.updatedAt),
            },
          ];
    });

    return {
      dailyLogs: encodedDailyLogs.map(({ waterServings, ...dailyLog }) => {
        void waterServings;
        return dailyLog;
      }),
      recordableEvents: trackers,
      recordedEvents: [
        ...(yield* Schema.encodeEffect(Schema.Array(EventDomain.RecordedEvent))(
          recordedEvents
        )),
        ...waterEntries,
      ],
    };
  }
);
