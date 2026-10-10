/**
 * Google sign-in for a desktop app: the system browser plus a loopback redirect with PKCE
 * (RFC 8252). Google refuses sign-in inside embedded web views, so the app opens a real browser,
 * Google redirects to http://127.0.0.1:<port>/callback, and the app exchanges the code for an
 * ID token. The ID token is then verified by the cloud (never trusted here).
 *
 * Free of Electron imports: the browser launcher and HTTP fetch are injected, so the whole flow
 * is tested end to end against a fake Google.
 */

import { createHash, randomBytes } from "crypto";
import http from "http";
import type { AddressInfo } from "net";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface Pkce {
  verifier: string;
  challenge: string;
  state: string;
  nonce: string;
}

export function createPkce(): Pkce {
  const verifier = b64url(randomBytes(48));
  return {
    verifier,
    challenge: b64url(createHash("sha256").update(verifier).digest()),
    state: b64url(randomBytes(24)),
    nonce: b64url(randomBytes(24)),
  };
}

export function buildAuthUrl(args: {
  clientId: string;
  redirectUri: string;
  pkce: Pkce;
  /** Hosted domain hint. Google only hints; the cloud enforces the domain. */
  domain: string;
  authUrl?: string;
}): string {
  const q = new URLSearchParams({
    client_id: args.clientId,
    redirect_uri: args.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    code_challenge: args.pkce.challenge,
    code_challenge_method: "S256",
    state: args.pkce.state,
    nonce: args.pkce.nonce,
    hd: args.domain,
    // Lab PCs are shared: always show the account chooser rather than reusing whoever signed in last.
    prompt: "select_account",
  });
  return `${args.authUrl ?? GOOGLE_AUTH_URL}?${q.toString()}`;
}

export type SignInError =
  | "cancelled"
  | "timeout"
  | "state_mismatch"
  | "denied"
  | "no_code"
  | "token_exchange_failed"
  | "no_id_token"
  | "not_configured"
  | "browser_failed";

export class SignInFailure extends Error {
  constructor(public readonly code: SignInError, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "SignInFailure";
  }
}

const PAGE = (title: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
  `<body style="font-family:system-ui,sans-serif;background:#0d1320;color:#c5d5ea;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">` +
  `<div style="text-align:center;max-width:420px"><h2 style="margin:0 0 8px">${title}</h2><p style="color:#8aa0c0">${body}</p></div></body>`;

export interface Loopback {
  redirectUri: string;
  /** Resolves with the authorization code once Google redirects back with a matching state. */
  waitForCode(expectedState: string): Promise<string>;
  cancel(): void;
  close(): void;
}

/** A one-shot HTTP listener on 127.0.0.1 (random port) that receives Google's redirect. */
export async function startLoopback(timeoutMs = 3 * 60_000): Promise<Loopback> {
  // The first valid callback (or failure) becomes the outcome; whoever is waiting gets it exactly once.
  type Outcome = { code: string; state: string | null } | { failure: SignInFailure };
  let outcome: Outcome | null = null;
  let waiter: { resolve: (code: string) => void; reject: (e: SignInFailure) => void } | null = null;
  let expectedState: string | null = null;
  let delivered = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const deliver = () => {
    if (delivered || !waiter || !outcome) return;
    delivered = true;
    if (timer) clearTimeout(timer);
    if ("failure" in outcome) waiter.reject(outcome.failure);
    else if (outcome.state !== expectedState) waiter.reject(new SignInFailure("state_mismatch"));
    else waiter.resolve(outcome.code);
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      res.writeHead(404).end();
      return;
    }
    const send = (status: number, title: string, body: string) => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(PAGE(title, body));
    };
    if (outcome) return send(409, "Already used", "This sign-in link was already used. Close this tab.");

    const error = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (error) {
      outcome = { failure: new SignInFailure(error === "access_denied" ? "denied" : "no_code", error) };
      send(200, "Sign-in cancelled", "You can close this tab and return to Runa.");
    } else if (!code) {
      outcome = { failure: new SignInFailure("no_code") };
      send(400, "Sign-in failed", "Google did not return a sign-in code. Close this tab and try again.");
    } else if (expectedState !== null && state !== expectedState) {
      outcome = { failure: new SignInFailure("state_mismatch") };
      send(400, "Sign-in failed", "This sign-in did not start in Runa. Close this tab and try again.");
    } else {
      outcome = { code, state };
      send(200, "Signed in", "You can close this tab and return to Runa.");
    }
    deliver();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const port = (server.address() as AddressInfo).port;

  const close = () => {
    if (timer) clearTimeout(timer);
    // Give the "you can close this tab" page time to reach the browser before the socket goes away.
    setTimeout(() => {
      server.close();
      server.closeAllConnections?.();
    }, 300).unref();
  };

  const fail = (failure: SignInFailure) => {
    if (!outcome) outcome = { failure };
    deliver();
  };

  return {
    redirectUri: `http://127.0.0.1:${port}/callback`,
    waitForCode(state: string) {
      expectedState = state;
      return new Promise<string>((resolve, reject) => {
        waiter = { resolve, reject };
        timer = setTimeout(() => fail(new SignInFailure("timeout")), timeoutMs);
        deliver(); // a redirect that arrived before we started waiting
      });
    },
    cancel() {
      fail(new SignInFailure("cancelled"));
    },
    close,
  };
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export async function exchangeCode(args: {
  fetchFn: FetchLike;
  clientId: string;
  clientSecret: string;
  code: string;
  verifier: string;
  redirectUri: string;
  tokenUrl?: string;
}): Promise<string> {
  const body = new URLSearchParams({
    client_id: args.clientId,
    // Google issues desktop apps a "secret" that is not confidential; PKCE is what protects the code.
    client_secret: args.clientSecret,
    code: args.code,
    code_verifier: args.verifier,
    redirect_uri: args.redirectUri,
    grant_type: "authorization_code",
  });
  let res;
  try {
    res = await args.fetchFn(args.tokenUrl ?? GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
  } catch (e) {
    throw new SignInFailure("token_exchange_failed", e instanceof Error ? e.message : String(e));
  }
  const data = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok) throw new SignInFailure("token_exchange_failed", data.error ?? `HTTP ${res.status}`);
  if (!data.id_token) throw new SignInFailure("no_id_token");
  return data.id_token;
}

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  domain: string;
}

