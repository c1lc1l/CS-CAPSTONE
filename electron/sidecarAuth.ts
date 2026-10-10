/**
 * The sidecar's per-launch access token. Generated each time Runa starts, handed to the Python process
 * through its environment, and sent by the desktop on every call; nothing else on the PC knows it.
 */

import { randomBytes } from "crypto";

export const SIDECAR_HEADER = "X-Runa-Local";
export const SIDECAR_TOKEN = randomBytes(24).toString("hex");

export function sidecarHeaders(): Record<string, string> {
  return { [SIDECAR_HEADER]: SIDECAR_TOKEN };
}
