import { defu } from "defu";
import { isCaseInsensitiveFS, prettyPath } from "../utils/fs.ts";
import type { Nitro, NormalizedRouteRules, PrerenderRoute, PublicAssetDir } from "nitro/types";
import { relative } from "pathe";
import { createRouter, addRoute, findAllRoutes } from "rou3";
import { decodePath, withTrailingSlash } from "ufo";
import { createNitro } from "../core/nitro.ts";
import { viteDepPaths } from "../build/vite/_import.ts";
import { compressPublicAssets } from "../utils/compress.ts";
import { runParallel } from "../utils/parallel.ts";
import { clearLinkParents, formatPrerenderRoute, getLinkParents } from "./utils.ts";
import { scanUnprefixedPublicAssets } from "../build/assets.ts";
import { prerenderBuilder, startPrerenderer } from "./_prerenderer.ts";
import { generateRouteOrFail, type PrerenderRenderContext } from "./_render.ts";

export async function prerender(nitro: Nitro) {
  if (nitro.options.noPublicDir) {
    nitro.logger.warn("Skipping prerender since `noPublicDir` option is enabled.");
    return;
  }

  // Initial list of routes to prerender
  const routes = new Set(nitro.options.prerender.routes);

  // Extend with static prerender route rules
  const prerenderRulePaths = Object.entries(nitro.options.routeRules)
    .filter(([path, options]) => options.prerender && !path.includes("*"))
    .map((e) => e[0]);
  for (const route of prerenderRulePaths) {
    routes.add(route);
  }

  // Allow extending prerender routes
  await nitro.hooks.callHook("prerender:routes", routes);

  // Skip if no prerender routes specified
  if (routes.size === 0) {
    // Crawl / at least if no routes are specified
    if (nitro.options.prerender.crawlLinks) {
      routes.add("/");
    } else {
      return;
    }
  }

  // Build with prerender preset
  nitro.logger.info("Initializing prerenderer");
  nitro._prerenderedRoutes = [];
  const prerendererConfig = {
    ...nitro.options._config,
    static: false,
    compressPublicAssets: false,
    rootDir: nitro.options.rootDir,
    renderer: nitro.options.renderer,
    services: nitro.options.services,
    virtual: { ...nitro.options.virtual },
    logLevel: 0,
    preset: "nitro-prerender",
    builder: prerenderBuilder(nitro),
    deps: { ...nitro.options.deps, paths: { ...viteDepPaths(nitro) } },
  };
  await nitro.hooks.callHook("prerender:config", prerendererConfig);
  const nitroRenderer = await createNitro(prerendererConfig, {
    c12: { envName: [nitro.options.envName, "prerender"] },
  });
  nitroRenderer._pageTemplate = nitro._pageTemplate;
  nitroRenderer._serviceLoader = nitro._serviceLoader;
  const prerenderStartTime = Date.now();
  await nitro.hooks.callHook("prerender:init", nitroRenderer);
  await nitroRenderer.routing.sync();

  // Set path to preview prerendered routes relative to the "host" nitro preset
  let path = relative(nitro.options.output.dir, nitro.options.output.publicDir);
  if (!path.startsWith(".")) {
    path = `./${path}`;
  }
  nitroRenderer.options.commands.preview = `npx serve ${path}`;
  nitroRenderer.options.output.dir = nitro.options.output.dir;

  // Run prerender server in an isolate worker
  const prerenderer = await startPrerenderer(nitroRenderer);

  // Create route rule matcher
  const routeRules = createRouter<NormalizedRouteRules>();
  for (const [route, rules] of Object.entries(nitro.options.routeRules)) {
    addRoute(routeRules, undefined, route, rules);
  }

  const getRouteRules = (path: string) =>
    defu(
      {},
      ...findAllRoutes(routeRules, undefined, path)
        .map((r) => r.data)
        .reverse()
    ) as NormalizedRouteRules;

  const publicAssetBases: string[] = nitro.options.publicAssets
    .filter(
      (a): a is PublicAssetDir & { baseURL: string } =>
        !!a.baseURL && a.baseURL !== "/" && !a.fallthrough
    )
    .map((a) => withTrailingSlash(a.baseURL));

  for (const route of routes) {
    const base = publicAssetBases.find((base) => decodePath(route).startsWith(base));
    if (base) {
      nitro.logger.warn(
        `Skipping prerender of \`${route}\`: \`${base}\` is a public assets directory, which only serves its own files. Move the route out of it.`
      );
    }
  }

  const scannedPublicAssets = nitro.options.prerender.ignoreUnprefixedPublicAssets
    ? new Set(await scanUnprefixedPublicAssets(nitro))
    : new Set<string>();

  // Original path of crawled links whose route (relative to `baseURL`) differs from it
  const crawledLinkPaths = new Map<string, string>();
  const failedRoutes = new Set<PrerenderRoute>();
  const skippedRoutes = new Set<string>();
  // Output path -> the route that produced it and a hash of its contents. Two routes
  // can resolve to one file (`/other` and `/other/index.html` both become
  // `other/index.html`), which is only known once each of them has been rendered.
  // Keyed by the resolved path rather than `fileName`, so aliases pointing at one
  // file still collide. On a case-insensitive filesystem, `/About` and `/about` are one
  // file too, so the key is lower-cased there.
  const caseInsensitiveFS = await isCaseInsensitiveFS(nitro.options.output.publicDir);
  const outputKey = (filePath: string) => (caseInsensitiveFS ? filePath.toLowerCase() : filePath);

  const ctx: PrerenderRenderContext = {
    nitro,
    routes,
    generatedRoutes: new Set(),
    crawledLinkPaths,
    failedRoutes,
    skippedRoutes,
    displayedLengthWarns: new Set(),
    // Output path -> the route that produced it and a hash of its contents
    outputByFile: new Map(),
    outputKey,
    publicAssetBases,
    scannedPublicAssets,
    getRouteRules,
    prerenderer,
  };

  // Start prerendering
  nitro.logger.info(
    nitro.options.prerender.crawlLinks
      ? `Prerendering ${routes.size} initial routes with crawler`
      : `Prerendering ${routes.size} routes`
  );

  clearLinkParents();

  await runParallel(routes, (route) => generateRouteOrFail(ctx, route), {
    concurrency: nitro.options.prerender.concurrency || 1,
    interval: nitro.options.prerender.interval,
  });

  await prerenderer.close();

  // A route can fail before the pages linking to it are crawled, so refresh afterwards.
  for (const route of failedRoutes) {
    route.linkedFrom = getLinkParents(route.route);
  }

  await nitro.hooks.callHook("prerender:done", {
    prerenderedRoutes: nitro._prerenderedRoutes,
    failedRoutes: [...failedRoutes],
  });

  // Every route failed and nothing was written: fail regardless of `failOnError` (#4591)
  if (failedRoutes.size > 0 && nitro._prerenderedRoutes.length === 0) {
    logPrerenderErrors(nitro, failedRoutes);
    throw new Error(
      `Prerendered 0 routes. All ${failedRoutes.size} route(s) failed, so nothing was written to \`${prettyPath(nitro.options.output.publicDir)}\`.` +
        missingRendererHint(nitro)
    );
  }

  const ignoreStatusCodes = nitro.options.prerender.ignoreStatusCodes || [];
  const fatalRoutes = new Set(
    [...failedRoutes].filter((route) => !ignoreStatusCodes.includes(route.error!.status!))
  );
  if (nitro.options.prerender.failOnError && fatalRoutes.size > 0) {
    logPrerenderErrors(nitro, fatalRoutes);
    throw new Error("Exiting due to prerender errors.", {
      cause: `${fatalRoutes.size} route(s) failed to prerender:\n${formatFailedRoutes(fatalRoutes)}\n\nFix the routes above, add them to \`prerender.ignore\`, add their status codes to \`prerender.ignoreStatusCodes\`, or set \`prerender.failOnError\` to \`false\` to continue the build.`,
    });
  }

  const prerenderTimeInMs = Date.now() - prerenderStartTime;
  nitro.logger.info(
    `Prerendered ${nitro._prerenderedRoutes.length} routes in ${prerenderTimeInMs / 1000} seconds`
  );

  if (nitro.options.compressPublicAssets) {
    await compressPublicAssets(nitro);
  }
}

function logPrerenderErrors(nitro: Nitro, failedRoutes: Set<PrerenderRoute>) {
  nitro.logger.log("\nErrors prerendering:");
  for (const route of failedRoutes) {
    nitro.logger.log(formatPrerenderRoute(route));
  }
  nitro.logger.log("");
}

function missingRendererHint(nitro: Nitro): string {
  if (nitro.options.renderer) {
    return "";
  }
  if (nitro.options.builder === "vite") {
    return " No Vite SSR entry was detected. If the app renders HTML, place `entry-server` in `app/`, `src/` or the project root, or set `environments.ssr.build.rollupOptions.input` in the Vite config.";
  }
  return " No `renderer` is configured. Check that the app has a route or renderer able to serve the prerendered routes.";
}

function formatFailedRoutes(failedRoutes: Set<PrerenderRoute>) {
  return [...failedRoutes]
    .map((route) => {
      const status = route.error
        ? [route.error.status, route.error.statusText].filter(Boolean).join(" ")
        : "";
      return `  - ${route.route}${status ? ` (${status})` : ""}`;
    })
    .join("\n");
}
