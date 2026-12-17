import { describe, expect, it } from "@effect/vitest";
import { LocalMachine, Machine } from "@typeonce/effect-machine";
import { MachineTest } from "@typeonce/effect-machine/testing";
import { Effect, Layer, Option, Queue, Redacted, Stream } from "effect";

import { AppActivity } from "@/machines/services/app-activity";
import {
  DeviceDataUnavailable,
  OnDeviceDatabase,
} from "@/machines/services/device-data";
import type { DataCounts } from "@/machines/services/device-data";
import {
  RestoredSession,
  Session,
  SignInFailure,
} from "@/machines/services/session";
import {
  SessionEvents,
  SessionMachine,
  SessionStates,
} from "@/machines/session-machine";

const _phoneCounts: DataCounts = {
  foods: 12,
  mealEntries: 340,
  bodyWeightEntries: 25,
  dailyLogs: 90,
  plans: 1,
  recordedEvents: 4,
};

const _emptyCounts: DataCounts = {
  foods: 0,
  mealEntries: 0,
  bodyWeightEntries: 0,
  dailyLogs: 0,
  plans: 1,
  recordedEvents: 0,
};

interface SessionLog {
  readonly signIns: string[];
  readonly signOuts: number[];
  readonly timeZoneReports: number[];
}

const OwnerCode = "7K3M-Q9XD-4HTP-W2RB-6NYC-8FGJ-5VZA";

const _typeOwnerCode = (code: string) =>
  SessionEvents.ChangeOwnerCode({ ownerCode: Redacted.make(code) });

const _sessionLayer = ({
  log,
  restored,
  autoSignIn,
  development,
  signInFailure,
  expirations,
  deviceCounts,
}: {
  readonly log: SessionLog;
  readonly development: boolean;
  readonly restored: RestoredSession | null;
  readonly autoSignIn: boolean;
  readonly signInFailure: SignInFailure | null;
  readonly expirations: Stream.Stream<void>;
  readonly deviceCounts: Effect.Effect<
    DataCounts | null,
    DeviceDataUnavailable
  >;
}) => {
  const signIn = (method: string) => (serverUrl: string) =>
    Effect.suspend(() => {
      log.signIns.push(`${method} ${serverUrl}`);
      return signInFailure === null ? Effect.void : Effect.fail(signInFailure);
    });
  return Layer.mergeAll(
    Layer.succeed(Session, {
      defaultServerUrl: "https://mai.example.com",
      developmentSignInAvailable: development,
      developmentAutoSignIn: autoSignIn,
      restore: Effect.succeed(restored),
      signInWithOwnerCode: ({ serverUrl, ownerCode }) =>
        signIn("OwnerCode")(`${serverUrl} ${Redacted.value(ownerCode)}`),
      signInForDevelopment: signIn("Development"),
      signOut: Effect.sync(() => {
        log.signOuts.push(1);
      }),
      expirations,
      reportTimeZone: Effect.sync(() => {
        log.timeZoneReports.push(1);
      }),
    }),
    Layer.succeed(OnDeviceDatabase, {
      counts: deviceCounts,
      exportBackupJson: Effect.succeed("{}"),
    }),
    Layer.succeed(AppActivity, { activations: Stream.never })
  );
};

const _log = (): SessionLog => ({
  signIns: [],
  signOuts: [],
  timeZoneReports: [],
});

const _defaults = {
  restored: null,
  autoSignIn: false,
  development: true,
  signInFailure: null,
  expirations: Stream.never,
  deviceCounts: Effect.succeed(null),
};

