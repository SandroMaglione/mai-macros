import { Option } from "effect";

export type RedirectDestination =
  | {
      readonly _tag: "Website";
      readonly host: string;
      readonly origin: string;
    }
  | {
      readonly _tag: "Loopback";
      readonly host: string;
      readonly origin: string;
    }
  | { readonly _tag: "App"; readonly scheme: string };

export const MaxRedirectUriLength = 2048;

const LoopbackHosts: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

const BrowserSchemes: readonly string[] = [
  "about",
  "blob",
  "data",
  "file",
  "filesystem",
  "ftp",
  "intent",
  "javascript",
  "mailto",
  "sms",
  "tel",
  "vbscript",
  "view-source",
  "ws",
  "wss",
];

const PrintableAscii = /^[\x21-\x7e]+$/;

const SchemePrefix = /^([A-Za-z][A-Za-z0-9+.-]*):./;

export const redirectDestination = (
  uri: string
): Option.Option<RedirectDestination> => {
  const scheme = SchemePrefix.exec(uri)?.[1]?.toLowerCase();
  if (
    scheme === undefined ||
    uri.length > MaxRedirectUriLength ||
    !PrintableAscii.test(uri) ||
    uri.includes("#") ||
    !URL.canParse(uri)
  ) {
    return Option.none();
  }
  const url = new URL(uri);
  if (url.username !== "" || url.password !== "") {
    return Option.none();
  }
  if (scheme === "https") {
    return Option.some({ _tag: "Website", host: url.host, origin: url.origin });
  }
  if (scheme === "http") {
    return LoopbackHosts.includes(url.hostname)
      ? Option.some({ _tag: "Loopback", host: url.host, origin: url.origin })
      : Option.none();
  }
  return BrowserSchemes.includes(scheme)
    ? Option.none()
    : Option.some({ _tag: "App", scheme });
};

export const isLoopbackRedirect = (uri: string) =>
  Option.exists(
    redirectDestination(uri),
    (destination) => destination._tag === "Loopback"
  );

export const destinationLabel = (destination: RedirectDestination) =>
  destination._tag === "App" ? `${destination.scheme}:` : destination.host;

export const formActionSource = (destination: RedirectDestination) =>
  destination._tag === "App" ? `${destination.scheme}:` : destination.origin;
