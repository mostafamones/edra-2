import { createContext, useContext, useEffect } from 'react'
import { BackHandler } from 'react-native'

/** Back handler of the content of a presentation that receives the Android back button itself (a modal cover). */
export type BackHandlerFn = () => boolean

/**
 * Set by a full-screen cover: Android delivers Back to the modal (`onRequestClose`), never to `BackHandler`
 * listeners, so the cover asks the registered content handler first.
 */
export const SheetBackContext = createContext<((handler: BackHandlerFn) => () => void) | undefined>(undefined)

/**
 * Android Back for the current presentation: inside a cover, the cover forwards Back to `handler`; elsewhere a
 * `BackHandler` listener. `handler` returns true when it handled Back (routed or asked about unsaved changes).
 * iOS has no Back button, so nothing changes there.
 */
export function useSheetBack(handler: BackHandlerFn) {
  const register = useContext(SheetBackContext)
  useEffect(() => {
    if (!register) {
      const subscription = BackHandler.addEventListener('hardwareBackPress', handler)
      return () => subscription.remove()
    }
    return register(handler)
  }, [register, handler])
}
