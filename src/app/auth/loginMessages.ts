/**
 * What to tell a person when sign-in does not work. Every error code the desktop or the cloud can
 * return for sign-in has a plain sentence here, and loginMessages.test.mjs fails if a new code is
 * added without one. No imports so node can run the test directly.
 */

const MESSAGES: Record<string, string> = {
  // The desktop (electron/auth/googleSignIn.ts and main.ts)
  in_progress: "A sign-in is already open. Finish it in the browser window, or cancel it.",
  timeout: "Sign-in took too long and was closed. Try again.",
  denied: "Sign-in was cancelled in Google.",
  state_mismatch: "That sign-in did not start in Runa. Close the browser tab and try again.",
  no_code: "Google did not complete the sign-in. Try again.",
  token_exchange_failed: "Could not finish signing in with Google. Check the network and try again.",
  no_id_token: "Google did not return a sign-in. Try again.",
  not_configured: "Google sign-in is not turned on for this server.",
  browser_failed: "Could not open a browser window for sign-in.",
  cloud_unreachable: "Cannot reach the Runa server. Check the network and try again.",
  server_busy: "The Runa server is busy right now. Wait a few seconds and try again.",
  unassigned_pc: "This PC has not been assigned to a lab yet. Ask lab staff to assign it before you sign in.",

  // The cloud (aws/lambda/runa_policy_handler.py)
  invalid_token: "Google's sign-in could not be verified. Try again.",
  wrong_audience: "This sign-in was meant for a different app. Try again.",
  wrong_issuer: "This sign-in did not come from Google. Try again.",
  token_expired: "That sign-in expired before it finished. Try again.",
  email_not_verified: "Your Google email address is not verified.",
  wrong_domain: "Sign in with your @pcu.edu.ph Google account.",
  nonce_required: "Sign-in could not be verified. Try again.",
  nonce_mismatch: "Sign-in could not be verified. Try again.",
  account_disabled: "This account has been disabled. Contact lab staff.",
  google_not_configured: "Google sign-in is not set up on the server yet. Tell lab staff.",
  server_not_configured: "The Runa server is not fully set up yet. Tell lab staff.",
  invalid_code: "That code is not valid. Check it and try again.",
  code_expired: "That code has expired. Ask your instructor for a new one.",
  code_used_up: "That code has already been used the maximum number of times.",
  code_busy: "That code is being used right now. Try again in a moment.",
  wrong_lab: "That code is for a different lab.",
  unauthorized: "Sign-in was refused. This copy of Runa does not have the right server key. Tell lab staff.",
  too_many_attempts: "Too many wrong attempts here. Wait up to ten minutes, then try again, or ask lab staff.",
  station_conflict: "This PC does not match the machine assigned to this station. Ask lab staff to check it before you sign in.",
  server_error: "The Runa server had a problem. Your details were not rejected; try again in a moment.",
  class_not_in_session: "That class is not in session on this PC right now. Check the lab and the class time, or ask your instructor.",
  not_on_roster: "That student number is not on this class's list. Try your @pcu.edu.ph email instead, or ask your instructor.",
  identity_required: "Enter your student number or @pcu.edu.ph email.",
  invalid_credentials: "That email and passphrase did not match an administrator.",
  admin_not_configured: "Administrator sign-in is not set up on the server yet.",
};

/** Codes that are not worth telling the person about (they asked for it). */
const SILENT = new Set(["cancelled"]);

export function knownSignInErrors(): string[] {
  return Object.keys(MESSAGES);
}

/** A sentence for the person, or null when nothing should be shown (they cancelled). */
export function describeSignInError(code: string, detail?: string): string | null {
  if (SILENT.has(code)) return null;
  return MESSAGES[code] ?? `Sign-in did not work${detail ? ` (${detail})` : ""}. Try again, or ask lab staff.`;
}

/** Why the person was signed out without asking, for the sign-in screen. */
export function describeSessionEnd(reason: string | undefined): string | null {
  switch (reason) {
    case "idle":
      return "You were signed out because the PC was idle. Sign in again to continue.";
    case "expired":
      return "Your session expired. Sign in again to continue.";
    case "rejected":
      return "Your session is no longer valid. Sign in again to continue.";
    default:
      return null;
  }
}
