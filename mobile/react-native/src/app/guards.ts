// The questions an open marking sheet asks before the shell leaves it (academy switch, record routes). A request
// still sending only says it is finishing: nothing can be saved, retried or discarded until it answers. An
// unconfirmed work status is named as such (Retry, or leave it deliberately); unsaved marks keep Save / Discard.
import type { AssignmentsModel } from '../features/assignments/assignments.ts'
import type { MarkingModel } from '../features/assignments/marking.ts'
import type { Dialog as ConfirmDialog } from '../features/assignments/platform.ts'
import type { Dialog as AlertDialog } from '../features/sessions/screens/platform.ts'
import type { SwitchGuard } from './shell.ts'

const busyTitle = (marking: MarkingModel) => (marking.isWorkSaving ? 'Recording work status' : 'Saving marks')
const WORK_TITLE = 'Work status not confirmed'
const MAY_HAVE_APPLIED = 'It may already have applied.'

/** The academy switch dialog for a guard from `Shell.chooseAcademy`. */
export function switchDialog(guard: SwitchGuard): ConfirmDialog {
  const { marking } = guard
  switch (guard.kind) {
    case 'busy':
      return { title: busyTitle(marking), message: 'Switch academy when it finishes.', actions: [{ title: 'OK', role: 'cancel' }] }
    case 'work':
      return {
        title: WORK_TITLE,
        message: MAY_HAVE_APPLIED,
        actions: [
          { title: 'Retry', onPress: () => void guard.retryWork() },
          { title: 'Switch without confirming', role: 'destructive', onPress: guard.discard },
          { title: 'Keep open', role: 'cancel' },
        ],
      }
    case 'marks': {
      const unconfirmed = marking.isUncertain
      return {
        title: unconfirmed ? 'Marks not confirmed' : 'Save marks before switching academy?',
        actions: [
          { title: unconfirmed ? 'Retry' : 'Save', disabled: !marking.canRequestSave, onPress: () => void guard.save() },
          { title: 'Discard', role: 'destructive', onPress: guard.discard },
          { title: 'Keep editing', role: 'cancel' },
        ],
      }
    }
  }
}

/** Why a record or assessment can't open over the marking sheet, or null when it can. */
export function recordGuardDialog(assignments: Pick<AssignmentsModel, 'leaveGuard' | 'activeMarking'>, target: 'record' | 'assessment'): AlertDialog | null {
  const kind = assignments.leaveGuard
  const marking = assignments.activeMarking
  if (kind === null || marking === null) return null
  const ok = { title: 'OK', role: 'cancel' as const }
  switch (kind) {
    case 'busy':
      return { style: 'alert', title: busyTitle(marking), message: `Open this ${target} when it finishes.`, actions: [ok] }
    case 'work':
      return {
        style: 'alert',
        title: WORK_TITLE,
        message: `Retry it or close the student's marking before opening this ${target}.`,
        actions: [
          // Re-checked on press: the alert can outlive the state it was opened for.
          { title: 'Retry', onPress: () => { if (assignments.activeMarking === marking && assignments.leaveGuard === 'work') void marking.retryWork() } },
          ok,
        ],
      }
    case 'marks':
      return marking.isUncertain && !marking.hasChanges
        ? { style: 'alert', title: 'Marks not confirmed', message: `Retry or discard the assignment marks before opening this ${target}.`, actions: [ok] }
        : { style: 'alert', title: 'Unsaved marks', message: `Save or discard your unsaved assignment marks before opening this ${target}.`, actions: [ok] }
  }
}
