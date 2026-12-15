import type { Plugin as VitePlugin } from "vite";
import type { NitroPluginContext } from "./types.ts";
import { prepare } from "../../builder.ts";
import { debug } from "./_plugin-utils.ts";

export function nitroRootOutDir(): VitePlugin {
  // From the user config: Vite resolves an explicit `dist` to the same value as its default
  let userOutDir: string | undefined;
  return {
    name: "nitro:root-outdir",
    sharedDuringBuild: true,
    apply: "build",

    config(userConfig) {
      userOutDir = userConfig.build?.outDir;
    },

    // Plugins read the root `build.outDir` (e.g. UnoCSS), not the one of the client environment.
    // Set after the environments are resolved, as they would inherit it from the root, and before
    // the `configResolved` hook of plugins listed before Nitro.
    configResolved: {
      order: "pre",
      handler(config) {
        // Kept when set by the user or by a plugin (also one listed after Nitro)
        if (!userOutDir && config.build.outDir === "dist") {
          config.build.outDir = config.environments.client.build.outDir;
        }
      },
    },
  };
}

export function nitroPrepare(ctx: NitroPluginContext): VitePlugin {
  return {
    name: "nitro:prepare",
    sharedDuringBuild: true,
    applyToEnvironment: (env) => env.name === "nitro",

    buildApp: {
      // Clean the output directory before any environment is built
      order: "pre",
      async handler() {
        debug("[prepare] Preparing output directory");
        const nitro = ctx.nitro!;
        await prepare(nitro, {
          generatedAssetDirs: ctx._publicDistDir ? [ctx._publicDistDir] : [],
        });
      },
    },
  };
}
