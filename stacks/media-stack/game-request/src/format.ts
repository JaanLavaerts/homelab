const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(timeZone: string, options: Intl.DateTimeFormatOptions) {
  const key = timeZone + JSON.stringify(options);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat("en-GB", { timeZone, ...options }));
  return fmtCache.get(key)!;
}

export const formatTime = (iso: string, timeZone: string) =>
  fmt(timeZone, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** "2026-11-30" -> "30/11" */
export const shortDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

export function dayLabel(day: string, today: string): string {
  const delta = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
  const name = { [-1]: "Yesterday", 0: "Today", 1: "Tomorrow" }[delta]
    ?? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return `${name} · ${shortDate(day)}`;
}

export const formatSize = (bytes: number) =>
  bytes > 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;

export function timeAgo(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
