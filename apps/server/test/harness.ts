import {
  MaiRpcClient,
  RemoteServerFeaturesLayer,
  RemoteServicesLayer,
} from "@mai/api/client/index";
import { IssuedCredential } from "@mai/api/http/api";
import type { ApiScope } from "@mai/api/scopes";
import { Context, Effect, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import {
  Log,
  LogLevel,
  Miniflare,
  Response as MiniflareResponse,
  convertV4MiniflareOptions,
} from "miniflare";
import type { Request as MiniflareRequest } from "miniflare";
import { build } from "rolldown";

export const BaseUrl = "http://mai.test";
export const OwnerGitHubAccountId = "4242";
export const OAuthRateLimit = 120;

export const AuthRateLimit = 40;

const _bundle = Effect.promise(() =>
  build({
    input: new URL("./fixtures/inspectable-worker.ts", import.meta.url)
      .pathname,
    platform: "neutral",
    external: ["cloudflare:workers", /^node:/],
    resolve: { conditionNames: ["workerd", "worker", "import", "default"] },
    output: { format: "esm", codeSplitting: false },
    write: false,
  })
).pipe(Effect.map((result) => result.output[0].code));

export const BundledWorker = await Effect.runPromise(_bundle);

export interface TestServerOptions {
  readonly stage: "test" | "preview" | "prod";
  readonly devLogin: boolean;
  readonly gitHub: (request: MiniflareRequest) => Promise<MiniflareResponse>;
  readonly expo?: ExpoFake;
  readonly expoAccessToken?: string;
}

const ExpoMessage = Schema.Struct({
  to: Schema.String,
  title: Schema.String,
  body: Schema.String,
  categoryId: Schema.String,
  channelId: Schema.String,
  data: Schema.Unknown,
});
export type ExpoMessage = typeof ExpoMessage.Type;

const _decodeSend = Schema.decodeUnknownPromise(Schema.Array(ExpoMessage));
const _decodeReceipts = Schema.decodeUnknownPromise(
  Schema.Struct({ ids: Schema.Array(Schema.String) })
);

export class ExpoFake {
  readonly messages: ExpoMessage[] = [];
  readonly receiptRequests: string[][] = [];
  readonly authorizations: (string | null)[] = [];
  readonly unregistered: string[] = [];
  failAt: "ticket" | "receipt" = "ticket";
  readonly #tickets: Record<string, string> = {};

  readonly handle = async (request: MiniflareRequest) => {
    const url = new URL(request.url);
    this.authorizations.push(request.headers.get("authorization"));
    if (url.pathname === "/--/api/v2/push/send") {
      const body = await _decodeSend(await request.json());
      const data = body.map((message) => {
        this.messages.push(message);
        const id = `ticket-${Object.keys(this.#tickets).length + 1}`;
        this.#tickets[id] = message.to;
        if (
          this.unregistered.includes(message.to) &&
          this.failAt === "ticket"
        ) {
          return {
            status: "error",
            message: `"${message.to}" is not a registered push notification recipient`,
            details: { error: "DeviceNotRegistered" },
          };
        }
        return { status: "ok", id };
      });
      return MiniflareResponse.json({ data });
    }
    if (url.pathname === "/--/api/v2/push/getReceipts") {
      const { ids } = await _decodeReceipts(await request.json());
      this.receiptRequests.push([...ids]);
      const data = Object.fromEntries(
        ids.map((id) => [
          id,
          this.unregistered.includes(this.#tickets[id] ?? "")
            ? {
                status: "error",
                message: "The device is not registered.",
                details: { error: "DeviceNotRegistered" },
              }
            : { status: "ok" },
        ])
      );
      return MiniflareResponse.json({ data });
    }
    return new MiniflareResponse("unknown Expo endpoint", { status: 404 });
  };
}

export const gitHubAs =
  (accountId: number) => async (request: MiniflareRequest) => {
    const url = new URL(request.url);
    if (url.href === "https://github.com/login/oauth/access_token") {
      return MiniflareResponse.json({ access_token: "gho_test" });
    }
    if (url.href === "https://api.github.com/user") {
      return request.headers.get("authorization") === "Bearer gho_test"
        ? MiniflareResponse.json({ id: accountId })
        : new MiniflareResponse("unauthorized", { status: 401 });
    }
    return new MiniflareResponse("blocked in tests", { status: 599 });
  };

export class TestServer extends Context.Service<
  TestServer,
  {
    readonly miniflare: Miniflare;
    readonly request: (options: {
      readonly path: string;
      readonly method: string;
      readonly headers: Record<string, string>;
      readonly body: string | Uint8Array | null;
    }) => Effect.Effect<MiniflareResponse>;
  }
>()("@mai/server/test/TestServer") {
  static readonly layer = (options: TestServerOptions) =>
    Layer.effect(
      TestServer,
      Effect.acquireRelease(
        Effect.sync(
          () =>
            new Miniflare(
              convertV4MiniflareOptions({
                log: new Log(LogLevel.WARN),
                workers: [
                  {
                    name: "mai",
                    modules: true,
                    script: BundledWorker,
                    compatibilityDate: "2026-11-17",
                    compatibilityFlags: ["nodejs_compat"],
                    bindings: {
                      MAI_STAGE: options.stage,
                      OWNER_GITHUB_ACCOUNT_ID: OwnerGitHubAccountId,
                      GITHUB_CLIENT_ID: "test-client",
                      GITHUB_CLIENT_SECRET: "test-secret",
                      DEV_LOGIN: String(options.devLogin),
                      ...(options.expoAccessToken === undefined
                        ? {}
                        : { EXPO_ACCESS_TOKEN: options.expoAccessToken }),
                    },
                    durableObjects: {
                      DATA: {
                        className: "InspectableMaiData",
                        useSQLite: true,
                      },
                    },
                    ratelimits: {
                      AUTH_THROTTLE: {
                        namespace_id: "1001",
                        simple: { limit: AuthRateLimit, period: 60 },
                      },
                      OAUTH_THROTTLE: {
                        namespace_id: "1002",
                        simple: { limit: OAuthRateLimit, period: 60 },
                      },
                    },
                    outboundService: (request: MiniflareRequest) =>
                      new URL(request.url).hostname === "exp.host"
                        ? (options.expo ?? new ExpoFake()).handle(request)
                        : options.gitHub(request),
                  },
                ],
              })
            )
        ),
        (miniflare) => Effect.promise(() => miniflare.dispose())
      ).pipe(
        Effect.map((miniflare) =>
          TestServer.of({
            miniflare,
            request: ({ path, method, headers, body }) =>
              Effect.promise(() =>
                miniflare.dispatchFetch(`${BaseUrl}${path}`, {
                  method,
                  headers,
                  body,
                  redirect: "manual",
                })
              ),
          })
        )
      )
    );
}

export const remoteServicesFor = (token: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const server = yield* TestServer;
      return Layer.mergeAll(
        RemoteServicesLayer,
        RemoteServerFeaturesLayer,
        MaiRpcClient.layer
      ).pipe(
        Layer.provide(
          RpcClient.layerProtocolHttp({
            url: `${BaseUrl}/rpc`,
            transformClient: HttpClient.mapRequest(
              HttpClientRequest.bearerToken(token)
            ),
          })
        ),
        Layer.provide(RpcSerialization.layerJson),
        Layer.provide(FetchHttpClient.layer),
        Layer.provide(
          Layer.succeed(FetchHttpClient.Fetch, async (input, init) => {
            const request = new Request(input, init);
            const response = await server.miniflare.dispatchFetch(request.url, {
              method: request.method,
              headers: Object.fromEntries(request.headers),
              body: request.body === null ? null : await request.bytes(),
            });
            return new Response(await response.arrayBuffer(), {
              status: response.status,
              headers: Object.fromEntries(response.headers),
            });
          })
        )
      );
    })
  );

