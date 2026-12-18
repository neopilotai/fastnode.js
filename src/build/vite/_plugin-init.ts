import type { ConfigEnv, UserConfig, Plugin as VitePlugin } from "vite";
import type { NitroPluginContext } from "./types.ts";
import { resolve } from "pathe";
import { createNitro } from "../../builder.ts";
import { installModules } from "../../core/module.ts";
import { getBundlerConfig } from "./bundler.ts";
import { initEnvRunner, closeEnvRunner } from "./env.ts";
import { mergeConfig } from "../../config/_merge.ts";
import { NitroDefaults } from "../../config/defaults.ts";
import { prettyPath } from "../../utils/fs.ts";
import { NitroDevApp } from "../../dev/app.ts";
import type { NitroConfig } from "nitro/types";
import { viteServiceLoader } from "./services.ts";
import { checkServerEntry, findSSREntry } from "../services.ts";
import { resolveServiceEntry, resolveServices } from "../../config/resolvers/services.ts";
import { setRunningVite } from "./_import.ts";
import { isVitest } from "./vitest.ts";
import {
  applyInlineViteOptions,
  checkViteVersion,
  debug,
  flattenPlugins,
  getEntry,
  getPathBase,
  nitroEnvAliases,
  useNitro,
} from "./_plugin-utils.ts";
import { getEngineEnv } from "../../config/env.ts";

export function nitroInit(ctx: NitroPluginContext): VitePlugin {
  return {
    name: "nitro:init",
    sharedDuringBuild: true,
    apply: (_config, configEnv) => !configEnv.isPreview,

    async config(config, configEnv) {
      ctx._isRolldown = !!(this.meta as Record<string, string>).rolldownVersion;
      if (!ctx._initialized) {
        debug("[init] Initializing nitro");
        ctx._initialized = true;
        ctx._isVitest = isVitest(config);
        await setupNitroContext(ctx, configEnv, config);
      }
    },

    async configResolved(config) {
      setRunningVite(useNitro(ctx), config);
      // Inline plugins are reused on `server.restart()`
      if (config.command === "serve" && !ctx._viteVersionChecked) {
        ctx._viteVersionChecked = true;
        await checkViteVersion(ctx, this.meta.viteVersion);
      }
      // Vite resolves its plugin list *before* running config hooks, so a plugin added by
      // another plugin's `config` hook is discovered by Nitro but silently ignored by Vite.
      for (const plugin of ctx._pluginModules || []) {
        if (!config.plugins.some((p) => p === plugin || p.nitro === plugin.nitro)) {
          useNitro(ctx).logger.warn(
            `Vite plugin \`${plugin.name}\` registers a Nitro module but is not applied by Vite. ` +
              `Plugins added from a \`config\` hook are ignored by Vite; add it to \`plugins\` instead.`
          );
        }
      }
    },

    applyToEnvironment(env) {
      if (env.name !== "nitro") {
        return;
      }
      const plugins: VitePlugin[] = [];
      if (ctx._nitroEnvAliases?.length) {
        plugins.push(nitroEnvAliases(ctx.bundlerConfig!.base.aliases, ctx._nitroEnvAliases));
      }
      if (ctx.nitro?.options.dev) {
        debug("[init] Adding rollup plugins for dev");
        plugins.push(
          ...((ctx.bundlerConfig?.rolldownConfig?.plugins as VitePlugin[]) ||
            (ctx.bundlerConfig?.rollupConfig?.plugins as VitePlugin[]) ||
            [])
        );
      }
      if (plugins.length > 0) {
        return plugins;
      }
    },
  };
}

