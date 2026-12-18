import type { ExternalsTraceOptions } from "nf3";
import type { CommonJSOptions } from "../_bundler.ts";
import type {
  BunConfig,
  NitroBuildPluginOption,
  OXCOptions,
  RolldownConfig,
  RollupConfig,
  RspackConfig,
} from "../build.ts";
import type { Nitro } from "../nitro.ts";
import type {
  LegacyUnenvPreset,
  NitroDepsOptions,
  NitroServiceConfig,
  ViteServiceConfig,
} from "./shared.ts";

export interface NitroCompilerOptions {
  /**
   * Bundler to use for production builds.
   *
   * Auto-detected when not set: `"vite"` if a `vite.config` with the
   * `nitro()` plugin is found, otherwise `"rolldown"` (installed on demand). In development,
   * `false` is used when `rolldown` is not installed.
   * Use the `NITRO_BUILDER` environment variable as an alternative.
   *
   * Set to `false` to run the server sources without bundling (experimental, `dev` and
   * `preview` only).
   *
   * `"rspack"` bundles the server with [Rspack](https://rspack.rs) (experimental).
   * Set to `"bun"` (experimental) to bundle with `Bun.build`. It requires running Nitro with Bun.
   *
   * @see https://nitro.build/config/build#builder
   */
  builder?: "rollup" | "rolldown" | "rspack" | "vite" | "bun" | false;

  /**
   * Services of the app: server entries exporting a `fetch` handler, built by the builder
   * integration (e.g. `nitro/vite`) and fetched with `fetchService()` from `nitro/services`.
   *
   * An `ssr` service is detected from an `entry-server` file in `app/`, `src/` or the root
   * directory, and server environments with an entry are registered automatically.
   *
   * @see https://nitro.build/config/build#services
   */
  services: Record<string, NitroServiceConfig>;

  /**
   * Options for the `vite` builder and the `nitro/vite` plugin.
   */
  vite?: {
    /**
     * The `vite` package to use, as a path or `file://` URL to its directory or entry
     * (e.g. `import.meta.resolve("vite")`).
     *
     * By default, the `nitro/vite` plugin uses the running `vite` and the `vite` builder
     * resolves it from the project root.
     */
    path?: string;

    /**
     * Alias of the top-level `services` option (which takes precedence).
     *
     * @deprecated Use the top-level `services` option.
     */
    services?: Record<string, ViteServiceConfig>;

    /**
     * Enable `?assets` imports proposed by https://github.com/vitejs/vite/discussions/20913.
     *
     * @default true
     */
    assetsImport?: boolean;

    /**
     * Reload the dev server (and the browser) when a server-only module is updated.
     *
     * When disabled, server-only modules are still invalidated but the dev worker
     * keeps its current evaluations.
     *
     * @default true
     */
    serverReload?: boolean;
  };

  /**
   * Options for the optional dependencies Nitro installs on demand (such as `vite`, `rolldown`,
   * `unstorage` or `db0`).
   *
   * @see https://nitro.build/config/build#deps
   */
  deps?: NitroDepsOptions;

  /**
   * Build plugins, applied with every builder (`rollup`, `rolldown`, `rspack`, `vite`, `bun` and `false`).
   *
   * Plugins use the Rollup plugin interface. Only the `resolveId`, `load` and `transform` hooks
   * are supported by all builders; with `builder: false`, plugins run in
   * [env-runner](https://github.com/unjs/env-runner), which supports only these.
   *
   * Plugins with `enforce: "pre"` are placed before Nitro's own plugins, the others after them
   * (a hook's own `order` takes precedence).
   *
   * @see https://nitro.build/config/build#buildplugins
   */
  buildPlugins: NitroBuildPluginOption[];

  /**
   * Additional Rollup configuration.
   *
   * @see https://nitro.build/config/build#rollupconfig
   */
  rollupConfig?: RollupConfig;

  /**
   * Additional Rolldown configuration.
   *
   * @see https://nitro.build/config/build#rolldownconfig
   */
  rolldownConfig?: RolldownConfig;

  /**
   * Additional Rspack configuration (experimental `rspack` builder).
   *
   * @see https://nitro.build/config/build#rspackconfig
   */
  rspackConfig?: RspackConfig;

  /**
   * Additional `Bun.build` options for the `bun` builder.
   *
   * @see https://nitro.build/config/build#bunconfig
   */
  bunConfig?: BunConfig;

