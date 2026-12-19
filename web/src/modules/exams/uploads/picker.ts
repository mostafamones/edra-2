/**
 * Departure exemption for app-initiated file pickers. Opening the browser's file chooser hides or blurs the page
 * on some platforms; the departure monitor asks `isPickerExempt()` before counting such a signal.
 *
 * `beginPickerExemption()` is called synchronously from the Add files click, before `input.click()`. The returned
 * `end()` is called on the input's `change` or `cancel` event, on window `focus` after the chooser closes, and on
 * unmount. After `end()` a short grace window covers late visibility events. An exemption that is never ended
 * expires after `PICKER_MAX_MS`, so a lost cancel can never exempt a later deliberate departure.
 */

export const PICKER_GRACE_MS = 1500;
export const PICKER_MAX_MS = 120_000;

type Clock = () => number;
let clock: Clock = () => Date.now();
const open = new Map<number, number>();
let graceUntil = 0;
let nextId = 1;

export function isPickerExempt(at: number = clock()): boolean {
  if (at < graceUntil) return true;
  for (const [id, startedAt] of open) {
    if (at - startedAt < PICKER_MAX_MS) return true;
    open.delete(id);
  }
  return false;
}

export function beginPickerExemption(): () => void {
  const id = nextId++;
  open.set(id, clock());
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (!open.delete(id)) return;
    graceUntil = Math.max(graceUntil, clock() + PICKER_GRACE_MS);
  };
}

/**
 * Wires an exemption to a file input for one chooser presentation: ends on change, cancel or the window regaining
 * focus (whichever comes first). Returns a disposer for unmount.
 */
export function exemptFileInput(input: HTMLInputElement, target: Window = window): () => void {
  const end = beginPickerExemption();
  const finish = () => {
    end();
    input.removeEventListener("change", finish);
    input.removeEventListener("cancel", finish);
    target.removeEventListener("focus", onFocus);
  };
  // Focus can fire before `change` on some browsers; defer so a selected file still ends through `change` first.
  const onFocus = () => { target.setTimeout(finish, 300); };
  input.addEventListener("change", finish);
  input.addEventListener("cancel", finish);
  target.addEventListener("focus", onFocus);
  return finish;
}

/** Test seam. */
export function resetPickerExemptions(next: Clock = () => Date.now()) {
  clock = next;
  open.clear();
  graceUntil = 0;
  nextId = 1;
}
