import { useMemo, useRef } from 'react'
import { LayoutAnimation, PanResponder, Pressable, StyleSheet, View } from 'react-native'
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
}>

const ROW = 44

/**
 * The compact week of the selected day; swiping down (or the month title or handle) shows the whole month, swiping
 * up collapses it. Arrows move by week or month; Today returns to the academy's current day.
 */
export function CalendarStrip({ selected, today, expanded, onSelect, onExpand, count }: CalendarStripProps) {
  const colors = useColors()
  const palette = useTeachingPalette()
  const reduceMotion = useReduceMotion()
  const weeks = useMemo(() => (expanded ? monthWeeks(selected) : [week(selected)]), [expanded, selected])
  const visible = weeks.some((days) => days.includes(today))

  const toggle = (next: boolean) => {
    if (next === expanded) return
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'))
    onExpand(next)
  }
  const latest = useRef(toggle)
  latest.current = toggle
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
    onPanResponderRelease: (_, g) => {
      if (g.dy > 24) latest.current(true)
      else if (g.dy < -24) latest.current(false)
    },
  }), [])
  const move = (delta: 1 | -1) => onSelect(expanded ? addMonths(selected, delta) : addDays(selected, 7 * delta))
  const unit = expanded ? 'month' : 'week'

  return (
    <View {...pan.panHandlers} style={styles.calendar}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${monthLabel(selected)}, ${expanded ? 'show week' : 'show month'}`}
          accessibilityState={{ expanded }} hitSlop={6} onPress={() => toggle(!expanded)} style={({ pressed }) => [styles.month, pressed && styles.pressed]}>
          <Text style={[styles.monthText, { color: colors.label }]}>{monthLabel(selected)}</Text>
          <View style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}><FeatureIcon name="chevron-right" size={14} color={colors.secondary} /></View>
        </Pressable>
        {(selected !== today || !visible) && (
          <Pressable accessibilityRole="button" accessibilityLabel="Today" hitSlop={6} onPress={() => onSelect(today)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <Text style={[styles.linkText, { color: palette.accent }]}>Today</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={`Previous ${unit}`} hitSlop={4} onPress={() => move(-1)} style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
          <View style={styles.flip}><FeatureIcon name="chevron-right" size={18} color={palette.accent} /></View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Next ${unit}`} hitSlop={4} onPress={() => move(1)} style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
          <FeatureIcon name="chevron-right" size={18} color={palette.accent} />
        </Pressable>
      </View>
      <View style={styles.grid} importantForAccessibility="no">
        {WEEKDAY_LETTERS.map((name) => <Text key={name} allowFontScaling={false} style={[styles.weekday, { color: colors.secondary }]}>{name}</Text>)}
      </View>
      {weeks.map((days) => (
        <View key={days[0]} style={styles.grid}>
          {days.map((day) => {
            const picked = day === selected
            const isToday = day === today
            const other = expanded && !sameMonth(day, selected)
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
      <Pressable accessibilityRole="button" accessibilityLabel={expanded ? 'Show week' : 'Show month'} accessibilityState={{ expanded }}
        onPress={() => toggle(!expanded)} style={styles.handle}>
        <View style={[styles.grip, { backgroundColor: colors.secondary }]} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  calendar: { paddingHorizontal: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, marginBottom: 6 },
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
  handle: { height: 24, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 38, height: 4, borderRadius: 2, opacity: 0.4 },
  pressed: { opacity: 0.6 },
})
