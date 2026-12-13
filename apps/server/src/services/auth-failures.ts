import { Clock, Context, Effect, MutableHashMap, Option } from "effect";

export const AuthFailureLimit = 20;
export const AuthFailureWindowMillis = 60 * 1000;
const MaxTrackedAddresses = 10_000;

export class AuthFailures extends Context.Service<
  AuthFailures,
  {
    readonly record: (address: string) => Effect.Effect<void>;
    readonly isBlocked: (address: string) => Effect.Effect<boolean>;
  }
>()("@mai/server/AuthFailures") {
  static readonly make = (): AuthFailures["Service"] => {
    const windows = MutableHashMap.empty<
      string,
      { readonly startedAt: number; readonly count: number }
    >();
    const current = (options: {
      readonly address: string;
      readonly now: number;
    }) =>
      MutableHashMap.get(windows, options.address).pipe(
        Option.filter(
          (window) => options.now - window.startedAt < AuthFailureWindowMillis
        )
      );
    return AuthFailures.of({
      record: (address) =>
        Clock.currentTimeMillis.pipe(
          Effect.map((now) => {
            if (MutableHashMap.size(windows) >= MaxTrackedAddresses) {
              MutableHashMap.clear(windows);
            }
            const next = current({ address, now }).pipe(
              Option.match({
                onNone: () => ({ startedAt: now, count: 1 }),
                onSome: (window) => ({ ...window, count: window.count + 1 }),
              })
            );
            MutableHashMap.set(windows, address, next);
          })
        ),
      isBlocked: (address) =>
        Clock.currentTimeMillis.pipe(
          Effect.map((now) =>
            current({ address, now }).pipe(
              Option.exists((window) => window.count >= AuthFailureLimit)
            )
          )
        ),
    });
  };
}
