import { setMoreMenuOpen, setRouteLeaving, useRouteLeaving } from '../chrome/navState.ts'
import { useEffect, useRef, useState, type ComponentRef } from 'react'
import {
  Animated, Easing, Keyboard, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions,
  type ColorValue,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { DEFAULT_ORDER, destinationInfo, moveTo, PINNED_COUNT, pinnedInOrder, type Destination, type NavPrefs } from '../app/destinations.ts'
import type { SearchEntry, UniversalSearchDeps } from '../app/universalSearch.ts'
import type { Academy } from '../features/access/academies.ts'
import type { SessionsPlatform } from '../features/sessions/screens/platform.ts'
import { type, useColors } from '../features/sessions/screens/theme.ts'
import { GlassCapsule } from '../platform/chrome/Controls'
import { FeatureIcon } from '../platform/chrome/FeatureIcon.tsx'
import type { Rect } from '../platform/chrome/menuPlacement.ts'
import { MoreMenuMorph, MorphMenuElement } from '../platform/chrome/MoreMenuMorph'
import { ScrollEdge } from '../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../platform/chrome/scrollEdgeLayout.ts'
import { UniversalSearchOverlay } from './UniversalSearchOverlay.tsx'

const BAR = 58
/** The floating navigation bar's side inset; bars floating above it (a bulk-selection bar) line up with it. */
export const NAV_INSET = 22
const ROLES: Record<string, string> = { owner: 'Owner', head_admin: 'Head Admin', admin: 'Admin', instructor: 'Instructor' }

/** Space the floating bar takes above the screen's bottom safe area, which pages add to their own bottom inset. */
export const NAV_SPACE = Platform.OS === 'ios' ? 66 : 78

export type ShellNavProps = Readonly<{
  prefs: NavPrefs
  current: Destination
  /** A full-screen route is open, or no academy is selected. */
  hidden: boolean
  academies: readonly Academy[]
  academy: Academy
  academyIcon: (icon: string) => string
  onSelect: (destination: Destination) => void
  /** Universal staff search sources for the selected academy. */
  searchDeps: UniversalSearchDeps
  /** Routes a tapped universal search result to its native screen. */
  onOpenSearchEntry: (entry: SearchEntry) => void
  /** Chooses another academy; the shell's unsaved-work guard decides whether it happens. */
  onChooseAcademy: (academyId: string) => void
  /** Each drag changes the order at once; the first three destinations are the bar's. */
  onReorder: (prefs: NavPrefs) => void
  platform: Pick<SessionsPlatform, 'Sheet' | 'Header'>
}>

function useKeyboardShown() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true))
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  return shown
}

/**
 * The shell's custom floating navigation overlay: one connected full-width glass capsule with three pinned
 * destinations and a More control, plus a separate Search circle on the far right. More morphs directly from
 * its own control; Search morphs the bar into a return control and its own circle into the search field, over a
 * full-screen universal search, and preserves the prior tab.
 */
