import { glob } from "tinyglobby";
import type { Nitro } from "nitro/types";
import { join, relative } from "pathe";
import { parseScanPath } from "../utils/scan-suffix.ts";
import type { ParsedScanPath, ScanSuffixOptions } from "../utils/scan-suffix.ts";

export const GLOB_SCAN_PATTERN = "**/*.{js,mjs,cjs,ts,mts,cts,tsx,jsx}";

// Co-located tests and type declarations are never registered.
const GLOB_SCAN_IGNORE = [
  "**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,tsx,jsx}",
  "**/*.d.{ts,mts,cts}",
];

// `../` ignore patterns never match scanned files but make the globber crawl parent dirs
const PARENT_DIR_GLOB_RE = /!?\.\.\//;

type FileInfo = { path: string; fullPath: string };

export async function scanFiles(
  nitro: Nitro,
  name: string,
  opts: { pattern?: string | string[]; suffixes?: ScanSuffixOptions } = {}
): Promise<(FileInfo & ParsedScanPath)[]> {
  const files = await Promise.all(
    nitro.options.scanDirs.map((dir) =>
      scanDir(nitro, dir, name, opts.pattern || GLOB_SCAN_PATTERN)
    )
  ).then((r) => r.flat());
  return files.flatMap((file) => {
    const parsed = parseScanPath(nitro, { dir: name, path: file.path }, opts.suffixes);
    return parsed ? [{ ...file, ...parsed }] : [];
  });
}

async function scanDir(
  nitro: Nitro,
  dir: string,
  name: string,
  pattern: string | string[]
): Promise<FileInfo[]> {
  const patterns = (Array.isArray(pattern) ? pattern : [pattern]).map((p) => join(name, p));
  const fileNames = await glob(patterns, {
    cwd: dir,
    dot: true,
    ignore: [...GLOB_SCAN_IGNORE, ...(nitro.options.ignore || [])].filter(
      (pattern) => !PARENT_DIR_GLOB_RE.test(pattern)
    ),
    absolute: true,
  }).catch((error) => {
    if (error?.code === "ENOTDIR") {
      nitro.logger.warn(`Ignoring \`${join(dir, name)}\`. It must be a directory.`);
      return [];
    }
    throw error;
  });
  return fileNames
    .map((fullPath) => {
      return {
        fullPath,
        path: relative(join(dir, name), fullPath),
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}
