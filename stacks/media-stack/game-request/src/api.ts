import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type {
  ActionResponse, AppConfig, Favorite, GameState, GamesResponse, LineupsResponse, ReleasesResponse,
} from "../shared/types.ts";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

const post = <T,>(url: string, body?: unknown) =>
  api<T>(url, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const useConfig = () =>
  useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/api/config"), staleTime: Infinity });

/**
 * Game list kept up to date by the server's event stream. Polling only runs while the
 * stream is down (it reconnects by itself).
 */
export function useGames(tab: string | undefined) {
  const qc = useQueryClient();
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!tab) return;
    const source = new EventSource(`/api/stream?tab=${encodeURIComponent(tab)}`);
    source.addEventListener("games", (e) => {
      qc.setQueryData(["games", tab], JSON.parse((e as MessageEvent).data) as GamesResponse);
      setLive(true);
    });
    source.onerror = () => setLive(false);
    return () => {
      source.close();
      setLive(false);
    };
  }, [tab, qc]);

  return useQuery({
    queryKey: ["games", tab],
    queryFn: () => api<GamesResponse>(`/api/games?tab=${encodeURIComponent(tab!)}`),
    enabled: !!tab,
    placeholderData: keepPreviousData,
    staleTime: live ? Infinity : 0,
    refetchOnWindowFocus: !live,
    refetchInterval: live ? false : (q) => (q.state.data?.games.some((g) => g.watch) ? 5000 : 60_000),
  });
}

export const useReleaseDetails = (id: number, enabled: boolean, checkedAt: string | undefined) =>
  useQuery({
    // checkedAt in the key: a newer background search refetches the details.
    queryKey: ["releases", id, checkedAt],
    queryFn: () => api<ReleasesResponse | null>(`/api/games/${id}/releases`),
    enabled: enabled && !!checkedAt,
    staleTime: Infinity,
  });

export function useSearchAgain(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => post<ReleasesResponse>(`/api/games/${id}/releases/search`),
    onSuccess: (data) => qc.setQueryData(["releases", id, data.checkedAt], data),
    onSettled: () => qc.invalidateQueries({ queryKey: ["games"] }),
  });
}

export const useLineups = (id: number, enabled: boolean) =>
  useQuery({
    queryKey: ["lineups", id],
    queryFn: () => api<LineupsResponse>(`/api/games/${id}/lineups`),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });

export type GameAction =
  | { id: number; action: "request" | "cancel" | "retry" }
  | { id: number; action: "grab"; guid: string };

export function useGameAction(tab: string) {
  const qc = useQueryClient();
  const key = ["games", tab];
  return useMutation({
    mutationFn: (a: GameAction) =>
      post<ActionResponse>(`/api/games/${a.id}/${a.action}`, a.action === "grab" ? { guid: a.guid } : undefined),
    onMutate: async (a) => {
      if (a.action !== "request" && a.action !== "cancel") return {};
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<GamesResponse>(key);
      const state: GameState = a.action === "request" ? "requested" : "open";
      qc.setQueryData<GamesResponse>(key, (old) => old && {
        ...old,
        games: old.games.map((g) => (g.id === a.id ? { ...g, state, watch: a.action === "request" } : g)),
      });
      return { previous };
    },
    onError: (_err, _vars, ctx) => ctx?.previous && qc.setQueryData(key, ctx.previous),
    onSettled: () => qc.invalidateQueries({ queryKey: ["games"] }),
  });
}

export const useFavorites = () =>
  useQuery({ queryKey: ["favorites"], queryFn: () => api<Favorite[]>("/api/favorites"), staleTime: 60_000 });

export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, name, on }: { key: string; name: string; on: boolean }) =>
      api<Favorite[]>(`/api/favorites/${encodeURIComponent(key)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, on }),
      }),
    onSuccess: (data) => qc.setQueryData(["favorites"], data),
  });
}
