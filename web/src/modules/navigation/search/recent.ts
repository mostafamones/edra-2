/** What the menu opened recently, per account and academy. Memory only, so names and records never outlive the tab or a sign-out. */
export type RecentItem = { title: string; detail?: string; href: string };
const recents = new Map<string, RecentItem[]>();

export const recentItems = (scope: string) => recents.get(scope) ?? [];
export function rememberRecent(scope: string, item: RecentItem) {
  recents.set(scope, [item, ...recentItems(scope).filter(entry => entry.href !== item.href)].slice(0, 5));
}

/** How often and how lately each command (by href) was chosen. Only hrefs are stored, so it may outlive the tab. */
type Usage = Record<string, { count: number; last: number }>;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const usageKey = (scope: string) => `edra:search-usage:${scope}`;

export function readUsage(scope: string): Usage {
  try { const value: unknown = JSON.parse(localStorage.getItem(usageKey(scope)) ?? "{}"); return value && typeof value === "object" ? value as Usage : {}; }
  catch { return {}; }
}
export function rememberUse(scope: string, href: string, now = Date.now()) {
  const usage = readUsage(scope), entry = usage[href];
  usage[href] = { count: (entry?.count ?? 0) + 1, last: now };
  const kept = Object.entries(usage).sort((a, b) => usageScore(b[1], now) - usageScore(a[1], now)).slice(0, 40);
  try { localStorage.setItem(usageKey(scope), JSON.stringify(Object.fromEntries(kept))); } catch { /* storage unavailable: ordering falls back to the catalog */ }
}
/** Frecency: uses count, halving every week since the last one, so habits rotate as they change. */
export function usageScore(entry: { count: number; last: number } | undefined, now = Date.now()) {
  return entry ? entry.count * 0.5 ** (Math.max(0, now - entry.last) / WEEK) : 0;
}
/** Most used first; unused entries keep their catalog order. */
export function byUsage<T extends { href: string }>(items: T[], usage: Usage, now = Date.now()) {
  return items.map((item, index) => ({ item, index, score: usageScore(usage[item.href], now) }))
    .sort((a, b) => b.score - a.score || a.index - b.index).map(entry => entry.item);
}
