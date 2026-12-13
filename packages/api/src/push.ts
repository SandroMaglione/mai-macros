import { Schema } from "effect";

import { CredentialId } from "./caller.ts";

export const ExpoPushToken = Schema.String.check(
  Schema.isPattern(/^Expo(nent)?PushToken\[[^\]\s]{1,200}\]$/)
)
  .annotate({
    description:
      "An Expo push token from getExpoPushTokenAsync, such as ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx].",
  })
  .pipe(Schema.brand("ExpoPushToken"));
export type ExpoPushToken = typeof ExpoPushToken.Type;

export const PushPlatform = Schema.Literals(["ios", "android"]);
export type PushPlatform = typeof PushPlatform.Type;

export const PushDeviceName = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(64)
);

export const RegisterPushDeviceInput = Schema.Struct({
  expoPushToken: ExpoPushToken,
  platform: PushPlatform,
  deviceName: PushDeviceName,
});
export type RegisterPushDeviceInput = typeof RegisterPushDeviceInput.Type;

export const UnregisterPushDeviceInput = Schema.Struct({
  expoPushToken: ExpoPushToken,
});
export type UnregisterPushDeviceInput = typeof UnregisterPushDeviceInput.Type;

export class PushDevice extends Schema.Class<PushDevice>("PushDevice")({
  expoPushToken: ExpoPushToken,
  platform: PushPlatform,
  deviceName: Schema.String,
  credentialId: CredentialId.annotate({
    description:
      "The session that registered the device. Signing out or revoking it stops its pushes.",
  }),
  registeredAt: Schema.Int,
}) {}
