import { cp, readdir, readlink, rm, symlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "pathe";
import { fileURLToPath } from "node:url";
import { getEngineEnv } from "../src/config/env.ts";

const workerId = `${getEngineEnv().VITEST_POOL_ID || getEngineEnv().VITEST_WORKER_ID || "0"}-${process.pid}`;

// Generated artifacts that are never worth cloning
const EXCLUDED_DIRS = new Set([
  ".nitro",
  ".output",
  ".wrangler",
  ".data",
  ".vite",
  ".vite-temp",
  ".cache",
]);

const testTmpDir = fileURLToPath(new URL(".tmp", import.meta.url));

const clones = new Map<string, Promise<string>>();

// Per-worker-process temporary directory for shared test fixtures
// (`test/.tmp/worker-<poolId>-<pid>/`). The pid keeps concurrent `vitest` processes
// (e.g. parallel CI steps or builder runs) from sharing clone directories.
export function workerTmpDir(...segments: string[]) {
  return join(testTmpDir, `worker-${workerId}`, ...segments);
}

// Clones a fixture directory into the per-worker tmp dir (cached per worker process).
// Relative symlinks (e.g. `node_modules/nitro -> ../../..`) are rebased to absolute
// targets so they keep resolving from the cloned location.
export function cloneFixtureDir(srcDir: string, name = "fixture"): Promise<string> {
  let clone = clones.get(srcDir);
  if (!clone) {
    clone = (async () => {
      const dest = workerTmpDir(name);
      await rm(dest, { recursive: true, force: true });
      await cp(srcDir, dest, {
        recursive: true,
        verbatimSymlinks: true,
        filter: (src) => !EXCLUDED_DIRS.has(basename(src)),
      });
      await rebaseSymlinks(srcDir, dest);
      return dest;
    })();
    clones.set(srcDir, clone);
  }
  return clone;
}

async function rebaseSymlinks(srcDir: string, destDir: string) {
  for (const entry of await readdir(destDir, { withFileTypes: true })) {
    const destPath = join(destDir, entry.name);
    if (entry.isDirectory()) {
      await rebaseSymlinks(join(srcDir, entry.name), destPath);
    } else if (entry.isSymbolicLink()) {
      const target = await readlink(destPath);
      if (!target.startsWith("/") && !/^[a-zA-Z]:[\\/]/.test(target)) {
        const srcLink = join(srcDir, entry.name);
        const absTarget = resolve(dirname(srcLink), target);
        await rm(destPath, { force: true });
        await symlink(absTarget, destPath);
      }
    }
  }
}
