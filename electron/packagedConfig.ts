/**
 * Settings that are built into the app, so a PC needs nothing but the exe.
 *
 * A file `runa.config.json` next to package.json is packed into the app at build time. It may hold
 * ONLY the keys below. Everything powerful (the database key, the token secret, the AI key, the
 * administrator passphrase, Google's secret) lives on the Lambdas and is never sent to a PC. What is
 * built in is the one shared key that lets a PC reach the sign-in screen, and URLs.
 *
 * This is not a way to hide the shared key: anyone with the exe can unpack it. It only removes the
 * `.env` file from PC setup. The key alone grants the limited "system" role (see aws/lambda).
 *
 * The whitelist is deliberate. Putting SUPABASE_SERVICE_ROLE_KEY in this file by mistake would ship it
 * to every PC, so the build refuses any key not listed here (scripts/check_build_config.mjs).
 *
 * No imports, so node can run packagedConfig.test.mjs directly.
 */

export const PACKAGED_KEYS = ["RUNA_API_KEY", "AI_LAMBDA_URL"] as const;
export type PackagedKey = (typeof PACKAGED_KEYS)[number];

/** Keys that must be present for a build to be usable. */
export const REQUIRED_KEYS: ReadonlyArray<PackagedKey> = ["RUNA_API_KEY"];

export interface ParsedConfig {
  values: Partial<Record<PackagedKey, string>>;
  /** Anything wrong with the file; empty when it is fine to ship. */
  problems: string[];
}

export function parsePackagedConfig(text: string): ParsedConfig {
  const values: Partial<Record<PackagedKey, string>> = {};
  const problems: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { values, problems: ["runa.config.json is not valid JSON."] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { values, problems: ["runa.config.json must be a JSON object of KEY: value pairs."] };
  }
  const allowed = new Set<string>(PACKAGED_KEYS);
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key.startsWith("_")) continue; // comments
    if (!allowed.has(key)) {
      problems.push(`"${key}" must not be built into the app. Only ${PACKAGED_KEYS.join(", ")} may be. Set it on the Lambda instead.`);
      continue;
    }
    if (typeof value !== "string") {
      problems.push(`"${key}" must be a string.`);
      continue;
    }
    const v = value.trim();
    if (v) values[key as PackagedKey] = v;
  }
  for (const key of REQUIRED_KEYS) {
    const v = values[key] ?? "";
    if (!v) problems.push(`"${key}" is required.`);
    else if (/^(generate_|replace_|your_)/i.test(v) || v.includes("REPLACE_")) problems.push(`"${key}" still has the example value.`);
  }
  if (values.RUNA_API_KEY && values.RUNA_API_KEY.includes(",")) {
    problems.push('"RUNA_API_KEY" in the app must be a single key (the Lambda may hold several, separated by commas).');
  }
  if (values.RUNA_API_KEY && values.RUNA_API_KEY.length < 24) {
    problems.push('"RUNA_API_KEY" is too short to be safe. Use at least 24 random characters.');
  }
  return { values, problems };
}

/**
 * Copies built-in values into `env` for keys that are not already set, so a real environment
 * variable or a `.env` file beside the exe still wins (useful for testing a different server).
 * Returns the keys that were applied.
 */
export function applyPackagedConfig(env: Record<string, string | undefined>, values: Partial<Record<PackagedKey, string>>): PackagedKey[] {
  const applied: PackagedKey[] = [];
  for (const key of PACKAGED_KEYS) {
    const v = values[key];
    if (v && !(env[key] ?? "").trim()) {
      env[key] = v;
      applied.push(key);
    }
  }
  return applied;
}
