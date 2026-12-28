import type { ConnectedAcademy } from "../../api/academies.ts";
import type {
  AuthorizedSearchIndex,
  RecentUnitItem,
  SearchErrorCode,
  SearchLearningItem,
  SearchNoteItem,
  SearchType,
  SearchWorkItem,
  StudentSearchResponse,
  StudentSearchService,
} from "../../api/studentSearch.ts";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { ALL_ACADEMIES, sameSelection, type HomeSelection } from "../home/selection.ts";
import type { SearchHistoryEntry, SearchHistoryStore, SearchViewedType } from "../settings/searchHistory.ts";

export type SearchPhase = "loading" | "ready" | "failed" | "blocked";

export type SearchModelDeps = Readonly<{
  service: StudentSearchService;
  scope: AccountScope;
  selection: HomeSelection;
  academies: readonly ConnectedAcademy[];
  history: SearchHistoryStore;
  shouldSaveHistory: () => boolean;
  onAccessLost?: () => void;
  debounceMs?: number;
}>;

const DEFAULT_DEBOUNCE_MS = 220;
const OVERFLOW_EPSILON = 4;

/** Ordered segments in the horizontal search filter row: academy switcher leads so it is visible first. */
export const SEARCH_FILTER_ROW_SEGMENTS = ["academy", "divider", "filters"] as const;
export type SearchFilterRowSegment = (typeof SEARCH_FILTER_ROW_SEGMENTS)[number];

/** Default academy scope when Search opens: All academies whenever multiple academies are connected. */
export function defaultSearchSelection(academies: readonly ConnectedAcademy[], fallback: HomeSelection): HomeSelection {
  return academies.length > 1 ? ALL_ACADEMIES : fallback;
}

/** Whether a horizontal scroll row has scrolled past its leading edge and clipped content on the start side. */
export function hasLeadingOverflow(contentWidth: number, viewportWidth: number, scrollX: number): boolean {
  if (!Number.isFinite(contentWidth) || !Number.isFinite(viewportWidth) || !Number.isFinite(scrollX)) return false;
  if (contentWidth <= 0 || viewportWidth <= 0) return false;
  if (contentWidth - viewportWidth <= OVERFLOW_EPSILON) return false;
  return scrollX > OVERFLOW_EPSILON;
}

/** Whether a horizontal scroll row still has off-screen content toward its trailing edge. */
export function hasHorizontalOverflow(contentWidth: number, viewportWidth: number, scrollX: number): boolean {
  if (!Number.isFinite(contentWidth) || !Number.isFinite(viewportWidth) || !Number.isFinite(scrollX)) return false;
  if (contentWidth <= 0 || viewportWidth <= 0) return false;
  return contentWidth - viewportWidth - Math.max(0, scrollX) > OVERFLOW_EPSILON;
}

export function searchErrorMessage(code: SearchErrorCode): string {
  switch (code) {
    case "network":
      return "Couldn’t reach Edra. Check your connection and try again.";
    case "rate_limited":
      return "Too many searches right now. Wait a moment and try again.";
    case "student_required":
      return "Sign in with a student account to search.";
    case "not_found":
      return "This academy is no longer connected.";
    default:
      return "Couldn’t complete your search. Try again.";
  }
}

function isViewedAuthorized(
  entry: Extract<SearchHistoryEntry, { kind: "viewed" }>,
  authorized: AuthorizedSearchIndex | null,
  activeAcademies: ReadonlySet<string>,
  connectedAcademies: ReadonlySet<string>,
  selection: HomeSelection,
  filter: SearchType,
): boolean {
  if (entry.itemType === "note") return false;
  const isNote = entry.itemType === "announcement" || entry.itemType === "academic_note";
  if (isNote ? !connectedAcademies.has(entry.academyId) : !activeAcademies.has(entry.academyId)) return false;
  if (selection.kind === "academy" && entry.academyId !== selection.academyId) return false;
  if (filter === "lessons" && entry.itemType !== "unit" && entry.itemType !== "lesson") return false;
  if (filter === "work" && entry.itemType !== "assignment" && entry.itemType !== "exam") return false;
  if (filter === "notes" && !isNote) return false;
  if (!authorized) return false;
  const key = `${entry.academyId}:${entry.itemId}`;
  switch (entry.itemType) {
    case "unit":
      return authorized.units.has(key);
    case "lesson":
      return authorized.lessons.has(key);
    case "assignment":
      return authorized.assignments.has(key);
    case "exam":
      return authorized.exams.has(key);
    case "announcement":
      return authorized.announcements.has(key);
    case "academic_note":
      return authorized.academicNotes.has(key);
  }
}

