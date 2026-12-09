import { useFavorites, useLineups, useToggleFavorite } from "../api.ts";

export function Lineups({ gameId }: { gameId: number }) {
  const { data, isPending, error } = useLineups(gameId, true);
  const favorites = useFavorites();
  const toggle = useToggleFavorite();
  if (isPending) return <p className="note">Loading lineups…</p>;
  if (error) return <p className="note">{error.message}</p>;
  if ("note" in data) return <p className="note">{data.note}</p>;
  const followed = new Set(favorites.data?.map((f) => f.key));
  const announced = data.teams.some((t) => t.starters.length);
  return (
    <>
      {data.teams.map((team) => {
        const on = team.key !== null && followed.has(team.key);
        return (
          <div key={team.name}>
            <h3>
              {team.name}
              {team.key && (
                <button
                  className={`follow${on ? " on" : ""}`}
                  aria-pressed={on}
                  title={on ? "Unfollow team" : "Follow team: pin its games to the top"}
                  disabled={toggle.isPending}
                  onClick={() => toggle.mutate({ key: team.key!, name: team.name, on: !on })}
                >
                  {on ? "★ Following" : "☆ Follow"}
                </button>
              )}
            </h3>
            <ul>
              {team.starters.map((p) => (
                <li key={p.name}>
                  <span className="pos">{p.pos}</span>
                  {p.name}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {!announced && <p className="note">Starting lineups are announced shortly before tip-off.</p>}
    </>
  );
}
