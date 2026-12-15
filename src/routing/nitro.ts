import type { Nitro, NitroEventHandler, NormalizedRouteRules } from "nitro/types";

import { join } from "pathe";
import { runtimeDir } from "#nitro/meta";
import { joinURL, withBase } from "ufo";
import { hash } from "../utils/hash.ts";
import { Router } from "./router.ts";

const isGlobalMiddleware = (h: NitroEventHandler) => !h.method && (!h.route || h.route === "/**");

export function initNitroRouting(nitro: Nitro) {
  const envConditions = new Set(
    [
      nitro.options.dev ? "dev" : "prod",
      nitro.options.preset,
      nitro.options.preset === "nitro-prerender" ? "prerender" : undefined,
    ].filter(Boolean) as string[]
  );
  const matchesEnv = (h: NitroEventHandler) => {
    const hEnv = Array.isArray(h.env) ? h.env : [h.env];
    const envs = hEnv.filter(Boolean) as string[];
    return envs.length === 0 || envs.some((env) => envConditions.has(env));
  };

  type MaybeArray<T> = T | T[];
  const routes = new Router<MaybeArray<NitroEventHandler & { _importHash: string }>>(
    nitro.options.baseURL
  );

  // Matched with route *patterns* at build time (presets), never with a request
  // path — the runtime rules matcher is compiled from `options.routeRules` by
  // `h3/rules` itself.
  const routeRules = new Router<NormalizedRouteRules & { _route: string }>(nitro.options.baseURL, {
    normalize: false,
  });

  // Matched for WebSocket upgrade requests only, before `routes`
  const webSocketRoutes = new Router<NitroEventHandler & { _importHash: string }>(
    nitro.options.baseURL
  );

  const globalMiddleware: (NitroEventHandler & { _importHash: string })[] = [];

  const routedMiddleware = new Router<NitroEventHandler & { _importHash: string }>(
    nitro.options.baseURL
  );

  // `sync` runs several times in dev: warn about each shadowed route only once
  const warnedShadows = new Set<string>();

  const sync = () => {
    // Update route rules
    routeRules._update(
      Object.entries(nitro.options.routeRules).map(([route, data]) => ({
        route,
        method: "",
        data: {
          ...data,
          _route: route,
        },
      }))
    );

    // Update routes
    const _routes = dedupeRoutes(nitro, {
      warned: warnedShadows,
      entries: [
        ...Object.entries(nitro.options.routes).flatMap(([route, handler]) => {
          if (typeof handler === "string") {
            handler = { handler };
          }
          return {
            handler: { ...handler, route, middleware: false } as NitroEventHandler,
            source: "routes" as const,
          };
        }),
        ...nitro.options.handlers.map((handler) => ({ handler, source: "handlers" as const })),
        ...nitro.scannedHandlers.map((handler) => ({ handler, source: "scan" as const })),
      ].filter(({ handler }) => handler && !handler.middleware && matchesEnv(handler)),
    });
    if (nitro.options.serverEntry && nitro.options.serverEntry.handler) {
      _routes.push({
        route: "/**",
        lazy: false,
        format: nitro.options.serverEntry.format,
        handler: nitro.options.serverEntry.handler,
      });
    }
    if (nitro.options.renderer?.handler) {
      _routes.push({
        route: "/**",
        lazy: true,
        handler: nitro.options.renderer?.handler,
      });
    }
    routes._update(
      _routes
        .filter((h) => !h.ws)
        .map((h) => ({
          ...h,
          method: h.method || "",
          data: handlerWithImportHash(h),
        })),
      { merge: true, headFromGet: true }
    );
    webSocketRoutes._update(
      _routes.filter((h) => h.ws).map((h) => ({ ...h, method: "", data: handlerWithImportHash(h) }))
    );

    // Update middleware
    const _middleware = [...nitro.scannedHandlers, ...nitro.options.handlers].filter(
      (h) => h && h.middleware && matchesEnv(h)
    );
    if (nitro.options.serveStatic) {
      _middleware.unshift({
        route: "/**",
        middleware: true,
        handler: join(runtimeDir, "internal/static"),
      });
    } else {
      for (const asset of nitro.options.publicAssets) {
        if (asset.fallthrough || !asset.baseURL || asset.baseURL === "/") {
          continue;
        }
        _middleware.unshift({
          route: joinURL(asset.baseURL, ":path+"),
          method: "GET",
          middleware: true,
          handler: join(runtimeDir, "internal/static-missing"),
        });
      }
    }
    globalMiddleware.splice(
      0,
      globalMiddleware.length,
      ..._middleware.filter((h) => isGlobalMiddleware(h)).map((m) => handlerWithImportHash(m))
    );
    routedMiddleware._update(
      _middleware
        .filter((h) => !isGlobalMiddleware(h))
        .flatMap((h) => {
          const route = { ...h, method: h.method || "", data: handlerWithImportHash(h) };
          // `HEAD` requests are served by `GET` routes, so they run `GET` middleware too
          return route.method.toUpperCase() === "GET" && h.head !== false
            ? [route, { ...route, method: "HEAD" }]
            : [route];
        })
    );
  };

  nitro.routing = Object.freeze({
    sync,
    routes,
    webSocketRoutes,
    routeRules,
    globalMiddleware,
    routedMiddleware,
    hasRoute: (method, url) =>
      nitro._devHasRoute
        ? nitro._devHasRoute(method, url)
        : matchNitroRoute(nitro, method, url).explicit,
  });
}

