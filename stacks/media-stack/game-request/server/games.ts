import type { Game, GamesResponse, Progress, Team } from "../shared/types.ts";
import { GAME_LENGTH_MS, ESPN_SPORTS, TABS, TIME_ZONE, type TabConfig } from "./config.ts";
import { sportarr } from "./clients.ts";
import { espnTeams } from "./espn.ts";
import { releaseSummary } from "./releases.ts";

export interface SportarrEvent {
  id: number;
  title: string;
  leagueId: number;
  leagueName?: string;
  eventDate: string;
  homeTeamName?: string | null;
  awayTeamName?: string | null;
  thumbUrl?: string | null;
  hasFile?: boolean;
  monitored?: boolean;
  manuallyMonitored?: boolean;
}

interface QueueItem {
  id: number;
  status?: number | string;
  eventId?: number | null;
  progress?: number | null;
  timeRemaining?: string | null;
}

// Sportarr's DownloadStatus enum, in declaration order.
const QUEUE_STATUSES = ["Queued", "Downloading", "Paused", "Completed", "Failed", "Warning",
  "Importing", "Imported", "ImportPending", "ImportWarning"];
const STATUS_LABELS: Record<string, string> = {
  Completed: "Processing", Importing: "Importing", ImportPending: "Processing", ImportWarning: "Import warning",
};
const FAILED_STATUSES = ["Failed", "Warning", "ImportWarning"];

// /api/events returns every event Sportarr knows (100+ MB); the calendar only returns the window.
const EVENTS_CACHE_MS = 4000;
const eventsCache = new Map<string, { at: number; data: Promise<SportarrEvent[]> }>();
const QUEUE_CACHE_MS = 2000;
let queueCache: { at: number; data: Promise<QueueItem[]> } | null = null;

export function invalidateEvents() {
  eventsCache.clear();
  queueCache = null;
}

function windowEvents(start: Date, end: Date): Promise<SportarrEvent[]> {
  const key = `${start.toISOString()}/${end.toISOString()}`;
  const hit = eventsCache.get(key);
  if (hit && Date.now() - hit.at < EVENTS_CACHE_MS) return hit.data;
  const query = new URLSearchParams({ start: start.toISOString(), end: end.toISOString(), unmonitored: "true" });
  const data = sportarr<SportarrEvent[]>("GET", `/api/calendar?${query}`);
  // One entry per tab window; drop expired ones so the map can't grow.
  for (const [k, v] of eventsCache) if (Date.now() - v.at >= EVENTS_CACHE_MS) eventsCache.delete(k);
  eventsCache.set(key, { at: Date.now(), data });
  data.catch(() => eventsCache.delete(key));
  return data;
}

function queue(): Promise<QueueItem[]> {
  if (!queueCache || Date.now() - queueCache.at > QUEUE_CACHE_MS) {
    const data = sportarr<QueueItem[] | null>("GET", "/api/queue").then((q) => q ?? []);
    queueCache = { at: Date.now(), data };
    data.catch(() => (queueCache = null));
  }
  return queueCache.data;
}

export const getEvent = (id: number) => sportarr<SportarrEvent | null>("GET", `/api/events/${id}`);

function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dateWindow(now: Date, tab: TabConfig): [Date, Date] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  start.setDate(start.getDate() - tab.daysBack);
  end.setDate(end.getDate() + tab.daysAhead + 1);
  return [start, end];
}

const startOf = (e: SportarrEvent) => new Date(e.eventDate);
export const finishedAt = (e: SportarrEvent) => startOf(e).getTime() + GAME_LENGTH_MS;
export const isFinished = (e: SportarrEvent, now = Date.now()) => now >= finishedAt(e);

// Only games requested by hand; league-monitored (Celtics) games stay untouched.
export const isCancellable = (e: SportarrEvent) => Boolean(e.monitored && e.manuallyMonitored && !e.hasFile);

async function tabGames(tab: TabConfig, now: Date): Promise<SportarrEvent[]> {
  const [start, end] = dateWindow(now, tab);
  return (await windowEvents(start, end))
    .filter((e) => {
      const t = startOf(e);
      return tab.leagueIds.has(e.leagueId) && t >= start && t < end;
    })
    .sort((a, b) => startOf(a).getTime() - startOf(b).getTime());
}

