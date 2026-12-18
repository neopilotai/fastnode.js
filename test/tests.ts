import { promises as fsp } from "node:fs";
import { Server, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { formatDate } from "compatx";
import type { DateString } from "compatx";
import { defu } from "defu";
import destr from "destr";
import { fileURLToPath } from "mlly";
import {
  build,
  copyPublicAssets,
  createDevServer,
  createNitro,
  prepare,
  prerender,
} from "nitro/builder";
import type { Nitro, NitroConfig } from "nitro/types";
import { join, resolve } from "pathe";
import { afterAll, beforeAll, describe, it } from "vitest";
import { cloneFixtureDir, workerTmpDir } from "./_fixture.ts";
import { compatSuite } from "./suites/compat.suite.ts";
import { errorsSuite } from "./suites/errors.suite.ts";
import { httpSuite } from "./suites/http.suite.ts";
import { routingSuite } from "./suites/routing.suite.ts";
import { runtimeSuite } from "./suites/runtime.suite.ts";
import { staticSuite } from "./suites/static.suite.ts";
import { storageSuite } from "./suites/storage.suite.ts";
import { getEngineEnv } from "../src/config/env.ts";

export interface Context {
  preset: string;
  nitro?: Nitro;
  rootDir: string;
  outDir: string;
  fetch: (url: string, opts?: RequestInit) => Promise<any>;
  server?: { url: string; close: () => Promise<void> };
  isDev: boolean;
  isWorker: boolean;
  isLambda: boolean;
  env: Record<string, string>;
  lambdaV1?: boolean;
  // [key: string]: unknown;
}

// https://github.com/nitrojs/nitro/pull/1240
export const describeIf = (condition: boolean, title: string, factory: () => any) =>
  condition
    ? describe(title, factory)
    : describe(title, () => {
        it.skip("skipped", () => {
          // Ignore
        });
      });

export const fixtureDir = fileURLToPath(new URL("fixture", import.meta.url).href);

export const getPresetTmpDir = (preset: string) => {
  if (preset.startsWith("cloudflare")) {
    return workerTmpDir(preset);
  }

  return resolve(getEngineEnv().NITRO_TEST_TMP_DIR || join(tmpdir(), "nitro-tests"), preset);
};

export async function setupTest(
  preset: string,
  opts: {
    config?: NitroConfig;
    compatibilityDate?: DateString;
    outDirSuffix?: string;
  } = {}
) {
  const presetTmpDir = getPresetTmpDir(preset + (opts.outDirSuffix || ""));

  await fsp.rm(presetTmpDir, { recursive: true }).catch(() => {
    // Ignore
  });
  await fsp.mkdir(presetTmpDir, { recursive: true });

  // Clone the shared fixture into a per-worker directory so parallel test
  // files never mutate `test/fixture` in place
  const rootDir = await cloneFixtureDir(fixtureDir);

  const ctx: Context = {
    preset,
    isDev: preset === "nitro-dev",
    isWorker: [
      "cloudflare-worker",
      "cloudflare-module",
      "cloudflare-module-legacy",
      "cloudflare-pages",
      "netlify-edge",
    ].includes(preset),
    isLambda: ["aws-lambda", "netlify-legacy"].includes(preset),
    rootDir,
    outDir: resolve(rootDir, presetTmpDir, ".output"),
    env: {
      NITRO_HELLO: "world",
      CUSTOM_HELLO_THERE: "general",
      SECRET: "secret",
      APP_DOMAIN: "test.com",
      NITRO_DYNAMIC: "from-env",
    },
    fetch: (url, opts) =>
      fetch(new URL(url, ctx.server!.url), {
        redirect: "manual",
        ...(opts as any),
      }),
  };

  // Set environment variables for process compatible presets
  for (const [name, value] of Object.entries(ctx.env)) {
    getEngineEnv()[name] = value;
  }

  const config = defu(opts.config, {
    preset: ctx.preset,
    dev: ctx.isDev,
    rootDir: ctx.rootDir,
    runtimeConfig: {
      nitro: {
        envPrefix: "CUSTOM_",
      },
      hello: "",
      helloThere: "",
    },
    buildDir: resolve(rootDir, presetTmpDir, ".nitro"),
    serveStatic: !ctx.isDev && !ctx.isWorker,
    output: {
      dir: ctx.outDir,
    },
  });
  const nitro = (ctx.nitro = await createNitro(config, {
    compatibilityDate: opts.compatibilityDate || formatDate(new Date()),
  }));

  // Isolate the default sqlite database per preset build (defaults to `<cwd>/.data/db.sqlite`),
  // otherwise parallel test files race on the same file ("database is locked").
  const defaultDatabase = nitro.options.database?.default;
  if (defaultDatabase?.connector === "sqlite" && !defaultDatabase.options?.path) {
    defaultDatabase.options = {
      ...defaultDatabase.options,
      path: resolve(presetTmpDir, ".data/db.sqlite"),
    };
  }

  if (ctx.isDev) {
    // Setup development server
    const devServer = createDevServer(ctx.nitro);
    const server = await devServer.listen({ port: 0 });
    ctx.server = {
      url: server.url!,
      close: () => server.close(),
    };
    await prepare(ctx.nitro);
    const ready = new Promise<void>((resolve) => {
      ctx.nitro!.hooks.hook("dev:reload", () => resolve());
    });
    await build(ctx.nitro);
    await ready;
  } else {
    // Production build
    await prepare(nitro);
    await copyPublicAssets(nitro);
    await prerender(nitro);
    await build(nitro);
  }

  afterAll(async () => {
    if (ctx.server) {
      await ctx.server.close();
    }
    if (ctx.nitro) {
      await ctx.nitro.close();
    }
  });

  return ctx;
}

export async function startServer(ctx: Context, handle: RequestListener) {
  const server = new Server(handle);
  await new Promise<void>((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, () => resolve());
  });
  const port = (server.address() as any).port;
  ctx.server = {
    url: `http://localhost:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) return reject(err);
          resolve();
        });
      }),
  };
}

export type TestHandlerResult = {
  data: any;
  status: number;
  statusText?: string;
  headers: Record<string, string | string[]>;
};
type TestHandler = (options: any) => Promise<TestHandlerResult | Response>;

export type CallHandler = (
  options: any,
  callOpts?: { binary?: boolean }
) => Promise<TestHandlerResult>;

export function testNitro(
  ctx: Context,
  getHandler: () => TestHandler | Promise<TestHandler>,
  additionalTests?: (
    ctx: Context,
    callHandler: (options: any) => Promise<TestHandlerResult>
  ) => void
) {
  let _handler: TestHandler;

  async function callHandler(
    options: any,
    callOpts: { binary?: boolean } = {}
  ): Promise<TestHandlerResult> {
    const result = await _handler(options);
    if (
      !(result instanceof Response) &&
      !["Response", "_Response"].includes(result.constructor.name)
    ) {
      throw new TypeError("Expected Response");
    }

    const headers: Record<string, string | string[]> = {};
    for (const [key, value] of (result as Response).headers.entries()) {
      if (headers[key]) {
        if (!Array.isArray(headers[key])) {
          headers[key] = [headers[key] as string];
        }
        if (Array.isArray(value)) {
          (headers[key] as string[]).push(...value);
        } else {
          (headers[key] as string[]).push(value);
        }
      } else {
        headers[key] = value;
      }
    }
    headers["set-cookie"] = (result as Response).headers.getSetCookie();
    if (headers["set-cookie"].length === 0) {
      delete headers["set-cookie"];
    }

    return {
      data: callOpts.binary
        ? Buffer.from(await (result as Response).arrayBuffer())
        : destr(await (result as Response).text()),
      status: result.status,
      statusText: result.statusText,
      headers,
    };
  }

  beforeAll(async () => {
    _handler = await getHandler();
  }, 25_000);

  httpSuite(ctx, callHandler);
  routingSuite(ctx, callHandler);
  staticSuite(ctx, callHandler);
  compatSuite(ctx, callHandler);
  storageSuite(ctx, callHandler);

  if (additionalTests) {
    additionalTests(ctx, callHandler);
  }

  runtimeSuite(ctx, callHandler);
  errorsSuite(ctx, callHandler);
}
