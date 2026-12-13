import { Effect, Schema, Stream } from "effect";
import { FindMyWay } from "effect/http";

export const DefaultBodyLimitBytes = 1024 * 1024;
export const ImportBodyLimitBytes = 32 * 1024 * 1024;

export const ImportPath = "/sync/import";

export const DataObjectRouterConfig: Partial<FindMyWay.RouterConfig> = {
  ...FindMyWay.strictConfig,
  ignoreTrailingSlash: true,
};

export const routePath = (pathname: string) =>
  pathname.length > 1 && pathname.endsWith("/")
    ? pathname.slice(0, -1)
    : pathname;

export const bodyLimitFor = (pathname: string) =>
  routePath(pathname) === ImportPath
    ? ImportBodyLimitBytes
    : DefaultBodyLimitBytes;

export const ClientAddressHeader = "mai-client-address";

export const MaxSocketsPerCredential = 4;

export class ByteLimitExceeded extends Schema.TaggedError<ByteLimitExceeded>()(
  "ByteLimitExceeded",
  { limitBytes: Schema.Number }
) {}

export class StreamUnreadable extends Schema.TaggedError<StreamUnreadable>()(
  "StreamUnreadable",
  { message: Schema.String }
) {}

export const readWithin = (options: {
  readonly stream: ReadableStream<Uint8Array>;
  readonly limitBytes: number;
}) =>
  Stream.fromReadableStream({
    evaluate: () => options.stream,
    onError: () =>
      new StreamUnreadable({ message: "The stream could not be read." }),
  }).pipe(
    Stream.runFoldEffect(
      (): { readonly size: number; readonly chunks: Uint8Array[] } => ({
        size: 0,
        chunks: [],
      }),
      (read, chunk) => {
        const size = read.size + chunk.byteLength;
        if (size > options.limitBytes) {
          return Effect.fail(
            new ByteLimitExceeded({ limitBytes: options.limitBytes })
          );
        }
        read.chunks.push(chunk);
        return Effect.succeed({ size, chunks: read.chunks });
      }
    ),
    Effect.map(({ size, chunks }) => {
      const bytes = new Uint8Array(size);
      chunks.reduce((offset, chunk) => {
        bytes.set(chunk, offset);
        return offset + chunk.byteLength;
      }, 0);
      return bytes;
    })
  );
