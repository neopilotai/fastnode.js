import type { PresetOptions } from "../../presets/index.ts";
import type { NitroCoreOptions } from "./core.ts";
import type { NitroFeaturesOptions } from "./features.ts";
import type { NitroDevOptions } from "./dev.ts";
import type { NitroRoutingOptions } from "./routing.ts";
import type { NitroCompilerOptions } from "./compiler.ts";
import type { NitroAdvancedOptions } from "./advanced.ts";

/**
 * Fully resolved Nitro options available on `nitro.options`.
 *
 * These are the normalized options after preset defaults and user config
 * have been merged. For the user-facing input type, see {@link NitroConfig}.
 *
 * @see https://nitro.build/config
 */
export interface NitroOptions
  extends
    PresetOptions,
    NitroCoreOptions,
    NitroFeaturesOptions,
    NitroDevOptions,
    NitroRoutingOptions,
    NitroCompilerOptions,
    NitroAdvancedOptions {}

export type { NitroOpenAPIConfig } from "../openapi.ts";
export type {
  BuiltinKVMount,
  CustomKVMount,
  KVMount,
  KVMounts,
  StorageMount,
  StorageMounts,
} from "../storage.ts";
export type {
  NitroCacheConfig,
  NitroCacheDefaults,
  NitroCacheDriver,
  NitroCacheFunctionDefaults,
  NitroCacheHandlerDefaults,
} from "../cache.ts";
export type {
  DatabaseConnectionConfig,
  DatabaseConnectionConfigs,
  DatabaseConnectionName,
} from "../database.ts";

export * from "./core.ts";
export * from "./features.ts";
export * from "./dev.ts";
export * from "./routing.ts";
export * from "./compiler.ts";
export * from "./advanced.ts";
export * from "./shared.ts";
export * from "./nitro-config.ts";
