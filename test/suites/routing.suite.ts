import { describe, expect, it } from "vitest";
import { isWindows } from "std-env";
import { relative } from "pathe";
import { build } from "nitro/builder";
import type { CallHandler, Context } from "../tests.ts";

export function routingSuite(ctx: Context, callHandler: CallHandler) {
  it("named catch-all route matches its base path", async () => {
    const base = await callHandler({ url: "/api/catch-all" });
    expect(base.status).toBe(200);
    expect(base.data).toEqual({ route: "catch-all", params: {} });

    const slash = await callHandler({ url: "/api/catch-all/" });
    expect(slash.status).toBe(200);
    expect(slash.data).toEqual({ route: "catch-all", params: { slug: "" } });

    const { data: deep } = await callHandler({ url: "/api/catch-all/foo/bar" });
    expect(deep).toEqual({ route: "catch-all", params: { slug: "foo/bar" } });

    for (const url of ["/api/catch-all-index", "/api/catch-all-index/"]) {
      const { data } = await callHandler({ url });
      expect(data, url).toMatchObject({ route: "index" });
    }
    const { data: deepIndex } = await callHandler({ url: "/api/catch-all-index/foo" });
    expect(deepIndex).toEqual({ route: "catch-all", params: { slug: "foo" } });
  });

  it("group routes", async () => {
    const { status } = await callHandler({ url: "/route-group" });
    expect(status).toBe(200);
    const { status: apiStatus } = await callHandler({
      url: "/route-group",
    });
    expect(apiStatus).toBe(200);
  });

  it("matches router syntax in file names literally", async () => {
    const { status, data } = await callHandler({ url: "/literal(v1)+" });
    expect(status).toBe(200);
    expect(data).toBe("literal");
    expect((await callHandler({ url: "/literalv1" })).status).toBe(404);
  });

  it("serves HTTP requests to a path shared with a `.ws` route", async () => {
    const { status, data } = await callHandler({ url: "/ws-shared" });
    expect(status).toBe(200);
    expect(data).toBe("http");
  });

  it("Handle 404 not found", async () => {
    const res = await callHandler({ url: "/api/not-found" });
    expect(res.status).toBe(404);
  });

  it("Virtual route", async () => {
    const res = await callHandler({ url: "/virtual" });
    expect(res.status).toBe(200);
    expect(res.data).toBe("Hello from virtual entry!");
  });

  it("handles route rules - redirects", async () => {
    const base = await callHandler({ url: "/rules/redirect" });
    expect(base.status).toBe(307);
    expect(base.headers.location).toBe("/base");

    const obj = await callHandler({ url: "/rules/redirect/obj" });
    expect(obj.status).toBe(308);
    expect(obj.headers.location).toBe("https://nitro.build/");

    const wildcard = await callHandler({
      url: "/rules/redirect/wildcard/nuxt",
    });
    expect(wildcard.status).toBe(307);
    expect(wildcard.headers.location).toBe("https://nitro.build/nuxt");

    // Regression test for GHSA-9phm-9p8f-hw5m: a leading `//` after the
    // wildcard prefix must not be forwarded as a protocol-relative URL.
    const legacy = await callHandler({
      url: "/rules/redirect/legacy//evil.com",
    });
    expect(legacy.status).toBe(307);
    expect(legacy.headers.location).not.toMatch(/^\/\//);
    expect(legacy.headers.location).toBe("/evil.com");
  });

  it("binary response", async () => {
    const { data } = await callHandler({ url: "/icon.png" }, { binary: true });
    // Check if buffer is a png
    function isBufferPng(buffer: Buffer) {
      return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    }
    expect(isBufferPng(data)).toBe(true);
  });

  it.skipIf(
    // TODO: srvx reverse-compat bug with streaming?
    ctx.preset === "vercel" && ctx.nitro?.options.vercel?.entryFormat === "node"
  )("render JSX", async () => {
    const { data } = await callHandler({ url: "/jsx" });
    expect(data).toMatch(/<h1 class="test".*>Hello JSX!<\/h1>/);
  });

  it("replace", async () => {
    const { data } = await callHandler({ url: "/replace" });
    expect(data).toMatchObject({ window: false });
  });

  it.runIf(ctx.nitro?.options.serveStatic)("handles custom Vary header", async () => {
    // These assets have no compressed copies, so their response does not depend on `Accept-Encoding`
    for (const url of ["/foo.css", "/foo.js"]) {
      for (const acceptEncoding of ["gzip", ""]) {
        const { headers } = await callHandler({
          url,
          headers: { "Accept-Encoding": acceptEncoding },
        });
        if (headers["vary"]) {
          expect(headers["vary"]).toBe("Origin");
        }
      }
    }
  });

  it("handles route rules - headers", async () => {
    const { headers } = await callHandler({ url: "/rules/headers" });
    expect(headers["cache-control"]).toBe("s-maxage=60");
  });

  it("handles route rules - cors", async () => {
    // `cors: true` is handled by h3's `handleCors` (via `h3/rules`). On a
    // simple (non-preflight) request it sets permissive origin/methods/expose
    // headers; `access-control-allow-headers` / `access-control-max-age` are
    // preflight-only and answered on the `OPTIONS` preflight instead.
    const expectedHeaders = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET",
      "access-control-expose-headers": "*",
    };
    const { headers } = await callHandler({ url: "/rules/cors" });
    expect(headers).toMatchObject(expectedHeaders);
  });

  it("applies a single-wildcard rule to an encoded separator", async () => {
    // h3 serves the `/single-headers/[id]` handler on the raw path, so a rule it
    // matches there (`/single-headers/*`) must still apply for
    // `/single-headers/a%2fb` even though it canonicalizes to two segments —
    // canonicalization must not drop rules off the path that is actually served.
    const { status, headers } = await callHandler({
      url: "/single-headers/a%2fb",
    });
    expect(status).toBe(200);
    expect(headers["x-single"]).toBe("single");
  });

  describe("handles route rules - method scoped", () => {
    // `"POST /rules/method-scoped/**"` enables CORS for POST requests only;
    // other methods fall through unaffected.
    it("does not apply the POST-scoped rule to other methods", async () => {
      const { status, headers } = await callHandler({ url: "/rules/method-scoped/page" });
      expect(status).toBe(200);
      expect(headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("applies the POST-scoped rule to matching requests", async () => {
      const { status, headers } = await callHandler({
        url: "/rules/method-scoped/page",
        method: "POST",
      });
      expect(status).toBe(200);
      expect(headers["access-control-allow-origin"]).toBe("*");
    });

    it("applies a GET-scoped redirect to GET requests only", async () => {
      const get = await callHandler({ url: "/rules/method-scoped/redirect" });
      expect(get.status).toBe(307);
      expect(get.headers.location).toBe("/base");

      const post = await callHandler({ url: "/rules/method-scoped/redirect", method: "POST" });
      expect(post.status).toBe(200);
      expect(post.data).toBe("/rules/method-scoped/redirect");
      expect(post.headers.location).toBeUndefined();
    });
  });

  it("handles route rules - allowing overriding", async () => {
    const override = await callHandler({ url: "/rules/nested/override" });
    expect(override.headers.location).toBe("/other");
    expect(override.headers["x-test"]).toBe("test");

    const base = await callHandler({ url: "/rules/nested/base" });
    expect(base.headers.location).toBe("/base");
    expect(base.headers["x-test"]).toBe("test");
  });

  it.skipIf(
    // TODO!
    ctx.preset === "vercel" && ctx.nitro?.options.vercel?.entryFormat === "node" && isWindows
  )("handles custom server assets", async () => {
    const { data: html, status: htmlStatus } = await callHandler({
      url: "/file?filename=index.html",
    });
    expect(htmlStatus).toBe(200);
    expect(html).toContain("<h1>nitro is amazing!</h1>");

    const { data: txtFile, status: txtStatus } = await callHandler({
      url: "/file?filename=test.txt",
    });
    expect(txtStatus).toBe(200);
    expect(txtFile).toContain("this is an asset from a text file from nitro");

    const { data: mdFile, status: mdStatus } = await callHandler({
      url: "/assets/md",
    });
    expect(mdStatus).toBe(200);
    expect(mdFile).toContain("# Hello world");
  });

  it.skipIf(ctx.isWorker)(
    "emits files referenced with `new URL(..., import.meta.url)`",
    async () => {
      const { data, status } = await callHandler({ url: "/asset-url" });
      expect(status).toBe(200);
      expect(data.file).toMatch(/^test-.+\.txt$/);
      expect(data.text).toContain("this is an asset from a text file from nitro");
      expect(data.same).toBe(true);
      expect(data.source).toBe('new URL("../files/test.txt", import.meta.url)');
    }
  );

  describe("scanned files", () => {
    it("Allow having extra method in file name", async () => {
      expect((await callHandler({ url: "/api/methods/get" })).data).toBe("get");
      expect((await callHandler({ url: "/api/methods/foo.get" })).data).toBe("foo.get");
    });

    it("Matches the QUERY method suffix", async () => {
      expect((await callHandler({ url: "/api/methods/search", method: "QUERY" })).data).toBe(
        "query"
      );
      expect((await callHandler({ url: "/api/methods/search" })).data).toBe("get");
    });

    it("Falls back to the GET route for HEAD requests", async () => {
      const fallback = await callHandler({ url: "/api/methods/search", method: "HEAD" });
      expect(fallback.status).toBe(200);
      expect(fallback.data || "").toBe("");
      const get = await callHandler({ url: "/api/methods/head" });
      expect(get.headers["x-handler"]).toBe("get");
      const head = await callHandler({ url: "/api/methods/head", method: "HEAD" });
      expect(head.headers["x-handler"]).toBe("head");
    });

    it("Does not answer HEAD requests with `head: false` GET routes (config)", async () => {
      const get = await callHandler({ url: "/api/methods/no-head" });
      expect(get.status).toBe(200);
      expect(get.headers["x-handler"]).toBe("get");
      const head = await callHandler({ url: "/api/methods/no-head", method: "HEAD" });
      expect(head.status).not.toBe(200);
      expect(head.headers["x-handler"]).toBeUndefined();
    });

    it("Runs GET-scoped middleware for HEAD requests", async () => {
      for (const method of ["GET", "HEAD"]) {
        const denied = await callHandler({ url: "/api/methods/guarded", method });
        expect(denied.status, method).toBe(401);
        expect(denied.headers["x-handler"], method).toBeUndefined();
        const allowed = await callHandler({
          url: "/api/methods/guarded",
          method,
          headers: { authorization: "token" },
        });
        expect(allowed.status, method).toBe(200);
        expect(allowed.headers["x-handler"], method).toBe("get");
      }
    });
  });

  describe.skipIf(ctx.preset === "cloudflare-worker")("wasm", () => {
    it("dynamic import wasm", async () => {
      expect((await callHandler({ url: "/wasm/dynamic-import" })).data).toBe("2+3=5");
    });

    it("static import wasm", async () => {
      expect((await callHandler({ url: "/wasm/static-import" })).data).toBe("2+3=5");
    });
  });

  describe.skipIf(
    isWindows ||
      !ctx.nitro!.options.node ||
      ctx.isLambda ||
      ctx.isWorker ||
      ["bun", "deno-server", "netlify", "netlify-legacy"].includes(ctx.preset)
  )("Database", () => {
    it("works", async () => {
      const { data } = await callHandler({ url: "/api/db" });
      expect(data).toMatchObject({
        rows: [
          {
            id: "1001",
            firstName: "John",
            lastName: "Doe",
            email: "",
          },
        ],
      });
    });
  });

  describe("Environment specific routes", () => {
    it("filters based on dev|prod", async () => {
      const { data } = await callHandler({ url: "/env" });
      expect(data).toBe(ctx.isDev ? "dev env" : "prod env");
    });
  });
}
