import type { Nitro } from "nitro/types";
import { scanModules } from "./modules.ts";
import { syncScannedPlugins } from "./plugins.ts";
import { syncScannedTasks } from "./tasks.ts";

export async function scanAndSyncOptions(nitro: Nitro) {
  await syncScannedPlugins(nitro);
  await syncScannedTasks(nitro);

  // Scan modules
  const scannedModules = await scanModules(nitro);
  nitro.options.modules = nitro.options.modules || [];
  for (const modPath of scannedModules) {
    if (!nitro.options.modules.includes(modPath)) {
      nitro.options.modules.push(modPath);
    }
  }
}