/** Every game currently shown on any tab (the only ones that may be acted on). */
export async function shownGames(): Promise<SportarrEvent[]> {
  const now = new Date();
  const lists = await Promise.all(Object.values(TABS).map((tab) => tabGames(tab, now)));
  return lists.flat();
}

export async function findShownGame(id: number): Promise<SportarrEvent | undefined> {
  return (await shownGames()).find((e) => e.id === id);
}

function statusName(status: QueueItem["status"]): string {
  return typeof status === "number" ? QUEUE_STATUSES[status] ?? "Unknown" : String(status);
}

function formatEta(value: string | null | undefined): string {
  // .NET TimeSpan: "[d.]hh:mm:ss[.fffffff]"
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+)/.exec(value ?? "");
  if (!m) return "";
  const [days, hours, minutes] = m.slice(1, 4).map((x) => Number(x ?? 0));
  const total = hours + days * 24;
  return total ? `${total}h ${minutes}m left` : `${Math.max(minutes, 1)}m left`;
}

/** The active (not imported) queue item per event; the newest one wins, like Sportarr's queue order. */
async function activeQueueItems(): Promise<Map<number, QueueItem>> {
  const result = new Map<number, QueueItem>();
  for (const item of await queue()) {
    if (statusName(item.status) === "Imported" || item.eventId == null || result.has(item.eventId)) continue;
    result.set(item.eventId, item);
  }
  return result;
}

function toProgress(item: QueueItem): Progress {
  const status = statusName(item.status);
  const pct = Math.max(0, Math.min(100, Number(item.progress ?? 0)));
  const parts = [STATUS_LABELS[status] ?? status, `${pct.toFixed(0)}%`];
  if (status === "Downloading") parts.push(formatEta(item.timeRemaining));
  return {
    pct: Math.round(pct * 10) / 10,
    text: parts.filter(Boolean).join(" · "),
    failed: FAILED_STATUSES.includes(status),
  };
}

/** Queue item id of a failed download for this event, if any. */
export async function failedQueueItem(eventId: number): Promise<number | null> {
  const item = (await activeQueueItems()).get(eventId);
  return item && FAILED_STATUSES.includes(statusName(item.status)) ? item.id : null;
}

/** Event ids currently in Sportarr's download queue. */
export async function queuedEventIds(): Promise<Set<number>> {
  return new Set((await activeQueueItems()).keys());
}

function sportarrTeam(name: string | null | undefined): Team | null {
  return name ? { key: null, name, rank: null, logo: null, color: null } : null;
}

/** ESPN team data (logo, rank, key) under Sportarr's team name when it has one. */
function withName(team: Team | undefined, sportarrName: string | null | undefined): Team | null {
  if (!team) return sportarrTeam(sportarrName);
  return sportarrName ? { ...team, name: sportarrName } : team;
}

function toGame(e: SportarrEvent, now: Date, item: QueueItem | undefined, teams: [Team, Team] | null): Game {
  const finished = isFinished(e, now.getTime());
  const progress = e.hasFile || !item ? null : toProgress(item);
  const state = e.hasFile ? "available" : isCancellable(e) ? "requested" : e.monitored ? "auto" : "open";
  const checkReleases = finished && !e.hasFile && !progress;
  return {
    id: e.id,
    title: e.title,
    away: withName(teams?.[0], e.awayTeamName),
    home: withName(teams?.[1], e.homeTeamName),
    league: e.leagueName ?? "",
    start: startOf(e).toISOString(),
    day: localDay(startOf(e)),
    live: startOf(e) <= now && !finished,
    finished,
    thumb: e.thumbUrl || null,
    state,
    hasLineups: ESPN_SPORTS.has(e.leagueId),
    progress,
    checkReleases,
    releases: checkReleases ? releaseSummary(e.id) : null,
    watch: Boolean(e.monitored && !e.hasFile),
  };
}

export async function gamesForTab(tab: string): Promise<GamesResponse> {
  const now = new Date();
  const config = TABS[tab];
  const [games, items] = await Promise.all([tabGames(config, now), activeQueueItems()]);
  const teams = await Promise.all(games.map((g) => espnTeams(g)));
  const [start, end] = dateWindow(now, config);
  end.setDate(end.getDate() - 1);
  return {
    tab,
    timeZone: TIME_ZONE,
    today: localDay(now),
    since: localDay(start),
    until: localDay(end),
    games: games.map((g, i) => toGame(g, now, items.get(g.id), teams[i])),
  };
}