export class SearchModel extends Model {
  query = "";
  filter: SearchType = "all";
  selection: HomeSelection;
  phase: SearchPhase = "loading";
  error: string | null = null;
  response: StudentSearchResponse | null = null;
  recentUnits: readonly RecentUnitItem[] = [];
  authorized: AuthorizedSearchIndex | null = null;

  private readonly deps: SearchModelDeps;
  private readonly request = new LatestRequest();
  private academies: readonly ConnectedAcademy[];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private started = false;
  private refreshCount = 0;

  constructor(deps: SearchModelDeps) {
    super();
    this.deps = deps;
    this.selection = deps.selection;
    this.academies = deps.academies;
  }

  get activeQuery(): string {
    return this.query.trim();
  }

  get hasQuery(): boolean {
    return this.activeQuery.length > 0;
  }

  get lessons(): readonly SearchLearningItem[] {
    return this.hasQuery && this.response ? this.response.lessons : [];
  }

  get work(): readonly SearchWorkItem[] {
    return this.hasQuery && this.response ? this.response.work : [];
  }

  get notes(): readonly SearchNoteItem[] {
    return this.hasQuery && this.response ? this.response.notes : [];
  }

  get totalResults(): number {
    return this.lessons.length + this.work.length + this.notes.length;
  }

  get canBroaden(): boolean {
    const hasMultipleAcademies = this.academies.length > 1;
    return this.filter !== "all" || (hasMultipleAcademies && this.selection.kind === "academy");
  }

  /** Removable recent search queries from SearchHistoryStore. */
  get recentQueries(): readonly Extract<SearchHistoryEntry, { kind: "query" }>[] {
    return this.deps.history.items.filter((item): item is Extract<SearchHistoryEntry, { kind: "query" }> => item.kind === "query");
  }

  /** Server-authorized recent units filtered by current academy selection and filter. */
  get visibleRecentUnits(): readonly RecentUnitItem[] {
    if (this.filter === "work" || this.filter === "notes") return [];
    const active = this.activeAcademyIds();
    return this.recentUnits.filter(
      (unit) => active.has(unit.academyId) && (this.selection.kind === "all" || unit.academyId === this.selection.academyId),
    );
  }

  /** Recently viewed items strictly filtered by server authority, active academies, selection and filter. */
  get recentlyViewed(): readonly Extract<SearchHistoryEntry, { kind: "viewed" }>[] {
    const active = this.activeAcademyIds();
    const connected = new Set(this.academies.map((a) => a.id));
    return this.deps.history.items.filter(
      (item): item is Extract<SearchHistoryEntry, { kind: "viewed" }> =>
        item.kind === "viewed" && isViewedAuthorized(item, this.authorized, active, connected, this.selection, this.filter),
    );
  }

  /** Removes a withdrawn/retracted note immediately from current search results and authorized index. */
  removeNoteLocally(kind: "announcement" | "academic_note", academyId: string, id: string): void {
    if (!this.active) return;
    const key = `${academyId}:${id}`;
    if (this.response) {
      this.response = {
        ...this.response,
        notes: this.response.notes.filter((item) => !(item.kind === kind && item.id === id)),
      };
    }
    if (this.authorized) {
      const nextAnn = new Set(this.authorized.announcements);
      const nextNotes = new Set(this.authorized.academicNotes);
      if (kind === "announcement") nextAnn.delete(key);
      else nextNotes.delete(key);
      this.authorized = {
        ...this.authorized,
        announcements: nextAnn,
        academicNotes: nextNotes,
      };
    }
    this.changed();
  }

  start(): void {
    if (this.started || !this.active) return;
    this.started = true;
    void this.execute();
  }

  setContext(academies: readonly ConnectedAcademy[], selection: HomeSelection, refreshCount: number): void {
    if (!this.active) return;
    const prevRefresh = this.refreshCount;
    this.refreshCount = refreshCount;
    this.academies = academies;

    // If the currently selected academy was disconnected, fall back safely.
    let selectionChanged = false;
    const currentSelection = this.selection;
    if (currentSelection.kind === "academy" && !academies.some((a) => a.id === currentSelection.academyId)) {
      this.selection = selection;
      selectionChanged = true;
    }

    if (selectionChanged || (this.started && prevRefresh !== refreshCount)) {
      this.clearDebounce();
      void this.execute();
      return;
    }
    this.changed();
  }

