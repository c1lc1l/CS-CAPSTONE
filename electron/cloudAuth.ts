/**
 * Headers the desktop sends to the Lambdas. The names are a contract with `_authorize` in
 * aws/lambda/*.py; cloudAuth.test.mjs checks both sides against each other.
 *
 * The app sends two credentials. The shared key says "this is the Runa app" (and alone grants only
 * the limited machine role). The session token, issued by the cloud after Google sign-in, says who
 * the person is and what role they hold. The desktop never states a role itself.
 */

export const HEADER_KEY = "x-runa-key";
export const HEADER_TOKEN = "x-runa-token";

export function buildCloudHeaders(apiKey: string, sessionToken: string | null | undefined): Record<string, string> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error("RUNA_API_KEY is not set. This build was made without runa.config.json (see runa.config.example.json), or set it in a .env beside the app.");
  }
  const headers: Record<string, string> = {
    "content-type": "application/json",
    [HEADER_KEY]: key,
  };
  const token = (sessionToken ?? "").trim();
  if (token) headers[HEADER_TOKEN] = token;
  return headers;
}

/** The cloud says a token is no longer valid: the person must sign in again. */
export function isSessionRejected(status: number, errorCode: string | undefined): boolean {
  return status === 401 && (errorCode === "session_expired" || errorCode === "unauthorized");
}

/**
 * Lambda answers 429 when the account's concurrent executions are used up. The function never ran, so
 * sending the same request again is safe, even for writes.
 */
export function isThrottled(status: number): boolean {
  return status === 429;
}

/** Attempts after the first one before giving up on a throttled request. */
export const THROTTLE_RETRIES = 3;

/** Wait before retry `attempt` (0-based): 0.5 s, 1 s, 2 s, plus up to 0.4 s of jitter so PCs do not retry in step. */
export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  return 500 * 2 ** attempt + Math.floor(random() * 400);
}

/**
 * How far the server's clock is ahead of this PC's, estimated from an HTTP Date header (whole seconds,
 * so the middle of that second is used) and the middle of the request's round trip. Null if absent.
 */
export function clockOffsetFromDate(dateHeader: string | null | undefined, sentAt: number, receivedAt: number): number | null {
  const server = Date.parse(dateHeader ?? "");
  if (Number.isNaN(server)) return null;
  return server + 500 - (sentAt + receivedAt) / 2;
}
