import { createHash } from "node:crypto";
import mime from "mime";
import { writeFile } from "../utils/fs.ts";
import type { Nitro, NormalizedRouteRules, PrerenderRoute } from "nitro/types";
import { join } from "pathe";
import { joinURL, withBase, withoutBase } from "ufo";
import { toRequest, type HTTPError } from "h3";
import type { EnvServer } from "env-runner";
import {
  extractLinks,
  formatPrerenderRoute,
  getLinkParents,
  matchesIgnorePattern,
} from "./utils.ts";
import { getPrerenderMeta } from "./_meta.ts";

const JsonSigRx = /^\s*["[{]|^\s*-?\d{1,16}(\.\d{1,17})?([Ee][+-]?\d+)?\s*$/; // From unjs/destr

/** Shared state of the prerender route-generation pipeline. */
export interface PrerenderRenderContext {
  nitro: Nitro;
  routes: Set<string>;
  generatedRoutes: Set<string>;
  crawledLinkPaths: Map<string, string>;
  failedRoutes: Set<PrerenderRoute>;
  skippedRoutes: Set<string>;
  displayedLengthWarns: Set<PrerenderRoute>;
  /** Output path -> the route that produced it and a hash of its contents. */
  outputByFile: Map<string, { route: string; hash: string }>;
  outputKey: (filePath: string) => string;
  publicAssetBases: string[];
  scannedPublicAssets: Set<string>;
  getRouteRules: (path: string) => NormalizedRouteRules;
  prerenderer: EnvServer;
}

export function canPrerender(ctx: PrerenderRenderContext, route = "/"): boolean {
  const { nitro } = ctx;
  // Skip if route is already generated or skipped
  if (ctx.generatedRoutes.has(route) || ctx.skippedRoutes.has(route)) {
    return false;
  }

  // Check for explicitly ignored routes
  if (nitro.options.prerender.ignore) {
    for (const pattern of nitro.options.prerender.ignore) {
      if (matchesIgnorePattern(route, pattern)) {
        return false;
      }
    }
  }

  if (ctx.publicAssetBases.some((base) => route.startsWith(base))) {
    return false;
  }

  if (ctx.scannedPublicAssets.has(route)) {
    return false;
  }

  // Check for route rules explicitly disabling prerender
  if (ctx.getRouteRules(route).prerender === false) {
    return false;
  }

  return true;
}

export function canWriteToDisk(ctx: PrerenderRenderContext, route: PrerenderRoute): boolean {
  const { nitro } = ctx;
  // Cannot write routes with query or `..` segments
  if (route.route.includes("?") || route.route.split(/[/\\]/).includes("..")) {
    return false;
  }

  // Ensure length is not too long for filesystem
  // https://en.wikipedia.org/wiki/Comparison_of_file_systems#Limits
  const FS_MAX_SEGMENT = 255;
  // 1024 is the max path length on APFS (undocumented)
  const FS_MAX_PATH = 1024;
  const FS_MAX_PATH_PUBLIC_HTML = FS_MAX_PATH - (nitro.options.output.publicDir.length + 10);

  if (
    (route.route.length >= FS_MAX_PATH_PUBLIC_HTML ||
      route.route.split("/").some((s) => s.length > FS_MAX_SEGMENT)) &&
    !ctx.displayedLengthWarns.has(route)
  ) {
    ctx.displayedLengthWarns.add(route);
    const _route = route.route.slice(0, 60) + "...";
    if (route.route.length >= FS_MAX_PATH_PUBLIC_HTML) {
      nitro.logger.warn(
        `Prerendering long route "${_route}" (${route.route.length}) can cause filesystem issues since it exceeds ${FS_MAX_PATH_PUBLIC_HTML}-character limit when writing to \`${nitro.options.output.publicDir}\`.`
      );
    } else {
      nitro.logger.warn(
        `Skipping prerender of the route "${_route}" since it exceeds the ${FS_MAX_SEGMENT}-character limit in one of the path segments and can cause filesystem issues.`
      );
      return false;
    }
  }

  return true;
}

export async function generateRoute(
  ctx: PrerenderRenderContext,
  route: string
): Promise<PrerenderRoute | undefined> {
  const { nitro, prerenderer } = ctx;
  const start = Date.now();

  // Crawled links are fetched, resolved and written by their original path
  const crawledPath = ctx.crawledLinkPaths.get(route);

  // Ensure route is decoded to start with
  route = decodeURI(route);
  const routePath = crawledPath ? decodeURI(crawledPath) : route;

  // Check if we should render route
  if (!canPrerender(ctx, route)) {
    ctx.skippedRoutes.add(route);
    return;
  }
  ctx.generatedRoutes.add(route);

  // Create result object
  const _route: PrerenderRoute = { route };

  // Fetch the route
  const encodedRoute = encodeURI(routePath);

  const req = toRequest(withBase(encodedRoute, nitro.options.baseURL), {
    headers: [["x-nitro-prerender", encodedRoute]],
  });
  const res = await prerenderer.fetch(req);
  // Data will be removed as soon as written to the disk
  let dataBuff: Buffer | undefined = Buffer.from(await res.arrayBuffer());

  Object.defineProperty(_route, "contents", {
    get: () => {
      return dataBuff ? dataBuff.toString("utf8") : undefined;
    },
    set(value: string) {
      // Only set if we didn't consume the buffer yet
      if (dataBuff) {
        dataBuff = Buffer.from(value);
      }
    },
  });
  Object.defineProperty(_route, "data", {
    get: () => {
      return dataBuff ? dataBuff.buffer : undefined;
    },
    set(value: string) {
      // Only set if we didn't consume the buffer yet
      if (dataBuff) {
        dataBuff = Buffer.from(value);
      }
    },
  });

  // https://developer.mozilla.org/en-US/docs/Web/HTTP/Redirections
  const redirectCodes = [301, 302, 303, 304, 307, 308];
  if (![200, ...redirectCodes].includes(res.status)) {
    _route.error = new Error(`[${res.status}] ${res.statusText}`) as any;
    // @ts-expect-error (typed as readonly)
    _route.error!.status = res.status;
    // @ts-expect-error (typed as readonly)
    _route.error!.statusText = res.statusText;
  }

  // Measure actual time taken for generating route
  _route.generateTimeMS = Date.now() - start;

  // Guess route type and populate fileName
  const contentType = res.headers.get("content-type") || "";
  const isImplicitHTML =
    !routePath.endsWith(".html") &&
    contentType.includes("html") &&
    !JsonSigRx.test(dataBuff!.subarray(0, 32).toString("utf8"));
  const routeWithIndex = routePath.endsWith("/") ? routePath + "index" : routePath;
  const htmlPath =
    routePath.endsWith("/") || nitro.options.prerender.autoSubfolderIndex
      ? joinURL(routePath, "index.html")
      : routePath + ".html";
  _route.fileName = withoutBase(isImplicitHTML ? htmlPath : routeWithIndex, nitro.options.baseURL);
  // Allow overriding content-type in `prerender:generate` hook
  const inferredContentType = mime.getType(_route.fileName) || "text/plain";
  _route.contentType = contentType || inferredContentType;

  // Allow hooking before generate
  await nitro.hooks.callHook("prerender:generate", _route, nitro);
  const filePath = join(nitro.options.output.publicDir, _route.fileName);
  const claimed = ctx.outputByFile.get(ctx.outputKey(filePath));
  // A route that cannot write to an already claimed file must not change its metadata
  if (_route.contentType !== inferredContentType && !claimed) {
    const prerenderMeta = getPrerenderMeta(nitro);
    prerenderMeta[_route.fileName] ||= {};
    prerenderMeta[_route.fileName].contentType = _route.contentType;
  }

  // After hook to allow ignoring in `prerender:generate` hook
  if (_route.error) {
    _route.linkedFrom = getLinkParents(_route.route);
    ctx.failedRoutes.add(_route);
  }

  // Check if route is skipped or has errors
  if (_route.skip || _route.error) {
    await nitro.hooks.callHook("prerender:route", _route);
    nitro.logger.log(formatPrerenderRoute(_route));
    dataBuff = undefined; // Free memory
    return _route;
  }

  // Write to the disk
  if (claimed) {
    if (claimed.hash === hashContents(dataBuff!)) {
      // Same output (e.g. `/` and `/index.html` of an SPA): the file already holds it
      nitro._prerenderedRoutes!.push(_route);
    } else {
      // Writing again would replace the first route's output with this one, so the
      // build result would depend on which of the two rendered first
      nitro.logger.warn(
        `Routes \`${claimed.route}\` and \`${route}\` both prerender to \`${_route.fileName}\` with different contents. Keeping the output of \`${claimed.route}\`.`
      );
      _route.skip = true;
    }
  } else if (canWriteToDisk(ctx, _route) && filePath.startsWith(nitro.options.output.publicDir)) {
    // Claim the file before awaiting, so a concurrent render of a route resolving
    // to the same file sees it as taken
    ctx.outputByFile.set(ctx.outputKey(filePath), { route, hash: hashContents(dataBuff!) });
    await writeFile(filePath, dataBuff!);
    nitro._prerenderedRoutes!.push(_route);
  } else {
    _route.skip = true;
  }

  // Crawl route links
  if (!_route.error) {
    const crawlLinks =
      (nitro.options.prerender.crawlLinks ?? false) &&
      (isImplicitHTML || routePath.endsWith(".html"));
    const extractedLinks = await extractLinks(
      crawlLinks ? dataBuff!.toString("utf8") : "",
      routePath,
      res,
      crawlLinks,
      nitro.options.baseURL
    );
    for (const _link of extractedLinks) {
      // Crawled links include `baseURL`, while routes (and `ignore` patterns) are relative to it
      const link = withoutBase(_link, nitro.options.baseURL);
      if (canPrerender(ctx, link) && !ctx.routes.has(link)) {
        if (link !== _link) {
          ctx.crawledLinkPaths.set(link, _link);
        }
        ctx.routes.add(link);
      }
    }
  }

  await nitro.hooks.callHook("prerender:route", _route);
  nitro.logger.log(formatPrerenderRoute(_route));

  dataBuff = undefined; // Free memory
  return _route;
}

// A route whose generation throws (e.g. in a `prerender:generate` hook) is never
// written, so report it as failed instead of only logging the error (#5033)
export async function generateRouteOrFail(
  ctx: PrerenderRenderContext,
  route: string
): Promise<PrerenderRoute | undefined> {
  const { nitro } = ctx;
  const start = Date.now();
  try {
    return await generateRoute(ctx, route);
  } catch (error) {
    const _route: PrerenderRoute = {
      route: safeDecodeURI(route),
      generateTimeMS: Date.now() - start,
      error: {
        status: (error as Partial<HTTPError>)?.status,
        statusText: (error as Partial<HTTPError>)?.statusText,
        message: error instanceof Error ? error.message : String(error),
      },
    };
    _route.linkedFrom = getLinkParents(_route.route);
    ctx.failedRoutes.add(_route);
    nitro.logger.log(formatPrerenderRoute(_route));
    throw error;
  }
}

export function hashContents(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function safeDecodeURI(route: string): string {
  try {
    return decodeURI(route);
  } catch {
    return route;
  }
}
