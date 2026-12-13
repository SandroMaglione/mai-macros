import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema, Stream } from "effect";

import { AppActivity } from "./services/app-activity.ts";
import { DataCounts, OnDeviceDatabase } from "./services/device-data.ts";
import { ServerAddress, Session } from "./services/session.ts";

const SignInMethod = Schema.Literals(["GitHub", "Development"]);

export const SessionStates = Machine.state({
  fields: { serverUrl: Schema.String },
  states: {
    Restoring: {},
    SignedOut: {
      fields: { message: Schema.NullOr(Schema.String) },
      states: {
        Editing: {},
        SigningIn: { fields: { method: SignInMethod } },
      },
    },
    SignedIn: {
      fields: { deviceDataOffer: Schema.NullOr(DataCounts) },
      states: {
        CheckingDeviceData: {},
        Active: {},
        SigningOut: {},
      },
    },
  },
});

export const SessionEvents = Machine.events({
  ChangeServerUrl: { serverUrl: Schema.String },
  SignInWithGitHub: {},
  SignInForDevelopment: {},
  SignOut: {},
  DismissDeviceDataOffer: {},
});

export const SessionMachine = Machine.make({
  id: "Session",
  root: SessionStates,
  events: SessionEvents,
  effects: {
    restore: Effect.gen(function* () {
      const session = yield* Session;
      const restored = yield* session.restore;
      return {
        defaultServerUrl: session.defaultServerUrl,
        developmentAutoSignIn: session.developmentAutoSignIn,
        restored,
      };
    }),
    signIn: (input: {
      readonly method: typeof SignInMethod.Type;
      readonly serverUrl: string;
    }) =>
      Effect.gen(function* () {
        const session = yield* Session;
        const serverUrl = yield* Schema.decodeEffect(ServerAddress)(
          input.serverUrl
        ).pipe(
          Effect.mapError(() => ({
            message: "Enter the server address, starting with https://.",
          }))
        );
        if (
          !session.developmentSignInAvailable &&
          !serverUrl.startsWith("https://")
        ) {
          return yield* Effect.fail({
            message:
              "Mai only signs in over https://, so the session cannot be read on the way.",
          });
        }
        yield* (
          input.method === "GitHub"
            ? session.signInWithGitHub(serverUrl)
            : session.signInForDevelopment(serverUrl)
        ).pipe(Effect.mapError((failure) => ({ message: failure.message })));
        return serverUrl;
      }),
    checkDeviceData: Effect.gen(function* () {
      const device = yield* OnDeviceDatabase;
      const counts = yield* device.counts.pipe(
        Effect.catchTag("DeviceDataUnavailable", (error) =>
          Effect.logWarning(
            "The on-device database could not be read",
            error
          ).pipe(Effect.as(null))
        )
      );
      return counts !== null &&
        counts.foods +
          counts.mealEntries +
          counts.bodyWeightEntries +
          counts.dailyLogs +
          counts.recordedEvents >
          0
        ? counts
        : null;
    }),
    signOut: Effect.gen(function* () {
      const session = yield* Session;
      yield* session.signOut;
    }),
  },
  streams: {
    expirations: Stream.unwrap(
      Effect.gen(function* () {
        const session = yield* Session;
        return session.expirations;
      })
    ),
    timeZoneReports: Stream.unwrap(
      Effect.gen(function* () {
        const session = yield* Session;
        const activity = yield* AppActivity;
        return Stream.concat(Stream.make(undefined), activity.activations).pipe(
          Stream.mapEffect(() => session.reportTimeZone)
        );
      })
    ),
  },
}).handle({
  root: { serverUrl: "" },
  initial: { target: "Restoring" },
  states: {
    Restoring: {
      invoke: {
        src: "restore",
        onDone: {
          branches: [
            { target: "SignedIn", update: "root" },
            { target: "SignedOut", update: "root" },
          ],
          resolve: ({ output, select }) =>
            output.restored === null
              ? output.developmentAutoSignIn
                ? select.target("SignedOut", {
                    data: { message: null },
                    states: { SigningIn: { data: { method: "Development" } } },
                    update: { root: { serverUrl: output.defaultServerUrl } },
                  })
                : select.target("SignedOut", {
                    data: { message: null },
                    update: { root: { serverUrl: output.defaultServerUrl } },
                  })
              : select.target("SignedIn", {
                  data: { deviceDataOffer: null },
                  states: { Active: {} },
                  update: { root: { serverUrl: output.restored.serverUrl } },
                }),
        },
      },
    },
    SignedOut: {
      initial: { target: "SignedOut.Editing" },
      states: {
        Editing: {
          on: {
            ChangeServerUrl: {
              update: {
                root: ({ event }) => ({ serverUrl: event.serverUrl }),
              },
            },
            SignInWithGitHub: {
              target: "SignedOut.SigningIn",
              data: { method: "GitHub" },
              update: {
                SignedOut: () => ({ message: null }),
              },
            },
            SignInForDevelopment: {
              target: "SignedOut.SigningIn",
              data: { method: "Development" },
              update: {
                SignedOut: () => ({ message: null }),
              },
            },
          },
        },
        SigningIn: {
          invoke: {
            src: "signIn",
            input: ({ root, state }) => ({
              method: state.method,
              serverUrl: root.serverUrl,
            }),
            onDone: {
              target: "SignedIn",
              data: { deviceDataOffer: null },
              update: { root: ({ output }) => ({ serverUrl: output }) },
            },
            onFailure: {
              target: "SignedOut.Editing",
              update: {
                SignedOut: ({ error }) => ({ message: error.message }),
              },
            },
          },
        },
      },
    },
    SignedIn: {
      initial: { target: "SignedIn.CheckingDeviceData" },
      invoke: [
        {
          src: "expirations",
          onElement: {
            target: "SignedOut",
            data: {
              message: "Your session ended. Sign in again to continue.",
            },
          },
          onDone: { stay: true },
        },
        {
          src: "timeZoneReports",
          onElement: { stay: true },
          onDone: { stay: true },
        },
      ],
      states: {
        CheckingDeviceData: {
          invoke: {
            src: "checkDeviceData",
            onDone: {
              target: "SignedIn.Active",
              update: {
                SignedIn: ({ output }) => ({ deviceDataOffer: output }),
              },
            },
          },
        },
        Active: {
          on: {
            SignOut: { target: "SignedIn.SigningOut" },
            DismissDeviceDataOffer: {
              update: { SignedIn: () => ({ deviceDataOffer: null }) },
            },
          },
        },
        SigningOut: {
          invoke: {
            src: "signOut",
            onDone: { target: "SignedOut", data: { message: null } },
          },
        },
      },
    },
  },
});
