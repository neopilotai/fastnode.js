import type { NestedHooks } from "hookable";
import type { TSConfig } from "pkg-types";
import type { DeployOptions } from "../../core/deploy.ts";
import type { NitroHooks } from "../hooks.ts";
import type { Nitro, NitroFrameworkInfo } from "../nitro.ts";

export interface NitroAdvancedOptions {
  /**
   * TypeScript configuration options.
   *
   * @see https://nitro.build/config/advanced#typescript
   */
  typescript: {
    /**
     * TypeScript config used by the bundler (JSX options and path aliases).
     *
     * Defaults to the resolved `tsconfig.json` of the project root.
     */
    tsConfig?: Partial<TSConfig>;

    /**
     * Resolve path aliases (`compilerOptions.paths`) of `tsConfig` for the server sources.
     *
     * @default true
     */
    tsconfigPaths?: boolean;
  };

  /**
   * Nitro lifecycle hooks.
   *
   * @see https://nitro.build/config/advanced#hooks
   * @see https://nitro.build/docs/lifecycle
   * @see https://github.com/unjs/hookable
   */
  hooks: NestedHooks<NitroHooks>;

  /**
   * Preview and deploy command hints (usually filled by deployment presets).
   *
   * @see https://nitro.build/config/advanced#commands
   */
  commands: {
    /** Command to preview the production build locally. */
    preview?: string;
    /**
     * Command to deploy the production build.
     *
     * Can be a shell command (`./` paths are resolved relative to the output directory)
     * or a function (used by presets that deploy programmatically).
     */
    deploy?: string | ((nitro: Nitro, opts: DeployOptions) => void | Promise<void>);
  };

  /**
   * Metadata about the higher-level framework using Nitro (e.g. Nuxt).
   *
   * Used by presets and included in build info output.
   *
   * @see https://nitro.build/config/advanced#framework
   */
  framework: NitroFrameworkInfo;
}
