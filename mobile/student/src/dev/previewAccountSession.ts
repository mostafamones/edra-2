import { AccountScope } from "../core/scope.ts";
import { PreferencesStore, memorySecureItems } from "../features/settings/preferences.ts";
import { SearchHistoryStore } from "../features/settings/searchHistory.ts";
import { PreviewAccountService } from "./previewAccount.ts";
import { seedPreviewSearchHistory } from "./previewSearch.ts";

const SHARED_PREVIEW_USER_ID = "00000000-0000-4000-8000-000000007001";

export type SharedPreviewAccount = Readonly<{
  scope: AccountScope;
  service: PreviewAccountService;
  preferences: PreferencesStore;
  searchHistory: SearchHistoryStore;
  ready: Promise<void>;
}>;

let shared: SharedPreviewAccount | null = null;

/**
 * Shared dev-only synthetic account used by `DevProfile` (`profileConnected`) and `DevSearch`
 * so Settings changes (`saveRecentSearches`, `Clear search history`, `timeFormat`, `autoAdvance`)
 * and Global Search recents operate on the same synthetic account using the real stores.
 */
export function getSharedPreviewAccount(): SharedPreviewAccount {
  if (shared) return shared;
  const storage = memorySecureItems();
  const scope = new AccountScope(SHARED_PREVIEW_USER_ID);
  const service = new PreviewAccountService("profileConnected");
  const preferences = new PreferencesStore(storage);
  const searchHistory = new SearchHistoryStore(storage);

  const ready = Promise.all([
    preferences.loadFor(scope).then(async () => {
      const res = await service.read({ scope });
      if (res.ok && scope.isActive) {
        preferences.applyServer(scope, res.value.preferences);
      }
    }),
    searchHistory.loadFor(scope).then(() => seedPreviewSearchHistory(searchHistory)),
  ]).then(() => undefined);

  shared = { scope, service, preferences, searchHistory, ready };
  return shared;
}

export function resetSharedPreviewAccount(): void {
  if (!shared) return;
  shared.scope.end();
  shared.preferences.reset();
  shared.searchHistory.reset();
  shared = null;
}
