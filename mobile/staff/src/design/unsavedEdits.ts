import type { Dialog } from '../features/sessions/screens/platform.ts'

/**
 * Editors with unsaved changes, so navigation that would drop them from outside (a destination tap popping the tab to
 * its root, an academy switch, a record that resets a stack) asks first. Each mounted `useEditorGuard` registers a
 * reader of its current dirty state; unmounting removes it.
 */
export class UnsavedEdits {
  private readonly readers = new Set<() => boolean>()

  register(isDirty: () => boolean): () => void {
    this.readers.add(isDirty)
    return () => void this.readers.delete(isDirty)
  }

  get any(): boolean {
    for (const read of this.readers) if (read()) return true
    return false
  }
}

export const unsavedEdits = new UnsavedEdits()

/** The editors' own Discard / Keep editing choice. */
export function discardDialog(onDiscard: () => void): Dialog {
  return {
    style: 'actionSheet',
    title: 'Discard your changes?',
    message: 'Your edits haven’t been saved.',
    actions: [{ title: 'Discard changes', role: 'destructive', onPress: onDiscard }, { title: 'Keep editing', role: 'cancel' }],
  }
}

/** Runs `proceed` at once when no editor has unsaved changes (or `affected` says none would be lost), else asks first. */
export function afterDiscarding(proceed: () => void, present: (dialog: Dialog) => void, edits: Pick<UnsavedEdits, 'any'> = unsavedEdits, affected = true) {
  if (!affected || !edits.any) return proceed()
  present(discardDialog(proceed))
}
