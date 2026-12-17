#!/usr/bin/env node
// Prints bundle size baseline for dist/ grouped by output area.
// Usage: node scripts/dist-sizes.ts [--json] [--top N]
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "pathe";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const json = args.includes("--json");
const topIdx = args.indexOf("--top");
const topN = topIdx !== -1 ? Number(args[topIdx + 1]) : 0;

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(rootDir, "dist");

interface Entry {
  files: number;
  bytes: number;
}

const groups = new Map<string, Entry>();
let totalBytes = 0;
let totalFiles = 0;

function groupFor(rel: string): string {
  const parts = rel.split("/");
  if (parts[0] === "runtime" || parts[0] === "presets") {
    return parts.slice(0, parts.length - 1).join("/") || rel;
  }
  if (parts.length > 1 && ["_chunks", "_libs", "_build", "cli"].includes(parts[0])) {
    return parts[0] === "cli" ? "cli/_chunks" : parts[0];
  }
  return parts[0].replace(/\.(mjs|d\.mts|md\.gz)$/, "");
}

function walk(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      const size = statSync(full).size;
      const rel = relative(distDir, full);
      const group = groupFor(rel);
      const g = groups.get(group) || { files: 0, bytes: 0 };
      g.files++;
      g.bytes += size;
      groups.set(group, g);
      totalBytes += size;
      totalFiles++;
    }
  }
}

walk(distDir);

const sorted = [...groups.entries()].sort((a, b) => b[1].bytes - a[1].bytes);

if (json) {
  console.log(
    JSON.stringify(
      {
        totalBytes,
        totalFiles,
        groups: Object.fromEntries(sorted.map(([k, v]) => [k, v])),
      },
      null,
      2
    )
  );
} else {
  console.log(`Total: ${(totalBytes / 1024 / 1024).toFixed(2)} MB across ${totalFiles} files\n`);
  const shown = topN ? sorted.slice(0, topN) : sorted;
  for (const [name, { bytes, files }] of shown) {
    console.log(
      `${(bytes / 1024).toFixed(1).padStart(10)} KB  ${String(files).padStart(4)} files  ${name}`
    );
  }
  if (topN && sorted.length > topN) {
    console.log(`... and ${sorted.length - topN} more groups`);
  }
}
