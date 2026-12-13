import { Context, Effect, Layer, Option, Redacted, Schema } from "effect";
import * as SecureStore from "expo-secure-store";

import type { ServerCredentials } from "./server-connection.ts";

const SessionKey = "mai.session";

const StoredSession = Schema.Struct({
  serverUrl: Schema.String,
  token: Schema.String,
});

const StoredSessionJson = Schema.fromJsonString(StoredSession);

export class SessionStore extends Context.Service<
  SessionStore,
  {
    readonly load: Effect.Effect<Option.Option<ServerCredentials>>;
    readonly save: (credentials: ServerCredentials) => Effect.Effect<void>;
    readonly remove: Effect.Effect<void>;
  }
>()("SessionStore") {
  static readonly layer = Layer.succeed(this, {
    load: Effect.tryPromise(() => SecureStore.getItemAsync(SessionKey)).pipe(
      Effect.flatMap((stored) =>
        stored === null
          ? Effect.succeed(Option.none())
          : Schema.decodeEffect(StoredSessionJson)(stored).pipe(
              Effect.map((session) =>
                Option.some({
                  serverUrl: session.serverUrl,
                  token: Redacted.make(session.token),
                })
              )
            )
      ),
      Effect.catch((error) =>
        Effect.logWarning("The saved session could not be read", error).pipe(
          Effect.as(Option.none())
        )
      )
    ),
    save: (credentials) =>
      Schema.encodeEffect(StoredSessionJson)({
        serverUrl: credentials.serverUrl,
        token: Redacted.value(credentials.token),
      }).pipe(
        Effect.flatMap((json) =>
          Effect.tryPromise(() =>
            SecureStore.setItemAsync(SessionKey, json, {
              keychainAccessible:
                SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
            })
          )
        ),
        Effect.catch((error) =>
          Effect.logWarning("The session could not be saved", error)
        )
      ),
    remove: Effect.tryPromise(() =>
      SecureStore.deleteItemAsync(SessionKey)
    ).pipe(
      Effect.catch((error) =>
        Effect.logWarning("The saved session could not be removed", error)
      )
    ),
  });
}
