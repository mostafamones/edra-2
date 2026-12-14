import { useEffect, useRef } from 'react'
import { BackHandler } from 'react-native'
import type { Dialog } from '../features/sessions/screens/platform.ts'

/**
 * Unsaved-edit protection for an editor route (`guarded` in StackProps: no back button or swipe). `cancel()` leaves
 * at once when nothing changed, else asks Discard / Keep editing; Android's back button does the same.
 */
export function useEditorGuard({ dirty, busy, onLeave, present }: { dirty: boolean; busy?: boolean; onLeave: () => void; present: (dialog: Dialog) => void }) {
  const latest = useRef({ dirty, busy, onLeave, present })
  latest.current = { dirty, busy, onLeave, present }
  const cancel = () => {
    const { dirty: changed, busy: saving, onLeave: leave, present: show } = latest.current
    if (saving) return
    if (!changed) return leave()
    show({
      style: 'actionSheet',
      title: 'Discard your changes?',
      message: 'Your edits haven’t been saved.',
      actions: [{ title: 'Discard changes', role: 'destructive', onPress: leave }, { title: 'Keep editing', role: 'cancel' }],
    })
  }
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
