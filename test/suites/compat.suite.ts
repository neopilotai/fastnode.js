import { expect, it } from "vitest";
import { resolve, join } from "pathe";
import { build } from "nitro/builder";
import type { CallHandler, Context } from "../tests.ts";

export function compatSuite(ctx: Context, callHandler: CallHandler) {
  it("applies `buildPlugins`", async () => {
    const res = await callHandler({ url: "/build-plugins" });
    expect(res.data).toEqual({ message: "Hello from build plugin!", transform: "transformed" });
  });

  // TODO
  it.todo("Handle 405 method not allowed", async () => {
    const res = await callHandler({ url: "/api/upload" });
    expect(res.status).toBe(405);
  });

  it("resolves utils from server/utils", async () => {
    const res = await callHandler({ url: "/imports" });
    expect(res.data).toMatchObject({
      testUtil: 123,
      testNestedUtil: 1234 + 12_345,
    });
  });

  it.skipIf(ctx.preset === "deno-server")("resolve module version conflicts", async () => {
    const { data } = await callHandler({ url: "/modules" });
    expect(data).toMatchObject({
      depA: "@fixture/nitro-lib@1.0.0+@fixture/nested-lib@1.0.0",
      depB: "@fixture/nitro-lib@2.0.1+@fixture/nested-lib@2.0.1",
      depLib: "@fixture/nitro-lib@2.0.0+@fixture/nested-lib@2.0.0",
      subpathLib: "@fixture/nitro-lib@2.0.0",
      extraUtils: "@fixture/nitro-utils/extra",
      cjsRequirer: "@fixture/nitro-native-mock",
      bundledDep: "@fixture/nitro-lib@3.0.0",
      cjsNestedRequirer: "@fixture/nitro-lib@4.0.0",
      cjsShadowedRequirer: "@fixture/nitro-lib@5.0.0",
    });
  });

  it("inlines bundler-only ESM in packages without `type: module`", async () => {
    const { data } = await callHandler({ url: "/bundler-esm" });
    expect(data).toBe("@fixture/nitro-bundler-esm");
  });

  it("requires builtins from bundled CommonJS", async () => {
    const { data } = await callHandler({ url: "/cjs-builtins" });
    expect(data).toBe("ok");
  });

  it("externalizes a traced package's root export by its bare name", async () => {
    const { data } = await callHandler({ url: "/traced-root-export" });
    expect(data).toBe("@fixture/nitro-root-export");
  });

  it("raw imports", async () => {
    const { data } = await callHandler({ url: "/raw" });
    expect(data).toMatchObject({
      sql: "--",
      sqlts: "--",
      json: { isString: true, text: '{\n  "foo": "bar"\n}' },
      // Virtual modules are inlined from their rendered source, not read from disk
      virtual: { isString: true, hasFlag: true, isUint8Array: true, bytesHaveFlag: true },
    });
  });

  it("import attributes (bytes and text)", async () => {
    const textAsset = "this is an asset from a text file from nitro";
    const { data } = await callHandler({ url: "/import-attributes" });
    expect(data).toMatchObject({
      bin: {
        isUint8Array: true,
        bytes: Array.from({ length: 256 }, (_, i) => i).join(","),
      },
      sql: { isUint8Array: true, text: "--" },
      json: { isString: true, text: '{\n  "foo": "bar"\n}' },
      txtBytes: { isUint8Array: true, text: textAsset },
      txt: { isString: true, text: textAsset },
      replacements: {
        isString: true,
        text: "This file must keep import.meta.dev, import.meta.preset and import.meta.baseURL verbatim.",
      },
      reexported: {
        isString: true,
        text: textAsset,
        isUint8Array: true,
        bytesText: textAsset,
      },
      // Source files imported as text keep their contents (attribute syntax is not rewritten)
      source: { verbatim: true, rewritten: false },
      commented: { isString: true, text: textAsset },
    });
  });

  it.skipIf(
    process.env.OFFLINE /* connect */ ||
      ["cloudflare-worker", "cloudflare-module-legacy"].includes(ctx.preset)
  )("nodejs compatibility", async () => {
    const { data, status } = await callHandler({ url: "/node-compat" });
    expect(status).toBe(200);
    for (const key in data) {
      if (ctx.preset === "deno-server" && key === "globals:BroadcastChannel") {
        continue; // unstable API
      }
      if (
        ctx.preset.includes("cloudflare") &&
        key.startsWith("globals:") &&
        ["rolldown", "rspack", "bun"].includes(ctx.nitro!.options.builder as string)
      ) {
        continue;
      }
      expect(data[key], key).toBe(true);
    }
  });
}
