import type { ChokidarOptions } from "chokidar";
import type { ProxyServerOptions } from "httpxy";
import type { RunnerName, RunnerReloadOptions } from "env-runner";

export interface NitroDevOptions {
  /**
   * Whether the current build targets development mode.
   *
   * Defaults to `true` during development and `false` for production.
   *
   * @see https://nitro.build/config/advanced#dev
   */
  dev: boolean;

  /**
   * Environment name used to apply `$env.<envName>` (or `$<envName>`) config overrides.
   *
   * Defaults to `"development"` in development and `"production"` otherwise. A custom
   * name (for example `"staging"`) can be set with the `--envName` CLI flag or the
   * `c12.envName` load option of `createNitro()`. Available in server code as
   * `import.meta.envName`.
   *
   * @see https://nitro.build/docs/configuration#environment-specific-config
   */
  envName: string;

  /**
   * Development server options.
   *
   * @see https://nitro.build/config/dev#devserver
   */
  devServer: {
    /** Port number for the dev server. */
    port?: number;
    /** Hostname for the dev server. */
    hostname?: string;
    /** Additional paths to watch for dev server reloads. */
    watch?: string[];
    /** Runtime runner to use for the dev server. */
    runner?: RunnerName;
    /**
     * Let the previous dev worker finish the requests and WebSockets it already accepted on
     * reloads, and shut it down once they settle (or after `timeout` ms, default `60_000`).
     *
     * New requests go to the new worker right away.
     *
     * @default false
     */
    drain?: RunnerReloadOptions["drain"];
    /**
     * Serve `/.well-known/appspecific/com.chrome.devtools.json` so Chrome DevTools can connect
     * the project folder as an automatic workspace.
     *
     * @default true
     * @see https://chromium.googlesource.com/devtools/devtools-frontend/+/main/docs/ecosystem/automatic_workspace_folders.md
     */
    devtoolsJson?: boolean;
  };

  /**
   * File watcher options for development mode.
   *
   * @see https://nitro.build/config/dev#watchoptions
   * @see https://github.com/paulmillr/chokidar
   */
  watchOptions: ChokidarOptions;

  /**
   * Proxy configuration for the development server.
   *
   * A map of path prefixes to proxy target URLs or options.
   *
   * @example
   * ```ts
   * devProxy: {
   *   "/proxy/test": "http://localhost:3001",
   *   "/proxy/example": { target: "https://example.com", changeOrigin: true },
   * }
   * ```
   *
   * @see https://nitro.build/config/dev#devproxy
   * @see https://github.com/unjs/httpxy
   */
  devProxy: Record<string, string | ProxyServerOptions>;

  /**
   * Build logging behavior.
   *
   * @see https://nitro.build/config/general#logging
   */
  logging: {
    /** Report compressed bundle sizes after build. */
    compressedSizes?: boolean;
    /** Show the build success message. */
    buildSuccess?: boolean;
  };
}
