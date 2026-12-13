import { RemoteFailure } from "@mai/api/wire";
import { NutritionStoreError } from "@mai/nutrition/services/store";
import { HttpClientErrorSchema } from "effect/http/HttpClientError";
import { RpcClientError } from "effect/rpc/RpcClientError";

export const offlineMessage =
  "No connection. Mai cannot reach the server. Check your connection and try again.";

export const serverErrorMessage =
  "Server problem. The server could not complete the request. Try again in a moment.";

export const offlineFailure = () =>
  new RpcClientError({
    reason: new HttpClientErrorSchema({ kind: "TransportError" }),
  });

export const offlineStoreError = () =>
  new NutritionStoreError({ cause: offlineFailure() });

export const serverStoreError = () =>
  new NutritionStoreError({
    cause: new RemoteFailure({ message: "The store failed." }),
  });
