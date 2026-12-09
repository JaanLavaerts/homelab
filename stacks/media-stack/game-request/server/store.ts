import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./config.ts";

mkdirSync(DATA_DIR, { recursive: true });

export function loadJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(join(DATA_DIR, name), "utf8")) as T;
  } catch {
    return fallback;
  }
}

const timers = new Map<string, NodeJS.Timeout>();

/** Debounced atomic write, so bursts of updates cause one write. */
export function saveJson(name: string, get: () => unknown, delayMs = 2000) {
  clearTimeout(timers.get(name));
  timers.set(name, setTimeout(() => {
    timers.delete(name);
    const path = join(DATA_DIR, name);
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify(get()));
      renameSync(`${path}.tmp`, path);
    } catch (err) {
      console.error(`Could not save ${name}:`, err);
    }
  }, delayMs));
}
