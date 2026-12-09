import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ActionResponse, AppConfig } from "../shared/types.ts";
import { ALL_LEAGUE_IDS, DEFAULT_TAB, PORT, TABS } from "./config.ts";
import { sportarr, UpstreamError } from "./clients.ts";
import { lineups } from "./espn.ts";
import { listFavorites, setFavorite } from "./favorites.ts";
import {
  failedQueueItem, findShownGame, gamesForTab, getEvent, invalidateEvents, isCancellable, isFinished,
} from "./games.ts";
import { kick, prime, subscribe } from "./live.ts";
import { grabRelease, onReleasesChanged, releaseDetails, searchReleases, startReleaseChecks } from "./releases.ts";

const app = new Hono();

const parseId = (value: string) => (/^\d+$/.test(value) ? Number(value) : null);
const tabParam = (value: string | undefined) => (value && value in TABS ? value : DEFAULT_TAB);

async function knownGame(value: string) {
  const id = parseId(value);
  const game = id === null ? null : await getEvent(id).catch(() => null);
  return game && ALL_LEAGUE_IDS.has(game.leagueId) ? game : null;
}

async function shownGame(value: string) {
  const id = parseId(value);
  return id === null ? undefined : findShownGame(id);
}

/** After changing something in Sportarr: drop caches and push the new state to live clients. */
function changed() {
  invalidateEvents();
  kick();
}

onReleasesChanged(() => kick());

app.onError((err, c) => {
  // Sportarr rejected the action (4xx): show its reason as-is.
  if (err instanceof UpstreamError && err.status < 500) return c.json({ error: err.message }, 400);
  console.error(err);
  return c.json({ error: `Sportarr unreachable: ${err.message}` }, 502);
});

app.get("/api/config", (c) =>
  c.json<AppConfig>({
    tabs: Object.entries(TABS).map(([key, t]) => ({ key, label: t.label })),
    defaultTab: DEFAULT_TAB,
  }));

app.get("/api/games", async (c) => c.json(await gamesForTab(tabParam(c.req.query("tab")))));

// Live game list: pushes a new snapshot whenever anything shown changes.
app.get("/api/stream", (c) => {
  const tab = tabParam(c.req.query("tab"));
  return streamSSE(c, async (stream) => {
    const send = (data: string) => stream.writeSSE({ event: "games", data });
    const unsubscribe = subscribe(tab, send);
    stream.onAbort(unsubscribe);
    try {
      const snapshot = JSON.stringify(await gamesForTab(tab));
      prime(tab, snapshot);
      await send(snapshot);
      while (!stream.aborted) {
        await stream.sleep(25_000);
        await stream.writeSSE({ event: "ping", data: "" });
      }
    } finally {
      unsubscribe();
    }
  });
});

app.get("/api/games/:id/releases", async (c) => {
  const game = await knownGame(c.req.param("id"));
  if (!game) return c.json({ error: "Unknown game" }, 404);
  return c.json(releaseDetails(game.id));
});

// Manual "Search again": runs a fresh indexer search right away.
app.post("/api/games/:id/releases/search", async (c) => {
  const game = await shownGame(c.req.param("id"));
  if (!game || !isFinished(game)) return c.json({ error: "That game can't be searched yet." }, 400);
  try {
    await searchReleases(game.id);
  } catch {
    return c.json({ error: "Could not search the indexers." }, 502);
  }
  return c.json(releaseDetails(game.id));
});

app.post("/api/games/:id/grab", async (c) => {
  const game = await shownGame(c.req.param("id"));
  const { guid } = await c.req.json<{ guid?: string }>().catch(() => ({ guid: undefined }));
  if (!game || game.hasFile || !guid) return c.json({ error: "That release can't be downloaded." }, 400);
  const title = await grabRelease(game.id, guid);
  if (!title) return c.json({ error: "That release is no longer available. Search again." }, 404);
  changed();
  return c.json<ActionResponse>({ result: "grabbed", title });
});

app.get("/api/games/:id/lineups", async (c) => {
  const game = await knownGame(c.req.param("id"));
  if (!game) return c.json({ error: "Unknown game" }, 404);
  try {
    return c.json(await lineups(game));
  } catch {
    return c.json({ error: "Could not load lineups from ESPN." }, 502);
  }
});

app.post("/api/games/:id/request", async (c) => {
  const game = await shownGame(c.req.param("id"));
  if (!game || game.monitored) return c.json({ error: "That game can't be requested." }, 400);
  await sportarr("PUT", `/api/events/${game.id}`, { monitored: true });
  const finished = isFinished(game);
  // Upcoming games have no release yet; Sportarr's RSS sync grabs them after the game.
  if (finished) await sportarr("POST", "/api/search/queue", { eventId: game.id });
  changed();
  return c.json<ActionResponse>({ result: finished ? "searching" : "requested", title: game.title });
});

app.post("/api/games/:id/cancel", async (c) => {
  const game = await shownGame(c.req.param("id"));
  if (!game || !isCancellable(game)) return c.json({ error: "That request can't be cancelled." }, 400);
  await sportarr("PUT", `/api/events/${game.id}`, { monitored: false });
  changed();
  return c.json<ActionResponse>({ result: "cancelled", title: game.title });
});

// Failed download: remove it, blocklist that release and let Sportarr search for another one.
app.post("/api/games/:id/retry", async (c) => {
  const game = await shownGame(c.req.param("id"));
  const queueId = game ? await failedQueueItem(game.id) : null;
  if (!game || queueId === null) return c.json({ error: "There's no failed download to retry." }, 400);
  const query = new URLSearchParams({ removalMethod: "removeFromClient", blocklistAction: "blocklistAndSearch" });
  await sportarr("DELETE", `/api/queue/${queueId}?${query}`);
  changed();
  return c.json<ActionResponse>({ result: "retrying", title: game.title });
});

app.get("/api/favorites", (c) => c.json(listFavorites()));

app.put("/api/favorites/:key", async (c) => {
  const { name, on } = await c.req.json<{ name?: string; on?: boolean }>().catch(() => ({ name: undefined, on: undefined }));
  const key = c.req.param("key");
  if (!/^[\w/-]+:\d+$/.test(key) || !name || typeof on !== "boolean") return c.json({ error: "Invalid team" }, 400);
  return c.json(setFavorite(key, name.slice(0, 80), on));
});

app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

app.use("/*", serveStatic({ root: "./dist" }));
// SPA fallback: tabs live in the query string, but keep deep links working.
app.get("*", serveStatic({ root: "./dist", path: "index.html" }));

startReleaseChecks();
serve({ fetch: app.fetch, port: PORT }, (info) => console.log(`game-request listening on :${info.port}`));
