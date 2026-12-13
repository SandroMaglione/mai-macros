import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import {
  ActivityEntry,
  ActivityIdInput,
  ActivityNotFound,
  ActivityPage,
  ListActivityInput,
  UndidActivity,
  UndoRefused,
} from "../activity.ts";
import {
  Forbidden,
  ServerFailure,
  Unauthenticated,
  WriteFailed,
} from "../errors.ts";
import { RequiredScope } from "../scopes.ts";

const Failures = [ServerFailure, Unauthenticated, Forbidden] as const;

export const ActivityLogRpcs = RpcGroup.make(
  Rpc.make("ActivityLog.list", {
    payload: ListActivityInput,
    success: ActivityPage,
    error: Schema.Union(Failures),
  }).annotate(RequiredScope, "read"),
  Rpc.make("ActivityLog.get", {
    payload: ActivityIdInput,
    success: ActivityEntry,
    error: Schema.Union([ActivityNotFound, ...Failures]),
  }).annotate(RequiredScope, "read"),
  Rpc.make("ActivityLog.undo", {
    payload: ActivityIdInput,
    success: UndidActivity,
    error: Schema.Union([
      ActivityNotFound,
      UndoRefused,
      WriteFailed,
      ...Failures,
    ]),
  }).annotate(RequiredScope, "agent")
);
