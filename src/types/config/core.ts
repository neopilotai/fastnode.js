import type { ConfigWatcher, ResolvedConfig } from "c12";
import type { CompatibilityDates } from "compatx";
import type { LogLevel } from "../_consola.ts";
import type { PresetName } from "../../presets/index.ts";
import type { Nitro } from "../nitro.ts";
import type { NitroConfig, NitroConfigLayer } from "./nitro-config.ts";
import type { NitroRuntimeConfig } from "./shared.ts";

export interface NitroCoreOptions {
  _config: NitroConfig;
  _c12: ResolvedConfig<NitroConfig> | ConfigWatcher<NitroConfig>;
  _cli?: {
    command?: string;
  };

  /**
   * Resolved config layers, ordered from highest to lowest priority.
   *
   * The first layer is always the project root. It is followed by layers
   * added with `extends` (local directories, config files, npm packages, or
   * remote sources). Presets and inline config overrides are not included.
   */
  layers: NitroConfigLayer[];

  /**
   * Opt-in date for deployment provider and runtime compatibility features.
   *
   * Providers introduce new features that Nitro presets can leverage, but
   * some need to be explicitly opted into. Set to the latest tested date
   * in `YYYY-MM-DD` format.
   *
   * @default "latest"
   * @see https://nitro.build/config/general#compatibilitydate
   */
  compatibilityDate: CompatibilityDates;

  /**
   * Enables debugging nitro (build time) hooks in the console.
   *
   * @see https://nitro.build/config/general#debug
   */
  debug: boolean;

  /**
   * Deployment preset name.
   *
   * Determines how the production bundle is built and optimized for a
   * specific hosting provider or runtime. Auto-detected in known
   * environments when not set. Use the `NITRO_PRESET` environment
   * variable as an alternative.
   *
   * @see https://nitro.build/config/general#preset
   */
  preset: PresetName;

  /**
   * Disable the server build and only output prerendered static assets.
   *
   * When `true`, the server bundle is skipped entirely and only the public directory is produced.
   * Typically used by the `static` preset and its derivatives (e.g., `github-pages`, `vercel-static`).
   *
   * Note: This does not enable prerendering on its own — configure `prerender` options separately.
   *
   * @see https://nitro.build/config/general#static
   */
  static: boolean;

  /**
   * Log verbosity level.
   *
   * Defaults to `3`, or `1` when a testing environment is detected.
   *
   * @see https://nitro.build/config/general#loglevel
   * @see https://github.com/unjs/consola
   */
  logLevel: LogLevel;

  /**
   * Server runtime configuration accessible via `useRuntimeConfig()`.
   *
   * Values can be overridden at runtime using environment variables with
   * the `NITRO_` prefix. An alternative prefix can be configured via
   * `runtimeConfig.nitro.envPrefix` or `NITRO_ENV_PREFIX`.
   *
   * **Note:** The `nitro` namespace is reserved for internal use.
   *
   * @example
   * ```ts
   * runtimeConfig: {
   *   apiSecret: "default-secret", // override with NITRO_API_SECRET
   * }
   * ```
   *
   * @see https://nitro.build/config/general#runtimeconfig
   */
  runtimeConfig: NitroRuntimeConfig;

  /**
   * Project workspace root directory.
   *
   * Auto-detected from the workspace (e.g. pnpm workspace) when not set.
   *
   * @see https://nitro.build/config/directories#workspacedir
   */
  workspaceDir: string;

  /**
   * Project main root directory.
   *
   * @see https://nitro.build/config/directories#rootdir
   */
  rootDir: string;

  /**
   * Server directory for scanning `api/`, `routes/`, `plugins/`, `utils/`,
   * `middleware/`, `modules/`, and `tasks/` folders.
   *
   * Set to `false` to disable automatic directory scanning, `"./"` to use
   * the root directory, or `"./server"` to use a `server/` subdirectory.
   *
   * @default false
   * @see https://nitro.build/config/directories#serverdir
   */
  serverDir: string | false;

  /**
   * Additional directories to scan and auto-register files such as API
   * route handlers.
   *
   * @see https://nitro.build/config/directories#scandirs
   */
  scanDirs: string[];

  /**
   * Directory name to scan for API route handlers.
   *
   * @default "api"
   * @see https://nitro.build/config/directories#apidir
   */
  apiDir: string;

  /**
   * Directory name to scan for route handlers.
   *
   * @default "routes"
   * @see https://nitro.build/config/directories#routesdir
   */
  routesDir: string;

  /**
   * Nitro's temporary working directory for build-related files.
   *
   * @default "node_modules/.nitro"
   * @see https://nitro.build/config/directories#builddir
   */
  buildDir: string;

  /**
   * Output directories for the production bundle.
   *
   * @see https://nitro.build/config/directories#output
   */
  output: {
    /** Production output root directory. */
    dir: string;
    /** Server bundle output directory. */
    serverDir: string;
    /** Public/static assets output directory. */
    publicDir: string;
  };

  /**
   * Directory (relative to the served base) for generated build assets.
   *
   * Applied as the bundler `assetsDir` for client and SSR environments, so
   * generated assets are emitted and referenced under this path. Presets can
   * use it to relocate content-addressed assets (e.g. Vercel immutable static
   * files under `_vercel/immutable`).
   */
  buildAssetsDir?: string;

  /** @deprecated Migrate to `serverDir`. */
  srcDir: string;
}
