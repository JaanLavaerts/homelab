import { useState } from "react";
import type { Game, Team } from "../../shared/types.ts";
import { formatTime } from "../format.ts";
import { Lineups } from "./Lineups.tsx";
import { ReleaseBadge } from "./ReleaseBadge.tsx";

const Icon = ({ d }: { d: string[] }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    {d.map((p) => <path key={p} d={p} />)}
  </svg>
);
const DOWNLOAD = ["M12 3v12", "m7 10 5 5 5-5", "M5 21h14"];
const BELL = ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"];

interface Props {
  game: Game;
  timeZone: string;
  busy: boolean;
  grabbing: string | null;
  favorite: boolean;
  onAction: (action: "request" | "cancel" | "retry") => void;
  onGrab: (guid: string) => void;
}

const TeamName = ({ team }: { team: Team }) => (
  <>
    {team.rank && <span className="rank">#{team.rank}</span>}
    {team.name}
  </>
);

export function GameCard({ game, timeZone, busy, grabbing, favorite, onAction, onGrab }: Props) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const toggle = () => {
    if (!game.hasLineups) return;
    setOpen((o) => !o);
    setOpened(true);
  };

  let action;
  if (game.state === "available") action = <span className="status available">Available</span>;
  else if (game.state === "requested")
    action = (
      <>
        <span className="status requested">Requested</span>
        <button className="secondary" disabled={busy} onClick={() => onAction("cancel")}>Cancel</button>
      </>
    );
  else if (game.state === "auto") action = <span className="status auto">Auto</span>;
  else
    action = (
      <button className={`outline${busy ? " busy" : ""}`} disabled={busy} onClick={() => onAction("request")}>
        {busy ? <span className="spinner" /> : <Icon d={game.finished ? DOWNLOAD : BELL} />}
        {game.finished ? "Download" : "Request"}
      </button>
    );

  const p = game.progress;
  return (
    <article className={`game${open ? " open" : ""}${favorite ? " fav" : ""}`}>
      <div className={`card${game.hasLineups ? "" : " static"}`} onClick={toggle}>
        {game.thumb ? (
          <img className="thumb" src={game.thumb} alt="" loading="lazy" />
        ) : game.away?.logo && game.home?.logo ? (
          <div
            className="thumb logos"
            style={{ background: `linear-gradient(115deg, ${game.away.color ?? "var(--card2)"} 50%, ${game.home.color ?? "var(--card2)"} 50%)` }}
          >
            <img src={game.away.logo} alt="" loading="lazy" />
            <img src={game.home.logo} alt="" loading="lazy" />
          </div>
        ) : (
          <div className="thumb" />
        )}
        <div className="info">
          <div
            className="teams"
            role={game.hasLineups ? "button" : undefined}
            tabIndex={game.hasLineups ? 0 : undefined}
            aria-expanded={game.hasLineups ? open : undefined}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
          >
            {favorite && <span className="star" title="Followed team">★</span>}
            {game.home && game.away ? <><TeamName team={game.away} /> <em>@</em> <TeamName team={game.home} /></> : game.title}
          </div>
          <div className="meta">
            {formatTime(game.start, timeZone)} · {game.league}
            {game.live && <span className="pill live">LIVE</span>}
            {game.checkReleases && <ReleaseBadge game={game} grabbing={grabbing} onGrab={onGrab} />}
          </div>
          {p && (
            <div className={`progress${p.failed ? " failed" : ""}`}>
              <div className="bar"><span style={{ width: `${p.pct}%` }} /></div>
              <div className="ptext">
                {p.text}
                {p.failed && (
                  <button className="link retry" disabled={busy} onClick={(e) => (e.stopPropagation(), onAction("retry"))}>
                    {busy ? "Retrying…" : "Retry with another release"}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="actions" onClick={(e) => e.stopPropagation()}>{action}</div>
      </div>
      {game.hasLineups && (
        <div className="details-wrap" aria-hidden={!open}>
          <div className="details">{opened && <Lineups gameId={game.id} />}</div>
        </div>
      )}
    </article>
  );
}
