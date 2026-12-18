import { defineBuildConfig } from "obuild/config";

import { copyFile, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolveModulePath } from "exsolve";
import { dirname, join, normalize, relative } from "pathe";
import type { CodeSplittingOptions } from "rolldown";
import { glob } from "tinyglobby";
import { rewriteSelfImports } from "./scripts/_dts-self-imports.ts";
import { deps } from "./src/utils/_deps.ts";
import type { DepMeta } from "./src/utils/_deps.ts";

const isStub = process.argv.includes("--stub");

// Optional dependencies imported on demand from the user project (see `deps.json`)
const optionalDeps = Object.keys(deps);

// Optional dependencies of bundled libraries, replaced by an on demand import (see `src/shims/`)
const shimmedDeps = (await readdir(new URL("src/shims/", import.meta.url)))
  .filter((file) => file.endsWith(".ts") && !file.startsWith("_"))
  .map((file) => file.slice(0, -".ts".length));

// Optional dependencies imported by the public types, with a fallback type when not installed
// (see `OptionalDepType` in `src/types/_utils.ts`)
const optionalTypeDeps = [
  "@cloudflare/workers-types",
  "cloudflare:workers",
  ...Object.entries(deps as Record<string, DepMeta>)
    .filter(([, meta]) => meta.types)
    .map(([id]) => id),
];

const pkg = await import("./package.json", { with: { type: "json" } }).then((r) => r.default || r);

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

// Module ids are absolute paths; normalize them to project-relative posix paths so chunk
// rules match `src/` areas instead of fragile regular expressions.
function modulePath(id: string): string {
  return normalize(relative(projectRoot, id));
}
const inSrc = (id: string, prefix: string) => modulePath(id).startsWith(`src/${prefix}`);
const allModulesIn = (moduleIds: string[], prefixes: string[]) =>
  moduleIds.every((id) => prefixes.some((prefix) => inSrc(id, prefix)));

// External specifiers grouped by why they stay external (applied in `rolldownConfig`)
const selfExternals = [
  "nitro",
  ...Object.keys(pkg.exports || {}).map((key) => key.replace(/^./, "nitro")),
];
// Regular runtime dependencies declared in package.json `dependencies`
const dependencyExternals = Object.keys(pkg.dependencies || {});
// Type-only dependencies referenced from the public `.d.mts` (never imported at runtime)
const typeOnlyExternals = [
  "typescript",
  "firebase-functions",
  "@scalar/api-reference",
  "cloudflare:workers",
  "@cloudflare/workers-types",
];
// Builder integrations resolved from the user project
const builderExternals = ["@rsbuild/core", "@rspack/core", "@farmfe/core", "webpack", "unloader"];
// Special cases: CJS `.d.ts` that rolldown-plugin-dts cannot bundle, zod subpath types
const specialExternals: (string | RegExp)[] = ["webpack-virtual-modules", /^zod(\/|$)/];

