import { promises as fsp } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isBun } from "std-env";
import { resolve, join, dirname } from "pathe";
import type { CallHandler, Context } from "../tests.ts";

export function errorsSuite(ctx: Context, callHandler: CallHandler) {
  describe("errors", () => {
    it("captures errors", async () => {
      await callHandler({ url: "/errors/throw" });
      const { data } = await callHandler({ url: "/errors/captured" });
      const allErrorMessages = (data.allErrors || []).map((entry: any) => entry.message);
      expect(allErrorMessages).to.includes("Handled error");
    });

    it.skipIf(
      !ctx.nitro!.options.node ||
        // TODO: Investigate
        ctx.preset === "bun" ||
        ctx.preset === "deno-server" ||
        ctx.preset === "nitro-dev"
    )("sourcemap works", async () => {
      const { data } = await callHandler({ url: "/errors/stack" });
      // Mapped through the `transform` hook of `fixture:sourcemap` (adding lines). Bun has no
      // input source maps, so `transform` hooks do not update them with the `bun` builder.
      const line = ctx.nitro!.options.builder === "bun" ? "" : ":3:";
      expect(data.stack).toMatch(`test/fixture/server/routes/errors/stack.ts${line}`);
    });

    it.skipIf(
      ctx.isDev ||
        ctx.nitro!.options.static ||
        // TODO: `__vite-optional-peer-dep:*` sources of Vite
        ctx.nitro!.options.builder === "vite"
    )("sourcemaps only reference existing files or virtual modules", async () => {
      const serverDir = ctx.nitro!.options.output.serverDir;
      const files = await fsp.readdir(serverDir, { recursive: true });
      const missing: string[] = [];
      for (const file of files.filter((file) => file.endsWith(".map"))) {
        const map = JSON.parse(await fsp.readFile(join(serverDir, file), "utf8"));
        for (const [index, source] of (map.sources as string[]).entries()) {
          if (!source || /^(?:virtual:|\0)/.test(source) || map.sourcesContent?.[index] != null) {
            continue;
          }
          const path = resolve(serverDir, dirname(file), source);
          if (!(await fsp.stat(path).catch(() => undefined))) {
            missing.push(`${file}: ${source}`);
          }
        }
      }
      expect(missing).toEqual([]);
    });

    for (const errorType of ["handled", "unhandled"]) {
      it(`applies event.res.errHeaders (${errorType})`, async () => {
        const consoleErrorMock = vi.spyOn(console, "error").mockImplementation(() => {});
        let res;
        try {
          res = await callHandler({
            url: `/errors/err-headers?${errorType}`,
            headers: { Accept: "application/json" },
          });
        } finally {
          consoleErrorMock.mockRestore();
        }
        expect(res.status).toBe(errorType === "handled" ? 403 : 500);
        expect(res.headers["x-err-header"]).toBe("err-value");
        expect(res.headers["set-cookie"]).toMatchObject(["err=1; Path=/"]);
        expect(res.headers["x-success-only"]).toBeUndefined();
      });
    }

    for (const errorAction of ["throw", "return"]) {
      it(`handled errors (${errorAction})`, async () => {
        const res = await callHandler({ url: `/errors/throw?handled&action=${errorAction}` });
        expect(res).toMatchObject({
          status: 503,
          // Bun.serve (also behind the dev server on Bun) drops custom status text: https://github.com/oven-sh/bun/issues/13817
          statusText:
            /deno|bun/.test(ctx.preset) || (ctx.isDev && isBun)
              ? "Service Unavailable"
              : /aws/.test(ctx.preset)
                ? ""
                : "Custom Status Text",
          headers: {
            "content-type": "application/json; charset=utf-8",
            "x-custom-error": "custom-value",
          },
          data: {
            error: true,
            status: 503,
            statusText: "Custom Status Text",
            message: "Handled error",
            data: { custom: "data" },
            custom: "body",
          },
        });
      });

      it(`unhandled errors (${errorAction})`, async () => {
        const stderrMock = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
        const consoleErrorMock = vi.spyOn(console, "error").mockImplementation(() => {});
        let res;
        try {
          res = await callHandler({
            url: `/errors/throw?unhandled&action=${errorAction}`,
            headers: { Accept: "application/json" },
          });
        } finally {
          stderrMock.mockRestore();
          consoleErrorMock.mockRestore();
        }
        // TODO
        // expect(consoleErrorMock).toHaveBeenCalledExactlyOnceWith(
        //   expect.stringContaining("Unhandled error")
        // );
        if (!ctx.isDev) {
          // Prod
          expect(res).toMatchObject({
            status: 500,
            headers: {
              "content-type": "application/json; charset=utf-8",
            },
            data: {
              error: true,
              unhandled: true,
              status: 500,
            },
          });
        } else {
          // Dev
          expect(res).toMatchObject({
            status: 500,
            headers: {
              "content-type": "application/json; charset=utf-8",
            },
            data: {
              error: true,
              unhandled: true,
              status: 500,
              message: "HTTPError",
              stack: expect.arrayContaining(["Unhandled error"]),
            },
          });
        }
      });
    }
  });
}
