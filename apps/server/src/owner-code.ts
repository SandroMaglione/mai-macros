import { Schema } from "effect";

export const OwnerCodeAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const OwnerCodeLength = 28;

const OwnerCodeGroupSize = 4;

export const OwnerCodeHash = Schema.String.check(
  Schema.isPattern(/^[0-9a-fA-F]{64}$/)
);

export const formatOwnerCode = (randomBytes: Uint8Array) =>
  Array.from(randomBytes.slice(0, OwnerCodeLength), (byte) =>
    OwnerCodeAlphabet.charAt(byte % OwnerCodeAlphabet.length)
  )
    .join("")
    .replace(new RegExp(`(.{${OwnerCodeGroupSize}})(?!$)`, "g"), "$1-");

export const normalizeOwnerCode = (input: string) =>
  input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replaceAll("O", "0")
    .replace(/[IL]/g, "1");
