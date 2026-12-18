import { describe, expect, it } from "vitest";
import { isWindows } from "std-env";
import type { CallHandler, Context } from "../tests.ts";

export function storageSuite(ctx: Context, callHandler: CallHandler) {
  it("useKV (with base)", { retry: 5 }, async () => {
    const putRes = await callHandler({
      url: "/api/storage/item?key=test:hello",
      method: "PUT",
      body: `"world"`,
    });
    expect(putRes.data).toBe("world");

    expect(
      (
        await callHandler({
          url: "/api/storage/item?key=:",
        })
      ).data
    ).toMatchObject(["test:hello"]);

    expect(
      (
        await callHandler({
          url: "/api/storage/item?base=test&key=:",
        })
      ).data
    ).toMatchObject(["hello"]);

    expect(
      (
        await callHandler({
          url: "/api/storage/item?base=test&key=hello",
        })
      ).data
    ).toBe("world");

    expect((await callHandler({ url: "/api/storage/legacy?base=test&key=hello" })).data).toBe(
      "world"
    );
  });

  describe("cache", () => {
    it.skipIf(isWindows && ctx.preset === "nitro-dev")(
      "should setItem before returning response the first time",
      async () => {
        const {
          data: { timestamp },
        } = await callHandler({ url: "/api/cached" });

        // TODO
        // expect(eventContextCache?.options.swr).toBe(true);

        const calls = await Promise.all([
          callHandler({ url: "/api/cached" }),
          callHandler({ url: "/api/cached" }),
          callHandler({ url: "/api/cached" }),
        ]);

        for (const call of calls) {
          expect(call.data.timestamp).toBe(timestamp);
          // TODO
          // expect(call.data.eventContextCache.options.swr).toBe(true);
        }
      }
    );
  });
}
