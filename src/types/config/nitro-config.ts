import type { C12InputConfig, DotenvOptions, WatchConfigOptions } from "c12";
import type { CompatibilityDateSpec } from "compatx";
import type { PresetNameInput } from "../../presets/index.ts";
import type { RollupConfig } from "../build.ts";
import type { Nitro } from "../nitro.ts";
import type { NitroPreset } from "../preset.ts";
import type { RouteRuleConfig } from "../route-rules.ts";
import type { NitroOptions } from "./index.ts";
import type { LegacyUnenvPreset, TracingChannelOptions } from "./shared.ts";

/**
 * User-facing Nitro configuration used in `nitro.config.ts` or
 * `defineConfig()`.
 *
 * All properties are optional and will be merged with defaults and preset
 * values to produce the fully resolved {@link NitroOptions}.
 *
 * @see https://nitro.build/config
 * @see https://nitro.build/docs/configuration
 */
export interface NitroConfig
  extends
    Partial<
      Omit<
        NitroOptions,
        | "routeRules"
        | "rollupConfig"
        | "preset"
        | "compatibilityDate"
        | "unenv"
        | "serverDir"
        | "_config"
        | "_c12"
        | "layers"
        | "envName"
        | "serverEntry"
        | "renderer"
        | "output"
        | "tracingChannel"
      >
    >,
    C12InputConfig<NitroConfig> {
  /** Config overrides applied when prerendering (on top of the build env overrides, `$production` by default). */
  $prerender?: NitroConfig;

  preset?: PresetNameInput;

  /**
   * Customize the preset used as the **fallback** when no `preset` is set and
   * none of the known hosting providers are auto-detected.
   *
   * By default, Nitro falls back to the runtime-based preset (`node`, and
   * `deno` or `bun` when running on those runtimes). An explicit `preset`,
   * the `NITRO_PRESET` environment variable, and auto-detected providers
   * (Vercel, Netlify, Cloudflare Pages, …) all take precedence over this.
   *
   * Accepts a preset name or an inline preset definition.
   *
   * @see https://nitro.build/config/general#defaultpreset
   */
  defaultPreset?: PresetNameInput | NitroPreset;

  extends?: string | string[] | NitroPreset;
  routeRules?: { [path: string]: RouteRuleConfig };
  rollupConfig?: Partial<RollupConfig>;
  compatibilityDate?: CompatibilityDateSpec;
  /** @deprecated Migrate to `alias`, `inject`, `polyfills` and `builtinModules`. */
  unenv?: LegacyUnenvPreset | LegacyUnenvPreset[];
  serverDir?: boolean | "./" | "./server" | (string & {});
  serverEntry?: string | NitroOptions["serverEntry"];
  renderer?: false | NitroOptions["renderer"];
  output?: Partial<NitroOptions["output"]>;
  tracingChannel?: boolean | TracingChannelOptions;
}

// ------------------------------------------------------------
// Config Loader
// ------------------------------------------------------------

/** Options for loading Nitro configuration via c12. */
export interface LoadConfigOptions {
  watch?: boolean;
  c12?: WatchConfigOptions;
  compatibilityDate?: CompatibilityDateSpec;
  dotenv?: boolean | DotenvOptions;
}

// ------------------------------------------------------------
// Partial types
// ------------------------------------------------------------

/**
 * A resolved config layer available on `nitro.options.layers`.
 */
export interface NitroConfigLayer {
  /** Absolute path to the layer directory. */
  cwd: string;

  /** Absolute path to the layer config file, if one exists. */
  configFile?: string;

  /**
   * Config defined by this layer (before merging with other layers and
   * defaults). Environment-specific overrides such as `$production` are
   * already applied.
   */
  config: NitroConfig;

  /** Layer metadata from `$meta` in the layer config or `extends` options. */
  meta?: { name?: string; [key: string]: unknown };
}
