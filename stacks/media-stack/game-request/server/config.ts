function idSet(name: string, fallback = ""): Set<number> {
  return new Set(
    (process.env[name] ?? fallback)
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
      .map(Number),
  );
}

export const SPORTARR_URL = (process.env.SPORTARR_URL ?? "http://sportarr:1867").replace(/\/+$/, "");
export const API_KEY = process.env.SPORTARR_API_KEY ?? "";
if (!API_KEY) throw new Error("SPORTARR_API_KEY is required");

export const PORT = Number(process.env.PORT ?? 8080);

export const NBA_LEAGUE_IDS = idSet("NBA_LEAGUE_IDS", "4");
export const NCAA_LEAGUE_IDS = idSet("NCAA_LEAGUE_IDS", "18");

// Whole local days before/after today.
const DAYS_BACK = Number(process.env.DAYS_BACK ?? 1);
const DAYS_AHEAD = Number(process.env.DAYS_AHEAD ?? 1);

export interface TabConfig {
  label: string;
  leagueIds: Set<number>;
  daysBack: number;
  daysAhead: number;
}

export const TABS: Record<string, TabConfig> = {
  nba: { label: "NBA", leagueIds: NBA_LEAGUE_IDS, daysBack: DAYS_BACK, daysAhead: DAYS_AHEAD },
  ncaa: { label: "NCAA", leagueIds: NCAA_LEAGUE_IDS, daysBack: DAYS_BACK, daysAhead: DAYS_AHEAD },
};
export const DEFAULT_TAB = "nba";
export const ALL_LEAGUE_IDS = new Set(Object.values(TABS).flatMap((t) => [...t.leagueIds]));

// ESPN API path per league, used for starting lineups.
export const ESPN_SPORTS = new Map<number, string>([
  ...[...NBA_LEAGUE_IDS].map((id) => [id, "basketball/nba"] as const),
  ...[...NCAA_LEAGUE_IDS].map((id) => [id, "basketball/mens-college-basketball"] as const),
]);

// Persistent state (release cache, favourites).
export const DATA_DIR = process.env.DATA_DIR ?? "./data";

// Background release checks: each one searches every indexer through Prowlarr.
export const RELEASE_SEARCH_CONCURRENCY = Number(process.env.RELEASE_SEARCH_CONCURRENCY ?? 2);
const minutes = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 60_000;
/** Recheck interval for games that already have usable releases. */
export const RECHECK_FOUND_MS = minutes("RELEASE_RECHECK_FOUND_MINUTES", 360);
/** Recheck interval for games without releases, during the first hours after the game. */
export const RECHECK_FRESH_MS = minutes("RELEASE_RECHECK_FRESH_MINUTES", 60);
/** Recheck interval for games without releases after that. */
export const RECHECK_STALE_MS = minutes("RELEASE_RECHECK_STALE_MINUTES", 240);
export const FRESH_PERIOD_MS = 12 * 60 * 60 * 1000;

// NBA games run roughly 2.5h.
export const GAME_LENGTH_MS = 3 * 60 * 60 * 1000;

export const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