export default defineBuildConfig({
  entries: [
    {
      type: "bundle",
      input: [
        "src/builder.ts",
        "src/cli/index.ts",
        "src/rsbuild.ts",
        "src/types/index.ts",
        "src/vite.ts",
      ],
      minifyLibs: true,
      license: { gzip: true },
    },
    {
      // Every runtime file stays an entry (build code references them by path). Bundling them
      // together inlines dependencies into chunks shared across all runtime entries.
      // Kept separate from the main bundle so runtime chunks never pull in build-time code.
      type: "bundle",
      input: await glob(["src/runtime/**/*.ts", "src/presets/*/runtime/**/*.ts"]),
      minifyLibs: true,
      dts: { entry: "src/runtime/**/*.ts", generator: "oxc" },
      rolldown: {
        // Keep side-effect imports of virtual modules (e.g. `import "#nitro/virtual/polyfills"`)
        treeshake: {
          moduleSideEffects: (id, external) => (external ? id.startsWith("#") : undefined),
        },
        plugins: [
          {
            name: "nitro:runtime-chunks",
            outputOptions: (o) => ({
              ...o,
              chunkFileNames: (chunk) =>
                libChunkFileName(chunk, "runtime/_libs") || "runtime/_chunks/[name].mjs",
            }),
            // Polyfills are always imported first in source, but rolldown hoists chunk and other
            // external imports above them. Move them back so they still evaluate first.
            renderChunk(code) {
              const polyfillsImport = `import "#nitro/virtual/polyfills";\n`;
              if (code.includes(polyfillsImport)) {
                return polyfillsImport + code.replace(polyfillsImport, "");
              }
            },
          },
        ],
      },
    },
    {
      // Public export stubs (`nitro/h3`, `nitro/vite/types`, ...)
      type: "transform",
      input: "src/exports/",
      outDir: "dist/exports",
      filter: (id) => id.endsWith(".mjs") || id.endsWith(".d.mts"),
      dts: false,
    },
    {
      // Plain JS runtime files loaded as-is (dev worker and entries)
      type: "transform",
      input: "src/runtime/",
      outDir: "dist/runtime",
      filter: (id) => id.endsWith(".mjs"),
    },
    {
      type: "transform",
      input: "src/presets/",
      outDir: "dist/presets",
      filter: (id) => id.includes("runtime/") && id.endsWith(".mjs"),
      dts: false,
    },
  ],
  hooks: {
    rolldownConfig(config) {
      config.platform = "node";

      config.resolve ??= {};
      config.resolve.alias ??= {};
      Object.assign(
        config.resolve.alias,
        {
          "node-fetch-native/proxy": "node-fetch-native/native",
          "node-fetch-native": "node-fetch-native/native",
        },
        Object.fromEntries(
          shimmedDeps.map((dep) => [
            dep,
            fileURLToPath(new URL(`src/shims/${dep}.ts`, import.meta.url)),
          ])
        )
      );

      config.external ??= [];
      (config.external as (string | RegExp)[]).push(
        ...selfExternals,
        ...dependencyExternals,
        ...optionalDeps,
        ...typeOnlyExternals,
        ...builderExternals,
        ...specialExternals
      );
    },
    rolldownOutput(config) {
      (config.codeSplitting as CodeSplittingOptions).groups?.unshift(
        {
          // Build plugins, virtual templates and top-level `src/build/*.ts` files.
          // `_*` helper files (e.g. `_assets-import.ts`) are excluded on purpose: keeping
          // type-bearing modules out of this chunk preserves self-contained `.d.mts` output.
          test: (id) => {
            const path = modulePath(id);
            const buildFile = path.startsWith("src/build/") ? path.slice("src/build/".length) : "";
            return (
              path.startsWith("src/build/plugins/") ||
              path.startsWith("src/build/virtual/") ||
              (buildFile !== "" && /^\w+\.ts$/.test(buildFile))
            );
          },
          name: "_build/common",
        },
        { test: (id) => inSrc(id, "utils/"), name: "_chunks/utils" }
      );
      config.chunkFileNames = (chunk) => {
        if (chunk.name.startsWith("_")) {
          return `[name].mjs`;
        }
        if (chunk.name === "rolldown-runtime") {
          return `_common.mjs`;
        }
        const libChunk = libChunkFileName(chunk, "_libs");
        if (libChunk) {
          return libChunk;
        }
        if (allModulesIn(chunk.moduleIds, ["cli/"])) {
          return `cli/_chunks/[name].mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["build/vite/"])) {
          return `_build/vite.[name].mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["build/rolldown/"])) {
          return `_build/rolldown.mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["build/rollup/", "build/plugins/"])) {
          return `_build/rollup.mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["dev/", "runtime/"])) {
          return `_dev.mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["presets/"])) {
          return `_presets.mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["build/", "presets/", "utils/"])) {
          return `_build/shared.mjs`;
        }
        if (allModulesIn(chunk.moduleIds, ["runner/", "dev/", "runtime/"])) {
          return `_chunks/dev.mjs`;
        }
        return "_chunks/nitro.mjs";
      };
    },
    async end() {
      if (isStub) {
        return;
      }

      // Optional dependency types
      for (const file of await glob("dist/**/*.d.mts")) {
        const code = await readFile(file, "utf8");
        const lines = code.split("\n").flatMap((line) => {
          if (
            !optionalTypeDeps.some(
              (dep) => line.includes(`from "${dep}"`) || line.includes(`import("${dep}")`)
            )
          ) {
            return [line];
          }
          if (!/^import (?:type )?\{[^}]+\} from "[^"]+";$/.test(line)) {
            throw new Error(`Unexpected optional dependency type import in \`${file}\`: ${line}`);
          }
          return ["// @ts-ignore optional dependency", line];
        });
        if (lines.join("\n") !== code) {
          await writeFile(file, lines.join("\n"));
        }
      }

      // `unwasm/plugin/rspack` (bundled) uses a loader file next to it
      const unwasmLoader = join(
        dirname(resolveModulePath("unwasm/plugin/rspack", { from: import.meta.url })),
        "rspack-loader.cjs"
      );
      for (const file of await glob("dist/**/*.mjs")) {
        if ((await readFile(file, "utf8")).includes("rspack-loader.cjs")) {
          await copyFile(unwasmLoader, join(dirname(file), "rspack-loader.cjs"));
        }
      }

      // Vite types
      await writeFile(
        "dist/vite.d.mts",
        `import "vite/client";\nimport "nitro/vite/types";\n${await readFile("dist/vite.d.mts", "utf8")}`
      );

      // Rsbuild types
      await writeFile(
        "dist/rsbuild.d.mts",
        `import "nitro/rsbuild/types";\n${await readFile("dist/rsbuild.d.mts", "utf8")}`
      );

      // Self imports of build code types (also `declare module` augmentations), relative so that they
      // do not depend on the package name (runtime types import `nitro/*` like the runtime code)
      for (const file of await glob("dist/**/*.d.mts", {
        ignore: ["dist/runtime/**", "dist/presets/*/runtime/**"],
      })) {
        const code = await readFile(file, "utf8");
        const updated = rewriteSelfImports(code, { file, exports: pkg.exports });
        if (updated !== code) {
          await writeFile(file, updated);
        }
      }
    },
  },
});

function libChunkFileName(chunk: { moduleIds: string[] }, dir: string): string | undefined {
  const pkgRe = /.*[/\\](?:node_modules|shims)[/\\](?<package>@[^/\\]+[/\\][^/\\]+|[^/\\]+)/;
  if (!chunk.moduleIds.every((id) => pkgRe.test(id))) {
    return;
  }
  const pkgNames = [
    ...new Set(
      chunk.moduleIds
        .map((id) => id.match(pkgRe)?.groups?.package)
        .filter(Boolean)
        .map((name) => name!.split(/[/\\]/).pop()!)
        .filter(Boolean)
    ),
  ].sort((a, b) => a.length - b.length);
  let chunkName = "";
  for (const name of pkgNames) {
    const separator = chunkName ? "+" : "";
    if ((chunkName + separator + name).length > 30) {
      break;
    }
    chunkName += separator + name;
  }
  return `${dir}/${chunkName || "_"}.mjs`;
}