  /**
   * Bundler entry point path.
   *
   * @see https://nitro.build/config/build#entry
   */
  entry: string;

  /** @deprecated Migrate to `alias`, `inject`, `polyfills` and `builtinModules`. */
  unenv: LegacyUnenvPreset[];

  /**
   * Path aliases for module resolution.
   *
   * @example
   * ```ts
   * alias: {
   *   "~utils": "./src/utils",
   *   "#shared": "./shared",
   * }
   * ```
   *
   * @see https://nitro.build/config/build#alias
   */
  alias: Record<string, string>;

  /**
   * Globals to replace with imports when referenced in the bundle.
   *
   * Values are a module id (default export) or a `[id, exportName]` tuple.
   * Set a global to `false` to remove a default injection (e.g. one added
   * for `node: false` builds).
   *
   * @example
   * ```ts
   * inject: {
   *   Buffer: ["node:buffer", "Buffer"],
   * }
   * ```
   *
   * @see https://nitro.build/config/build#inject
   */
  inject: Record<string, string | [id: string, exportName: string] | false>;

  /**
   * Modules imported for their side effects before the server entry.
   *
   * Prefix an entry with `!` to remove a default polyfill.
   *
   * @see https://nitro.build/config/build#polyfills
   */
  polyfills: string[];

  /**
   * Modules provided by the target runtime (e.g. `node:fs` on Deno or
   * `cloudflare:workers`).
   *
   * Imports of these ids are kept as-is in the output: they are never bundled,
   * traced or copied, so only list modules the runtime itself provides. To
   * keep an npm package out of the bundle, use `traceDeps` instead.
   *
   * Prefix an entry with `!` to remove a default (e.g. one added by a preset).
   *
   * @see https://nitro.build/config/build#builtinmodules
   */
  builtinModules: string[];

  /**
   * Minify the production bundle.
   *
   * @see https://nitro.build/config/build#minify
   */
  minify: boolean;

  /**
   * Bundle all code into a single file instead of separate chunks.
   *
   * When `false`, each route handler becomes a separate chunk loaded
   * on-demand. Some presets enable this by default.
   *
   * @see https://nitro.build/config/build#inlinedynamicimports
   */
  inlineDynamicImports: boolean;

  /**
   * Enable source map generation.
   *
   * @see https://nitro.build/config/build#sourcemap
   */
  sourcemap: boolean;

  /**
   * Target a Node.js-compatible runtime.
   *
   * When `true` (default), the bundler targets the `node` platform, prefers
   * Node.js built-in modules, and enables dependency externalization.
   *
   * When `false`, Nitro adds default `alias`, `inject` and `polyfills`
   * entries that polyfill Node.js globals and built-ins for non-Node
   * runtimes (workers, edge, Deno).
   *
   * @see https://nitro.build/config/build#node
   */
  node: boolean;

  /**
   * OXC options for Rolldown builds (minification and transforms).
   *
   * @see https://nitro.build/config/build#oxc
   */
  oxc?: OXCOptions;

  /**
   * Build-time string replacements.
   *
   * @see https://nitro.build/config/build#replace
   */
  replace: Record<string, string | ((id: string) => string)>;

  /**
   * Additional configuration for the Rollup CommonJS plugin.
   *
   * @see https://nitro.build/config/build#commonjs
   */
  commonJS?: CommonJSOptions;

  /**
   * Custom export conditions for module resolution.
   *
   * @see https://nitro.build/config/build#exportconditions
   */
  exportConditions?: string[];

  /**
   * Prevent packages from being externalized.
   *
   * Set to `true` to bundle all dependencies, or pass an array of patterns
   * matched against both the import specifier and the resolved module path.
   *
   * @see https://nitro.build/config/build#noexternals
   */
  noExternals?: boolean | (string | RegExp)[];

  /**
   * Additional dependencies to trace and include in the build output.
   *
   * Supports `!pkg` to exclude and `pkg*` for full package trace.
   *
   * @see https://nitro.build/config/build#tracedeps
   */
  traceDeps?: (string | RegExp)[];

  /**
   * Advanced options for dependency tracing via nf3.
   *
   * @see https://nitro.build/config/build#traceopts
   * @see https://github.com/unjs/nf3
   */
  traceOpts?: Pick<ExternalsTraceOptions, "nft" | "traceAlias" | "chmod" | "transform" | "hooks">;
}
