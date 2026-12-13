import { ConnectionHintMachine } from "@/machines/connection-hint-machine";

import { MachineAtoms } from "./machine-runtime.ts";

export const ConnectionHintMachineAtom = MachineAtoms.make(
  ConnectionHintMachine
);
