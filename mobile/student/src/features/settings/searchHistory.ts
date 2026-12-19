import type { SecureItems } from "../../auth/secureStorage.ts";
import { Model } from "../../core/model.ts";
import type { AccountScope } from "../../core/scope.ts";

/**
 * Account-isolated recent search & recently viewed history store.
 * Integration point for the upcoming Global Search phase: Settings controls whether new entries are
 * recorded (`saveRecentSearches`) and clears the history for the active account.
 */
export type SearchViewedType = "unit" | "lesson" | "assignment" | "exam" | "announcement" | "academic_note";

export type SearchHistoryEntry =
  | Readonly<{ kind: "query"; id: string; text: string; updatedAt: number }>
  | Readonly<{
      kind: "viewed";
      id: string;
      itemType: SearchViewedType | "note";
      itemId: string;
      academyId: string;
      title: string;
      academyName?: string;
      unitId?: string | null;
      sectionId?: string | null;
      updatedAt: number;
    }>;

const KEY_PREFIX = "edra.student.search-history.v1.";
const MAX_ENTRIES = 25;

function storageKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

function parseEntries(raw: string | null): readonly SearchHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SearchHistoryEntry => {
      if (!item || typeof item !== "object") return false;
      const r = item as Record<string, unknown>;
      if (typeof r.id !== "string" || typeof r.updatedAt !== "number") return false;
      if (r.kind === "query") return typeof r.text === "string" && r.text.trim().length > 0;
      if (r.kind === "viewed") {
        return (
          typeof r.itemType === "string" &&
          typeof r.itemId === "string" &&
          typeof r.academyId === "string" &&
          typeof r.title === "string"
        );
      }
      return false;
    });
  } catch {
    return [];
  }
}

export class SearchHistoryStore extends Model {
  private readonly storage: SecureItems;
  private entries: readonly SearchHistoryEntry[] = [];
  private activeScope: AccountScope | null = null;
  private mutated = false;
  private generation = 0;

  constructor(storage: SecureItems) {
    super();
    this.storage = storage;
  }

  get items(): readonly SearchHistoryEntry[] {
    return this.entries;
  }

  reset(): void {
    this.generation += 1;
    this.activeScope = null;
    this.mutated = false;
    this.entries = [];
    this.changed();
  }

  async loadFor(scope: AccountScope): Promise<void> {
    if (!scope.isActive || this.activeScope === scope) return;
    this.generation += 1;
    const gen = this.generation;
    this.activeScope = scope;
    this.mutated = false;
    this.entries = [];
    this.changed();

    const raw = await this.storage.getItemAsync(storageKey(scope.userId)).catch(() => null);
    if (gen !== this.generation || !scope.isActive || this.activeScope !== scope || this.mutated) return;
    this.entries = parseEntries(raw);
    this.changed();
  }

  /** Records a search query when history saving is enabled. */
  async recordQuery(query: string, enabled: boolean): Promise<void> {
    const scope = this.activeScope;
    const trimmed = query.trim();
    if (!enabled || !scope?.isActive || !trimmed) return;
    this.mutated = true;
    const id = `q:${trimmed.toLowerCase()}`;
    const next: SearchHistoryEntry = { kind: "query", id, text: trimmed, updatedAt: Date.now() };
    this.entries = [next, ...this.entries.filter((e) => e.id !== id)].slice(0, MAX_ENTRIES);
    this.changed();
    await this.persist(scope.userId);
  }

  /** Records a recently viewed item when history saving is enabled. */
  async recordViewed(
    item: Readonly<{
      itemType: SearchViewedType;
      itemId: string;
      academyId: string;
      title: string;
      academyName?: string;
      unitId?: string | null;
      sectionId?: string | null;
    }>,
    enabled: boolean,
  ): Promise<void> {
    const scope = this.activeScope;
    if (!enabled || !scope?.isActive) return;
    this.mutated = true;
    const id = `v:${item.itemType}:${item.academyId}:${item.itemId}`;
    const next: SearchHistoryEntry = { kind: "viewed", id, ...item, updatedAt: Date.now() };
    this.entries = [next, ...this.entries.filter((e) => e.id !== id)].slice(0, MAX_ENTRIES);
    this.changed();
    await this.persist(scope.userId);
  }

  async remove(id: string): Promise<void> {
    const scope = this.activeScope;
    if (!scope?.isActive) return;
    this.mutated = true;
    this.entries = this.entries.filter((e) => e.id !== id);
    this.changed();
    await this.persist(scope.userId);
  }

  async clear(): Promise<void> {
    const scope = this.activeScope;
    if (!scope?.isActive) return;
    this.mutated = true;
    this.entries = [];
    this.changed();
    await this.storage.deleteItemAsync(storageKey(scope.userId)).catch(() => {});
  }

  async clearFor(userId: string): Promise<void> {
    if (this.activeScope?.userId === userId) this.reset();
    await this.storage.deleteItemAsync(storageKey(userId)).catch(() => {});
  }

  private async persist(userId: string): Promise<void> {
    await this.storage.setItemAsync(storageKey(userId), JSON.stringify(this.entries)).catch(() => {});
  }
}
