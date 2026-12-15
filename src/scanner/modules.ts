import type { Nitro } from "nitro/types";
import { scanFiles } from "./_shared.ts";

// Modules are only auto-registered from `modules/*` and `modules/*/index` (any supported
// extension) so that a module's own nested files are not registered as modules themselves.
const GLOB_MODULES_SCAN_PATTERN = [
  "*.{js,mjs,cjs,ts,mts,cts,tsx,jsx}",
  "*/index.{js,mjs,cjs,ts,mts,cts,tsx,jsx}",
];

export async function scanModules(nitro: Nitro) {
  const files = await scanFiles(nitro, "modules", { pattern: GLOB_MODULES_SCAN_PATTERN });
  return files.map((f) => f.fullPath);
}
