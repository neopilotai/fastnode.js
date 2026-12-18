import type {
  Alias,
  AliasOptions,
  ConfigEnv,
  EnvironmentOptions,
  PluginOption,
  UserConfig,
  Plugin as VitePlugin,
} from "vite";
import type { InputOption } from "rollup";
import type { NitroPluginConfig, NitroPluginContext } from "./types.ts";
import { normalizeAliases, resolveAlias } from "pathe/utils";
import { escapeRegExp } from "../../utils/regex.ts";
import { defu } from "defu";
import type { Nitro, NitroConfig } from "nitro/types";
import { resolveServices } from "../../config/resolvers/services.ts";
import { importVite, viteImportOptions } from "./_import.ts";
import { getEngineEnv } from "../../config/env.ts";

const debug = getEngineEnv().NITRO_DEBUG
  ? (...args: any[]) => console.log("[nitro]", ...args)
  : () => {};

export { debug };

export function createContext(pluginConfig: NitroPluginConfig): NitroPluginContext {
  return {
    pluginConfig,
    services: {},
    _entryPoints: {},
  };
}

/**
 * The dev environments and module runner are created from the `vite` Nitro imports, which has
 * to be the one running the dev server (in a monorepo, another version can be hoisted next to
 * the app).
 */
export async function checkViteVersion(ctx: NitroPluginContext, runningVersion?: string) {
  const nitro = useNitro(ctx);
  const { version } = await importVite(viteImportOptions(nitro));
  if (runningVersion && version !== runningVersion) {
    nitro.logger.warn(
      `Nitro resolved \`vite@${version}\` but \`vite@${runningVersion}\` is running. ` +
        `Set the \`vite.path\` option to the running \`vite\` package (e.g. \`import.meta.resolve("vite")\`).`
    );
  }
}

export function useNitro(ctx: NitroPluginContext) {
  if (!ctx.nitro) {
    throw new Error("Nitro instance is not initialized yet.");
  }
  return ctx.nitro;
}

export function nitroEnvAliases(_aliases: Record<string, string>, keys: string[]): VitePlugin {
  const aliases = normalizeAliases(_aliases);
  const keysRE = keys.map((key) => escapeRegExp(key.replace(/\/$/, ""))).join("|");
  return {
    name: "nitro:env-aliases",
    resolveId: {
      order: "pre",
      filter: { id: new RegExp(`^(?:${keysRE})(?:/|$)`) },
      async handler(id, importer, options) {
        const resolved = resolveAlias(id, aliases);
        if (resolved !== id) {
          return (
            (await this.resolve(resolved, importer, { ...options, skipSelf: true })) || resolved
          );
        }
      },
    },
  };
}

// Upgrade the default `[hash]` filename token to a longer content hash for a
// build environment's output. Filename patterns already configured (by the user
// or other plugins) are only touched to lengthen a bare `[hash]`; explicit
// `[hash:n]` tokens and non-string patterns are left untouched.
//
// Applied to the client environment (all output) and the SSR service
// environment (`assetsOnly` — just `assetFileNames`) so a shared asset
// resolves to the same filename on both sides. The SSR bundle's own
// entry/chunks keep Vite's flat server layout. A user/framework that
// overrides `assetFileNames` is responsible for keeping the two in sync
// (and such assets opt out of the `buildAssetsDir` immutable base).
export function useLongerAssetHashes(
  build: NonNullable<EnvironmentOptions["build"]>,
  isRolldown: boolean | undefined,
  assetsDir: string,
  opts?: { assetsOnly?: boolean }
): void {
  const options = ((build as any)[isRolldown ? "rolldownOptions" : "rollupOptions"] ??= {});
  const outputs = Array.isArray(options.output) ? options.output : [(options.output ??= {})];
  const defaults: Record<string, string> = {
    ...(opts?.assetsOnly
      ? {}
      : {
          entryFileNames: `${assetsDir}/[name]-[hash:16].js`,
          chunkFileNames: `${assetsDir}/[name]-[hash:16].js`,
        }),
    assetFileNames: `${assetsDir}/[name]-[hash:16][extname]`,
  };
  for (const output of outputs) {
    for (const key of Object.keys(defaults)) {
      const current = output[key];
      if (current === undefined) {
        // Not set: opt into a longer-hash default matching Vite's own pattern.
        output[key] = defaults[key];
      } else if (typeof current === "string" && current.includes("[hash]")) {
        // Already set: only lengthen a bare `[hash]` token, keep the rest as-is.
        output[key] = current.replaceAll("[hash]", `[hash:16]`);
      }
    }
  }
}

export function stringAliases(alias: AliasOptions | undefined): Map<string, string> {
  const entries = Array.isArray(alias)
    ? (alias as Alias[]).map((a) => [a.find, a.replacement] as const)
    : Object.entries(alias || {});
  return new Map(
    entries.filter((entry): entry is [string, string] => typeof entry[0] === "string")
  );
}

export function getEntry(input: InputOption | undefined): string | undefined {
  if (typeof input === "string") {
    return input;
  } else if (Array.isArray(input) && input.length > 0) {
    return input[0];
  } else if (input && "index" in input) {
    return input.index as string;
  }
}

// Flatten and filter user plugins with the same semantics Vite uses to resolve them.
// (Vite filters by `apply` before calling config hooks but keeps `config.plugins` unfiltered)
// https://github.com/vitejs/vite/blob/main/packages/vite/src/node/config.ts
export async function flattenPlugins(
  userConfig: UserConfig,
  configEnv: ConfigEnv
): Promise<VitePlugin[]> {
  const flat = async (plugins: PluginOption[]): Promise<VitePlugin[]> => {
    const resolved = await Promise.all(plugins);
    const result: VitePlugin[] = [];
    for (const plugin of resolved) {
      if (!plugin) {
        continue;
      }
      if (Array.isArray(plugin)) {
        result.push(...(await flat(plugin)));
      } else {
        result.push(plugin as VitePlugin);
      }
    }
    return result;
  };

  const plugins = await flat(userConfig.plugins || []);

  return plugins.filter((plugin) => {
    if (!plugin.apply) {
      return true;
    }
    return typeof plugin.apply === "function"
      ? plugin.apply({ ...userConfig, mode: configEnv.mode }, configEnv)
      : plugin.apply === configEnv.command;
  });
}

export function applyInlineViteOptions(nitro: Nitro, nitroConfig: NitroConfig) {
  if (nitroConfig.vite) {
    nitro.options.vite = defu(nitroConfig.vite, nitro.options.vite);
  }
  if (nitroConfig.services) {
    Object.assign(nitro.options.services, resolveServices(nitro.options, nitroConfig.services));
  }
}

/** Returns the Vite `base` when it is a path other than `/` (not relative or an external URL). */
export function getPathBase(base: string | undefined): string | undefined {
  if (base && base !== "/" && base.startsWith("/") && !base.startsWith("//")) {
    return base;
  }
}
