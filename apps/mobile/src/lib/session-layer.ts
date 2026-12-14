import { ReadCache } from "@mai/api/client/read-cache";
import { IanaTimeZone } from "@mai/api/time-zone";
import {
  Effect,
  Layer,
  Match,
  Option,
  Predicate,
  Redacted,
  Ref,
  Schema,
  Stream,
} from "effect";
import type { Digest, SecureRandom } from "effect/crypto";
import type { HttpClient } from "effect/http";
import Constants from "expo-constants";
import type { Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Platform, Settings } from "react-native";

import { Navigation } from "@/machines/services/navigation";
import {
  RestoredSession,
  Session,
  SignInFailure,
} from "@/machines/services/session";
import type {
  ServerAddress,
  SignInFailureReason,
} from "@/machines/services/session";

import { makePkcePair } from "./pkce.ts";
import { serverApiClient } from "./server-api.ts";
import { ServerConnection } from "./server-connection.ts";
import type { ServerCredentials } from "./server-connection.ts";
import { SessionStore } from "./session-store.ts";

export const AppRedirectUri = "mai://auth";

const MaxDeviceNameLength = 64;

const _deviceName = () =>
  (Constants.deviceName ?? "Phone").trim().slice(0, MaxDeviceNameLength) ||
  "Phone";

const _failure = (options: {
  readonly reason: SignInFailureReason;
  readonly message: string;
}) => new SignInFailure(options);

const _tagOf = (error: unknown) =>
  Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
    ? error._tag
    : "";

const _signInFailureFrom = (error: unknown) => {
  const tag = _tagOf(error);
  if (tag === "SignInFailure" && error instanceof SignInFailure) {
    return error;
  }
  if (tag === "Unauthenticated") {
    return _failure({
      reason: "Rejected",
      message: "The sign-in expired or was already used. Try again.",
    });
  }
  if (tag === "DevLoginDisabled") {
    return _failure({
      reason: "DevelopmentSignInDisabled",
      message: "This server does not allow the development sign-in.",
    });
  }
  if (tag === "RateLimited") {
    return _failure({
      reason: "ServerError",
      message: "Too many sign-in attempts. Wait a minute and try again.",
    });
  }
  if (
    tag === "HttpClientError" &&
    Predicate.hasProperty(error, "reason") &&
    _tagOf(error.reason) === "TransportError"
  ) {
    return _failure({
      reason: "Offline",
      message:
        "No connection. Mai cannot reach the server; check the address and your network.",
    });
  }
  return _failure({
    reason: "ServerError",
    message: "The server could not complete the sign-in. Try again.",
  });
};

export const authorizationCodeFrom = (url: string) =>
  Effect.gen(function* () {
    const parsed = yield* Effect.try({
      try: () => new URL(url),
      catch: () =>
        _failure({
          reason: "ServerError",
          message: "The sign-in returned an address Mai cannot read.",
        }),
    });
    const error = parsed.searchParams.get("error");
    if (error !== null) {
      return yield* _failure({
        reason: "Denied",
        message:
          error === "access_denied"
            ? "GitHub signed in a different account. Only the owner can use this server."
            : "GitHub did not complete the sign-in.",
      });
    }
    return yield* Effect.fromNullishOr(parsed.searchParams.get("code")).pipe(
      Effect.mapError(() =>
        _failure({
          reason: "ServerError",
          message: "The sign-in finished without a code. Try again.",
        })
      )
    );
  });

const DevelopmentScreenHref = {
  account: "/settings/account",
  activity: "/settings/activity",
  events: "/events",
  foods: "/foods",
  intake: { pathname: "/insights", params: { from: "Week", tab: "nutrition" } },
  maintenance: "/maintenance",
  month: "/month",
  "new-food": "/foods/new",
  "new-plan": "/plans/new",
  plans: "/plans",
  settings: "/settings",
  week: "/week",
  weight: { pathname: "/insights", params: { from: "Month", tab: "weight" } },
} as const;

