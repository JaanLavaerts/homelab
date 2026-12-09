import type { Favorite } from "../shared/types.ts";
import { loadJson, saveJson } from "./store.ts";

// Shared by everyone using the app (no accounts), stored on the data volume.
const FILE = "favorites.json";
let favorites: Favorite[] = loadJson(FILE, []);

export const listFavorites = () => favorites;

export function setFavorite(key: string, name: string, on: boolean): Favorite[] {
  favorites = favorites.filter((f) => f.key !== key);
  if (on) favorites = [...favorites, { key, name }].sort((a, b) => a.name.localeCompare(b.name));
  saveJson(FILE, () => favorites, 0);
  return favorites;
}
