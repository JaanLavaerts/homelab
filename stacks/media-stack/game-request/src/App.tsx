import { useEffect, useMemo, useState } from "react";
import type { Game } from "../shared/types.ts";
import { useConfig, useFavorites, useGameAction, useGames, type GameAction } from "./api.ts";
import { GameCard } from "./components/GameCard.tsx";
import { useToast } from "./components/Toasts.tsx";
import { dayLabel, shortDate } from "./format.ts";

// Games shown per day before "Load more".
const PAGE_SIZE = 10;

const MESSAGES = {
  requested: "Requested: {title}. It will download after the game.",
  searching: "Searching for {title}. Progress will show here once it starts downloading.",
  cancelled: "Cancelled: {title}.",
  grabbed: "Sent to the download client: {title}.",
  retrying: "Blocklisted the failed release of {title} and searching for another one.",
};

function useTabParam(): [string | null, (tab: string) => void] {
  const read = () => new URLSearchParams(location.search).get("tab");
  const [tab, setTab] = useState(read);
  useEffect(() => {
    const onPop = () => setTab(read());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const navigate = (next: string) => {
    history.pushState(null, "", `/?tab=${next}`);
    setTab(next);
  };
  return [tab, navigate];
}

interface Filters {
  query: string;
  top25: boolean;
  following: boolean;
}

const NO_FILTERS: Filters = { query: "", top25: false, following: false };

const isFollowed = (g: Game, followed: Set<string>) =>
  [g.away?.key, g.home?.key].some((k) => k && followed.has(k));

function groupByDay(games: Game[], followed: Set<string>) {
  const groups: { day: string; games: Game[] }[] = [];
  for (const g of games) {
    if (groups.at(-1)?.day !== g.day) groups.push({ day: g.day, games: [] });
    groups.at(-1)!.games.push(g);
  }
  // Followed teams first within each day; sort is stable, so start times stay in order.
  for (const group of groups) group.games.sort((a, b) => Number(isFollowed(b, followed)) - Number(isFollowed(a, followed)));
  return groups;
}

export function App() {
  const config = useConfig();
  const [tabParam, setTab] = useTabParam();
  const tabs = config.data?.tabs ?? [];
  const tab = tabs.some((t) => t.key === tabParam) ? tabParam! : config.data?.defaultTab;
  const games = useGames(tab);
  const favorites = useFavorites();
  const action = useGameAction(tab ?? "");
  const toast = useToast();
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  useEffect(() => {
    setLimits({});
    setFilters(NO_FILTERS);
  }, [tab]);
  useEffect(() => setLimits({}), [filters]);

  // While switching tabs the previous tab stays visible (dimmed) until the new one loads.
  const shown = games.data;
  const followed = useMemo(() => new Set(favorites.data?.map((f) => f.key)), [favorites.data]);
  const hasRanks = !!shown?.games.some((g) => g.away?.rank || g.home?.rank);

  const visible = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    return (shown?.games ?? []).filter((g) =>
      (!q || [g.title, g.away?.name, g.home?.name].some((s) => s?.toLowerCase().includes(q)))
      && (!filters.top25 || !!(g.away?.rank || g.home?.rank))
      && (!filters.following || isFollowed(g, followed)));
  }, [shown, filters, followed]);

  const run = (a: GameAction) =>
    action.mutate(a, {
      onSuccess: (r) => toast(MESSAGES[r.result].replace("{title}", r.title)),
      onError: (err) => toast(err.message, true),
    });
  const pending = action.isPending ? action.variables : undefined;

  return (
    <>
      <header>
        <div className="bar-top">
          <h1><a href="/">Bakske <span>sports</span></a></h1>
          <small>
            {games.isPlaceholderData && <span className="sync" title="Loading" />}
            {shown && `${shortDate(shown.since)} – ${shortDate(shown.until)}`}
          </small>
        </div>
        <nav>
          {tabs.map((t) => (
            <a
              key={t.key}
              href={`/?tab=${t.key}`}
              className={t.key === tab ? "active" : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (t.key !== tab) setTab(t.key);
              }}
            >
              {t.label}
            </a>
          ))}
        </nav>
      </header>
      <main className={games.isPlaceholderData ? "dim" : undefined}>
        {shown && (
          <div className="filters">
            <input
              type="search"
              placeholder="Search teams…"
              value={filters.query}
              onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
            />
            {hasRanks && (
              <button
                className={`chip${filters.top25 ? " on" : ""}`}
                aria-pressed={filters.top25}
                onClick={() => setFilters((f) => ({ ...f, top25: !f.top25 }))}
              >
                Top 25
              </button>
            )}
            {followed.size > 0 && (
              <button
                className={`chip${filters.following ? " on" : ""}`}
                aria-pressed={filters.following}
                title={favorites.data?.map((f) => f.name).join(", ")}
                onClick={() => setFilters((f) => ({ ...f, following: !f.following }))}
              >
                ★ Following
              </button>
            )}
          </div>
        )}
        {(config.error || games.error) && !shown ? (
          <div className="msg err">
            Sportarr unreachable: {(config.error ?? games.error)!.message}
            <button className="secondary" onClick={() => (config.error ? config.refetch() : games.refetch())}>Retry</button>
          </div>
        ) : !shown ? (
          <Skeleton />
        ) : visible.length === 0 ? (
          <p className="empty">{shown.games.length ? "No games match these filters." : "No games in the current window."}</p>
        ) : (
          groupByDay(visible, followed).map((group) => {
            const limit = limits[group.day] ?? PAGE_SIZE;
            return (
              <section key={group.day}>
                <h2>{dayLabel(group.day, shown.today)}</h2>
                {group.games.slice(0, limit).map((g) => (
                  <GameCard
                    key={g.id}
                    game={g}
                    timeZone={shown.timeZone}
                    busy={pending?.id === g.id && pending.action !== "grab"}
                    grabbing={pending?.id === g.id && pending.action === "grab" ? pending.guid : null}
                    favorite={isFollowed(g, followed)}
                    onAction={(kind) => run({ id: g.id, action: kind })}
                    onGrab={(guid) => run({ id: g.id, action: "grab", guid })}
                  />
                ))}
                {group.games.length > limit && (
                  <button className="more" onClick={() => setLimits((l) => ({ ...l, [group.day]: limit + PAGE_SIZE }))}>
                    Load more · {group.games.length - limit} remaining
                  </button>
                )}
              </section>
            );
          })
        )}
      </main>
    </>
  );
}

function Skeleton() {
  return (
    <section aria-busy="true">
      <h2><span className="skel" style={{ width: "7rem" }} /></h2>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="card static skeleton">
          <div className="thumb skel" />
          <div className="info">
            <span className="skel" style={{ width: "60%" }} />
            <span className="skel" style={{ width: "35%" }} />
          </div>
        </div>
      ))}
    </section>
  );
}