async function setupNitroContext(
  ctx: NitroPluginContext,
  configEnv: ConfigEnv,
  userConfig: UserConfig
) {
  // When using `nitro build`, a pre-initialized nitro instance is provided
  const providedNitro = ctx.pluginConfig._nitro;

  // Nitro config overrides
  const nitroConfig: NitroConfig = {
    dev: configEnv.command === "serve",
    builder: "vite",
    rootDir: userConfig.root,
    ...mergeConfig(ctx.pluginConfig, userConfig.nitro),
  };

  // Register Nitro modules from Vite plugins
  ctx._pluginModules = (await flattenPlugins(userConfig, configEnv)).filter((p) => p.nitro);
  const pluginModules = ctx._pluginModules.map((p) => p.nitro!);
  nitroConfig.modules = [...(nitroConfig.modules || []), ...pluginModules];

  // Inline `vite.services` (alias) take precedence over `services` of the config file
  if (nitroConfig.vite?.services) {
    nitroConfig.services = { ...nitroConfig.vite.services, ...nitroConfig.services };
  }

  if (providedNitro) {
    applyInlineViteOptions(providedNitro, nitroConfig);
  }

  // @see https://vite.dev/guide/env-and-mode#env-files
  const dotenvFileNames = [".env", ".env.local"];
  if (configEnv.mode) {
    dotenvFileNames.push(`.env.${configEnv.mode}`, `.env.${configEnv.mode}.local`);
  }

  // Initialize a new Nitro instance (a Vite `base` path is the default base URL)
  // Vitest resets the Vite `base` to `/`, so it is not used there
  const viteBase = ctx._isVitest ? undefined : getPathBase(userConfig.base);
  ctx.nitro =
    providedNitro ||
    (await createNitro(nitroConfig, {
      dotenv: { fileName: dotenvFileNames },
      ...(viteBase && {
        c12: {
          defaults: { ...NitroDefaults, baseURL: getEngineEnv().NITRO_APP_BASE_URL || viteBase },
        },
      }),
    }));

  // Install Vite plugin modules on the provided instance (`nitro build`)
  if (providedNitro && pluginModules.length > 0) {
    providedNitro.options.modules = nitroConfig.modules;
    await installModules(providedNitro, pluginModules);
  }

  // Page template context (the page HTML and the SSR outlet are set by dev and build)
  ctx.nitro._pageTemplate = { context: [{ from: "nitro/vite/runtime", name: "fetchViteEnv" }] };

  // Services (from config, modules and registered server environments) are built by Vite.
  // The `vite.services` alias is merged after modules ran (`services` take precedence).
  const { options } = ctx.nitro;
  options.services = resolveServices(options, { ...options.vite?.services, ...options.services });
  ctx.services = options.services;
  ctx.nitro._serviceLoader = (name) => viteServiceLoader(ctx, name);

  // Config ssr env as a fetchable ssr service
  if (!ctx.services.ssr) {
    const userSsrEnv = userConfig.environments?.ssr;
    // Vitest always defines an `ssr` environment (without an entry) for its own use
    const userSsrInput =
      userSsrEnv?.build?.rolldownOptions?.input ?? userSsrEnv?.build?.rollupOptions?.input;
    if (userSsrEnv === undefined || (ctx._isVitest && !userSsrInput)) {
      const ssrEntry = findSSREntry(ctx.nitro);
      if (ssrEntry) {
        ctx.services.ssr = { entry: ssrEntry };
        ctx.nitro!.logger.info(`Using \`${prettyPath(ssrEntry)}\` as vite ssr entry.`);
      }
    } else {
      const ssrEntry = getEntry(userSsrInput);
      if (typeof ssrEntry === "string") {
        ctx.services.ssr = { entry: resolveServiceEntry(ctx.nitro.options, ssrEntry) };
      }
    }
  }
  checkServerEntry(ctx.nitro);

  // Determine default Vite dist directory
  const publicDistDir = (ctx._publicDistDir =
    userConfig.build?.outDir || resolve(ctx.nitro.options.buildDir, "vite/public"));
  ctx.nitro.options.publicAssets.push({
    dir: publicDistDir,
    maxAge: 0,
    baseURL: "/",
    fallthrough: true,
  });

  // Vitest runs test files in its own Node.js workers, so hooks must not set up another runner
  if (ctx._isVitest) {
    ctx.nitro.options.devServer.runner = "node-worker";
  }

  // Call build:before hook **before resolving rollup config** for compatibility
  await ctx.nitro.hooks.callHook("build:before", ctx.nitro);

  // Resolve common rollup options
  ctx.bundlerConfig = await getBundlerConfig(ctx);

  // Call build:config hook to allow modifying the bundler config
  await ctx.nitro.hooks.callHook(
    "build:config",
    ctx.nitro,
    ctx.bundlerConfig.rollupConfig
      ? { builder: "vite", rollup: ctx.bundlerConfig.rollupConfig }
      : { builder: "vite", rolldown: ctx.bundlerConfig.rolldownConfig! }
  );

  // Attach nitro.fetch to the dev env runner (started lazily, not when resolving config)
  if (ctx.nitro.options.dev && !ctx._isVitest) {
    ctx.nitro.fetch = async (req) => (await initEnvRunner(ctx)).fetch(req);
  }

  // Create dev app
  if (ctx.nitro.options.dev && !ctx._isVitest && !ctx.devApp) {
    ctx.devApp = new NitroDevApp(ctx.nitro);
  }

  // Cleanup resources after close {
  ctx.nitro.hooks.hook("close", async () => {
    await closeEnvRunner(ctx);
  });
}