export function ShellNav(props: ShellNavProps) {
  const { prefs, current, hidden, academies, academy, platform } = props
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const keyboard = useKeyboardShown()
  const scheme = useColorScheme()
  const barRef = useRef<ComponentRef<typeof View>>(null)
  const [menuAnchor, setMenuAnchor] = useState<Rect | null>(null)
  const [menuCloseRequest, setMenuCloseRequest] = useState(0)
  const [barCovered, setBarCovered] = useState(false)
  const [sheet, setSheet] = useState<'academy' | 'customize' | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchCovering, setSearchCovering] = useState(false)
  const afterMenu = useRef<(() => void) | null>(null)
  const afterSheet = useRef<(() => void) | null>(null)
  // The pressed destination shows as selected at once; the shell's own update follows on the next frame.
  const [pending, setPending] = useState<Destination | null>(null)
  useEffect(() => setPending(null), [current])
  useEffect(() => {
    if (pending === null) return
    const timer = setTimeout(() => setPending(null), 800)
    return () => clearTimeout(timer)
  }, [pending])
  // Hidden under a pushed route; it comes back as the back transition starts, sliding up with it rather than after it.
  const leaving = useRouteLeaving()
  const concealed = hidden && !leaving
  const reveal = useRef(new Animated.Value(concealed ? 0 : 1)).current
  useEffect(() => setRouteLeaving(false), [hidden])
  useEffect(() => {
    const animation = concealed
      ? Animated.timing(reveal, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      : Animated.spring(reveal, { toValue: 1, stiffness: 320, damping: 32, mass: 1, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [concealed, reveal])
  // Close universal search if the academy changes.
  useEffect(() => {
    setSearchOpen(false)
    setSearchCovering(false)
  }, [academy.id])

  const bottom = Platform.OS === 'ios' ? Math.max(insets.bottom - 8, 10) : insets.bottom + 12
  const academySheetHeight = Math.min(Math.max(academies.length * 60 + 104, 180), Math.round(window.height * 0.5))

  const openMenu = () => {
    if (menuAnchor) return
    barRef.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        setMenuAnchor({ x, y, width, height })
        setMoreMenuOpen(true)
      } else {
        const fallbackWidth = window.width - NAV_INSET * 2 - BAR - 10
        const fallbackY = window.height - bottom - BAR
        setMenuAnchor({ x: NAV_INSET, y: fallbackY, width: fallbackWidth, height: BAR })
        setMoreMenuOpen(true)
      }
    })
  }

  const requestCloseMenu = (after?: () => void) => {
    setMoreMenuOpen(false)
    if (after) afterMenu.current = after
    setMenuCloseRequest((n) => n + 1)
  }

  const handleMenuClosed = () => {
    setMenuAnchor(null)
    setMoreMenuOpen(false)
    setBarCovered(false)
    const action = afterMenu.current
    afterMenu.current = null
    action?.()
  }

  // Stays mounted while hidden: remounting the glass is what made it come back late.
  if (keyboard && !menuAnchor && !sheet && !searchOpen) return null

  const shown = pending ?? current
  const slots = pinnedInOrder(prefs)
  const overflow = slots.includes(shown) ? null : destinationInfo(shown)
  const select = (key: Destination) => {
    if (key === shown && pending === null) return props.onSelect(key)
    setPending(key)
    requestAnimationFrame(() => props.onSelect(key))
  }
  // Switch tabs as the menu starts collapsing so the bar replica already shows the new destination.
  const choose = (key: Destination) => {
    select(key)
    requestCloseMenu()
  }
  const tint = scheme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)'
  const moreContent = overflow ? (
    <View style={styles.moreActive}>
      <FeatureIcon name={overflow.icon} size={23} color={colors.label} />
      <MoreGlyph size={13} color={colors.secondary} />
    </View>
  ) : (
    <MoreGlyph size={23} color={colors.label} />
  )
  const barReplica = (
    <>
      <View style={styles.groupItems}>
        {slots.map((key) => {
          const { icon } = destinationInfo(key)
          const selected = key === shown
          return (
            <View key={key} style={[styles.item, selected && { backgroundColor: tint }]}>
              <FeatureIcon name={icon} size={23} color={colors.label} />
            </View>
          )
        })}
      </View>
      <View style={[styles.item, overflow && { backgroundColor: tint }]}>
        {moreContent}
      </View>
    </>
  )
  const sheetClosed = () => {
    setSheet(null)
    const action = afterSheet.current
    afterSheet.current = null
    action?.()
  }

  // Search opens over the bar, which stays mounted underneath: the overlay hides it only once its own glass has drawn,
  // and closing ends exactly on the bar's geometry before the bar shows again, so no glass is remounted mid-morph.
  const search = searchOpen && (
    <UniversalSearchOverlay
      previous={shown}
      nav={{ bottom, inset: NAV_INSET, height: BAR, gap: 10 }}
      barReplica={barReplica}
      deps={props.searchDeps}
      onReady={() => setSearchCovering(true)}
      onOpenEntry={(entry) => {
        setSearchOpen(false)
        setSearchCovering(false)
        props.onOpenSearchEntry(entry)
      }}
      onClose={() => {
        setSearchOpen(false)
        setSearchCovering(false)
      }}
    />
  )

  return (
    <>
      <Animated.View
        pointerEvents={searchCovering || concealed ? 'none' : 'box-none'}
        accessibilityElementsHidden={concealed}
        importantForAccessibility={concealed ? 'no-hide-descendants' : 'auto'}
        style={[styles.root, { bottom, transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [BAR + bottom + 24, 0] }) }] }, searchCovering && styles.hidden]}
      >
        <View pointerEvents="box-none" style={styles.barRow}>
          <View ref={barRef} collapsable={false} pointerEvents={barCovered ? 'none' : 'auto'} style={[styles.barWrap, barCovered && styles.hidden]}>
            <GlassCapsule interactive style={styles.capsule}>
              <View accessibilityRole="tablist" style={styles.groupItems}>
                {slots.map((key) => {
                  const { title, icon } = destinationInfo(key)
                  const selected = key === shown
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="tab"
                      accessibilityLabel={title}
                      accessibilityState={{ selected }}
                      onPress={() => select(key)}
                      style={[styles.item, selected && { backgroundColor: tint }]}
                    >
                      <FeatureIcon name={icon} size={23} color={colors.label} />
                    </Pressable>
                  )
                })}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={overflow ? `${overflow.title}, More` : 'More'}
                accessibilityHint="Opens every destination"
                accessibilityState={{ expanded: !!menuAnchor, selected: !!overflow }}
                onPress={openMenu}
                style={({ pressed }) => [styles.item, (overflow || pressed) && { backgroundColor: tint }]}
              >
                {moreContent}
              </Pressable>
            </GlassCapsule>
          </View>
          <GlassCapsule interactive style={styles.search}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search"
              onPress={() => setSearchOpen(true)}
              hitSlop={4}
              style={styles.searchHit}
            >
              <FeatureIcon name="search-01" size={23} color={colors.label} />
            </Pressable>
          </GlassCapsule>
        </View>
      </Animated.View>

      {menuAnchor && (
        <MoreMenuMorph
          anchor={menuAnchor}
          label="Navigation"
          barReplica={barReplica}
          closeRequest={menuCloseRequest}
          onCover={() => setBarCovered(true)}
          onUncover={() => setBarCovered(false)}
          onClosed={handleMenuClosed}
        >
          {(progress) => {
            const total = prefs.order.length + 1
            return (
              <>
                <MorphMenuElement progress={progress} index={0} total={total}>
                  <View style={styles.academy}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Academy, ${academy.name}. Switch academy`}
                      onPress={() => {
                        // The native sheet presents above the in-tree menu, so open it now and let the menu collapse behind it.
                        setSheet('academy')
                        requestCloseMenu()
                      }}
                      style={styles.academyButton}
                    >
                      <Text numberOfLines={1} style={[type.headline, styles.academyName, { color: colors.label }]}>{academy.name}</Text>
                      <FeatureIcon name="arrow-down-01" size={16} color={colors.secondary} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Customize navigation"
                      onPress={() => requestCloseMenu(() => setSheet('customize'))}
                      hitSlop={8}
                      style={styles.sort}
                    >
                      <FeatureIcon name="arrow-up-down" size={19} color={colors.label} />
                    </Pressable>
                  </View>
                </MorphMenuElement>
                <ScrollView bounces={false} style={styles.flexShrink} contentContainerStyle={styles.rows}>
                  {prefs.order.map((key, idx) => {
                    const { title, icon } = destinationInfo(key)
                    const selected = key === shown
                    return (
                      <MorphMenuElement key={key} progress={progress} index={idx + 1} total={total}>
                        <Pressable
                          accessibilityRole="menuitem"
                          accessibilityLabel={title}
                          accessibilityState={{ selected }}
                          onPress={() => choose(key)}
                          style={[styles.row, selected && { backgroundColor: tint }]}
                        >
                          <FeatureIcon name={icon} size={21} color={colors.label} />
                          <Text numberOfLines={1} style={[type.body, styles.rowText, { color: colors.label }]}>{title}</Text>
                        </Pressable>
                      </MorphMenuElement>
                    )
                  })}
                </ScrollView>
              </>
            )
          }}
        </MoreMenuMorph>
      )}

      {/* Shorter academy switcher sheet using the same unified card surface with no mismatched outer slab. */}
      <platform.Sheet visible={sheet === 'academy'} detent={{ height: academySheetHeight }} background={colors.tile} onDismiss={sheetClosed}>
        {sheet === 'academy' && (
          <AcademySheet
            academies={academies}
            selectedId={academy.id}
            icon={props.academyIcon}
            platform={platform}
            onClose={() => setSheet(null)}
            onChoose={(id) => {
              afterSheet.current = id === academy.id ? null : () => props.onChooseAcademy(id)
              setSheet(null)
            }}
          />
        )}
      </platform.Sheet>

      {/* Plain full-height modal: no native sheet pan gesture can steal row drags. */}
      <Modal transparent visible={sheet === 'customize'} animationType="slide" onRequestClose={() => setSheet(null)}>
        <NavigationPanel order={prefs.order} onChange={(order) => props.onReorder({ order })} onClose={() => setSheet(null)} />
      </Modal>
      {search}
    </>
  )
}

function AcademySheet({ academies, selectedId, icon, platform, onChoose, onClose }: {
  academies: readonly Academy[]
  selectedId: string
  icon: (icon: string) => string
  platform: Pick<SessionsPlatform, 'Header'>
  onChoose: (academyId: string) => void
  onClose: () => void
}) {
  const colors = useColors()
  return (
    <View style={[styles.sheet, { backgroundColor: colors.tile }]}>
      <platform.Header title="Academies" trailing={{ title: 'Done', role: 'confirm', onPress: onClose }} />
      <View style={styles.flex}>
      <ScrollView bounces={false} contentContainerStyle={styles.academyList}>
        {academies.map((item, index) => {
          const selected = item.id === selectedId
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, ${ROLES[item.role] ?? item.role}`}
              accessibilityState={{ selected }}
              onPress={() => onChoose(item.id)}
              style={[
                styles.academyRow,
                index < academies.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
              ]}
            >
              <FeatureIcon name={icon(item.icon)} size={22} color={colors.label} />
              <View style={styles.flex}>
                <Text numberOfLines={1} style={[type.body, { color: colors.label }]}>{item.name}</Text>
                <Text numberOfLines={1} style={[type.footnote, { color: colors.secondary }]}>{ROLES[item.role] ?? item.role}</Text>
              </View>
              {selected && <FeatureIcon name="tick-02" size={20} color={colors.label} />}
            </Pressable>
          )
        })}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

