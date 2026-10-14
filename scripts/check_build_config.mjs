/**
 * Stops a build that would ship an app which cannot talk to the cloud, or one that would ship a
 * secret by mistake. Run by `npm run build:win`.
 *
 *   node --no-warnings scripts/check_build_config.mjs
 */

import { existsSync, readFileSync } from "node:fs";
import { parsePackagedConfig } from "../electron/packagedConfig.ts";

const FILE = new URL("../runa.config.json", import.meta.url);

if (!existsSync(FILE)) {
  console.error(
    "\nruna.config.json is missing.\n" +
      "Copy runa.config.example.json to runa.config.json and put the same RUNA_API_KEY you set on the Lambdas in it.\n" +
      "Without it the built app cannot reach the cloud and lab PCs would need a .env file.\n",
  );
  process.exit(1);
}

const { values, problems } = parsePackagedConfig(readFileSync(FILE, "utf8"));
if (problems.length > 0) {
  console.error("\nruna.config.json cannot be built into the app:");
  for (const p of problems) console.error(`  - ${p}`);
  console.error("");
  process.exit(1);
}
console.log(`runa.config.json OK (${Object.keys(values).join(", ")} will be built into the app).`);
