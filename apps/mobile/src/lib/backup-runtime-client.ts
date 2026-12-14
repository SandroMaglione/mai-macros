import * as Gzip from "@mai/services/services/gzip";
import { AtomMachine } from "@typeonce/effect-machine/reactivity";
import { Layer } from "effect";
import { Atom } from "effect/reactivity";

import { ExpoBackupFileTransferLayer } from "./expo-backup-file-transfer.ts";
import { MobileMachineLayer } from "./machine-runtime.ts";

const BackupServicesLayer = Layer.mergeAll(
  ExpoBackupFileTransferLayer,
  Gzip.Gzip.Default
);

export const BackupMachineAtoms = AtomMachine.bind(
  Atom.runtime(Layer.provideMerge(BackupServicesLayer, MobileMachineLayer))
);
