import type { Nitro } from "../nitro.ts";
import type { NitroOpenAPIConfig } from "../openapi.ts";
import type { RouteRuleConfig } from "../route-rules.ts";

/**
 * Options for the optional dependencies Nitro installs on demand.
 *
 * @see https://nitro.build/config/build#deps
 */
export interface NitroDepsOptions {
  /**
   * Explicit packages to use, by package name, as a path or `file://` URL to the package
   * directory or entry (e.g. `import.meta.resolve("unstorage")`). Relative paths resolve
   * against `rootDir`.
   *
   * By default, these packages are resolved from the project root and installed on demand. A
   * framework built on top of Nitro can pass its own copies, so the versions it depends on are
   * the ones that run. `deps.paths.vite` and `vite.path` are aliases.
   */
  paths?: Record<string, string>;

  /**
   * Whether a missing package may be installed. Disable it to fail with the install command
   * instead, so a build only uses the committed dependencies.
   *
   * Interactive environments prompt before installing (except for the packages the server
   * bundle imports). Nothing is installed in tests, for an explicit package in `paths`, or
   * when `rootDir` is inside `node_modules`.
   *
   * @default true, or `false` in CI
   */
  install?: boolean;
}

/**
 * Server entry exporting a `fetch` handler, fetched with `fetchService()` from `nitro/services`.
 *
 * @see https://nitro.build/config/build#services
 */
export interface NitroServiceConfig {
  /** Path to the service entry. */
  entry: string;
}

/**
 * @deprecated Use {@link NitroServiceConfig}.
 */
export type ViteServiceConfig = NitroServiceConfig;

/**
 * Configuration for a public asset directory served in development and
 * bundled in production.
 *
 * @see https://nitro.build/config/assets#publicassets
 * @see https://nitro.build/docs/assets
 */
export interface PublicAssetDir {
  /** URL prefix under which these assets are served. */
  baseURL?: string;
  /** Fall through to the next handler when the asset is not found. */
  fallthrough?: boolean;
  /**
   * `Cache-Control` max-age value in seconds.
   *
   * Left `undefined` when unset, which some presets (such as Vercel) treat
   * differently from an explicit `0`.
   */
  maxAge?: number;
  /** Filesystem path to the asset directory. */
  dir: string;
  /**
   * Pass `false` to disable ignore patterns when scanning the directory,
   * or pass an array of glob patterns to ignore (overrides global
   * `nitro.ignore` patterns).
   */
  ignore?: false | string[];
}

/**
 * Pre-compression options for public assets and prerendered routes.
 *
 * @see https://nitro.build/config/assets#compresspublicassets
 */
export interface CompressOptions {
  /** Enable gzip pre-compression. */
  gzip?: boolean;
  /** Enable brotli pre-compression. Pass an object to configure it. */
  brotli?: boolean | BrotliCompressOptions;
  /** Enable zstd pre-compression. */
  zstd?: boolean;
}

/**
 * Brotli pre-compression options.
 */
export interface BrotliCompressOptions {
  /**
   * Brotli quality, from `0` to `11`. Higher values produce smaller files and take longer to build.
   *
   * @default 10
   */
  quality?: number;
}

/**
 * Configuration for a server-side asset directory bundled at build time.
 *
 * @see https://nitro.build/config/assets#serverassets
 * @see https://nitro.build/docs/assets#server-assets
 */
export interface ServerAssetDir {
  /** Logical name used to access the asset group at runtime. */
  baseName: string;
  /** Glob pattern to filter files within the directory. */
  pattern?: string;
  /** Filesystem path to the asset directory. */
  dir: string;
  /** Glob patterns to ignore when scanning the directory. */
  ignore?: string[];
}

/**
 * Tracing channel options.
 *
 * @see https://nitro.build/config/advanced#tracingchannel
 */
export interface TracingChannelOptions {
  srvx?: boolean;
  h3?: boolean;
  unstorage?: boolean;
  /** Database queries made with `useDatabase()` (`db0.query`). Requires `experimental.database`. */
  db0?: boolean;
}

/**
 * Preset shape accepted by the deprecated `unenv` option (compatible with
 * unenv's `Preset`).
 *
 * @deprecated Migrate to `alias`, `inject`, `polyfills` and `builtinModules`.
 */
export interface LegacyUnenvPreset {
  meta?: {
    readonly name?: string;
    readonly version?: string;
    /** Path or URL used to resolve the preset's module ids. */
    readonly url?: string | URL;
  };
  alias?: Readonly<Record<string, string>>;
  inject?: Readonly<Record<string, string | readonly string[] | false>>;
  polyfill?: readonly string[];
  external?: readonly string[];
}

// Runtime config

/**
 * Server runtime configuration accessible via `useRuntimeConfig()`.
 *
 * Values can be overridden at runtime using environment variables with
 * the `NITRO_` prefix. An alternative prefix can be configured via
 * `nitro.envPrefix` or `NITRO_ENV_PREFIX`.
 *
 * @see https://nitro.build/config/general#runtimeconfig
 */
export interface NitroRuntimeConfig {
  nitro?: {
    envPrefix?: string;
    envExpansion?: boolean;
    routeRules?: {
      [path: string]: RouteRuleConfig;
    };
    openAPI?: NitroOpenAPIConfig;
  };
  [key: string]: any;
}
