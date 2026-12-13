import { Schema } from "effect";

import { ApiScope } from "./scopes.ts";

export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()(
  "Unauthenticated",
  { message: Schema.String },
  { httpApiStatus: 401 }
) {}

export class Forbidden extends Schema.TaggedError<Forbidden>()(
  "Forbidden",
  { message: Schema.String, requiredScope: ApiScope },
  { httpApiStatus: 403 }
) {}

export class RateLimited extends Schema.TaggedError<RateLimited>()(
  "RateLimited",
  { message: Schema.String },
  { httpApiStatus: 429 }
) {}

export const AuthorizationError = Schema.Union([Unauthenticated, Forbidden]);

export class WriteFailed extends Schema.TaggedError<WriteFailed>()(
  "WriteFailed",
  { message: Schema.String },
  { httpApiStatus: 503 }
) {}

export class CredentialNotFound extends Schema.TaggedError<CredentialNotFound>()(
  "CredentialNotFound",
  { message: Schema.String },
  { httpApiStatus: 404 }
) {}

export class ImportRejected extends Schema.TaggedError<ImportRejected>()(
  "ImportRejected",
  { message: Schema.String },
  { httpApiStatus: 400 }
) {}

export class DevLoginDisabled extends Schema.TaggedError<DevLoginDisabled>()(
  "DevLoginDisabled",
  { message: Schema.String },
  { httpApiStatus: 403 }
) {}

export class ServerFailure extends Schema.TaggedError<ServerFailure>()(
  "ServerFailure",
  { message: Schema.String },
  { httpApiStatus: 503 }
) {}
