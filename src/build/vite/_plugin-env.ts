import type { EnvironmentOptions, Plugin as VitePlugin } from "vite";
import type { NitroPluginContext } from "./types.ts";
import { resolve } from "pathe";
import {
  createNitroEnvironment,
  createServiceEnvironment,
  createServiceEnvironments,
} from "./env.ts";
import { useSSRServiceRenderer } from "../services.ts";
import { resolveServiceEntry } from "../../config/resolvers/services.ts";
import { debug, getEntry, useLongerAssetHashes, useNitro } from "./_plugin-utils.ts";

export function nitroEnv(ctx: NitroPluginContext): VitePlugin {
  return {
    name: "nitro:env",
    sharedDuringBuild: true,
    apply: (_config, configEnv) => !configEnv.isPreview,

    async config(userConfig, _configEnv) {
      debug("[env]  Extending config (environments)");
      const environments: Record<string, EnvironmentOptions> = {
        ...createServiceEnvironments(ctx),
        nitro: createNitroEnvironment(ctx),
      };
      environments.client = {
        consumer: userConfig.environments?.client?.consumer ?? "client",
        build: {
          rollupOptions: {
            input:
              userConfig.environments?.client?.build?.rollupOptions?.input ??
              useNitro(ctx).options.renderer?.template,
          },
        },
      };
      debug("[env]  Environments:", Object.keys(environments).join(", "));
      return {
        environments,
      };
    },

    configEnvironment(name, config) {
      if (config.consumer === "client") {
        debug("[env]  Configuring client environment", name === "client" ? "" : ` (${name})`);
        const nitro = useNitro(ctx);
        config.build!.emptyOutDir = false;
        config.build!.outDir = nitro.options.output.publicDir;
        config.build!.copyPublicDir ??= false;
        // Relocate generated client assets (e.g. under `_vercel/immutable`) so
        // both client and SSR references point at the immutable base.
        if (nitro.options.buildAssetsDir) {
          config.build!.assetsDir = nitro.options.buildAssetsDir;
          // Content-addressed (immutable) assets benefit from longer content
          // hashes to reduce collision risk across deployments. Only upgrade the
          // default `[hash]` token to a longer one; never override filename
          // patterns explicitly set by the user or other plugins.
          useLongerAssetHashes(config.build!, ctx._isRolldown, nitro.options.buildAssetsDir);
        }
        return;
      }

      // Server environments render public asset URLs (`?url` imports, font CSS)
      // derived from their `assetsDir`, so it must point at the immutable base
      // where the client build actually emits the files. Only asset naming is
      // aligned (`assetsOnly`): entry/chunk filenames are left at their defaults
      // so each service keeps a flat entry that frameworks import by path.
      const nitro = useNitro(ctx);
      if (name !== "nitro" && nitro.options.buildAssetsDir) {
        config.build!.assetsDir = nitro.options.buildAssetsDir;
        useLongerAssetHashes(config.build!, ctx._isRolldown, nitro.options.buildAssetsDir, {
          assetsOnly: true,
        });
      }

      // Skip if already registered as a service
      if (name === "nitro" || ctx.services[name]) {
        return;
      }

      // Auto-register server consumer environments as services
      const entry = getEntry(
        config.build?.rolldownOptions?.input || config.build?.rollupOptions?.input
      );
      if (typeof entry !== "string") {
        return;
      }

      // Resolve and register as a service
      const resolvedEntry = resolveServiceEntry(ctx.nitro!.options, entry);

      ctx.services[name] = { entry: resolvedEntry };
      debug(`[env]  Auto-detected service "${name}" with entry: ${resolvedEntry}`);

      // Return service environment configuration to merge
      return createServiceEnvironment(ctx, name, { entry: resolvedEntry });
    },

    configResolved() {
      // Setup default SSR renderer after all environments are configured
      useSSRServiceRenderer(ctx.nitro!);
    },
  };
}
