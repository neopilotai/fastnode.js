import type {
  EventHandlerFormat,
  NitroDevEventHandler,
  NitroErrorHandler,
  NitroEventHandler,
} from "../handler.ts";
import type { NormalizedRouteRules } from "../route-rules.ts";
import type { NitroOptions } from "./index.ts";

export interface NitroRoutingOptions {
  /**
   * Server's main base URL prefix.
   *
   * Can also be set via the `NITRO_APP_BASE_URL` environment variable.
   *
   * @default "/"
   * @see https://nitro.build/config/routing#baseurl
   */
  baseURL: string;

  /**
   * Base URL prefix for API routes.
   *
   * @default "/api"
   * @see https://nitro.build/config/routing#apibaseurl
   */
  apiBaseURL: string;

  /**
   * Custom server entry point configuration.
   *
   * Set to `false` to disable the default server entry.
   *
   * @see https://nitro.build/docs/server-entry
   */
  serverEntry: false | { handler: string; format?: EventHandlerFormat };

  /**
   * Server handler registrations.
   *
   * Handlers in `routes/`, `api/`, and `middleware/` directories are
   * auto-registered when {@link NitroOptions.serverDir | serverDir} is set.
   *
   * @see https://nitro.build/config/routing#handlers
   * @see https://nitro.build/docs/routing
   */
  handlers: NitroEventHandler[];

  /**
   * Development-only event handlers with inline handler functions.
   *
   * Not included in production builds.
   *
   * @see https://nitro.build/config/routing#devhandlers
   */
  devHandlers: NitroDevEventHandler[];

  /**
   * Route rules applied to matching request paths.
   *
   * Supports caching, redirects, proxying, headers, CORS, and more.
   * Rules are matched using rou3 patterns and deep-merged when multiple
   * patterns match.
   *
   * @see https://nitro.build/config/routing#routerules
   * @see https://nitro.build/docs/routing#route-rules
   */
  routeRules: { [path: string]: NormalizedRouteRules };

  /**
   * Inline route definitions.
   *
   * A map from route pattern to handler path or handler options.
   *
   * @see https://nitro.build/config/routing#routes
   */
  routes: Record<string, string | Omit<NitroEventHandler, "route" | "middleware">>;

  /**
   * Path(s) to custom runtime error handler(s).
   *
   * Custom handlers run before the built-in error handler, which is
   * always added as a fallback.
   *
   * @see https://nitro.build/config/routing#errorhandler
   */
  errorHandler: string | string[];

  /**
   * Custom error handler function for development mode.
   *
   * @see https://nitro.build/config/advanced#deverrorhandler
   */
  devErrorHandler: NitroErrorHandler;

  /**
   * Prerendering options.
   *
   * Routes specified here are fetched during the build and copied to
   * `.output/public` as static assets.
   *
   * @see https://nitro.build/config/routing#prerender
   */
  prerender: {
    /**
     * Prerender HTML routes within subfolders (`/test` produces `/test/index.html`).
     */
    autoSubfolderIndex?: boolean;
    /** Maximum number of concurrent prerender requests. */
    concurrency?: number;
    /** Delay in milliseconds between prerender requests. */
    interval?: number;
    /** Crawl `<a>` tags in prerendered HTML to discover additional routes. */
    crawlLinks?: boolean;
    /** Fail the build when a route cannot be prerendered. */
    failOnError?: boolean;
    /**
     * Patterns of routes to skip: a string prefix, a rou3 route pattern (a string
     * containing `*` or `:`, e.g. `/blog/**`), a RegExp, or a function.
     */
    ignore?: Array<string | RegExp | ((path: string) => undefined | null | boolean)>;
    /**
     * Status codes of failed routes that do not fail the build when `failOnError` is enabled
     * (e.g. `[404]`). These routes are still reported and not written.
     */
    ignoreStatusCodes?: number[];
    /** Skip prerendering assets without a base URL prefix. */
    ignoreUnprefixedPublicAssets?: boolean;
    /** Explicit list of routes to prerender. */
    routes?: string[];
  };
}
