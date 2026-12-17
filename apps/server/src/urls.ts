import { Option } from "effect";
import { HttpServerRequest } from "effect/http";

export const withQuery = ({
  base,
  query,
}: {
  readonly base: string;
  readonly query: Record<string, string>;
}) => {
  const url = new URL(base);
  Object.entries(query).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });
  return url.toString();
};

export const originOf = (request: HttpServerRequest.HttpServerRequest) =>
  (URL.canParse(request.originalUrl)
    ? Option.some(new URL(request.originalUrl))
    : HttpServerRequest.toURL(request)
  ).pipe(
    Option.map((url) => url.origin),
    Option.getOrElse(() => "")
  );
