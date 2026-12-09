import { gamesForTab } from "./games.ts";

type Send = (payload: string) => Promise<void>;

const clients = new Map<Send, string>();
const lastPayload = new Map<string, string>();
const TICK_MS = 3000;
let timer: NodeJS.Timeout | null = null;
let kickTimer: NodeJS.Timeout | null = null;
let running = false;

async function broadcast() {
  if (running) return;
  running = true;
  try {
    for (const tab of new Set(clients.values())) {
      try {
        const payload = JSON.stringify(await gamesForTab(tab));
        if (payload === lastPayload.get(tab)) continue;
        lastPayload.set(tab, payload);
        for (const [send, t] of clients) if (t === tab) send(payload).catch(() => clients.delete(send));
      } catch (err) {
        console.error(`Live update for ${tab} failed:`, (err as Error).message);
      }
    }
  } finally {
    running = false;
  }
}

/** Push changes now instead of at the next tick (after an action or a finished release search). */
export function kick() {
  if (!clients.size || kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    broadcast();
  }, 300);
}

/** Record the snapshot a new client starts with, so the next tick doesn't resend it. */
export function prime(tab: string, payload: string) {
  if (!lastPayload.has(tab)) lastPayload.set(tab, payload);
}

export function subscribe(tab: string, send: Send): () => void {
  clients.set(send, tab);
  timer ??= setInterval(broadcast, TICK_MS);
  return () => {
    clients.delete(send);
    if (!clients.size && timer) {
      clearInterval(timer);
      timer = null;
      lastPayload.clear();
    }
  };
}
