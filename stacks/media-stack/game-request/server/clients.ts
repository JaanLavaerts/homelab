import { API_KEY, SPORTARR_URL } from "./config.ts";

export class UpstreamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function sportarr<T>(method: string, path: string, body?: unknown, timeoutMs = 30_000): Promise<T> {
  const res = await fetch(SPORTARR_URL + path, {
    method,
    headers: { "X-Api-Key": API_KEY, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) {
    // Sportarr explains rejections as {"success": false, "message": "..."}.
    let message = "";
    try {
      message = JSON.parse(text)?.message ?? "";
    } catch {
      message = text.slice(0, 200);
    }
    throw new UpstreamError(res.status, message || `Sportarr ${method} ${path.split("?")[0]} returned ${res.status}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

const ESPN_URL = "https://site.api.espn.com/apis/site/v2/sports/";
const ESPN_CACHE_MS = 5 * 60 * 1000;
const espnCache = new Map<string, { at: number; data: Promise<unknown> }>();

export function espn<T>(path: string): Promise<T> {
  const hit = espnCache.get(path);
  if (hit && Date.now() - hit.at < ESPN_CACHE_MS) return hit.data as Promise<T>;
  // Cache the promise so concurrent callers share one request.
  const data = fetch(ESPN_URL + path, {
    headers: { "User-Agent": "bakske-sports" },
    signal: AbortSignal.timeout(15_000),
  }).then((res) => {
    if (!res.ok) throw new UpstreamError(res.status, `ESPN ${path} returned ${res.status}`);
    return res.json();
  });
  espnCache.set(path, { at: Date.now(), data });
  data.catch(() => espnCache.delete(path));
  return data as Promise<T>;
}