const DevelopmentScreen = Schema.Literals([
  "account",
  "activity",
  "events",
  "foods",
  "intake",
  "maintenance",
  "month",
  "new-food",
  "new-plan",
  "plans",
  "settings",
  "week",
  "weight",
]);

const ParameterizedDevelopmentScreen = Schema.String.check(
  Schema.isPattern(
    /^((day|week|day-details):\d{4}-\d{2}-\d{2}|(meal|meal-details):\d{4}-\d{2}-\d{2}:.+|(food|plan):.+)$/
  )
);

const _currentTimeZone = Effect.sync(
  () => Intl.DateTimeFormat().resolvedOptions().timeZone
).pipe(Effect.flatMap((zone) => Schema.decodeEffect(IanaTimeZone)(zone)));

export const SessionLayer = Layer.effect(
  Session,
  Effect.gen(function* () {
    const connection = yield* ServerConnection;
    const store = yield* SessionStore;
    const cache = yield* ReadCache;
    const navigation = yield* Navigation;
    const reportedZone = yield* Ref.make<Option.Option<string>>(Option.none());
    const platform = yield* Effect.context<
      HttpClient.HttpClient | SecureRandom.SecureRandom | Digest.Digest
    >();

    const developmentScreen: unknown =
      process.env.EXPO_PUBLIC_DEV_OPEN_SCREEN ??
      (__DEV__ && Platform.OS === "ios" ? Settings.get("devOpenScreen") : null);
    const openDevelopmentScreen = Option.match(
      __DEV__
        ? Schema.decodeUnknownOption(DevelopmentScreen)(developmentScreen).pipe(
            Option.map((screen): Href => DevelopmentScreenHref[screen]),
            Option.orElse(() =>
              Schema.decodeUnknownOption(ParameterizedDevelopmentScreen)(
                developmentScreen
              ).pipe(
                Option.map((screen): Href => {
                  const separator = screen.indexOf(":");
                  const kind = screen.slice(0, separator);
                  const value = screen.slice(separator + 1);
                  const dateKey = value.slice(0, 10);

                  return Match.value(kind).pipe(
                    Match.when("day", (): Href => ({
                      pathname: "/days/[dateKey]",
                      params: { dateKey },
                    })),
                    Match.when("day-details", (): Href => ({
                      pathname: "/days/[dateKey]/details",
                      params: { dateKey },
                    })),
                    Match.when("meal", (): Href => ({
                      pathname: "/days/[dateKey]/meals/[meal]",
                      params: { dateKey, meal: value.slice(11) },
                    })),
                    Match.when("meal-details", (): Href => ({
                      pathname: "/days/[dateKey]/meals/[meal]/details",
                      params: { dateKey, meal: value.slice(11) },
                    })),
                    Match.when("food", (): Href => ({
                      pathname: "/foods/[id]",
                      params: { id: value },
                    })),
                    Match.when("plan", (): Href => ({
                      pathname: "/plans/[planId]/edit",
                      params: { planId: value },
                    })),
                    Match.orElse((): Href => ({
                      pathname: "/week",
                      params: { dateKey },
                    }))
                  );
                })
              )
            )
          )
        : Option.none(),
      {
        onNone: () => Effect.void,
        onSome: (href) =>
          navigation
            .push(href)
            .pipe(Effect.delay("1500 millis"), Effect.forkDetach),
      }
    );

    const establish = (credentials: ServerCredentials) =>
      Effect.gen(function* () {
        yield* cache.clear;
        yield* Ref.set(reportedZone, Option.none());
        yield* store.save(credentials);
        yield* connection.set(credentials);
      });

    const issued = (options: {
      readonly serverUrl: ServerAddress;
      readonly token: string;
    }) =>
      establish({
        serverUrl: options.serverUrl,
        token: Redacted.make(options.token),
      });

    return Session.of({
      defaultServerUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
      developmentSignInAvailable: __DEV__,
      developmentAutoSignIn:
        __DEV__ && process.env.EXPO_PUBLIC_DEV_AUTO_SIGN_IN === "1",
      restore: store.load.pipe(
        Effect.flatMap((stored) =>
          Option.match(stored, {
            onNone: () => Effect.succeed(null),
            onSome: (credentials) =>
              connection.set(credentials).pipe(
                Effect.tap(() => openDevelopmentScreen),
                Effect.as(
                  new RestoredSession({ serverUrl: credentials.serverUrl })
                )
              ),
          })
        )
      ),
      signInWithGitHub: (serverUrl) =>
        Effect.gen(function* () {
          const pkce = yield* makePkcePair;
          const start = new URL("/auth/github/start", serverUrl);
          start.searchParams.set("code_challenge", pkce.challenge);
          start.searchParams.set("code_challenge_method", "S256");
          start.searchParams.set("redirect_uri", AppRedirectUri);
          const redirect = yield* Effect.tryPromise({
            try: () =>
              WebBrowser.openAuthSessionAsync(start.toString(), AppRedirectUri),
            catch: () =>
              _failure({
                reason: "ServerError",
                message: "The sign-in page could not be opened.",
              }),
          }).pipe(
            Effect.flatMap((result) =>
              result.type === "success"
                ? Effect.succeed(result.url)
                : Effect.fail(
                    _failure({
                      reason: "Canceled",
                      message: "The sign-in was canceled.",
                    })
                  )
            )
          );
          const code = yield* authorizationCodeFrom(redirect);
          const client = yield* serverApiClient({
            serverUrl,
            token: Option.none(),
          });
          const credential = yield* client.auth.token({
            payload: {
              code,
              codeVerifier: pkce.verifier,
              deviceName: _deviceName(),
            },
          });
          yield* issued({ serverUrl, token: credential.token });
        }).pipe(
          Effect.mapError(_signInFailureFrom),
          Effect.provideContext(platform)
        ),
      signInForDevelopment: (serverUrl) =>
        Effect.gen(function* () {
          if (!__DEV__) {
            return yield* _failure({
              reason: "DevelopmentSignInDisabled",
              message:
                "The development sign-in exists only in development builds.",
            });
          }
          const client = yield* serverApiClient({
            serverUrl,
            token: Option.none(),
          });
          const credential = yield* client.auth.devLogin({
            payload: { deviceName: _deviceName() },
          });
          yield* issued({ serverUrl, token: credential.token });
          yield* openDevelopmentScreen;
          if (process.env.EXPO_PUBLIC_DEV_UPLOAD_DEVICE_DATA === "1") {
            yield* navigation
              .push({ pathname: "/device-data", params: { confirm: "1" } })
              .pipe(Effect.delay("1 second"), Effect.forkDetach);
          }
        }).pipe(
          Effect.mapError(_signInFailureFrom),
          Effect.provideContext(platform)
        ),
      signOut: Effect.gen(function* () {
        const credentials = yield* connection.current;
        if (Option.isSome(credentials)) {
          const client = yield* serverApiClient({
            serverUrl: credentials.value.serverUrl,
            token: Option.some(credentials.value.token),
          });
          yield* client.session
            .logout()
            .pipe(
              Effect.catch((error) =>
                Effect.logWarning(
                  "The server did not confirm the sign out; the session is removed from this phone anyway",
                  error
                )
              )
            );
        }
        yield* store.remove;
        yield* connection.clear;
        yield* cache.clear;
      }).pipe(Effect.provideContext(platform)),
      expirations: connection.expirations.pipe(Stream.tap(() => store.remove)),
      reportTimeZone: Effect.gen(function* () {
        const zone = yield* _currentTimeZone;
        const reported = yield* Ref.get(reportedZone);
        if (Option.isSome(reported) && reported.value === zone) {
          return;
        }
        const credentials = yield* connection.current;
        if (Option.isNone(credentials)) {
          return;
        }
        const client = yield* serverApiClient({
          serverUrl: credentials.value.serverUrl,
          token: Option.some(credentials.value.token),
        });
        yield* client.session.setTimeZone({ payload: { timeZone: zone } });
        yield* Ref.set(reportedZone, Option.some(zone));
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning(
            "The time zone could not be reported; Mai retries when the app is opened again",
            error
          )
        ),
        Effect.provideContext(platform)
      ),
    });
  })
);
