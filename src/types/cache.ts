import type {
  CacheOptions as OCacheOptions,
  CachedEventHandlerOptions as OCacheEventHandlerOptions,
  MemoryStorageOptions as OCacheMemoryStorageOptions,
} from "ocache";

/** Cache storage driver. */
export type NitroCacheDriver = "memory" | "fs" | "kv";

/** Options shared by cached functions and cached handlers. */
export type NitroCacheFunctionDefaults = Pick<
  OCacheOptions,
  "maxAge" | "swr" | "staleMaxAge" | "maxResolveTime" | "base"
>;

/** Options that only apply to cached handlers and `cache` route rules. */
export type NitroCacheHandlerDefaults = Pick<
  OCacheEventHandlerOptions,
  | "varies"
  | "allowQuery"
  | "allowCookies"
  | "allowAuthorization"
  | "sendCacheControl"
  | "cacheStatusHeader"
  | "maxBodySize"
>;

/** Global default options for cached functions, cached handlers and `cache` route rules. */
export interface NitroCacheDefaults extends NitroCacheFunctionDefaults, NitroCacheHandlerDefaults {}

/**
 * Cache configuration.
 *
 * @see https://nitro.build/config/storage#cache
 */
export interface NitroCacheConfig {
  /**
   * Cache storage driver.
   *
   * - `"memory"`: in-process LRU memory storage (not persisted across restarts).
   * - `"fs"`: filesystem storage (Node.js compatible runtimes only).
   * - `"kv"`: the Nitro [KV storage layer](https://nitro.build/docs/storage) (`useKV()`).
   *
   * Defaults to `"kv"` when a `cache` (or `cache:*` / `cache/*`) KV mount point is
   * configured, and to `"memory"` otherwise.
   */
  driver?: NitroCacheDriver;

  /** Options for the `memory` driver. */
  memory?: Omit<OCacheMemoryStorageOptions, "sizeOf">;

  /** Options for the `fs` driver. */
  fs?: {
    /**
     * Directory to store cache entries in.
     *
     * Relative paths resolve against `rootDir` in development and prerendering, and against
     * the working directory of the server process in production.
     *
     * Defaults to `.data/cache`.
     */
    dir?: string;
  };

  /**
   * Global default options for every cached function, cached handler and `cache` route rule.
   *
   * Shared options (`maxAge`, `swr`, `staleMaxAge`, `maxResolveTime`, `base`) apply to all of
   * them, handler-only options only apply to cached handlers and route rules.
   * Per-cache options take precedence.
   */
  defaults?: NitroCacheDefaults;
}