const ROW = 54

/**
 * One ordered list of every destination with absolute-positioned rows driven by Animated.Value.
 * Keeping the DOM order stable (`DEFAULT_ORDER`) and committing persistence only on drop eliminates mid-drag
 * re-renders/SecureStore writes, while snapping every row to its exact slot index guarantees rows never overlap.
 */
function NavigationPanel({ order, onChange, onClose }: {
  order: readonly Destination[]
  onChange: (order: readonly Destination[]) => void
  onClose: () => void
}) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [dragging, setDragging] = useState<Destination | null>(null)
  const positions = useRef<Map<Destination, Animated.Value>>(null)
  if (!positions.current) {
    const map = new Map<Destination, Animated.Value>()
    for (const key of DEFAULT_ORDER) {
      map.set(key, new Animated.Value(Math.max(0, order.indexOf(key)) * ROW))
    }
    positions.current = map
  }
  const liveOrder = useRef<readonly Destination[]>(order)
  const drag = useRef<{ key: Destination; startIndex: number; currentIndex: number } | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  // Only re-sync positions when `order` changes externally (e.g. VoiceOver moveUp/moveDown), never during/after our own drop.
  useEffect(() => {
    if (drag.current) return
    const same = order.length === liveOrder.current.length && order.every((k, i) => k === liveOrder.current[i])
    if (same) return
    liveOrder.current = order
    order.forEach((key, idx) => {
      Animated.timing(positions.current!.get(key)!, {
        toValue: idx * ROW,
        duration: 140,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    })
  }, [order])

  const begin = (key: Destination) => {
    if (drag.current) return
    // Ensure every row starts at its exact slot with no stale in-flight animation.
    liveOrder.current.forEach((k, idx) => {
      const val = positions.current!.get(k)!
      val.stopAnimation()
      val.setValue(idx * ROW)
    })
    const startIndex = liveOrder.current.indexOf(key)
    if (startIndex < 0) return
    drag.current = { key, startIndex, currentIndex: startIndex }
    setDragging(key)
  }

  const track = (key: Destination, dy: number) => {
    const state = drag.current
    if (!state || state.key !== key) return
    const maxY = (liveOrder.current.length - 1) * ROW
    const nextY = Math.max(0, Math.min(maxY, state.startIndex * ROW + dy))
    // Active row stays glued directly to the finger (zero React re-renders during drag).
    positions.current!.get(state.key)!.setValue(nextY)

    const targetIndex = Math.round(nextY / ROW)
    if (targetIndex !== state.currentIndex) {
      const prevOrder = liveOrder.current
      const nextOrder = moveTo(prevOrder, state.currentIndex, targetIndex)
      liveOrder.current = nextOrder
      state.currentIndex = targetIndex
      nextOrder.forEach((otherKey, idx) => {
        if (otherKey === state.key || prevOrder[idx] === otherKey) return
        Animated.timing(positions.current!.get(otherKey)!, {
          toValue: idx * ROW,
          duration: 140,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start()
      })
    }
  }

  const end = (key: Destination) => {
    const state = drag.current
    if (!state || state.key !== key) return
    drag.current = null
    const finalOrder = liveOrder.current
    // Commit order once on drop (avoids SecureStore writes & full-tree re-renders mid-drag).
    onChangeRef.current(finalOrder)
    // Snap every row to its exact slot index so two rows can never overlap or leave a gap.
    Animated.parallel(
      finalOrder.map((k, idx) =>
        Animated.timing(positions.current!.get(k)!, {
          toValue: idx * ROW,
          duration: 130,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ),
    ).start(() => setDragging(null))
  }

  const nudge = (key: Destination, delta: -1 | 1) => {
    if (drag.current) return
    const from = liveOrder.current.indexOf(key)
    const next = moveTo(liveOrder.current, from, from + delta)
    liveOrder.current = next
    next.forEach((k, idx) => {
      Animated.timing(positions.current!.get(k)!, {
        toValue: idx * ROW,
        duration: 140,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    })
    onChangeRef.current(next)
  }

  return (
    <View style={styles.panelBackdrop}>
      <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: colors.grouped, marginTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.panelHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={6} style={[styles.close, { backgroundColor: colors.fill }]}>
            <FeatureIcon name="cancel-01" size={20} color={colors.label} />
          </Pressable>
          <Text accessibilityRole="header" style={[type.headline, styles.panelTitle, { color: colors.label }]}>Navigation</Text>
          <View style={styles.close} />
        </View>
        <View style={[styles.customCard, { backgroundColor: colors.tile, height: order.length * ROW }]}>
          {/* Subtle divider marking the boundary between the 3 pinned bar slots and the remaining destinations. */}
          <View pointerEvents="none" style={[styles.pinnedRule, { top: PINNED_COUNT * ROW, backgroundColor: colors.separator }]} />
          {DEFAULT_ORDER.map((key) => {
            const idx = order.indexOf(key)
            return (
              <DragRow
                key={key}
                destination={key}
                pinned={idx >= 0 && idx < PINNED_COUNT}
                last={idx === order.length - 1}
                lifted={dragging === key}
                y={positions.current!.get(key)!}
                onBegin={begin}
                onTrack={track}
                onEnd={end}
                onNudge={nudge}
              />
            )
          })}
        </View>
      </View>
    </View>
  )
}

/** Custom up/down chevron from select.svg for the More control. */
function MoreGlyph({ color, size = 23 }: { color: ColorValue; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 500 500" fill="none">
      <Path d="M125 175.003L250 91.6699L375 175.003" stroke={color} strokeWidth={41.6667} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M375 325L250 408.333L125 325" stroke={color} strokeWidth={41.6667} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  )
}

function DragRow({ destination, pinned, last, lifted, y, onBegin, onTrack, onEnd, onNudge }: {
  destination: Destination
  pinned: boolean
  last: boolean
  lifted: boolean
  y: Animated.Value
  onBegin: (key: Destination) => void
  onTrack: (key: Destination, dy: number) => void
  onEnd: (key: Destination) => void
  onNudge: (key: Destination, delta: -1 | 1) => void
}) {
  const colors = useColors()
  const { title, icon } = destinationInfo(destination)
  const latest = useRef({ destination, onBegin, onTrack, onEnd })
  latest.current = { destination, onBegin, onTrack, onEnd }
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => latest.current.onBegin(latest.current.destination),
    onPanResponderMove: (_, gesture) => latest.current.onTrack(latest.current.destination, gesture.dy),
    onPanResponderRelease: () => latest.current.onEnd(latest.current.destination),
    onPanResponderTerminate: () => latest.current.onEnd(latest.current.destination),
  })).current

  return (
    <Animated.View
      accessible
      accessibilityLabel={title}
      accessibilityHint={pinned ? 'Pinned in bottom bar' : undefined}
      accessibilityActions={[{ name: 'moveUp', label: 'Move up' }, { name: 'moveDown', label: 'Move down' }]}
      onAccessibilityAction={(event) => onNudge(destination, event.nativeEvent.actionName === 'moveUp' ? -1 : 1)}
      {...responder.panHandlers}
      style={[
        styles.customRow,
        { transform: [{ translateY: y }] },
        !last && !lifted && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
        lifted && [styles.lifted, { backgroundColor: colors.tile }],
      ]}
    >
      <FeatureIcon name={icon} size={21} color={colors.label} />
      <Text numberOfLines={1} style={[type.body, styles.rowText, { color: colors.label }]}>{title}</Text>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.handle}>
        <FeatureIcon name="menu-01" size={20} color={colors.secondary} />
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: NAV_INSET, right: NAV_INSET, zIndex: 20 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  barWrap: { flex: 1, height: BAR },
  capsule: { height: BAR, minHeight: BAR, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, gap: 4 },
  groupItems: { flex: 3, flexDirection: 'row', gap: 4 },
  moreActive: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, paddingLeft: 4 },
  item: { flex: 1, height: BAR - 10, borderRadius: (BAR - 10) / 2, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  more: { alignItems: 'center', justifyContent: 'center' },
  moreLower: { marginTop: -9 },
  search: { width: BAR, height: BAR },
  searchHit: { width: BAR, height: BAR, alignItems: 'center', justifyContent: 'center' },
  academy: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, marginBottom: 2 },
  academyButton: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  academyName: { flexShrink: 1 },
  sort: { width: 34, height: 44, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  rows: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 46, paddingHorizontal: 14, borderRadius: 18 },
  rowText: { flex: 1, fontWeight: '500' },
  sheet: { flex: 1 },
  panelBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: { flex: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16 },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 64 },
  panelTitle: { flex: 1, textAlign: 'center' },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  customCard: { borderRadius: 20, position: 'relative' },
  pinnedRule: { position: 'absolute', left: 0, right: 0, height: 1.5, zIndex: 1 },
  customRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: ROW,
    paddingLeft: 16,
    paddingRight: 12,
  },
  lifted: {
    zIndex: 10,
    borderRadius: 16,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  handle: { width: 52, height: ROW, alignItems: 'flex-end', justifyContent: 'center' },
  academyList: { paddingHorizontal: 16, paddingBottom: 16 },
  academyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 },
})