describe("SessionMachine", () => {
  it.effect("covers every event from a planner trace", () =>
    Effect.gen(function* () {
      const trace = yield* MachineTest.run(SessionMachine, {
        events: [
          SessionEvents.ChangeServerUrl({ serverUrl: "https://x.dev" }),
          _typeOwnerCode(OwnerCode),
          SessionEvents.SignInWithOwnerCode(),
          SessionEvents.SignInForDevelopment(),
          SessionEvents.SignOut(),
          SessionEvents.DismissDeviceDataOffer(),
        ],
      });

      yield* MachineTest.verify(SessionMachine, trace);
    })
  );

  it.live("asks to sign in when no session is stored", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      const signedOut = yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );

      expect(signedOut.state.value.serverUrl).toBe("https://mai.example.com");
      expect(log.timeZoneReports).toEqual([]);
    }).pipe(
      Effect.provide(_sessionLayer({ ..._defaults, log })),
      Effect.scoped
    );
  });

  it.live(
    "restores a stored session straight to the app and reports the time zone",
    () => {
      const log = _log();
      return Effect.gen(function* () {
        const session = yield* LocalMachine.start(SessionMachine);
        const active = yield* Machine.waitFor(
          session,
          ({ state }) =>
            SessionStates.matches(state, "SignedIn.Active") &&
            log.timeZoneReports.length === 1
        );

        expect(active.state.value.serverUrl).toBe("https://stored.example");
        expect(
          Option.map(
            SessionStates.get(active.state, "SignedIn"),
            (state) => state.deviceDataOffer
          )
        ).toEqual(Option.some(null));
      }).pipe(
        Effect.provide(
          _sessionLayer({
            ..._defaults,
            log,
            restored: new RestoredSession({
              serverUrl: "https://stored.example",
            }),
          })
        ),
        Effect.scoped
      );
    }
  );

  it.live(
    "signs in with the owner code and offers the phone's data when it has some",
    () => {
      const log = _log();
      return Effect.gen(function* () {
        const session = yield* LocalMachine.start(SessionMachine);
        yield* Machine.waitFor(session, ({ state }) =>
          SessionStates.matches(state, "SignedOut.Editing")
        );

        yield* session.send(
          SessionEvents.ChangeServerUrl({ serverUrl: " https://own.server " })
        );
        yield* session.send(_typeOwnerCode(OwnerCode));
        yield* session.send(SessionEvents.SignInWithOwnerCode());
        const active = yield* Machine.waitFor(session, ({ state }) =>
          SessionStates.matches(state, "SignedIn.Active")
        );

        expect(log.signIns).toEqual([
          `OwnerCode https://own.server ${OwnerCode}`,
        ]);
        expect(
          Option.map(
            SessionStates.get(active.state, "SignedIn"),
            (state) => state.deviceDataOffer
          )
        ).toEqual(Option.some(_phoneCounts));

        yield* session.send(SessionEvents.DismissDeviceDataOffer());
        const dismissed = yield* Machine.waitFor(session, ({ state }) =>
          Option.exists(
            SessionStates.get(state, "SignedIn"),
            (signedIn) => signedIn.deviceDataOffer === null
          )
        );
        expect(SessionStates.matches(dismissed.state, "SignedIn.Active")).toBe(
          true
        );
      }).pipe(
        Effect.provide(
          _sessionLayer({
            ..._defaults,
            log,
            deviceCounts: Effect.succeed(_phoneCounts),
          })
        ),
        Effect.scoped
      );
    }
  );

  it.live("does not offer an upload for a phone without recorded data", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );
      yield* session.send(SessionEvents.SignInForDevelopment());
      const active = yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedIn.Active")
      );

      expect(log.signIns).toEqual(["Development https://mai.example.com"]);
      expect(
        Option.map(
          SessionStates.get(active.state, "SignedIn"),
          (state) => state.deviceDataOffer
        )
      ).toEqual(Option.some(null));
    }).pipe(
      Effect.provide(
        _sessionLayer({
          ..._defaults,
          log,
          deviceCounts: Effect.succeed(_emptyCounts),
        })
      ),
      Effect.scoped
    );
  });

  it.live("keeps going when the phone's database cannot be read", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );
      yield* session.send(SessionEvents.SignInForDevelopment());
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedIn.Active")
      );
    }).pipe(
      Effect.provide(
        _sessionLayer({
          ..._defaults,
          log,
          deviceCounts: Effect.fail(
            new DeviceDataUnavailable({ message: "unreadable" })
          ),
        })
      ),
      Effect.scoped
    );
  });

  it.live("refuses a plain http address outside development builds", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );
      yield* session.send(
        SessionEvents.ChangeServerUrl({ serverUrl: "http://mai.example.com" })
      );
      yield* session.send(_typeOwnerCode(OwnerCode));
      yield* session.send(SessionEvents.SignInWithOwnerCode());
      const failed = yield* Machine.waitFor(session, ({ state }) =>
        Option.exists(
          SessionStates.get(state, "SignedOut"),
          (signedOut) => signedOut.message !== null
        )
      );

      expect(
        Option.map(
          SessionStates.get(failed.state, "SignedOut"),
          (state) => state.message
        )
      ).toEqual(
        Option.some(
          "Mai only signs in over https://, so the session cannot be read on the way."
        )
      );
      expect(log.signIns).toEqual([]);
    }).pipe(
      Effect.provide(_sessionLayer({ ..._defaults, development: false, log })),
      Effect.scoped
    );
  });

  it.live(
    "rejects an address that is not http or https before signing in",
    () => {
      const log = _log();
      return Effect.gen(function* () {
        const session = yield* LocalMachine.start(SessionMachine);
        yield* Machine.waitFor(session, ({ state }) =>
          SessionStates.matches(state, "SignedOut.Editing")
        );
        yield* session.send(
          SessionEvents.ChangeServerUrl({ serverUrl: "mai.example.com" })
        );
        yield* session.send(_typeOwnerCode(OwnerCode));
        yield* session.send(SessionEvents.SignInWithOwnerCode());
        const failed = yield* Machine.waitFor(session, ({ state }) =>
          Option.exists(
            SessionStates.get(state, "SignedOut"),
            (signedOut) => signedOut.message !== null
          )
        );

        expect(
          Option.map(
            SessionStates.get(failed.state, "SignedOut"),
            (state) => state.message
          )
        ).toEqual(
          Option.some("Enter the server address, starting with https://.")
        );
        expect(log.signIns).toEqual([]);
        expect(failed.state.value.serverUrl).toBe("mai.example.com");
      }).pipe(
        Effect.provide(_sessionLayer({ ..._defaults, log })),
        Effect.scoped
      );
    }
  );

  it.live("asks for the owner code before signing in", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );
      yield* session.send(_typeOwnerCode("   "));
      yield* session.send(SessionEvents.SignInWithOwnerCode());
      const failed = yield* Machine.waitFor(session, ({ state }) =>
        Option.exists(
          SessionStates.get(state, "SignedOut"),
          (signedOut) => signedOut.message !== null
        )
      );

      expect(
        Option.map(
          SessionStates.get(failed.state, "SignedOut"),
          (state) => state.message
        )
      ).toEqual(
        Option.some(
          "Enter the owner code you saved when you set up the server."
        )
      );
      expect(log.signIns).toEqual([]);
    }).pipe(
      Effect.provide(_sessionLayer({ ..._defaults, log })),
      Effect.scoped
    );
  });

  it.live("shows why a sign-in failed and keeps what was typed", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );
      yield* session.send(
        SessionEvents.ChangeServerUrl({ serverUrl: "https://own.server" })
      );
      yield* session.send(_typeOwnerCode(OwnerCode));
      yield* session.send(SessionEvents.SignInWithOwnerCode());
      const failed = yield* Machine.waitFor(session, ({ state }) =>
        Option.exists(
          SessionStates.get(state, "SignedOut"),
          (signedOut) => signedOut.message !== null
        )
      );

      expect(
        Option.map(
          SessionStates.get(failed.state, "SignedOut"),
          (state) => state.message
        )
      ).toEqual(Option.some("The owner code is wrong."));
      expect(failed.state.value.serverUrl).toBe("https://own.server");
      expect(
        Option.map(SessionStates.get(failed.state, "SignedOut"), (state) =>
          Redacted.value(state.ownerCode)
        )
      ).toEqual(Option.some(OwnerCode));
      expect(log.signIns).toEqual([
        `OwnerCode https://own.server ${OwnerCode}`,
      ]);
    }).pipe(
      Effect.provide(
        _sessionLayer({
          ..._defaults,
          log,
          signInFailure: new SignInFailure({
            reason: "Rejected",
            message: "The owner code is wrong.",
          }),
        })
      ),
      Effect.scoped
    );
  });

  it.live("signs in for development by itself when asked to at launch", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedIn.Active")
      );

      expect(log.signIns).toEqual(["Development https://mai.example.com"]);
    }).pipe(
      Effect.provide(_sessionLayer({ ..._defaults, log, autoSignIn: true })),
      Effect.scoped
    );
  });

  it.live("returns to sign-in when the server ends the session", () => {
    const log = _log();
    return Effect.gen(function* () {
      const expirations = yield* Queue.unbounded<void>();

      yield* Effect.gen(function* () {
        const session = yield* LocalMachine.start(SessionMachine);
        yield* Machine.waitFor(session, ({ state }) =>
          SessionStates.matches(state, "SignedIn.Active")
        );

        yield* Queue.offer(expirations, undefined);
        const expired = yield* Machine.waitFor(session, ({ state }) =>
          SessionStates.matches(state, "SignedOut.Editing")
        );

        expect(
          Option.map(
            SessionStates.get(expired.state, "SignedOut"),
            (state) => state.message
          )
        ).toEqual(
          Option.some("Your session ended. Sign in again to continue.")
        );
      }).pipe(
        Effect.provide(
          _sessionLayer({
            ..._defaults,
            log,
            restored: new RestoredSession({
              serverUrl: "https://stored.example",
            }),
            expirations: Stream.fromQueue(expirations),
          })
        )
      );
    }).pipe(Effect.scoped);
  });

  it.live("signs out through the session service", () => {
    const log = _log();
    return Effect.gen(function* () {
      const session = yield* LocalMachine.start(SessionMachine);
      yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedIn.Active")
      );
      yield* session.send(SessionEvents.SignOut());
      const signedOut = yield* Machine.waitFor(session, ({ state }) =>
        SessionStates.matches(state, "SignedOut.Editing")
      );

      expect(log.signOuts).toEqual([1]);
      expect(
        Option.map(SessionStates.get(signedOut.state, "SignedOut"), (state) =>
          Redacted.value(state.ownerCode)
        )
      ).toEqual(Option.some(""));
    }).pipe(
      Effect.provide(
        _sessionLayer({
          ..._defaults,
          log,
          restored: new RestoredSession({
            serverUrl: "https://stored.example",
          }),
        })
      ),
      Effect.scoped
    );
  });
});
