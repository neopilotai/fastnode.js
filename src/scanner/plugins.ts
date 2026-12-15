import type { Nitro } from "nitro/types";
import { scanFiles } from "./_shared.ts";

const pluginScans = new WeakMap<Nitro, { scanned: Set<string>; added: Set<string> }>();

export async function scanPlugins(nitro: Nitro) {
  const files = await scanFiles(nitro, "plugins");
  return files.map((f) => f.fullPath);
}

export async function syncScannedPlugins(nitro: Nitro) {
  const scanned = new Set(await scanPlugins(nitro));
  let state = pluginScans.get(nitro);
  if (!state) {
    state = { scanned: new Set(), added: new Set() };
    pluginScans.set(nitro, state);
  }
  for (const plugin of state.added) {
    if (!scanned.has(plugin)) {
      state.added.delete(plugin);
      const index = nitro.options.plugins.lastIndexOf(plugin);
      if (index !== -1) {
        nitro.options.plugins.splice(index, 1);
      }
    }
  }
  const ordered = [...scanned];
  for (const [i, plugin] of ordered.entries()) {
    if (state.scanned.has(plugin) || nitro.options.plugins.includes(plugin)) {
      continue;
    }
    const isAdded = (p: string) => state.added.has(p) && nitro.options.plugins.includes(p);
    const next = ordered.slice(i + 1).find(isAdded);
    const prev = ordered.slice(0, i).reverse().find(isAdded);
    const index = next
      ? nitro.options.plugins.indexOf(next)
      : prev
        ? nitro.options.plugins.lastIndexOf(prev) + 1
        : nitro.options.plugins.length;
    nitro.options.plugins.splice(index, 0, plugin);
    state.added.add(plugin);
  }
  state.scanned = scanned;
}
