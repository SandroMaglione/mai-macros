import { SessionMachine } from "@/machines/session-machine";

import { MachineAtoms } from "./machine-runtime.ts";

export const SessionMachineAtom = MachineAtoms.make(SessionMachine);
