import { describe, expect, it } from "vitest";
import { isBun } from "std-env";
import { build } from "nitro/builder";
import { Server } from "node:http";
import type { CallHandler, Context } from "../tests.ts";

export function httpSuite(ctx: Context, callHandler: CallHandler) {
  it("Server entry works", async () => {
    const { data, headers } = await callHandler({ url: "/" });
    expect(data).toBe("server entry works!");
    expect(headers["x-test"]).toBe("test");
  });

  it("async plugins are awaited before handling requests", async () => {
    const { headers } = await callHandler({ url: "/" });
    expect(headers["x-async-plugin"]).toBe("async plugin works!");
  });

  it("server entry middleware and plugins are not passed to srvx", async () => {
    const { data, headers } = await callHandler({ url: "/srvx-middleware" });
    expect(data).not.toBe("server entry middleware works!");
    expect(headers["x-srvx-plugin"]).toBeUndefined();
  });

  it("global Response is srvx FastResponse in Node.js", async () => {
    const { data, headers } = await callHandler({ url: "/fast-response" });
    expect(data).toBe("fast response");
    expect(headers["x-init"]).toBe("1");
    expect(JSON.parse(headers["x-fast-response"] as string)).toEqual({
      // srvx `FastResponse` is the native `Response` outside of Node.js
      fast:
        ctx.nitro!.options.node &&
        !["bun", "deno-server", "standard"].includes(ctx.preset) &&
        !ctx.nitro!.options.exportConditions?.includes("bun"),
      statics: true,
      subclass: true,
    });
  });

  // On Bun, the dev worker closes the socket and the dev proxy responds with 500 instead of 413
  // https://github.com/unjs/env-runner/issues/97
  it.runIf(["bun", "deno-server", "nitro-dev"].includes(ctx.preset) && !(ctx.isDev && isBun))(
    "Server entry options are passed to srvx",
    async () => {
      const small = await callHandler({
        url: "/api/body-size",
        method: "POST",
        body: "x".repeat(1024),
      });
      expect(small.data).toEqual({ length: 1024 });
      const large = await callHandler({
        url: "/api/body-size",
        method: "POST",
        body: "x".repeat(128 * 1024),
      });
      expect(large.status).toBe(413);
    }
  );

  it("middleware runs in order: route rules, global, routed, then the route handler", async () => {
    const { data, headers } = await callHandler({ url: "/api/middleware-order" });
    // `rules` is recorded by the global middleware when `event.context.routeRules`
    // is already populated, i.e. route rules resolved before it ran.
    expect(data).toEqual(["rules", "global", "routed"]);
    expect(headers["x-test"]).toBe("test");
  });

  it("routed middleware receive the matched route params", async () => {
    const { data } = await callHandler({ url: "/api/middleware-params/123" });
    expect(data).toEqual({ middlewareParams: { id: "123" } });
  });

  it("global middleware runs before cached (`swr`) route handlers", async () => {
    const url = "/rules/swr/middleware-order";
    // miss, then hits: the middleware must run each time, and the header it
    // sets must not be stored in the shared cache entry
    const miss = await callHandler({ url, headers: { "x-echo": "a" } });
    expect(miss.data).toEqual(["rules", "global", "routed"]);
    expect(miss.headers["x-echo"]).toBe("a");
    const hit = await callHandler({ url, headers: { "x-echo": "b" } });
    expect(hit.data).toEqual(["rules", "global", "routed"]);
    expect(hit.headers["x-echo"]).toBe("b");
    const anonymous = await callHandler({ url });
    expect(anonymous.headers["x-echo"]).toBeUndefined();
  });

  it("global and routed middleware run for non-GET requests to cached (`swr`) routes", async () => {
    const { data } = await callHandler({ url: "/rules/swr/middleware-order", method: "POST" });
    expect(data).toEqual(["rules", "global", "routed"]);
  });

  it("keeps middleware headers out of `defineCachedHandler` cache entries", async () => {
    const url = "/api/cached-middleware";
    const miss = await callHandler({ url, headers: { "x-echo": "a" } });
    expect(miss.data).toBe("cached");
    expect(miss.headers["x-echo"]).toBe("a");
    const hit = await callHandler({ url, headers: { "x-echo": "b" } });
    expect(hit.headers["x-echo"]).toBe("b");
    const anonymous = await callHandler({ url });
    expect(anonymous.headers["x-echo"]).toBeUndefined();
  });

  it("API Works", async () => {
    const { data: helloData } = await callHandler({ url: "/api/hello" });
    expect(helloData).to.toMatchObject({ message: "Hello API" });

    if (ctx.nitro?.options.serveStatic) {
      // /api/hey is expected to be prerendered
      const { data: heyData } = await callHandler({ url: "/api/hey" });
      expect(heyData).to.have.string("Hey API");
    }

    const { data: kebabData } = await callHandler({ url: "/api/kebab" });
    expect(kebabData).to.have.string("hello-world");

    const { data: paramsData } = await callHandler({
      url: "/api/param/test_param",
    });
    expect(paramsData).toBe("test_param");

    const { data: paramsData2 } = await callHandler({
      url: "/api/wildcard/foo/bar/baz",
    });
    expect(paramsData2).toBe("foo/bar/baz");
  });

  it("shows 404 for /build/non-file", async () => {
    const { status, headers } = await callHandler({ url: "/build/non-file" });
    expect(status).toBe(404);
    // The dev server serves public asset dirs itself, without route rules
    if (!ctx.isDev) {
      expect(headers["cache-control"]).toBe("no-store");
    }
  });

  it("runtime proxy", async () => {
    const { data } = await callHandler({
      url: "/api/proxy?foo=bar",
      headers: {
        "x-test": "foobar",
      },
    });
    expect(data.url).toBe("/api/echo?foo=bar");
    if (!(ctx.preset === "vercel" && ctx.nitro?.options.vercel?.entryFormat === "node")) {
      // TODO: Investigate why headers are missing in this case
      expect(data.headers["x-test"]).toBe("foobar");
    }
  });

  it("runtime proxy collapses leading slashes after wildcard prefix", async () => {
    // Regression test for GHSA-9phm-9p8f-hw5m: a leading `//` after the
    // wildcard prefix must not be forwarded verbatim to the upstream.
    const { data } = await callHandler({
      url: "/rules/proxy/legacy//evil.com",
    });
    expect(data).toBe("evil.com");
  });

  it("runtime proxy keeps an encoded separator opaque for the upstream", async () => {
    // Regression: an opaque `%2f` inside a segment is a single path segment for
    // the in-scope request and must be forwarded encoded — not decoded into a
    // real separator (which would change the resource the upstream resolves).
    const { data } = await callHandler({
      url: "/rules/proxy/legacy/a%2fb",
    });
    expect(data).toBe("a%2fb");
  });

  it("external proxy", async () => {
    const { data, headers, status } = await callHandler({
      url: "/cdn/npm/bootstrap@5.3.8/dist/js/bootstrap.min.js",
    });
    expect(status).toBe(200);
    expect(headers["etag"]).toMatch(/W\/".+"/);
    expect(data).toContain("Bootstrap");
  });

  it.skipIf(ctx.preset === "bun" /* TODO */)("stream", async () => {
    const { data } = await callHandler({
      url: "/stream",
    });
    expect(data).toBe("nitroisawesome");
  });

  describe("headers", () => {
    it("handles headers correctly", async () => {
      const { headers } = await callHandler({ url: "/api/headers" });
      expect(headers["x-foo"]).toBe("bar");
      expect(headers["x-array"]).toMatch(/^foo,\s?bar$/);
      const expectedCookies: string | string[] = [
        "foo=bar",
        "bar=baz",
        "test=value; Path=/",
        "test2=value; Path=/",
      ];
      expect(headers["set-cookie"]).toMatchObject(expectedCookies);
    });
  });
}
