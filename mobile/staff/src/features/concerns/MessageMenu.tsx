import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { GlassSurface } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { MenuBackdrop } from './MenuBackdrop'

export type Rect = { x: number; y: number; width: number; height: number }
/** Where the held message sits on screen: its whole row (re-drawn above the dimmed thread) and the bubble itself. */
export type HoldAnchor = { row: Rect; bubble: Rect }
export type MessageMenuItem = { key: string; title: string; icon: string; destructive?: boolean; onPress(): void }

const EDGE = 8
const GAP = 8
const REACTIONS_HEIGHT = 50
const ROW_HEIGHT = 44
const MENU_PADDING = 6
const MENU_WIDTH = 230

/**
 * WhatsApp-style message menu: the held bubble lifts out of a blurred thread (so it can be screenshotted on its own)
 * with the reactions capsule over it and a compact action menu under it, both growing out of the bubble's side. The
 * group moves up or down as needed to fit on screen. Choosing a reaction replaces the viewer's own (one per person).
 */
export function MessageMenu({ anchor, own, preview, reactions, items, onClose }: {
  anchor: HoldAnchor; own: boolean; preview: ReactNode
  reactions: readonly { emoji: string; selected: boolean; onPress(): void }[] | null
  items: readonly MessageMenuItem[]
  onClose(): void
}) {
  const theme = useTheme()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [progress] = useState(() => new Animated.Value(0))
  const closing = useRef(false)

  useEffect(() => {
    Animated.spring(progress, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 260, mass: 0.8 }).start()
  }, [progress])

  const close = (then?: () => void) => {
    if (closing.current) return
    closing.current = true
    Animated.timing(progress, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
      onClose()
      then?.()
    })
  }

  const { bubble, row } = anchor
  const menuHeight = items.length * ROW_HEIGHT + MENU_PADDING * 2
  const top = insets.top + EDGE
  const floor = window.height - insets.bottom - EDGE
  const reactionsTop = bubble.y - GAP - REACTIONS_HEIGHT
  // Below the whole row, so the bubble's own reactions (hanging off its lower edge) stay visible.
  const below = Math.max(bubble.y + bubble.height, row.y + row.height)
  const menuBottom = below + GAP + menuHeight
  // Lift the group down below the status bar, or up above the home indicator, as little as needed.
  let shift = 0
  if (reactions && reactionsTop < top) shift = top - reactionsTop
  if (menuBottom + shift > floor) shift = floor - menuBottom
  if (reactions && reactionsTop + shift < top) shift = top - reactionsTop
  const menuTop = Math.min(below + GAP + shift, floor - menuHeight)
  const side = own
    ? { right: Math.max(EDGE, window.width - bubble.x - bubble.width) }
    : { left: Math.max(EDGE, bubble.x) }
  const grow = (from: 'top' | 'bottom') => ({
    opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }),
    transformOrigin: `${from} ${own ? 'right' : 'left'}`,
    transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }],
  })

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close()}>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
          <MenuBackdrop dark={theme.dark} />
          <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Close" onPress={() => close()} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={{
          position: 'absolute', left: row.x, top: row.y, width: row.width,
          transformOrigin: own ? 'right center' : 'left center',
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, shift] }) },
            // A small lift as it comes forward, settling back to its own size.
            { scale: progress.interpolate({ inputRange: [0, 0.55, 1], outputRange: [1, 1.035, 1] }) },
          ],
        }}>
          {preview}
        </Animated.View>
        {reactions && (
          <Animated.View style={[styles.reactionsBox, side, { top: reactionsTop + shift }, grow('bottom')]}>
            <GlassSurface radius={REACTIONS_HEIGHT / 2} style={styles.reactions}>
              {reactions.map((r) => (
                <Pressable key={r.emoji} accessibilityRole="button" accessibilityLabel={`React ${r.emoji}`} accessibilityState={{ selected: r.selected }}
                  onPress={() => close(r.onPress)} style={({ pressed }) => [styles.reaction,
                    (r.selected || pressed) && { backgroundColor: theme.dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.09)' }]}>
                  <Text style={styles.emoji}>{r.emoji}</Text>
                </Pressable>
              ))}
            </GlassSurface>
          </Animated.View>
        )}
        <Animated.View style={[styles.menuBox, side, { top: menuTop }, grow('top')]}>
          <GlassSurface radius={20} style={styles.menu}>
            {items.map((item) => (
              <Pressable key={item.key} accessibilityRole="button" onPress={() => close(item.onPress)}
                style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.fill }]}>
                <FeatureIcon name={item.icon} size={20} color={item.destructive ? theme.danger : theme.text} />
                <Text variant="body" color={item.destructive ? theme.danger : theme.text} style={styles.itemText}>{item.title}</Text>
              </Pressable>
            ))}
          </GlassSurface>
        </Animated.View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  reactionsBox: { position: 'absolute', height: REACTIONS_HEIGHT },
  reactions: { flexDirection: 'row', alignItems: 'center', height: REACTIONS_HEIGHT, paddingHorizontal: 5, gap: 1 },
  reaction: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 24, lineHeight: 30, includeFontPadding: false },
  menuBox: { position: 'absolute', width: MENU_WIDTH },
  // Rows sit inset with concentric corners (menu radius 20 - 6 inset), as in the selector popup.
  menu: { padding: MENU_PADDING },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, height: ROW_HEIGHT, paddingHorizontal: 12, borderRadius: 14 },
  itemText: { flex: 1 },
})
