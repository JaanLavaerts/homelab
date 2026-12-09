import { useEffect, useRef, useState } from "react";
import type { Game } from "../../shared/types.ts";
import { useReleaseDetails, useSearchAgain } from "../api.ts";
import { formatSize, timeAgo } from "../format.ts";
import { useToast } from "./Toasts.tsx";

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" />
  </svg>
);

interface Props {
  game: Game;
  grabbing: string | null;
  onGrab: (guid: string) => void;
}

export function ReleaseBadge({ game, grabbing, onGrab }: Props) {
  const summary = game.releases;
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [flip, setFlip] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const details = useReleaseDetails(game.id, open || pinned, summary?.checkedAt);
  const searchAgain = useSearchAgain(game.id);
  const toast = useToast();

  useEffect(() => {
    if (!pinned) return;
    const close = (e: MouseEvent) => ref.current?.contains(e.target as Node) || setPinned(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [pinned]);

  // Open towards the left when the popover would run off the right edge of the screen.
  const place = () => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) setFlip(rect.left + Math.min(400, innerWidth * 0.85) > innerWidth - 12);
  };

  const searching = searchAgain.isPending;
  let tone = "pending";
  let label = searching ? "Searching…" : "Queued for check";
  if (summary && !searching) {
    tone = summary.approved ? "ok" : "warn";
    label = !summary.total
      ? "No releases found"
      : summary.approved
        ? `${summary.total} release${summary.total > 1 ? "s" : ""}`
        : `${summary.total} found, none usable`;
  }

  let body;
  if (!summary) {
    body = <p>The background check will search the indexers for this game shortly.</p>;
  } else if (!summary.total) {
    body = <p>None of your indexers have a release for this game yet.</p>;
  } else if (details.isPending) {
    body = <p>Loading releases…</p>;
  } else if (details.error || !details.data) {
    body = <p>Could not load the releases.</p>;
  } else {
    body = details.data.indexers.map((ix) => {
      const shown = expanded[ix.name] ? ix.releases : ix.releases.slice(0, 5);
      return (
        <div key={ix.name}>
          <h5>{ix.name} ({ix.releases.length})</h5>
          {shown.map((r) => (
            <div key={r.guid} className={`rel${r.approved ? "" : " rej"}`} title={r.reason ? `${r.title} — ${r.reason}` : r.title}>
              <span className="rtitle">{r.title}</span>
              <span className="rmeta">
                {[r.quality, formatSize(r.size), r.seeders != null && `${r.seeders}↑`].filter(Boolean).join(" · ")}
              </span>
              <button
                className={`grab${grabbing === r.guid ? " busy" : ""}`}
                title={r.approved ? "Download this release" : `Download anyway (${r.reason || "rejected"})`}
                aria-label={`Download ${r.title}`}
                disabled={grabbing !== null}
                onClick={() => onGrab(r.guid)}
              >
                {grabbing === r.guid ? <span className="spinner" /> : <DownloadIcon />}
              </button>
            </div>
          ))}
          {ix.releases.length > 5 && (
            <button className="link" onClick={() => setExpanded((x) => ({ ...x, [ix.name]: !x[ix.name] }))}>
              {expanded[ix.name] ? "Show fewer" : `Show ${ix.releases.length - 5} more`}
            </button>
          )}
        </div>
      );
    });
  }

  return (
    <span
      ref={ref}
      className={`avail ${tone}${pinned ? " show" : ""}${flip ? " flip" : ""}`}
      onMouseEnter={() => {
        place();
        setOpen(true);
      }}
      onClick={(e) => {
        e.stopPropagation();
        place();
        setOpen(true);
        setPinned((p) => !p);
      }}
    >
      <span className="label">{label}</span>
      <span className="pop" onClick={(e) => e.stopPropagation()}>
        <span className="pop-body">{body}</span>
        <span className="pop-foot">
          <span>{summary ? `Checked ${timeAgo(summary.checkedAt)}` : "Not checked yet"}</span>
          <button
            className="link"
            disabled={searching}
            onClick={() => searchAgain.mutate(undefined, { onError: (err) => toast(err.message, true) })}
          >
            {searching ? "Searching…" : summary ? "Search again" : "Search now"}
          </button>
        </span>
      </span>
    </span>
  );
}
