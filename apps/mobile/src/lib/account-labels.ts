import type { ApiScope } from "@mai/api/scopes";

import type { ConnectionStatus } from "../machines/services/account.ts";

export const scopeLabel: Record<ApiScope, string> = {
  read: "Read only",
  agent: "Read and add",
  log: "Read and log",
  admin: "Full access",
};

export const scopeDescription: Record<ApiScope, string> = {
  read: "Can view your data, change nothing.",
  agent: "Can read and add data. Can edit or undo only its own additions.",
  log: "Can read and record entries, weight, water, events and foods.",
  admin: "Can do everything, including plans, imports and tokens.",
};

export const tokenScopeOptions: readonly {
  readonly label: string;
  readonly value: ApiScope;
}[] = [
  { label: "Read", value: "read" },
  { label: "Agent", value: "agent" },
  { label: "Log", value: "log" },
  { label: "Admin", value: "admin" },
];

export const connectionShortLabel: Record<ConnectionStatus, string> = {
  Connecting: "Connecting",
  Live: "Live",
  Offline: "Offline",
  Paused: "Paused",
};

export const connectionLabel: Record<ConnectionStatus, string> = {
  Connecting: "Connecting…",
  Live: "Live: changes appear as they happen",
  Offline: "No connection",
  Paused: "Paused while Mai is in the background",
};
