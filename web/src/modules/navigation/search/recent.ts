/** What the menu opened recently, per account and academy. Memory only, so nothing outlives the tab or a sign-out. */
export type RecentItem = { title: string; detail?: string; href: string };
const recents = new Map<string, RecentItem[]>();

export const recentItems = (scope: string) => recents.get(scope) ?? [];
export function rememberRecent(scope: string, item: RecentItem) {
  recents.set(scope, [item, ...recentItems(scope).filter(entry => entry.href !== item.href)].slice(0, 5));
}