/**
 * Match a request `url` (with or without the Nitro `baseURL`) against `nitro.routing.routes`.
 * `HEAD` falls back to `GET` routes. `explicit` is `true` for a route other than a root catch-all.
 */
export function matchNitroRoute(
  nitro: Nitro,
  method: string,
  url: string
): { handlers: NitroEventHandler[]; explicit: boolean } {
  method = method.toUpperCase();
  const pathname = new URL(withBase(url, nitro.options.baseURL), "http://localhost").pathname;
  let match = nitro.routing.routes.match(method, pathname);
  // A `GET` route with `head: false` does not match `HEAD`, but the request is still Nitro's (`405`)
  if (method === "HEAD" && !(match && !Array.isArray(match) && match.method)) {
    match = nitro.routing.routes.match("GET", pathname);
  }
  const handlers = match ? (Array.isArray(match) ? match : [match]) : [];
  // `nitro.routing.routes` always includes the SSR catch-all `/**` in SSR apps. A root-level user
  // catch-all (`routes/[...].ts` -> `/**`, `routes/[...slug].ts` -> `/:slug(.*)`) is as
  // authoritative, so both forms are not explicit; prefixed splat routes (`/api/photos/**`) are.
  return { handlers, explicit: handlers.some((h) => h?.route && !isCatchAllRoute(h.route)) };
}

function isCatchAllRoute(route: string) {
  return route === "/**" || route.startsWith("/**:") || /^\/:\w+\(\.\*\)$/.test(route);
}

function handlerWithImportHash(h: NitroEventHandler) {
  // Handlers registered after options are resolved may still use windows separators
  const handler = h.handler.replace(/\\/g, "/");
  const id = (h.lazy ? "_lazy_" : "_") + hash(handler);
  return { ...h, handler, _importHash: id };
}

type RouteSource = "routes" | "handlers" | "scan";

/**
 * Drop route handlers whose pattern and method are already registered.
 *
 * rou3 serves the first registration of a pattern, so later ones would still be
 * imported into the routing module without ever matching. Catch-all handlers are
 * kept: `mergeCatchAll` combines them into one multi-handler. HTTP and WebSocket
 * handlers may share a path, so they are deduplicated separately.
 */
function dedupeRoutes(
  nitro: Nitro,
  opts: {
    entries: { handler: NitroEventHandler; source: RouteSource }[];
    warned: Set<string>;
  }
): NitroEventHandler[] {
  const routes: NitroEventHandler[] = [];
  const registered = new Map<string, NitroEventHandler>();
  for (const { handler, source } of opts.entries) {
    if (!handler.route || handler.route === "/**") {
      routes.push(handler);
      continue;
    }
    const key = handler.ws
      ? `ws ${handler.route}`
      : `http ${handler.method?.toUpperCase() || ""} ${handler.route}`;
    const previous = registered.get(key);
    if (previous) {
      const message = `Route \`${key.split(" ").slice(1).join(" ").trim()}\` from ${sourceLabel(source)} (\`${handler.handler}\`) is shadowed by \`${previous.handler}\` and will not be registered.`;
      if (nitro.options.dev && !opts.warned.has(message)) {
        opts.warned.add(message);
        nitro.logger.warn(message);
      }
      continue;
    }
    registered.set(key, handler);
    routes.push(handler);
  }
  return routes;
}

function sourceLabel(source: RouteSource) {
  return source === "scan" ? "filesystem routing" : `\`${source}\` config`;
}
