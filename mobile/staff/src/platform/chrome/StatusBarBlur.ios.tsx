import { Host, Mask, Rectangle, ZStack } from '@expo/ui/swift-ui'
import { foregroundStyle } from '@expo/ui/swift-ui/modifiers'
import { requireNativeView, requireOptionalNativeModule } from 'expo'
import { useContext, useEffect, useRef } from 'react'
import { Animated, StyleSheet, useColorScheme, View, type ViewProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { HalfSheetEdgeContext } from './halfSheetEdge.ts'
import { useSheetUnderBar } from './sheetTypes.ts'

const statusBlurModule = requireOptionalNativeModule<{ barInset?: boolean }>('EdraStatusBlur')
const NativeStatusBlur = statusBlurModule
  ? requireNativeView<ViewProps & { dark: boolean; edge?: 'top' | 'bottom'; insetForBar?: boolean }>('EdraStatusBlur')
  : null
/** The native view can inset a sheet page's scroll view by the sheet's bar (`insetForBar`). */
const barInsetSupported = statusBlurModule?.barInset === true
// Animated directly (not wrapped): the native view finds the page's scroll view among its own siblings.
const AnimatedStatusBlur = NativeStatusBlur ? Animated.createAnimatedComponent(NativeStatusBlur) : null

/**
 * Top safe-area protection matching the student app. With the native `EdraStatusBlur` module (modules/edra-status-blur)
 * it drives the iOS 26 soft scroll edge effect on the sibling scroll view, so mount it beside each page's scroll view.
 * The SwiftUI gradient below is only a fallback for binaries built without that module.
 */
export function StatusBarBlur({ extra = 0 }: { /** Extra height below the status bar, e.g. a page's top bar. */ extra?: number } = {}) {
  const { top } = useSafeAreaInsets()
  const dark = useColorScheme() === 'dark'
  if (top <= 0) return null
  if (NativeStatusBlur) {
    // The student app's protection. The native view is the scroll view's top edge element, so the soft edge covers
    // its whole height: the status bar plus `extra` (a page's top bar), keeping the bar's small title readable.
    // Page scroll views take the safe-area inset themselves (`usePageScroll`), so the taller element adds no gap.
    return <NativeStatusBlur pointerEvents="none" dark={dark} style={[styles.bar, { height: top + extra }]} />
  }
  return <SoftFade height={top + extra + 12} dark={dark} />
}

/**
 * The same soft scroll edge at the bottom, behind the floating navigation bar: content softens as it passes under the
 * bar. Only with the native module (no fallback gradient). Mount it beside the page's scroll view, like the top one.
 */
export function BottomBarBlur({ height }: { /** From the screen's bottom edge up past the navigation bar; changes animate. */ height: number }) {
  const dark = useColorScheme() === 'dark'
  const animated = useRef(new Animated.Value(height)).current
  const last = useRef(height)
  useEffect(() => {
    // Grows with the menu's opening spring; shrinks quickly so it never trails the menu's collapse.
    const growing = height > last.current
    last.current = height
    Animated.spring(animated, growing
      ? { toValue: height, useNativeDriver: false, stiffness: 260, damping: 30, mass: 1 }
      : { toValue: height, useNativeDriver: false, stiffness: 700, damping: 52, mass: 1 }).start()
  }, [animated, height])
  if (!AnimatedStatusBlur) return null
  return <AnimatedStatusBlur pointerEvents="none" dark={dark} edge="bottom" style={[styles.bottomBar, { height: animated }]} />
}

/**
 * How much shorter than a sheet's bar its under-bar soft edge is: UIKit feathers the effect past its element, so an
 * edge the bar's full height spilled well onto the content at rest.
 */
const SHEET_BAR_EDGE_TRIM = 20

/** Extra height of the short bottom edge above the home indicator in a sheet. */
const HOME_EDGE_EXTRA = 8

/**
 * The iOS 26 soft scroll edge at a fixed height on either edge of a page that has no status bar or floating bar of its
 * own, e.g. a sheet body under its navigation bar and above a floating action. Mount it beside the page's scroll view.
 *
 * A top edge in a sheet sits under the sheet's bar: the page's scroll view runs beneath the bar (inset natively by the
 * bar's height) and to the sheet's bottom edge, with a short soft edge over the home indicator. Pass `underBar={false}`
 * when other content sits between the bar and the scroll view, and `homeEdge={false}` when the page has its own bottom edge.
 */
export function ScrollEdge({ edge, height, underBar = true, homeEdge = true }: {
  edge: 'top' | 'bottom'; height: number; underBar?: boolean; homeEdge?: boolean
}) {
  const dark = useColorScheme() === 'dark'
  const barTop = useSheetUnderBar(!!NativeStatusBlur && barInsetSupported && edge === 'top' && underBar)
  const { bottom } = useSafeAreaInsets()
  const halfSheet = useContext(HalfSheetEdgeContext)
  if (!NativeStatusBlur) return null
  if (edge === 'bottom') return <NativeStatusBlur pointerEvents="none" dark={dark} edge="bottom" style={[styles.bottomBar, { height }]} />
  return (
    <>
      <NativeStatusBlur pointerEvents="none" dark={dark} edge="top" insetForBar={barTop > 0}
        style={[styles.bar, { height: barTop > 0 ? Math.max(height, barTop - SHEET_BAR_EDGE_TRIM) : halfSheet?.edge ?? height }]} />
      {barTop > 0 && homeEdge && bottom > 0 && (
        <NativeStatusBlur pointerEvents="none" dark={dark} edge="bottom" style={[styles.bottomBar, { height: bottom + HOME_EDGE_EXTRA }]} />
      )}
    </>
  )
}

/** Feathered material with a matching shade: soft protection that never changes the scroll view's insets. */
function SoftFade({ height, dark }: { height: number; dark: boolean }) {
  const shade = (alpha: number) => (dark ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`)
  return (
    <View pointerEvents="none" style={[styles.bar, { height }]}>
      <Host pointerEvents="none" ignoreSafeArea="all" style={StyleSheet.absoluteFill}>
        <ZStack>
          <Mask>
            <Rectangle modifiers={[foregroundStyle({ type: 'material', material: 'ultraThin' })]} />
            <Mask.Content>
              <Rectangle
                modifiers={[
                  foregroundStyle({
                    type: 'linearGradient',
                    colors: ['rgba(0,0,0,1)', 'rgba(0,0,0,0.92)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0)'],
                    startPoint: { x: 0, y: 0 },
                    endPoint: { x: 0, y: 1 },
                  }),
                ]}
              />
            </Mask.Content>
          </Mask>
          <Rectangle
            modifiers={[
              foregroundStyle({
                type: 'linearGradient',
                colors: [shade(0.55), shade(0.32), shade(0.08), shade(0)],
                startPoint: { x: 0, y: 0 },
                endPoint: { x: 0, y: 1 },
              }),
            ]}
          />
        </ZStack>
      </Host>
    </View>
  )
}

const styles = StyleSheet.create({
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20 },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20 },
})
