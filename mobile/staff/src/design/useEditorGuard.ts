import { useEffect, useRef } from 'react'
import { BackHandler } from 'react-native'
import type { Dialog } from '../features/sessions/screens/platform.ts'
import { discardDialog, unsavedEdits } from './unsavedEdits.ts'

/**
 * Unsaved-edit protection for an editor route (`guarded` in StackProps: no back button or swipe). `cancel()` leaves
 * at once when nothing changed, else asks Discard / Keep editing; Android's back button does the same. While mounted
 * the editor's dirty state is visible to the shell (`unsavedEdits`), so navigation from outside asks first too.
 */
export function useEditorGuard({ dirty, busy, onLeave, present }: { dirty: boolean; busy?: boolean; onLeave: () => void; present: (dialog: Dialog) => void }) {
  const latest = useRef({ dirty, busy, onLeave, present })
  latest.current = { dirty, busy, onLeave, present }
  const cancel = () => {
    const { dirty: changed, busy: saving, onLeave: leave, present: show } = latest.current
    if (saving) return
    if (!changed) return leave()
    show(discardDialog(leave))
  }
  useEffect(() => unsavedEdits.register(() => latest.current.dirty), [])
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel()
      return true
    })
    return () => subscription.remove()
    // `cancel` reads the latest values through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return cancel
}
