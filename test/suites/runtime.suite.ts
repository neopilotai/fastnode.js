import { describe, expect, it } from "vitest";
import { build, prerender } from "nitro/builder";
import type { CallHandler, Context } from "../tests.ts";

export function runtimeSuite(ctx: Context, callHandler: CallHandler) {
  it("config", async () => {
    const { data } = await callHandler({
      url: "/config",
    });
    expect(data).toMatchObject({
      runtimeConfig: {
        dynamic: "from-env",
        url: "https://test.com",
        app: {
          baseURL: "/",
        },
      },
      sharedRuntimeConfig: {
        dynamic: ctx.preset === "cloudflare-module-legacy" ? "initial" : "from-env",
        // url: "https://test.com",
        app: {
          baseURL: "/",
        },
      },
    });
  });

  it("static build flags", async () => {
    const { data } = await callHandler({ url: "/static-flags" });
    expect(data).toMatchObject({
      dev: ctx.isDev,
      envName: ctx.isDev ? "development" : "production",
      preset: ctx.preset,
      prerender: false,
      nitro: true,
      server: true,
      client: false,
      baseURL: "/",
      _asyncContext: true,
      _tasks: true,
    });
  });

  it("event.waitUntil", async () => {
    const res = await callHandler({ url: "/wait-until" });
    expect(res.data).toBe("done");
  });

  describe("async context", () => {
    it.skipIf(!ctx.nitro!.options.node)("works", async () => {
      const { data } = await callHandler({ url: "/context?foo" });
      expect(data).toMatchObject({
        context: {
          path: "/context?foo",
        },
      });
    });
  });

  describe("environment variables", () => {
    it("can load environment variables from runtimeConfig", async () => {
      const { data } = await callHandler({ url: "/config" });
      expect(data.runtimeConfig.hello).toBe("world");
      expect(data.runtimeConfig.helloThere).toBe("general");
      expect(data.runtimeConfig.secret).toBeUndefined();
    });
  });
}
