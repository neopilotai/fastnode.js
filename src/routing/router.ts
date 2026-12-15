import { normalizeRoute } from "h3";
import { addRoute, createRouter, findRoute, findAllRoutes } from "rou3";
import type { RouterContext } from "rou3";
import type { CompileRouterToStringOptions } from "rou3/compiler";
import { compileRouterToString } from "rou3/compiler";

// --- Router ---

export interface Route<T = unknown> {
  route: string;
  method: string;
  data: T;
  /** Set to `false` to not also match `HEAD` requests with this `GET` route (see `headFromGet`). */
  head?: boolean;
}

export interface RouterOptions {
  /**
   * Normalize each pattern into the shape of the `event.url.pathname` it will be
   * matched against (percent-encoding, needless-escape decoding, dot segments),
   * mirroring what h3 does in its own `on()`.
   *
   * Turn this off for a router that is matched with another *pattern* rather
   * than with a request path — the two sides would otherwise normalize
   * differently and stop matching.
   *
   * @default true
   */
  normalize?: boolean;
}

export class Router<T> {
  _routes?: Route<T>[];
  _router?: RouterContext<T>;
  /**
   * Cached output of {@link compileToString}, invalidated by {@link _update}.
   *
   * Only one result is cached: each Router instance must always be compiled with
   * the same `opts`. Compiling one instance with differing `opts` would silently
   * return the first result, since `opts` holds a `serialize` closure and is
   * therefore not hashable into a cache key.
   */
  _compiled?: string;
  _baseURL: string;
  _normalize: boolean;

  constructor(baseURL?: string, opts?: RouterOptions) {
    this._normalize = opts?.normalize !== false;
    this._update([]);
    this._baseURL = baseURL ? (this._normalize ? normalizeRoute(baseURL) : baseURL) : "";
    if (this._baseURL.endsWith("/")) {
      this._baseURL = this._baseURL.slice(0, -1);
    }
  }

  get routes() {
    return this._routes!;
  }

  /**
   * @param opts.merge Merge the method-agnostic catch-all handlers of the base URL.
   * @param opts.headFromGet Also match `HEAD` requests with `GET` routes, unless a `HEAD`
   *   route has the same pattern or the (first) `GET` route of the pattern sets `head: false`. Only the compiled matcher
   *   gets the `HEAD` copies: {@link routes} stays as registered.
   */
  _update(routes: Route<T>[], opts?: { merge?: boolean; headFromGet?: boolean }) {
    this._routes = routes;
    this._router = createRouter<T>();
    this._compiled = undefined;
    const patterns = routes.map((route) =>
      this._normalize ? normalizeRoute(route.route) : route.route
    );
    for (let i = 0; i < routes.length; i++) {
      addRoute(this._router, routes[i].method, this._baseURL + patterns[i], routes[i].data);
    }
    if (opts?.headFromGet) {
      // A pattern is skipped once handled: rou3 serves the first `GET` route of a pattern
      const handled = new Set(patterns.filter((_, i) => routes[i].method.toUpperCase() === "HEAD"));
      for (let i = 0; i < routes.length; i++) {
        const route = routes[i];
        if (route.method.toUpperCase() !== "GET" || handled.has(patterns[i])) {
          continue;
        }
        handled.add(patterns[i]);
        if (route.head !== false) {
          addRoute(this._router, "HEAD", this._baseURL + patterns[i], route.data);
        }
      }
    }
    if (opts?.merge) {
      mergeCatchAll(this._router, this._baseURL);
    }
  }

  hasRoutes() {
    return this._routes!.length > 0;
  }

  compileToString(opts?: CompileRouterToStringOptions<T>) {
    if (this._compiled) {
      return this._compiled;
    }
    this._compiled = compileRouterToString(this._router!, opts);

    // TODO: Upstream to rou3 compiler
    const onlyWildcard =
      this.routes.length === 1 && this.routes[0].route === "/**" && this.routes[0].method === "";
    if (onlyWildcard) {
      // Optimize for single wildcard route
      const data = (opts?.serialize || JSON.stringify)(this.routes[0].data);
      const base = this._baseURL;
      let retCode = `{data,params:w?{"0":w,_:w}:{}}`;
      if (opts?.matchAll) {
        retCode = `[${retCode}]`;
      }
      const guardCode = base
        ? `if(p!==${JSON.stringify(base)}&&!p.startsWith(${JSON.stringify(base + "/")})){return ${opts?.matchAll ? "[]" : "undefined"};}`
        : "";
      this._compiled = /* js */ `/* @__PURE__ */ (() => {const data=${data};return ((_m, p)=>{${guardCode}if(p.charCodeAt(p.length-1)===47)p=p.slice(0,-1);const w=p.slice(${base.length + 1});return ${retCode};})})()`;
    }

    return this._compiled;
  }

  match(method: string, path: string): undefined | T {
    return findRoute(this._router!, method, this._lookupPath(path))?.data;
  }

  matchAll(method: string, path: string): T[] {
    // Returns from less specific to more specific matches
    return findAllRoutes(this._router!, method, this._lookupPath(path)).map((route) => route.data);
  }

  _lookupPath(path: string) {
    // rou3 percent-encodes the literal text of registered patterns, so a pattern
    // used as a lookup path needs the same encoding as a request pathname.
    return this._normalize ? path : encodePattern(path);
  }
}

function mergeCatchAll(router: RouterContext<unknown>, baseURL: string) {
  let node: RouterContext<unknown>["root"] | undefined = router.root;
  for (const segment of baseURL.split("/")) {
    if (!segment) {
      continue;
    }
    node = node?.static?.[segment];
    if (!node) {
      return;
    }
  }
  const handlers = node?.wildcard?.methods?.[""];
  if (!handlers || handlers.length < 2) {
    return;
  }
  handlers.splice(0, handlers.length, {
    ...handlers[0],
    data: handlers.map((h) => h.data),
  });
}

function encodePattern(pattern: string) {
  // Mirrors rou3's literal encoding, leaving its `?`, `{` and `}` syntax as is.
  // eslint-disable-next-line no-control-regex
  return pattern.replace(/[\0- "#<>^`\x7F-\uFFFC]+/g, (run) =>
    encodeURIComponent(run.replace(/[\uD800-\uDFFF]/gu, "\uFFFD"))
  );
}
