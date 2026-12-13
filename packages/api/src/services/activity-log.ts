import { Context } from "effect";
import type { Effect } from "effect";

import type {
  ActivityEntry,
  ActivityId,
  ActivityNotFound,
  ActivityPage,
  UndidActivity,
  UndoRefused,
} from "../activity.ts";
import type { ActivityPageLimit } from "../activity.ts";
import type {
  Forbidden,
  ServerFailure,
  Unauthenticated,
  WriteFailed,
} from "../errors.ts";

type Failure = ServerFailure | Unauthenticated | Forbidden;

export class ActivityLog extends Context.Service<
  ActivityLog,
  {
    readonly list: (options: {
      readonly input: {
        readonly before?: ActivityId | null | undefined;
        readonly limit?: typeof ActivityPageLimit.Type | undefined;
      };
    }) => Effect.Effect<ActivityPage, Failure>;
    readonly get: (options: {
      readonly input: { readonly activityId: ActivityId };
    }) => Effect.Effect<ActivityEntry, ActivityNotFound | Failure>;
    readonly undo: (options: {
      readonly input: { readonly activityId: ActivityId };
    }) => Effect.Effect<
      UndidActivity,
      ActivityNotFound | UndoRefused | WriteFailed | Failure
    >;
  }
>()("@mai/api/ActivityLog") {}
