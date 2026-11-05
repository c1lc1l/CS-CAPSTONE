/**
 * What a packaged Runa accepts on its command line: nothing.
 *
 * Chromium opens --remote-debugging-port after main.js has run, so a refusal at the very top of main.js
 * stops it before anything listens (measured on Electron 44, see the release-gate report, R-16). A filter
 * for the literal "--remote-debugging-port" would not be enough: on Windows Chromium also accepts
 * "-" and "/" prefixes in any letter case, and proxy, user-data and host-mapping switches let someone
 * read or redirect a signed-in session just as well. So every switch is refused unless allowed.
 *
 * No imports, so node can run launchGuard.test.mjs directly.
 */

/** Only the test harness build accepts these (scripts/build_release.mjs); production accepts none. */
export const HARNESS_SWITCHES = ["user-data-dir", "proxy-server", "remote-debugging-port"] as const;

/** Asked of Chromium's own parser as well, so a form this file does not recognise still counts. */
export const DEBUG_SWITCHES = ["remote-debugging-port", "remote-debugging-pipe", "remote-allow-origins", "inspect", "inspect-brk", "inspect-port"] as const;

/** The switch an argument names, in lower case; null if it is not a switch. */
export function switchName(arg: string): string | null {
  const m = /^(?:--?|\/)([^=\s]+)/.exec(arg);
  return m ? m[1].toLowerCase() : null;
}

/** Everything on this command line that must stop the launch; empty when it may go ahead. */
export function refusedLaunchArgs(
  args: readonly string[],
  allowed: readonly string[],
  hasSwitch: (name: string) => boolean,
): string[] {
  const named = args.filter((a) => {
    const s = switchName(a);
    return s !== null && !allowed.includes(s);
  });
  const parsed = DEBUG_SWITCHES.filter((s) => !allowed.includes(s) && hasSwitch(s));
  return [...named, ...parsed];
}
