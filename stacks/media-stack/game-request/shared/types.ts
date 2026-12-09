export interface Tab {
  key: string;
  label: string;
}

export interface AppConfig {
  tabs: Tab[];
  defaultTab: string;
}

export interface Progress {
  pct: number;
  text: string;
  failed: boolean;
}

/** "open" games have no request yet: Download if finished, Request if upcoming. */
export type GameState = "available" | "requested" | "auto" | "open";

export interface Team {
  /** Stable id for favourites: "<espn sport>:<espn team id>". */
  key: string | null;
  name: string;
  /** AP/Coaches poll rank (NCAA), null when unranked. */
  rank: number | null;
  logo: string | null;
  color: string | null;
}

/** Summary of the last background indexer search for a finished game. */
export interface ReleaseSummary {
  total: number;
  approved: number;
  checkedAt: string;
}

export interface Game {
  id: number;
  title: string;
  away: Team | null;
  home: Team | null;
  league: string;
  /** ISO start time. */
  start: string;
  /** Local (server timezone) date, YYYY-MM-DD, used for day grouping. */
  day: string;
  live: boolean;
  finished: boolean;
  thumb: string | null;
  state: GameState;
  hasLineups: boolean;
  progress: Progress | null;
  /** Show the indexer availability badge. */
  checkReleases: boolean;
  /** null until the background check has searched this game. */
  releases: ReleaseSummary | null;
  /** Requested but not downloaded yet: poll for download progress. */
  watch: boolean;
}

export interface GamesResponse {
  tab: string;
  timeZone: string;
  today: string;
  since: string;
  until: string;
  games: Game[];
}

export interface Release {
  /** Indexer guid, used to grab this exact release. */
  guid: string;
  title: string;
  quality: string | null;
  size: number;
  seeders: number | null;
  approved: boolean;
  reason: string;
}

export interface ReleasesResponse {
  total: number;
  approved: number;
  checkedAt: string;
  indexers: { name: string; releases: Release[] }[];
}

export interface Lineup {
  name: string;
  key: string | null;
  starters: { pos: string; name: string }[];
}

export type LineupsResponse = { note: string } | { teams: Lineup[] };

export interface Favorite {
  key: string;
  name: string;
}

export interface ActionResponse {
  result: "requested" | "searching" | "cancelled" | "grabbed" | "retrying";
  title: string;
}

export interface ErrorResponse {
  error: string;
}
