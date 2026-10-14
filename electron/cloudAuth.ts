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
