import { Machine } from "@typeonce/effect-machine";
import { Effect, Schema, Stream } from "effect";

import {
  Account,
  ApiScope,
  ConnectionStatus,
  CredentialSummary,
  OwnerProfile,
} from "./services/account.ts";

const MaxTokenNameLength = 64;

export const AccountStates = Machine.state({
  states: {
    Open: {
      fields: { connection: ConnectionStatus },
      states: {
        Loading: {},
        Failed: { fields: { message: Schema.String } },
        Ready: {
          fields: {
            serverUrl: Schema.String,
            profile: OwnerProfile,
            credentials: Schema.Array(CredentialSummary),
            tokenName: Schema.String,
            tokenScope: ApiScope,
            notice: Schema.NullOr(Schema.String),
          },
          states: {
            Idle: {},
            Creating: {},
            Created: { fields: { name: Schema.String, token: Schema.String } },
            Revoking: { fields: { credentialId: CredentialSummary.fields.id } },
          },
        },
      },
    },
  },
});

export const AccountEvents = Machine.events({
  Retry: {},
  ChangeTokenName: { name: Schema.String },
  ChangeTokenScope: { scope: ApiScope },
  CreateToken: {},
  DismissToken: {},
  RevokeToken: { credentialId: CredentialSummary.fields.id },
});

export const AccountMachine = Machine.make({
  id: "Account",
  root: AccountStates,
  events: AccountEvents,
  effects: {
    load: Effect.gen(function* () {
      const account = yield* Account;
      return yield* Effect.all(
        {
          serverUrl: account.serverUrl,
          profile: account.profile,
          credentials: account.credentials,
        },
        { concurrency: "unbounded" }
      );
    }),
    createToken: (input: { readonly name: string; readonly scope: ApiScope }) =>
      Effect.gen(function* () {
        const account = yield* Account;
        const issued = yield* account.createToken(input);
        const credentials = yield* account.credentials;
        return { issued, credentials };
      }),
    revokeToken: (credentialId: CredentialSummary["id"]) =>
      Effect.gen(function* () {
        const account = yield* Account;
        yield* account.revoke(credentialId);
        return yield* account.credentials;
      }),
  },
  streams: {
    connection: Stream.unwrap(
      Effect.gen(function* () {
        const account = yield* Account;
        return account.connection;
      })
    ),
  },
}).handle({
  initial: { target: "Open", data: { connection: "Connecting" } },
  states: {
    Open: {
      initial: { target: "Open.Loading" },
      invoke: {
        src: "connection",
        onElement: {
          update: { Open: ({ element }) => ({ connection: element }) },
        },
        onDone: { stay: true },
      },
      states: {
        Loading: {
          invoke: {
            src: "load",
            onDone: {
              target: "Open.Ready",
              data: ({ output }) => ({
                serverUrl: output.serverUrl,
                profile: output.profile,
                credentials: output.credentials,
                tokenName: "",
                tokenScope: "read",
                notice: null,
              }),
            },
            onFailure: {
              target: "Open.Failed",
              data: ({ error }) => ({ message: error.message }),
            },
          },
        },
        Failed: { on: { Retry: { target: "Open.Loading" } } },
        Ready: {
          initial: { target: "Open.Ready.Idle" },
          states: {
            Idle: {
              on: {
                ChangeTokenName: {
                  update: {
                    "Open.Ready": ({ ancestors, event }) => ({
                      ...ancestors["Open.Ready"],
                      tokenName: event.name,
                    }),
                  },
                },
                ChangeTokenScope: {
                  update: {
                    "Open.Ready": ({ ancestors, event }) => ({
                      ...ancestors["Open.Ready"],
                      tokenScope: event.scope,
                    }),
                  },
                },
                CreateToken: {
                  target: "Open.Ready.Creating",
                  guard: ({ ancestors }) => {
                    const name = ancestors["Open.Ready"].tokenName.trim();
                    return name.length > 0 && name.length <= MaxTokenNameLength;
                  },
                  update: {
                    "Open.Ready": ({ ancestors }) => ({
                      ...ancestors["Open.Ready"],
                      notice: null,
                    }),
                  },
                },
                RevokeToken: {
                  target: "Open.Ready.Revoking",
                  guard: ({ ancestors, event }) =>
                    event.credentialId !==
                    ancestors["Open.Ready"].profile.caller.id,
                  data: ({ event }) => ({ credentialId: event.credentialId }),
                  update: {
                    "Open.Ready": ({ ancestors }) => ({
                      ...ancestors["Open.Ready"],
                      notice: null,
                    }),
                  },
                },
              },
            },
            Creating: {
              invoke: {
                src: "createToken",
                input: ({ ancestors }) => ({
                  name: ancestors["Open.Ready"].tokenName.trim(),
                  scope: ancestors["Open.Ready"].tokenScope,
                }),
                onDone: {
                  target: "Open.Ready.Created",
                  data: ({ output }) => ({
                    name: output.issued.credential.name,
                    token: output.issued.token,
                  }),
                  update: {
                    "Open.Ready": ({ ancestors, output }) => ({
                      ...ancestors["Open.Ready"],
                      credentials: output.credentials,
                      tokenName: "",
                    }),
                  },
                },
                onFailure: {
                  target: "Open.Ready.Idle",
                  update: {
                    "Open.Ready": ({ ancestors, error }) => ({
                      ...ancestors["Open.Ready"],
                      notice: error.message,
                    }),
                  },
                },
              },
            },
            Created: { on: { DismissToken: { target: "Open.Ready.Idle" } } },
            Revoking: {
              invoke: {
                src: "revokeToken",
                input: ({ state }) => state.credentialId,
                onDone: {
                  target: "Open.Ready.Idle",
                  update: {
                    "Open.Ready": ({ ancestors, output }) => ({
                      ...ancestors["Open.Ready"],
                      credentials: output,
                    }),
                  },
                },
                onFailure: {
                  target: "Open.Ready.Idle",
                  update: {
                    "Open.Ready": ({ ancestors, error }) => ({
                      ...ancestors["Open.Ready"],
                      notice: error.message,
                    }),
                  },
                },
              },
            },
          },
        },
      },
    },
  },
});
