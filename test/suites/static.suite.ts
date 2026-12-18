import { promises as fsp } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolve } from "pathe";
import { build, prerender } from "nitro/builder";
import { fixtureDir, type CallHandler, type Context } from "../tests.ts";

export function staticSuite(ctx: Context, callHandler: CallHandler) {
  if (ctx.nitro!.options.serveStatic) {
    it("serve static asset /favicon.ico", async () => {
      const { status, headers } = await callHandler({ url: "/favicon.ico" });
      expect(status).toBe(200);
      expect(headers.etag).toBeDefined();
      expect(headers["content-type"]).toBe("image/vnd.microsoft.icon");
    });

    it("serve static asset with a percent sign in its name", async () => {
      const { status, data } = await callHandler({ url: "/100%25.txt" });
      expect(status).toBe(200);
      expect(data).toContain("one hundred percent");
      const nested = await callHandler({ url: "/space%20dir/one%20hundred%25.txt" });
      expect(nested.status).toBe(200);
      expect(nested.data).toContain("percent in a folder with an escape");
    });

    it("serve static asset /build/test.txt", async () => {
      const { status, headers } = await callHandler({ url: "/build/test.txt" });
      expect(status).toBe(200);
      expect(headers.etag).toBe('"7~I4156aMOoaSji9eQRaJ6UwIW9LSWl97AkWQCjw46YrE"');
      expect(headers["content-type"]).toBe("text/plain; charset=utf-8");
    });

    it("serves byte ranges of static assets", async () => {
      const file = await fsp.readFile(resolve(fixtureDir, "public/favicon.ico"));
      const size = file.length;
      const fetchRange = (range: string) =>
        callHandler({ url: "/favicon.ico", headers: { Range: range } }, { binary: true });

      for (const [range, start, end] of [
        ["bytes=0-99", 0, 99],
        ["bytes=-10", size - 10, size - 1],
        [`bytes=${size - 20}-`, size - 20, size - 1],
      ] as const) {
        const { status, headers, data } = await fetchRange(range);
        expect(status).toBe(206);
        expect(headers["accept-ranges"]).toBe("bytes");
        expect(headers["content-range"]).toBe(`bytes ${start}-${end}/${size}`);
        // Bun sends streamed bodies chunked, without `Content-Length`
        if (ctx.preset !== "bun") {
          expect(headers["content-length"]).toBe(String(end - start + 1));
        }
        expect(data).toEqual(file.subarray(start, end + 1));
      }

      const unsatisfiable = await fetchRange(`bytes=${size}-`);
      expect(unsatisfiable.status).toBe(416);
      expect(unsatisfiable.headers["content-range"]).toBe(`bytes */${size}`);

      const full = await callHandler({ url: "/favicon.ico" }, { binary: true });
      expect(full.status).toBe(200);
      expect(full.headers["content-length"]).toBe(String(size));
      expect(full.data).toEqual(file);
    });

    it("evaluates conditional requests for static assets", async () => {
      const url = "/build/test.txt";
      const { headers } = await callHandler({ url });
      const etag = headers.etag as string;
      const lastModified = headers["last-modified"] as string;
      const before = new Date(Date.parse(lastModified) - 1000).toUTCString();
      const after = new Date(Date.parse(lastModified) + 1000).toUTCString();
      const statusOf = async (headers: Record<string, string>) =>
        (await callHandler({ url, headers })).status;

      const notModified = await callHandler({ url, headers: { "If-None-Match": etag } });
      expect(notModified.status).toBe(304);
      expect(notModified.headers.etag).toBe(etag);
      expect(await statusOf({ "If-None-Match": `"stale", W/${etag}` })).toBe(304);
      expect(await statusOf({ "If-None-Match": "*" })).toBe(304);
      expect(await statusOf({ "If-Modified-Since": lastModified })).toBe(304);
      expect(await statusOf({ "If-Modified-Since": before })).toBe(200);
      // `If-Modified-Since` is ignored when `If-None-Match` is present (RFC 9110 13.1.3)
      expect(await statusOf({ "If-None-Match": '"stale"', "If-Modified-Since": after })).toBe(200);

      expect(await statusOf({ "If-Match": etag })).toBe(200);
      expect(await statusOf({ "If-Match": "*" })).toBe(200);
      const failed = await callHandler({ url, headers: { "If-Match": '"stale"' } });
      expect(failed.status).toBe(412);
      expect(failed.headers["cache-control"]).toBe("no-store");
      // `If-Match` needs a strong comparison (RFC 9110 13.1.1)
      expect(await statusOf({ "If-Match": `W/${etag}` })).toBe(412);
      expect(await statusOf({ "If-Unmodified-Since": lastModified })).toBe(200);
      expect(await statusOf({ "If-Unmodified-Since": before })).toBe(412);
      // `If-Unmodified-Since` is ignored when `If-Match` is present (RFC 9110 13.1.4)
      expect(await statusOf({ "If-Match": etag, "If-Unmodified-Since": before })).toBe(200);
      expect(await statusOf({ "If-Match": '"stale"', Range: "bytes=0-1" })).toBe(412);
    });

    it("serves compressed static assets whole for byte range requests", async () => {
      const { status, headers } = await callHandler({
        url: "/_openapi.json",
        headers: { "Accept-Encoding": "br", Range: "bytes=0-9" },
      });
      expect(status).toBe(200);
      expect(headers["content-encoding"]).toBe("br");
      expect(headers["content-range"]).toBeUndefined();
      expect(headers["accept-ranges"]).toBeUndefined();
    });

    // Selection depends on `Accept-Encoding` whatever the request sent (RFC 9110 12.5.5)
    it.each(["br", "gzip;q=0", ""])(
      "varies compressed static assets on Accept-Encoding (%j)",
      async (acceptEncoding) => {
        const { status, headers } = await callHandler({
          url: "/_openapi.json",
          headers: { "Accept-Encoding": acceptEncoding },
        });
        expect(status).toBe(200);
        expect(headers["vary"]).toContain("Accept-Encoding");
      }
    );

    it.runIf(ctx.nitro!.options.prerender.autoSubfolderIndex)(
      "serves a directory index for its directory path",
      async () => {
        for (const url of ["/prerender", "/prerender/"]) {
          const { status, headers } = await callHandler({ url });
          expect(status).toBe(200);
          expect(headers["last-modified"]).toBeDefined();
        }
      }
    );

    it("serve static asset via internal fetch", async () => {
      const { data } = await callHandler({ url: "/fetch-public-asset" });
      expect(data.status).toBe(200);
      expect(data.body).toBe("Works!\n");
    });

    it("stores content-type for prerendered routes", async () => {
      const { data, headers } = await callHandler({
        url: "/api/param/prerender4",
      });
      expect(data).toBe("prerender4");
      expect(headers["content-type"]).toBe("text/plain; custom");
    });
  }

  describe("ignore", () => {
    it("server routes should be ignored", async () => {
      expect((await callHandler({ url: "/api/_ignored" })).status).toBe(404);
      expect((await callHandler({ url: "/_ignored" })).status).toBe(404);
    });

    it.skipIf(ctx.isWorker || ctx.isDev)("public files should be ignored", async () => {
      expect((await callHandler({ url: "/_ignored.txt" })).status).toBe(404);
      expect((await callHandler({ url: "/favicon.ico" })).status).toBe(200);
    });
  });
}
