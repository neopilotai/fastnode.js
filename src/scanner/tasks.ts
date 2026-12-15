import type { Nitro } from "nitro/types";
import { scanFiles } from "./_shared.ts";

const taskScans = new WeakMap<
  Nitro,
  { scanned: Set<string>; added: Map<string, { handler: string; entry: boolean }> }
>();

export async function scanTasks(nitro: Nitro) {
  const files = await scanFiles(nitro, "tasks");
  return files.map((f) => {
    const name = f.path
      .replace(/\/index$/, "")
      .replace(/\.[A-Za-z]+$/, "")
      .replace(/\//g, ":");
    return { name, handler: f.fullPath };
  });
}

export async function syncScannedTasks(nitro: Nitro) {
  if (!nitro.options.experimental.tasks) {
    return;
  }
  const scannedTasks = await scanTasks(nitro);
  const scanned = new Set(scannedTasks.map((task) => task.handler));
  let state = taskScans.get(nitro);
  if (!state) {
    state = { scanned: new Set(), added: new Map() };
    taskScans.set(nitro, state);
  }
  const tasks = nitro.options.tasks;
  const removed = new Set<string>();
  for (const [name, added] of state.added) {
    if (scanned.has(added.handler)) {
      continue;
    }
    state.added.delete(name);
    removed.add(name);
    const task = Object.hasOwn(tasks, name) ? tasks[name] : undefined;
    if (task?.handler === added.handler) {
      const unchanged =
        !task.description &&
        Object.keys(task).every((key) => key === "handler" || key === "description");
      if (added.entry && unchanged) {
        delete tasks[name];
      } else {
        delete task.handler;
      }
    }
  }
  for (const { name, handler } of scannedTasks) {
    if (state.scanned.has(handler) && !removed.has(name)) {
      continue;
    }
    const task = Object.hasOwn(tasks, name) ? tasks[name] : undefined;
    if (task?.handler) {
      continue;
    }
    if (task) {
      task.handler = handler;
    } else {
      tasks[name] = { handler, description: "" };
    }
    state.added.set(name, { handler, entry: !task });
  }
  state.scanned = scanned;
}
