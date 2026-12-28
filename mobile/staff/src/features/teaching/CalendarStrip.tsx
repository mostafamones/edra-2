import { useEffect, useMemo, useRef, useState } from 'react'
import { Animated, PanResponder, Pressable, StyleSheet, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import { useReduceMotion } from '../../platform/chrome/boldText.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { addDays, addMonths, dayNumber, fullDay, monthLabel, monthWeeks, sameMonth, week, WEEKDAY_LETTERS, type Day } from './calendar.ts'
import { useTeachingPalette } from './palette.ts'

export type CalendarStripProps = Readonly<{
  selected: Day
  today: Day
  expanded: boolean
  onSelect: (day: Day) => void
  onExpand: (expanded: boolean) => void
  /** Planned meetings on a day (dots, up to three). */
  count: (day: Day) => number
  /** True while the handle is held, so the page can stop scrolling and leave the drag to the calendar. */
  onDragging?: (dragging: boolean) => void
}>

const ROW = 44

/**
 * The compact week of the selected day, or the whole month. The handle follows the finger between the two and snaps
 * on release; the month title and a tap on the handle toggle. Arrows move by week or month; Today returns to the
 * academy's current day. The month is always laid out and clipped, so the collapsed state is the selected week's row.
 */
export function CalendarStrip({ selected, today, expanded, onSelect, onExpand, count, onDragging }: CalendarStripProps) {
  const colors = useColors()
  const palette = useTeachingPalette()
  const reduceMotion = useReduceMotion()
  const weeks = useMemo(() => monthWeeks(selected), [selected])
  const row = Math.max(0, weeks.findIndex((days) => days.includes(selected)))
  const visible = expanded ? weeks.some((days) => days.includes(today)) : week(selected).includes(today)
  const [dragging, setDragging] = useState(false)

  // 0 = the selected week, 1 = the whole month.
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current
  const value = useRef(expanded ? 1 : 0)
  useEffect(() => {
    const id = progress.addListener(({ value: v }) => { value.current = v })
    return () => progress.removeListener(id)
  }, [progress])
  const settle = (next: boolean, velocity = 0) => {
    Animated.spring(progress, { toValue: next ? 1 : 0, velocity, bounciness: 0, speed: reduceMotion ? 100 : 16, useNativeDriver: false }).start()
    if (next !== expanded) onExpand(next)
  }
  // Prop changes from outside (another academy day, Today) land without a drag.
  useEffect(() => {
    if (!dragging) settle(expanded)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded])

  const range = Math.max(1, (weeks.length - 1) * ROW)
  const latest = useRef({ settle, range, expanded, onDragging })
  latest.current = { settle, range, expanded, onDragging }
  const start = useRef(0)
  const pan = useMemo(() => {
    const end = (vy: number) => {
      const { settle: snap, range: span } = latest.current
      const at = value.current
      // A flick decides; otherwise the nearer state wins.
      const open = Math.abs(vy) > 0.5 ? vy > 0 : at > 0.5
      snap(open, (vy * 1000) / span)
      setDragging(false)
      latest.current.onDragging?.(false)
    }
    return PanResponder.create({
      // Claimed on touch so the page's scroll view never starts its own drag.
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        progress.stopAnimation()
        start.current = value.current
        setDragging(true)
        latest.current.onDragging?.(true)
      },
      onPanResponderMove: (_, g) => {
        progress.setValue(Math.min(1, Math.max(0, start.current + g.dy / latest.current.range)))
      },
      onPanResponderRelease: (_, g) => {
        // A tap on the handle toggles.
        if (Math.abs(g.dy) < 4 && Math.abs(g.dx) < 4) {
          latest.current.settle(!latest.current.expanded)
          setDragging(false)
          latest.current.onDragging?.(false)
          return
        }
        end(g.vy)
      },
      onPanResponderTerminate: (_, g) => end(g.vy),
    })
  }, [progress])

  const toggle = (next: boolean) => settle(next)
  const move = (delta: 1 | -1) => onSelect(expanded ? addMonths(selected, delta) : addDays(selected, 7 * delta))
  const unit = expanded ? 'month' : 'week'
  const height = progress.interpolate({ inputRange: [0, 1], outputRange: [ROW, ROW * weeks.length] })
  const offset = progress.interpolate({ inputRange: [0, 1], outputRange: [-row * ROW, 0] })
  const showMonth = expanded || dragging

  return (
    <View style={styles.calendar}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${monthLabel(selected)}, ${expanded ? 'show week' : 'show month'}`}
          accessibilityState={{ expanded }} hitSlop={6} onPress={() => toggle(!expanded)} style={({ pressed }) => [styles.month, pressed && styles.pressed]}>
          <Text style={[styles.monthText, { color: colors.label }]}>{monthLabel(selected)}</Text>
          <View style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}><FeatureIcon name="chevron-right" size={14} color={colors.secondary} /></View>
        </Pressable>
        {(selected !== today || !visible) && (
          <Pressable accessibilityRole="button" accessibilityLabel="Today" hitSlop={6} onPress={() => onSelect(today)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <Text style={[styles.linkText, { color: colors.secondary }]}>Today</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={`Previous ${unit}`} hitSlop={4} onPress={() => move(-1)} style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
          <View style={styles.flip}><FeatureIcon name="chevron-right" size={18} color={colors.secondary} /></View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Next ${unit}`} hitSlop={4} onPress={() => move(1)} style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
          <FeatureIcon name="chevron-right" size={18} color={colors.secondary} />
        </Pressable>
      </View>
      <View style={styles.grid} importantForAccessibility="no">
        {WEEKDAY_LETTERS.map((name) => <Text key={name} allowFontScaling={false} style={[styles.weekday, { color: colors.secondary }]}>{name}</Text>)}
      </View>
      {/* The month, clipped to the selected week's row while collapsed; the handle drags between the two. */}
      <Animated.View style={[styles.clip, { height }]}>
      <Animated.View style={{ transform: [{ translateY: offset }] }}>
      {weeks.map((days, index) => (
        <View key={days[0]} style={styles.grid}
          accessibilityElementsHidden={!showMonth && index !== row} importantForAccessibility={!showMonth && index !== row ? 'no-hide-descendants' : 'auto'}>
          {days.map((day) => {
            const picked = day === selected
            const isToday = day === today
            const other = showMonth && !sameMonth(day, selected)
            const n = count(day)
            return (
              <Pressable key={day} accessibilityRole="button" onPress={() => onSelect(day)}
                accessibilityLabel={`${isToday ? 'Today, ' : ''}${fullDay(day)}, ${n === 0 ? 'nothing planned' : n === 1 ? '1 planned session' : `${n} planned sessions`}`}
                accessibilityState={{ selected: picked }} style={styles.cell}>
                <View style={[styles.circle, picked ? { backgroundColor: palette.brand } : isToday && { borderWidth: 1, borderColor: palette.accent }]}>
                  <Text allowFontScaling={false} style={[styles.date, { color: picked ? palette.onBrand : isToday ? palette.accent : colors.label }, (picked || isToday) && styles.strong, other && styles.other]}>
                    {dayNumber(day)}
                  </Text>
                </View>
                <View style={styles.dots}>
                  {Array.from({ length: Math.min(3, n) }, (_, i) => <View key={i} style={[styles.dot, { backgroundColor: picked ? palette.accent : colors.secondary }, !picked && styles.faint]} />)}
                </View>
              </Pressable>
            )
          })}
        </View>
      ))}
      </Animated.View>
      </Animated.View>
      {/* Drag to open or close the month, or tap to toggle; VoiceOver activates it as a button. */}
      <View {...pan.panHandlers} onTouchStart={() => latest.current.onDragging?.(true)} accessible accessibilityRole="button" accessibilityLabel={expanded ? 'Show week' : 'Show month'}
        accessibilityState={{ expanded }} onAccessibilityTap={() => toggle(!expanded)} hitSlop={{ top: 8, bottom: 8 }} style={styles.handle}>
        <View style={[styles.grip, { backgroundColor: colors.secondary }, dragging && styles.gripActive]} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  calendar: { paddingHorizontal: 12 },
  // 12 + 8 lines the month up with the page title (20).
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, marginBottom: 6 },
  month: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: 'auto', minHeight: 36 },
  monthText: { fontSize: 18, lineHeight: 23, fontWeight: '600' },
  link: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
  linkText: { fontSize: 15, fontWeight: '600' },
  arrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  flip: { transform: [{ scaleX: -1 }] },
  grid: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, marginBottom: 4 },
  cell: { flex: 1, height: ROW, alignItems: 'center', justifyContent: 'center', gap: 2 },
  circle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  date: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  strong: { fontWeight: '700' },
  other: { opacity: 0.4 },
  dots: { flexDirection: 'row', gap: 2, height: 4 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  faint: { opacity: 0.65 },
  clip: { overflow: 'hidden' },
  handle: { height: 28, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 38, height: 4, borderRadius: 2, opacity: 0.4 },
  gripActive: { opacity: 0.8 },
  pressed: { opacity: 0.6 },
})
