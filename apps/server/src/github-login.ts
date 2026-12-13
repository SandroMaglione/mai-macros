import { Option } from "effect";
import { HttpServerRequest } from "effect/http";

export const LoginCookie = "__Host-mai-login";

export const LoginCookieOptions = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "lax",
} as const;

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

export const gitHubCallbackUrl = (
  request: HttpServerRequest.HttpServerRequest
) => `${originOf(request)}/auth/github/callback`;

export const gitHubAuthorizeUrl = (options: {
  readonly clientId: string;
  readonly request: HttpServerRequest.HttpServerRequest;
  readonly state: string;
}) =>
  withQuery({
    base: "https://github.com/login/oauth/authorize",
    query: {
      client_id: options.clientId,
      redirect_uri: gitHubCallbackUrl(options.request),
      state: options.state,
      allow_signup: "false",
    },
  });

export const OAuthLoginPrefix = "urn:mai:oauth:";