  setQuery(next: string): void {
    if (!this.active) return;
    this.query = next;
    this.changed();
    this.clearDebounce();
    if (!next.trim()) {
      void this.execute();
      return;
    }
    const delay = this.deps.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    if (delay <= 0) {
      void this.execute();
      return;
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.execute();
    }, delay);
  }

  submit(): void {
    if (!this.active) return;
    this.clearDebounce();
    const trimmed = this.activeQuery;
    if (trimmed) {
      void this.deps.history.recordQuery(trimmed, this.deps.shouldSaveHistory());
    }
    void this.execute();
  }

  selectRecentQuery(text: string): void {
    if (!this.active) return;
    this.clearDebounce();
    this.query = text;
    void this.deps.history.recordQuery(text, this.deps.shouldSaveHistory());
    this.changed();
    void this.execute();
  }

  setFilter(next: SearchType): void {
    if (!this.active || this.filter === next) return;
    this.filter = next;
    this.clearDebounce();
    this.changed();
    void this.execute();
  }

  setSelection(next: HomeSelection): void {
    if (!this.active || sameSelection(this.selection, next)) return;
    this.selection = next;
    this.clearDebounce();
    this.changed();
    void this.execute();
  }

  clearQuery(): void {
    if (!this.active) return;
    this.clearDebounce();
    this.query = "";
    this.changed();
    void this.execute();
  }

  broaden(): void {
    if (!this.active) return;
    this.clearDebounce();
    this.filter = "all";
    if (this.academies.length > 1) {
      this.selection = ALL_ACADEMIES;
    }
    this.changed();
    void this.execute();
  }

  retry(): void {
    if (!this.active || this.phase === "blocked") return;
    this.clearDebounce();
    void this.execute();
  }

  recordViewed(item: Readonly<{
    itemType: SearchViewedType;
    itemId: string;
    academyId: string;
    title: string;
    academyName?: string;
    unitId?: string | null;
    sectionId?: string | null;
  }>): void {
    if (!this.active) return;
    const trimmed = this.activeQuery;
    const save = this.deps.shouldSaveHistory();
    if (trimmed) void this.deps.history.recordQuery(trimmed, save);
    void this.deps.history.recordViewed(item, save);
  }

  removeHistoryItem(id: string): void {
    if (!this.active) return;
    void this.deps.history.remove(id);
  }

  dispose(): void {
    this.disposed = true;
    this.clearDebounce();
    this.request.cancel();
  }

  private get active(): boolean {
    return !this.disposed && this.deps.scope.isActive;
  }

  private activeAcademyIds(): ReadonlySet<string> {
    return new Set(this.academies.filter((a) => a.access === "active").map((a) => a.id));
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private async execute(): Promise<void> {
    if (!this.active) return;
    const ticket = this.request.begin();
    this.phase = "loading";
    this.error = null;
    this.changed();

    const academyId = this.selection.kind === "academy" ? this.selection.academyId : null;
    const res = await this.deps.service.search({
      scope: this.deps.scope,
      query: this.activeQuery,
      type: this.filter,
      academyId,
      signal: ticket.signal,
    });

    if (!this.active || !ticket.isCurrent()) return;

    if (!res.ok) {
      if (res.error === "cancelled" || res.error === "unauthenticated") return;
      if (res.error === "student_required") {
        this.phase = "blocked";
        this.response = null;
        this.recentUnits = [];
        this.authorized = null;
        this.error = searchErrorMessage(res.error);
        this.deps.onAccessLost?.();
        this.changed();
        return;
      }
      if (res.error === "not_found") {
        this.response = null;
        this.recentUnits = [];
        this.authorized = null;
        this.deps.onAccessLost?.();
      }
      this.phase = "failed";
      this.error = searchErrorMessage(res.error);
      this.changed();
      return;
    }

    this.response = res.value;
    if (!res.value.query) {
      this.recentUnits = res.value.recentUnits;
      this.authorized = res.value.authorized;
    }
    this.phase = "ready";
    this.error = null;
    this.changed();
  }
}
