import { Effect } from "effect";

const GzipMagic = [0x1f, 0x8b];

export const gzip = (text: string) =>
  Effect.promise(() =>
    new Response(
      new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))
    ).bytes()
  );

export const textFromUpload = (bytes: Uint8Array) =>
  bytes[0] === GzipMagic[0] && bytes[1] === GzipMagic[1]
    ? Effect.tryPromise(() =>
        new Response(
          new Blob([bytes])
            .stream()
            .pipeThrough(new DecompressionStream("gzip"))
        ).text()
      )
    : Effect.succeed(new TextDecoder().decode(bytes));
