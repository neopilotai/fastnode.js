import type { Plugin as VitePlugin } from "vite";
import type { NitroPluginConfig } from "./types.ts";
import { nitroAPI } from "./_api.ts";
import { nitroInit } from "./_plugin-init.ts";
import { nitroEnv } from "./_plugin-env.ts";
import { nitroRootOutDir, nitroPrepare } from "./_plugin-prepare.ts";
import { nitroMain } from "./_plugin-main.ts";
import { createContext } from "./_plugin-utils.ts";
import { nitroDevServiceProxy } from "./services.ts";
import { nitroRequireExternals } from "./_require-externals.ts";
import { nitroServerAliases } from "./_server-aliases.ts";
import { nitroVitest } from "./vitest.ts";
import { nitroPreviewPlugin } from "./preview.ts";
import { nitroAssetsImport } from "./_assets.ts";

// https://vite.dev/guide/api-environment-plugins
// https://vite.dev/guide/api-environment-frameworks.html

export function nitro(pluginConfig: NitroPluginConfig = {}): VitePlugin[] {
  if ((globalThis as any).__nitro_build__) {
    // We are in `nitro build` context. Nitro injects vite plugin itself
    return [];
  }
  const ctx = createContext(pluginConfig);
  return [
    nitroAPI(ctx),
    nitroInit(ctx),
    nitroEnv(ctx),
    nitroRootOutDir(),
    nitroServerAliases(ctx),
    nitroMain(ctx),
    nitroPrepare(ctx),
    nitroDevServiceProxy(ctx),
    nitroRequireExternals(),
    nitroPreviewPlugin(ctx),
    nitroVitest(ctx),
    ...nitroAssetsImport(ctx),
  ];
}
