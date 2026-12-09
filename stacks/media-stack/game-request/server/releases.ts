import type { Release, ReleaseSummary, ReleasesResponse } from "../shared/types.ts";
import {
  FRESH_PERIOD_MS, RECHECK_FOUND_MS, RECHECK_FRESH_MS, RECHECK_STALE_MS, RELEASE_SEARCH_CONCURRENCY,
} from "./config.ts";
import { sportarr } from "./clients.ts";
import { finishedAt, isFinished, queuedEventIds, shownGames, type SportarrEvent } from "./games.ts";
import { loadJson, saveJson } from "./store.ts";

/** Raw Sportarr search result; kept whole so it can be sent back to /api/release/grab. */
interface SearchResult {
  guid?: string;
  title?: string;
  indexer?: string;
  quality?: string | null;
  size?: number | null;
  seeders?: number | null;
  approved?: boolean;
  isBlocklisted?: boolean;
  rejections?: string[] | null;
  [key: string]: unknown;
}

interface Entry {
  checkedAt: number;
  total: number;
  approved: number;
  indexers: { name: string; releases: Release[] }[];
  raw: Record<string, SearchResult>;
}

const FILE = "releases.json";
const KEEP_MS = 4 * 24 * 60 * 60 * 1000;
const cache: Record<string, Entry> = loadJson(FILE, {});
const inFlight = new Map<number, Promise<Entry>>();
const listeners = new Set<(eventId: number) => void>();

export const onReleasesChanged = (fn: (eventId: number) => void) => listeners.add(fn);

export function releaseSummary(eventId: number): ReleaseSummary | null {
  const e = cache[eventId];
  return e ? { total: e.total, approved: e.approved, checkedAt: new Date(e.checkedAt).toISOString() } : null;
}

export function releaseDetails(eventId: number): ReleasesResponse | null {
  const e = cache[eventId];
  return e ? { total: e.total, approved: e.approved, checkedAt: new Date(e.checkedAt).toISOString(), indexers: e.indexers } : null;
}

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= RELEASE_SEARCH_CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await task();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

async function runSearch(eventId: number): Promise<Entry> {
  // Sportarr's interactive search: queries every indexer, grabs nothing.
  const data = await slot(() =>
    sportarr<{ results?: SearchResult[] } | null>("POST", `/api/event/${eventId}/search`, {}, 180_000));
  const indexers = new Map<string, Release[]>();
  const raw: Record<string, SearchResult> = {};
  let approved = 0;
  for (const r of data?.results ?? []) {
    const rejections = r.rejections ?? [];
    // Drop releases for other games and ones already blocklisted.
    if (r.isBlocklisted || rejections.some((x) => x.includes("doesn't match event"))) continue;
    const guid = r.guid || `${r.indexer}|${r.title}`;
    if (raw[guid]) continue;
    raw[guid] = r;
    if (r.approved) approved++;
    const name = r.indexer || "Unknown";
    if (!indexers.has(name)) indexers.set(name, []);
    indexers.get(name)!.push({
      guid,
      title: r.title ?? "",
      quality: r.quality ?? null,
      size: r.size ?? 0,
      seeders: r.seeders ?? null,
      approved: Boolean(r.approved),
      reason: rejections.slice(0, 2).join("; "),
    });
  }
  const list = [...indexers.entries()].sort(([a], [b]) => a.localeCompare(b));
  return {
    checkedAt: Date.now(),
    total: list.reduce((n, [, v]) => n + v.length, 0),
    approved,
    indexers: list.map(([name, releases]) => ({ name, releases })),
    raw,
  };
}

/** Search now (deduplicated per game) and store the result. */
export function searchReleases(eventId: number): Promise<Entry> {
  const running = inFlight.get(eventId);
  if (running) return running;
  const task = runSearch(eventId)
    .then((entry) => {
      cache[eventId] = entry;
      saveJson(FILE, () => cache);
      listeners.forEach((fn) => fn(eventId));
      return entry;
    })
    .finally(() => inFlight.delete(eventId));
  inFlight.set(eventId, task);
  return task;
}

function dueAt(e: SportarrEvent, now: number): number {
  const entry = cache[e.id];
  if (!entry) return 0;
  if (entry.approved) return entry.checkedAt + RECHECK_FOUND_MS;
  const fresh = now - finishedAt(e) < FRESH_PERIOD_MS;
  return entry.checkedAt + (fresh ? RECHECK_FRESH_MS : RECHECK_STALE_MS);
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const now = Date.now();
    const [games, queued] = await Promise.all([shownGames(), queuedEventIds()]);
    const due = games
      .filter((e) => isFinished(e, now) && !e.hasFile && !queued.has(e.id) && dueAt(e, now) <= now)
      // Most recently finished games first.
      .sort((a, b) => finishedAt(b) - finishedAt(a));
    if (due.length) console.log(`Release check: ${due.length} game(s) due`);
    await Promise.allSettled(due.map((e) => searchReleases(e.id)));

    const shown = new Set(games.map((e) => String(e.id)));
    let pruned = false;
    for (const [id, entry] of Object.entries(cache)) {
      if (!shown.has(id) && now - entry.checkedAt > KEEP_MS) {
        delete cache[id];
        pruned = true;
      }
    }
    if (pruned) saveJson(FILE, () => cache);
  } catch (err) {
    console.error("Release check failed:", err);
  } finally {
    ticking = false;
  }
}

export function startReleaseChecks(intervalMs = 2 * 60_000) {
  setTimeout(tick, 10_000);
  setInterval(tick, intervalMs);
}

/** Send one specific release from the last search to Sportarr's download client. */
export async function grabRelease(eventId: number, guid: string): Promise<string | null> {
  const release = cache[eventId]?.raw[guid];
  if (!release) return null;
  await sportarr("POST", "/api/release/grab", { ...release, eventId }, 60_000);
  return release.title ?? "release";
}