export const requestJson = (options: {
  readonly path: string;
  readonly method: string;
  readonly token: string | null;
  readonly body: unknown;
}) =>
  Effect.gen(function* () {
    const server = yield* TestServer;
    const body = options.body === null ? null : yield* encodeJson(options.body);
    return yield* server.request({
      path: options.path,
      method: options.method,
      headers: {
        ...(body === null ? {} : { "content-type": "application/json" }),
        ...(options.token === null
          ? {}
          : { authorization: `Bearer ${options.token}` }),
      },
      body,
    });
  });

export const responseBody =
  <S extends Schema.Top>(schema: S) =>
  (response: MiniflareResponse) =>
    Effect.promise(() => response.text()).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(schema)))
    );

const encodeJson = Schema.encodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
);

export const devLogin = requestJson({
  path: "/auth/dev-login",
  method: "POST",
  token: null,
  body: { deviceName: "Test phone" },
}).pipe(
  Effect.flatMap(responseBody(IssuedCredential)),
  Effect.map((issued) => issued.token)
);

export const issueToken = (options: {
  readonly session: string;
  readonly name: string;
  readonly scope: ApiScope;
}) =>
  requestJson({
    path: "/owner/tokens",
    method: "POST",
    token: options.session,
    body: { name: options.name, scope: options.scope },
  }).pipe(Effect.flatMap(responseBody(IssuedCredential)));

const InspectableStub = Schema.Struct({
  setNow: Schema.declare(
    (value: unknown): value is (millis: number | null) => Promise<void> =>
      typeof value === "function"
  ),
  scheduledAlarm: Schema.declare(
    (value: unknown): value is () => Promise<number | null> =>
      typeof value === "function"
  ),
  fireAlarm: Schema.declare(
    (value: unknown): value is () => Promise<void> =>
      typeof value === "function"
  ),
  restart: Schema.declare(
    (value: unknown): value is () => Promise<void> =>
      typeof value === "function"
  ),
});

export const ownerObject = Effect.gen(function* () {
  const server = yield* TestServer;
  const namespace = yield* Effect.promise(() =>
    server.miniflare.getDurableObjectNamespace("DATA")
  );
  const stub: unknown = namespace.getByName("owner");
  if (!Schema.is(InspectableStub)(stub)) {
    return yield* Effect.die("The test worker exports InspectableMaiData.");
  }
  const call = <A>(run: () => Promise<A>) =>
    Effect.promise(() => run().finally(() => [namespace, stub]));
  return {
    setNow: (millis: number | null) => call(() => stub.setNow(millis)),
    scheduledAlarm: call(() => stub.scheduledAlarm()),
    fireAlarm: call(() => stub.fireAlarm()),
    restart: call(() =>
      stub.restart().then(
        () => "kept-running",
        () => "restarted"
      )
    ),
  };
});
