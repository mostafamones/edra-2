import { useEffect, useState, type ComponentRef, type RefObject } from 'react'
import { Keyboard, LayoutAnimation, Platform, type View } from 'react-native'

/**
 * iOS: how much of `view` the keyboard covers. Measured in the window when the keyboard moves, so the sheet's
 * offset and header count (KeyboardAvoidingView only knows its parent-relative frame). Android resizes the window.
 */
export function useKeyboardInset(view: RefObject<ComponentRef<typeof View> | null>): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    const move = (screenY: number | null, duration: number) =>
      view.current?.measureInWindow((_x, y, _width, height) => {
        if (duration > 0) LayoutAnimation.configureNext({ duration, update: { type: 'keyboard', duration } })
        setInset(screenY === null ? 0 : Math.max(y + height - screenY, 0))
      })
    const subs = [
      Keyboard.addListener('keyboardWillChangeFrame', (e) => move(e.endCoordinates.screenY, e.duration)),
      Keyboard.addListener('keyboardWillHide', (e) => move(null, e.duration)),
    ]
    return () => subs.forEach((s) => s.remove())
  }, [view])
  return inset
}
