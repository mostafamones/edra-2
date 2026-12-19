import type { ReactNode } from "react";

/** One presented Android sheet: its rendered surface and its system back handling. */
export type SheetEntry = Readonly<{ element: ReactNode; onBack: () => void }>;

/**
 * Presented Android sheets in presentation order (the last one is on top). A sheet keeps its position when
 * it re-renders. Snapshots are immutable, so `useSyncExternalStore` re-renders only on real changes.
 */
export class SheetStack {
  private entries: readonly (readonly [number, SheetEntry])[] = [];
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = (): readonly (readonly [number, SheetEntry])[] => this.entries;

  get isEmpty(): boolean {
    return this.entries.length === 0;
  }

  /** Adds or updates sheet `id`; `null` removes it. */
  set(id: number, entry: SheetEntry | null): void {
    const index = this.entries.findIndex(([key]) => key === id);
    if (entry === null) {
      if (index < 0) return;
      this.entries = this.entries.filter(([key]) => key !== id);
    } else if (index < 0) {
      this.entries = [...this.entries, [id, entry]];
    } else {
      if (this.entries[index]![1] === entry) return;
      const next = [...this.entries];
      next[index] = [id, entry];
      this.entries = next;
    }
    for (const listener of [...this.listeners]) listener();
  }

  /** System back: the top sheet handles it (closing, or ignoring it while dismissal is disabled). */
  back(): boolean {
    const top = this.entries.at(-1);
    if (!top) return false;
    top[1].onBack();
    return true;
  }
}

/** Bottom padding that keeps an Android sheet above the keyboard and clear of the navigation bar. */
export function sheetKeyboardPadding(keyboardHeight: number, bottomInset: number): number {
  // React Native reports the keyboard height above the system bars; the edge-to-edge app window draws under them.
  return keyboardHeight > 0 ? keyboardHeight + bottomInset : 0;
}

/** Small leading inset for iOS sheet titles to clear rounded page-sheet corners; Android stays flush with the header inset. */
export const IOS_SHEET_TITLE_START_INSET = 8;

export function sheetTitleStartInset(platform: "ios" | "android"): number {
  return platform === "ios" ? IOS_SHEET_TITLE_START_INSET : 0;
}