export interface SignInDeps {
  config: GoogleConfig;
  openBrowser: (url: string) => Promise<void> | void;
  fetchFn: FetchLike;
  timeoutMs?: number;
  authUrl?: string;
  tokenUrl?: string;
}

export interface PendingSignIn {
  /** Resolves with the ID token and the nonce that must come back inside it. */
  result: Promise<{ idToken: string; nonce: string }>;
  cancel(): void;
}

/** Starts a sign-in and returns immediately; `result` settles when the person finishes (or gives up). */
export async function beginGoogleSignIn(deps: SignInDeps): Promise<PendingSignIn> {
  const { clientId, clientSecret, domain } = deps.config;
  if (!clientId || !clientSecret) throw new SignInFailure("not_configured", "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are not set");

  const pkce = createPkce();
  const loopback = await startLoopback(deps.timeoutMs);
  const url = buildAuthUrl({ clientId, redirectUri: loopback.redirectUri, pkce, domain, authUrl: deps.authUrl });

  const result = (async () => {
    try {
      const waiting = loopback.waitForCode(pkce.state);
      waiting.catch(() => {}); // surfaced below; avoids an unhandled rejection if the browser fails first
      try {
        await deps.openBrowser(url);
      } catch (e) {
        loopback.cancel();
        throw new SignInFailure("browser_failed", e instanceof Error ? e.message : String(e));
      }
      const code = await waiting;
      const idToken = await exchangeCode({
        fetchFn: deps.fetchFn,
        clientId,
        clientSecret,
        code,
        verifier: pkce.verifier,
        redirectUri: loopback.redirectUri,
        tokenUrl: deps.tokenUrl,
      });
      return { idToken, nonce: pkce.nonce };
    } finally {
      loopback.close();
    }
  })();

  return { result, cancel: () => loopback.cancel() };
}

/** Where to open the sign-in page. A private window means a previous student's Google session is never reused. */
export function choosePrivateBrowser(
  exists: (path: string) => boolean,
  env: Record<string, string | undefined>,
): { exe: string; args: string[] } | null {
  const pf = env["ProgramFiles"] ?? "C:\\Program Files";
  const pf86 = env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  const local = env["LOCALAPPDATA"] ?? "";
  const candidates: Array<{ exe: string; flag: string }> = [
    { exe: `${pf}\\Google\\Chrome\\Application\\chrome.exe`, flag: "--incognito" },
    { exe: `${pf86}\\Google\\Chrome\\Application\\chrome.exe`, flag: "--incognito" },
    ...(local ? [{ exe: `${local}\\Google\\Chrome\\Application\\chrome.exe`, flag: "--incognito" }] : []),
    { exe: `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`, flag: "--inprivate" },
    { exe: `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`, flag: "--inprivate" },
  ];
  const hit = candidates.find((c) => exists(c.exe));
  return hit ? { exe: hit.exe, args: [hit.flag, "--new-window"] } : null;
}
