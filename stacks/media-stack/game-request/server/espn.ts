import type { LineupsResponse, Team } from "../shared/types.ts";
import { ESPN_SPORTS } from "./config.ts";
import { espn } from "./clients.ts";
import type { SportarrEvent } from "./games.ts";

interface EspnTeam {
  id: string; name?: string; location?: string; shortDisplayName?: string; displayName?: string; logo?: string; color?: string;
}
interface EspnCompetitor { homeAway?: string; team: EspnTeam; curatedRank?: { current?: number } }
interface EspnEvent { id: string; date: string; competitions: { competitors: EspnCompetitor[] }[] }
interface EspnScoreboard { events?: EspnEvent[] }
interface EspnSummary {
  boxscore?: { players?: { team: EspnTeam; statistics?: { athletes?: { starter?: boolean; athlete: { displayName?: string; position?: { abbreviation?: string } } }[] }[] }[] };
  header: { competitions: { competitors: { homeAway?: string; team: EspnTeam }[] }[] };
}

function normalize(text: string | null | undefined): string {
  const words = (text ?? "").toLowerCase().replaceAll("&", " and ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  return ` ${words.join(" ")} `;
}

const startOf = (e: SportarrEvent) => new Date(e.eventDate).getTime();

// Away team first, to match the "Away @ Home" card title.
const awayFirst = <T extends { homeAway?: string }>(list: T[]) =>
  [...list].sort((a, b) => Number(a.homeAway !== "away") - Number(b.homeAway !== "away"));

async function findEspnGame(e: SportarrEvent, sport: string): Promise<EspnEvent | null> {
  // ESPN groups games by US Eastern date; no game here starts near midnight ET.
  const day = new Date(startOf(e) - 5 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");
  const title = normalize(e.title);
  // groups=50 is all of NCAA Division I (default is only ranked teams).
  const extra = sport.includes("college") ? "&groups=50&limit=500" : "";
  const board = await espn<EspnScoreboard>(`${sport}/scoreboard?dates=${day}${extra}`);
  for (const event of board.events ?? []) {
    const teams = event.competitions[0].competitors;
    // NBA titles use nicknames ("Celtics"), NCAA titles use schools ("Kentucky").
    const matches = teams.map(({ team }) =>
      (["name", "location", "shortDisplayName"] as const).some((k) => team[k] && title.includes(normalize(team[k]))));
    // Same tip-off time lets one team match, for names like "Connecticut" vs "UConn".
    const sameTime = Math.abs(new Date(event.date).getTime() - startOf(e)) <= 15 * 60_000;
    if (matches.every(Boolean) || (sameTime && matches.some(Boolean))) return event;
  }
  return null;
}

const teamKey = (sport: string, id: string) => `${sport}:${id}`;

/** Away/home teams with ESPN ids, ranks and logos; scoreboards are cached per day. */
export async function espnTeams(e: SportarrEvent): Promise<[Team, Team] | null> {
  const sport = ESPN_SPORTS.get(e.leagueId);
  if (!sport) return null;
  const event = await findEspnGame(e, sport).catch(() => null);
  if (!event) return null;
  const [away, home] = awayFirst(event.competitions[0].competitors).map((c): Team => {
    const rank = c.curatedRank?.current;
    return {
      key: teamKey(sport, c.team.id),
      // NBA: full names ("Boston Celtics"); NCAA: school ("North Dakota State").
      name: (sport.includes("college") ? c.team.location : c.team.displayName) ?? c.team.shortDisplayName ?? "",
      rank: rank && rank < 99 ? rank : null,
      logo: c.team.logo ?? null,
      color: c.team.color ? `#${c.team.color}` : null,
    };
  });
  return away && home ? [away, home] : null;
}

export async function lineups(e: SportarrEvent): Promise<LineupsResponse> {
  const sport = ESPN_SPORTS.get(e.leagueId);
  const event = sport ? await findEspnGame(e, sport) : null;
  if (!sport || !event) return { note: "No lineup info found for this game." };
  const summary = await espn<EspnSummary>(`${sport}/summary?event=${event.id}`);
  // Starter names only, no stats, so finished games aren't spoiled.
  const starters = new Map<string, { pos: string; name: string }[]>();
  for (const team of summary.boxscore?.players ?? []) {
    const athletes = team.statistics?.[0]?.athletes ?? [];
    starters.set(team.team.id, athletes.filter((a) => a.starter).map(({ athlete }) => ({
      pos: athlete.position?.abbreviation ?? "",
      name: athlete.displayName ?? "",
    })));
  }
  const competitors = awayFirst(summary.header.competitions[0].competitors);
  // Teams are returned even before lineups are out, so they can be followed.
  return {
    teams: competitors.map((c) => ({
      name: c.team.displayName ?? "",
      key: teamKey(sport, c.team.id),
      starters: starters.get(c.team.id) ?? [],
    })),
  };
}
