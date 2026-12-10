import { useLineups } from "../api.ts";

export function Lineups({ gameId }: { gameId: number }) {
  const { data, isPending, error } = useLineups(gameId, true);
  if (isPending) return <p className="note">Loading lineups…</p>;
  if (error) return <p className="note">{error.message}</p>;
  if ("note" in data) return <p className="note">{data.note}</p>;
  const announced = data.teams.some((t) => t.starters.length);
  return (
    <>
      {data.teams.map((team) => (
        <div key={team.name}>
          <h3>{team.name}</h3>
          <ul>
            {team.starters.map((p) => (
              <li key={p.name}>
                <span className="pos">{p.pos}</span>
                {p.name}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!announced && <p className="note">Starting lineups are announced shortly before tip-off.</p>}
    </>
  );
}
