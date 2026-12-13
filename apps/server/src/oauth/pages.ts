import type { ConnectionScope } from "@mai/api/http/oauth";
import { OAuthConsentPath } from "@mai/api/http/oauth";
import { HttpServerResponse } from "effect/http";

const _escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const Style = `
  body { font-family: system-ui, sans-serif; max-width: 34rem; margin: 3rem auto; padding: 0 1.25rem; color: #1d1d1f; line-height: 1.5; }
  h1 { font-size: 1.4rem; }
  .box { border: 1px solid #d2d2d7; border-radius: 12px; padding: 1rem 1.25rem; margin: 1rem 0; }
  .muted { color: #6e6e73; font-size: 0.9rem; }
  code { font-size: 0.95rem; word-break: break-all; }
  label { display: block; margin: 0.6rem 0; }
  .actions { display: flex; gap: 0.75rem; margin-top: 1.5rem; }
  button { font-size: 1rem; padding: 0.6rem 1.2rem; border-radius: 8px; border: 1px solid #d2d2d7; background: #fff; cursor: pointer; }
  button.primary { background: #1d1d1f; color: #fff; border-color: #1d1d1f; }
`;

const _page = (options: {
  readonly title: string;
  readonly body: string;
  readonly status: number;
  readonly formTarget: string;
}) =>
  HttpServerResponse.text(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${_escape(options.title)}</title><style>${Style}</style></head><body>${options.body}</body></html>`,
    {
      contentType: "text/html; charset=utf-8",
      status: options.status,
      headers: {
        "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${options.formTarget === "" ? "" : ` ${options.formTarget}`}; frame-ancestors 'none'; base-uri 'none'`,
        "x-frame-options": "DENY",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-content-type-options": "nosniff",
      },
    }
  );

export const messagePage = (options: {
  readonly title: string;
  readonly message: string;
  readonly status: number;
}) =>
  _page({
    title: options.title,
    status: options.status,
    formTarget: "",
    body: `<h1>${_escape(options.title)}</h1><p>${_escape(options.message)}</p>`,
  });

const Capabilities: Record<ConnectionScope, string> = {
  agent:
    "Read your diary, foods and summaries. Add meal entries, weights, water, events and foods. Change, delete or undo only what this connection added.",
  read: "Read your diary, foods and summaries. It cannot change anything.",
};

const _scopeOption = (options: {
  readonly scope: ConnectionScope;
  readonly label: string;
  readonly checked: boolean;
}) =>
  `<label><input type="radio" name="scope" value="${options.scope}"${options.checked ? " checked" : ""}> <strong>${_escape(options.label)}</strong><br><span class="muted">${_escape(Capabilities[options.scope])}</span></label>`;

export const consentPage = (options: {
  readonly requestId: string;
  readonly csrf: string;
  readonly clientName: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly defaultScope: ConnectionScope;
}) => {
  const redirect = new URL(options.redirectUri);
  return _page({
    title: "Connect to Mai",
    status: 200,
    formTarget: redirect.origin,
    body: `<h1>Connect an app to your Mai diary?</h1>
<div class="box">
<p>An app that calls itself <strong>${_escape(options.clientName)}</strong> asks for access to your Mai data. The name is the app's own claim.</p>
<p class="muted">After you decide, you go back to <code>${_escape(redirect.host)}</code>. Approve only if you just started connecting Mai from an app you trust at that address.</p>
<p class="muted">Client id: <code>${_escape(options.clientId)}</code></p>
</div>
<form method="post" action="${OAuthConsentPath}">
<input type="hidden" name="request" value="${_escape(options.requestId)}">
<input type="hidden" name="csrf" value="${_escape(options.csrf)}">
<div class="box">
${_scopeOption({ scope: "agent", label: "Log food and read", checked: options.defaultScope === "agent" })}
${_scopeOption({ scope: "read", label: "Read only", checked: options.defaultScope === "read" })}
</div>
<p class="muted">It can never import or reset data, change meal plans or targets, edit foods in your catalog, or manage tokens. You can disconnect it at any time in Mai.</p>
<div class="actions">
<button class="primary" type="submit" name="decision" value="approve">Approve</button>
<button type="submit" name="decision" value="deny">Deny</button>
</div>
</form>`,
  });
};
