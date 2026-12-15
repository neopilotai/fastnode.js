import { resolve } from "pathe";
import type { Nitro } from "nitro/types";
import { build } from "../build/build.ts";
import { resolveRolldown } from "../build/rolldown/_import.ts";
import { viteDepPaths } from "../build/vite/_import.ts";
import { EnvServer } from "env-runner";

/** Builder of the prerenderer: `vite` builds use `rolldown` when installed, or run the sources. */
export function prerenderBuilder(nitro: Nitro): Nitro["options"]["builder"] {
  if (nitro.options.builder === "vite") {
    return resolveRolldown(nitro.options.rootDir, { paths: viteDepPaths(nitro) })
      ? "rolldown"
      : false;
  }
  return nitro.options.builder;
}

export async function startPrerenderer(nitroRenderer: Nitro): Promise<EnvServer> {
  const prerenderer = await createPrerenderer(nitroRenderer);
  // `fetch()` gives up on the worker after ~3s, so wait until it is ready before rendering
  // routes (allowing slow cold imports up to 60s). A worker failing to start closes its runner,
  // which fails the build right away.
  let onClose: ((runner: unknown, cause?: unknown) => void) | undefined;
  try {
    await Promise.race([
      prerenderer.waitForReady(60_000),
      new Promise<never>((_resolve, reject) => {
        onClose = (_runner, cause) =>
          reject(cause ?? new Error("Prerender worker closed before becoming ready"));
        prerenderer.onClose(onClose);
      }),
    ]);
  } catch (error) {
    await prerenderer.close();
    throw error;
  } finally {
    prerenderer.offClose(onClose!);
  }
  return prerenderer;
}

async function createPrerenderer(nitroRenderer: Nitro): Promise<EnvServer> {
  if (nitroRenderer.options.builder === false) {
    const { startUnbundledPrerenderer } = await import("../build/unbundled/prerender.ts");
    return startUnbundledPrerenderer(nitroRenderer);
  }

  await build(nitroRenderer);

  // Import renderer entry
  const serverFilename =
    typeof nitroRenderer.options.rollupConfig?.output?.entryFileNames === "string"
      ? nitroRenderer.options.rollupConfig.output.entryFileNames
      : "index.mjs";
  const serverEntrypoint = resolve(nitroRenderer.options.output.serverDir, serverFilename);

  return new EnvServer({
    runner: "node-worker",
    entry: serverEntrypoint,
  }).start();
}
