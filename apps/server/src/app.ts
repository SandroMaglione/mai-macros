import { SqliteClient } from "@effect/sql-sqlite-do";
import { DomainServicesLayer } from "@mai/api/server/index";
import { PushDevices } from "@mai/api/services/push-devices";
import { SqliteStoresLayer } from "@mai/sqlite/layers/sqlite-data";
import { Clock, ConfigProvider, Effect, Layer, ManagedRuntime } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpRouter } from "effect/http";

import { ServerConfig } from "./config.ts";
import { AuthFailures } from "./services/auth-failures.ts";
import { HttpApiRoutes } from "./http.ts";
import { runServerMigrations } from "./migrations.ts";
import { DataObjectRouterConfig } from "./limits.ts";
import { McpRoutes } from "./mcp/server.ts";
import { makeMcpSessionRestore } from "./mcp/sessions.ts";
import { OAuthConfig } from "./oauth/config.ts";
import { OAuthStore } from "./oauth/store.ts";
import { RpcRoutes } from "./rpc.ts";
import { Activities, ActivityLogLayer } from "./services/activity.ts";
import { Credentials } from "./services/credentials.ts";
import { DurableObjectContext } from "./services/durable-object-state.ts";
import { GitHub } from "./services/github.ts";
import { Logins } from "./services/logins.ts";
import {
  OwnerSettings,
  OwnerTimeZoneLayer,
} from "./services/owner-settings.ts";
import {
  Push,
  PushConfig,
  PushDevicesLayer,
  makeWriteConfirmationHook,
} from "./services/push.ts";
import { Alarms } from "./services/alarms.ts";
import type { AlarmClock } from "./services/alarms.ts";
import { ReminderEngine, RemindersLayer } from "./services/reminders.ts";
import { Revisions } from "./services/revisions.ts";
import { RowCapture, dropCaptureTriggers } from "./services/row-capture.ts";
import { Secrets } from "./services/secrets.ts";
import { Sockets } from "./services/sockets.ts";
import { WriteHooks, Writes } from "./services/writes.ts";

export interface AppOptions {
  readonly state: DurableObjectState;
  readonly env: unknown;
  readonly alarms: AlarmClock;
  readonly failures: AuthFailures["Service"];
  readonly clock?: Clock.Clock | undefined;
}

const HooksLayer = Layer.effect(
  WriteHooks,
  Effect.gen(function* () {
    const activities = yield* Activities;
    const sockets = yield* Sockets;
    const confirmation = yield* makeWriteConfirmationHook;
    return [
      activities.hook,
      {
        name: "notify-sockets",
        inTransaction: () => Effect.void,
        afterCommit: (write) => sockets.broadcast(write.revision),
      },
      confirmation,
    ];
  })
);

const ReschedulingOwnerSettings = Layer.effect(
  OwnerSettings,
  Effect.gen(function* () {
    const settings = yield* OwnerSettings;
    const engine = yield* ReminderEngine;
    return OwnerSettings.of({
      timeZone: settings.timeZone,
      setTimeZone: (timeZone) =>
        settings.setTimeZone(timeZone).pipe(Effect.andThen(engine.refresh)),
    });
  })
);

const RefreshingPushDevices = Layer.effect(
  PushDevices,
  Effect.gen(function* () {
    const devices = yield* PushDevices;
    const engine = yield* ReminderEngine;
    return PushDevices.of({
      register: (options) =>
        devices.register(options).pipe(Effect.tap(() => engine.refresh)),
      unregister: devices.unregister,
      list: devices.list,
    });
  })
);

export const makeAppLayers = ({
  state,
  env,
  alarms,
  failures,
  clock,
}: AppOptions) => {
  const configProvider = ConfigProvider.layer(ConfigProvider.fromUnknown(env));
  const Platform = Layer.mergeAll(
    Layer.succeed(DurableObjectContext, state),
    Layer.succeed(Alarms, alarms),
    Layer.succeed(AuthFailures, failures),
    SqliteClient.layer({ storage: state.storage }),
    SecureRandom.layerWebCrypto,
    Digest.layerWebCrypto,
    FetchHttpClient.layer,
    ServerConfig.layer.pipe(Layer.provide(configProvider)),
    PushConfig.layer.pipe(Layer.provide(configProvider)),
    clock === undefined ? Layer.empty : Layer.succeed(Clock.Clock, clock)
  );
  const Migrated = Layer.mergeAll(
    SqliteStoresLayer,
    Layer.effectDiscard(runServerMigrations)
  ).pipe(Layer.provide(Layer.effectDiscard(dropCaptureTriggers)));
  const Storage = RowCapture.layer.pipe(Layer.provideMerge(Migrated));
  const Foundation = Layer.mergeAll(
    Revisions.layer,
    Sockets.layer,
    OwnerSettings.layer,
    Push.layer,
    Activities.layer
  ).pipe(Layer.provideMerge(Storage), Layer.provideMerge(Platform));
  const Domain = DomainServicesLayer.pipe(
    Layer.provideMerge(OwnerTimeZoneLayer),
    Layer.provideMerge(Foundation)
  );
  const Engine = ReminderEngine.layer.pipe(Layer.provideMerge(Domain));
  const Sync = Writes.layer.pipe(Layer.provideMerge(HooksLayer));
  const Auth = Layer.mergeAll(Credentials.layer, Logins.layer).pipe(
    Layer.provideMerge(Secrets.layer),
    Layer.provideMerge(GitHub.layer)
  );
  const Features = Layer.mergeAll(
    ActivityLogLayer,
    PushDevicesLayer,
    RemindersLayer
  );
  const OAuth = OAuthStore.layer.pipe(
    Layer.provideMerge(OAuthConfig.layer.pipe(Layer.provide(configProvider))),
    Layer.provideMerge(Auth)
  );
  const Services = Layer.mergeAll(Sync, OAuth, Features).pipe(
    Layer.provideMerge(Engine)
  );
  const Routes = Layer.mergeAll(RpcRoutes, HttpApiRoutes, McpRoutes).pipe(
    Layer.provide(
      Layer.mergeAll(ReschedulingOwnerSettings, RefreshingPushDevices)
    ),
    Layer.provide(Services)
  );
  return { Services, Routes };
};

export const makeApp = (options: AppOptions) => {
  const { Services, Routes } = makeAppLayers(options);
  const runtime = ManagedRuntime.make(Services);
  const web = HttpRouter.toWebHandler(Routes, {
    disableLogger: true,
    memoMap: runtime.memoMap,
    routerConfig: DataObjectRouterConfig,
    middleware: (effect) =>
      options.clock === undefined
        ? effect
        : Effect.provideService(effect, Clock.Clock, options.clock),
  });
  const handler = makeMcpSessionRestore((request: Request) =>
    web.handler(request)
  );
  return {
    handler,
    alarm: (): Promise<void> =>
      runtime.runPromise(
        Effect.gen(function* () {
          const engine = yield* ReminderEngine;
          yield* engine.onAlarm;
        })
      ),
  };
};
