import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api";

import { Caller, CallerKind, CredentialId } from "../caller.ts";
import {
  CredentialNotFound,
  DevLoginDisabled,
  Forbidden,
  ImportRejected,
  RateLimited,
  Unauthenticated,
  WriteFailed,
} from "../errors.ts";
import { ApiScope, RequiredScope } from "../scopes.ts";
import { IanaTimeZone } from "../time-zone.ts";
import { HttpAuthentication, SessionOnly } from "./authentication.ts";
import { ConnectionsApi, OAuthApi } from "./oauth.ts";

export const RevisionHeader = "mai-revision";

export const Revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(
  Schema.brand("Revision")
);
export type Revision = typeof Revision.Type;

export const PkceCodeChallenge = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9_-]{43}$/)
);

export const PkceCodeVerifier = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9._~-]{43,128}$/)
);

export const CredentialName = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(64)
);

export class CredentialSummary extends Schema.Class<CredentialSummary>(
  "CredentialSummary"
)({
  id: CredentialId,
  kind: CallerKind,
  name: Schema.String,
  scope: ApiScope,
  createdAt: Schema.Int,
  lastUsedAt: Schema.NullOr(Schema.Int),
  expiresAt: Schema.NullOr(Schema.Int),
}) {}

export class IssuedCredential extends Schema.Class<IssuedCredential>(
  "IssuedCredential"
)({
  token: Schema.String,
  credential: CredentialSummary,
}) {}

export class OwnerProfile extends Schema.Class<OwnerProfile>("OwnerProfile")({
  caller: Caller,
  timeZone: Schema.NullOr(IanaTimeZone),
}) {}

export class RevisionState extends Schema.Class<RevisionState>("RevisionState")(
  {
    revision: Revision,
  }
) {}

export class AuthApi extends HttpApiGroup.make("auth")
  .add(
    HttpApiEndpoint.get("githubStart", "/github/start", {
      query: {
        code_challenge: PkceCodeChallenge,
        code_challenge_method: Schema.Literal("S256"),
        redirect_uri: Schema.String,
      },
      error: [RateLimited],
    }),
    HttpApiEndpoint.get("githubCallback", "/github/callback", {
      query: {
        code: Schema.optional(Schema.String),
        state: Schema.optional(Schema.String),
        error: Schema.optional(Schema.String),
      },
      error: [RateLimited],
    }),
    HttpApiEndpoint.post("token", "/token", {
      payload: Schema.Struct({
        code: Schema.String,
        codeVerifier: PkceCodeVerifier,
        deviceName: CredentialName,
      }),
      success: IssuedCredential,
      error: [Unauthenticated, RateLimited],
    }),
    HttpApiEndpoint.post("devLogin", "/dev-login", {
      payload: Schema.Struct({ deviceName: CredentialName }),
      success: IssuedCredential,
      error: [DevLoginDisabled, RateLimited],
    })
  )
  .prefix("/auth") {}

export class SessionApi extends HttpApiGroup.make("session")
  .add(
    HttpApiEndpoint.post("logout", "/auth/logout", {
      success: HttpApiSchema.NoContent,
    })
      .annotate(RequiredScope, "read")
      .annotate(SessionOnly, true),
    HttpApiEndpoint.get("me", "/owner/me", { success: OwnerProfile }).annotate(
      RequiredScope,
      "read"
    ),
    HttpApiEndpoint.put("setTimeZone", "/owner/time-zone", {
      payload: Schema.Struct({ timeZone: IanaTimeZone }),
      success: OwnerProfile,
    }).annotate(RequiredScope, "log"),
    HttpApiEndpoint.get("listCredentials", "/owner/tokens", {
      success: Schema.Array(CredentialSummary),
    })
      .annotate(RequiredScope, "admin")
      .annotate(SessionOnly, true),
    HttpApiEndpoint.post("createToken", "/owner/tokens", {
      payload: Schema.Struct({ name: CredentialName, scope: ApiScope }),
      success: IssuedCredential,
    })
      .annotate(RequiredScope, "admin")
      .annotate(SessionOnly, true),
    HttpApiEndpoint.delete("revokeCredential", "/owner/tokens/:id", {
      params: { id: CredentialId },
      success: HttpApiSchema.NoContent,
      error: [CredentialNotFound],
    })
      .annotate(RequiredScope, "admin")
      .annotate(SessionOnly, true)
  )
  .middleware(HttpAuthentication) {}

export class SyncApi extends HttpApiGroup.make("sync")
  .add(
    HttpApiEndpoint.get("revision", "/revision", {
      success: RevisionState,
    }).annotate(RequiredScope, "read"),
    HttpApiEndpoint.get("snapshot", "/snapshot", {
      success: Schema.Uint8Array.pipe(
        HttpApiSchema.asUint8Array({ contentType: "application/gzip" })
      ),
    }).annotate(RequiredScope, "read"),
    HttpApiEndpoint.post("import", "/import", {
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: RevisionState,
      error: [ImportRejected, WriteFailed],
    }).annotate(RequiredScope, "admin"),
    HttpApiEndpoint.get("socket", "/socket", {
      success: HttpApiSchema.NoContent,
    }).annotate(RequiredScope, "read")
  )
  .middleware(HttpAuthentication)
  .prefix("/sync") {}

export class MaiHttpApi extends HttpApi.make("mai")
  .add(AuthApi)
  .add(SessionApi)
  .add(SyncApi)
  .add(OAuthApi)
  .add(ConnectionsApi) {}

export { Forbidden };

export const SocketMessage = Schema.TaggedStruct("Revision", {
  revision: Revision,
});
export type SocketMessage = typeof SocketMessage.Type;
