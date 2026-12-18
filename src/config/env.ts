/**
 * Environment variables of the engine running Nitro (build time).
 *
 * Centralizes `process.env` access so compiler, dev server and tooling code
 * does not depend on Node.js globals directly and keeps working on engines
 * where `process` is unavailable.
 */
export function getEngineEnv(): Record<string, string | undefined> {
  return typeof process !== "undefined" ? process.env : {};
}
