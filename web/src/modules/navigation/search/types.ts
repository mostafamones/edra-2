import type { SearchRecord } from "@/lib/search";
export type SearchGroup = { label: string; records: SearchRecord[] };
export type SearchResponse = { userId: string; academyId: string; groups: SearchGroup[]; unavailable: string[] };
export type SearchOutcome = { ok: true; value: SearchResponse } | { ok: false; message: string };

export { matchesSearch } from "@/lib/search";

/** Inside Settings, "/" opens settings search; the settings panel is a dialog, but other dialogs and fields keep the key. */
export function slashOpensSettingsSearch(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "defaultPrevented" | "repeat">, target: EventTarget | null) {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented || event.repeat) return false;
  if (!(target instanceof Element)) return true;
  if (target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"]')) return false;
  const dialog = target.closest('[role="dialog"],[role="alertdialog"]');
  return !dialog || dialog.matches('[data-settings-panel]');
}

/** Opens the command palette from elsewhere, such as the settings search button. */
export const OPEN_SEARCH_EVENT = "edra:open-search";
export function openSearch() { window.dispatchEvent(new Event(OPEN_SEARCH_EVENT)); }
export function commandShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "defaultPrevented" | "repeat">) {
  return event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && !event.defaultPrevented && !event.repeat;
}
export function slashOpensSearch(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "defaultPrevented" | "repeat">, target: EventTarget | null) {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented || event.repeat) return false;
  return !(target instanceof Element && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="dialog"]'));
}
