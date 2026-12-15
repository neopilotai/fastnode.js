import type { Nitro } from "nitro/types";
import { withBase, withLeadingSlash, withoutTrailingSlash } from "ufo";
import { scanFiles } from "./_shared.ts";
import { syncScannedPlugins } from "./plugins.ts";
import { syncScannedTasks } from "./tasks.ts";

export async function scanHandlers(nitro: Nitro) {
  await syncScannedPlugins(nitro);
  await syncScannedTasks(nitro);

  const middleware = await scanMiddleware(nitro);

  const handlers = await Promise.all([
    scanServerRoutes(nitro, nitro.options.apiDir || "api", nitro.options.apiBaseURL || "/api"),
    scanServerRoutes(nitro, nitro.options.routesDir || "routes"),
  ]).then((r) => r.flat());

  const seenHandlers = new Set<string>();
  nitro.scannedHandlers = [
    ...middleware,
    ...handlers.filter((h) => {
      const key = `${h.route}\0${h.method}\0${h.ws}\0${h.env}`;
      return seenHandlers.has(key) ? false : (seenHandlers.add(key), true);
    }),
  ];

  nitro.routing.sync();

  return handlers;
}

export async function scanMiddleware(nitro: Nitro) {
  const files = await scanFiles(nitro, "middleware");
  return files.map((file) => {
    return {
      route: "/**",
      middleware: true,
      handler: file.fullPath,
    };
  });
}

export async function scanServerRoutes(nitro: Nitro, dir: string, prefix = "/") {
  const files = await scanFiles(nitro, dir, { suffixes: { method: true, env: true } });
  return files.map((file) => {
    const paramName = (name: string) => {
      const sanitized = name.replace(/\W/g, "_");
      if (name.includes("-")) {
        nitro.logger.warn(
          `Route param \`[${name}]\` in \`${file.path}\` is available as \`params.${sanitized}\`, since param names cannot contain \`-\`. Rename it to silence this warning.`
        );
      }
      return sanitized;
    };
    let route = file.name
      .replace(/\(([^(/\\]+)\)[/\\]/g, "")
      .replace(/\[[^/\]]*]|[:*?+(){}]/g, (m) => (m[0] === "[" ? m : `\\${m}`))
      .replace(/\[\.{3}]/g, "**")
      .replace(/\[\.{3}([^\]]+)]/g, (_, p) => ":" + paramName(p) + "(.*)")
      .replace(/\[([^/\]]+)]/g, (_, p) => ":" + paramName(p));
    route = withLeadingSlash(withoutTrailingSlash(withBase(route, prefix)));
    route = route.replace(/\/index$/, "") || "/";

    return {
      handler: file.fullPath,
      lazy: true,
      middleware: false,
      route,
      method: file.method,
      ws: file.ws,
      env: file.env,
    };
  });
}
