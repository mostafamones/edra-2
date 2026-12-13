import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useHomePalette } from './palette.ts'
import { sparkAt, sparkPoints, type Stat } from './present.ts'

export const CARD_WIDTH = 246
const SPARK_HEIGHT = 48
/** Column width of the filled area under the line. */
const STEP = 2
/** The web texture fades in from the left: `mask-image: linear-gradient(to right, transparent, black 45%)`. */
const fade = (x: number, width: number) => Math.min(1, x / (width * 0.45))

/**
 * A web Staff Home stat tile (`home/components/stats.tsx`): label, figure, change against the prior period, and
 * the faint twelve-week sparkline texture behind them. Not a link: the matching mobile destinations don't exist.
 */
export function StatCard({ stat }: { stat: Stat }) {
  const palette = useHomePalette()
  const tone = stat.tone === 'up' ? palette.up : stat.tone === 'down' ? palette.down : palette.cardMuted
  const label = [stat.label, stat.value, stat.change && `${stat.change} ${stat.versus}`].filter(Boolean).join(', ')
  return (
    <View accessible accessibilityLabel={label} style={[styles.card, { backgroundColor: palette.card }]}>
      {stat.spark && <Spark values={stat.spark} />}
      <Text style={[styles.label, { color: palette.cardMuted }]} numberOfLines={1}>{stat.label}</Text>
      <Text style={[styles.value, { color: palette.cardText }]} numberOfLines={1}>{stat.value}</Text>
      <Text style={styles.change} numberOfLines={1}>
        {stat.change && <Text style={{ color: tone, fontWeight: '500' }}>{stat.change}</Text>}
        {stat.change && stat.spark && <Text style={{ color: palette.cardMuted }}> {stat.versus}</Text>}
      </Text>
    </View>
  )
}

/**
 * The sparkline drawn with views (no SVG runtime): thin columns carrying the area's top-down gradient (0.28 → 0 of
 * the muted colour, scaled to each column's height so it matches one gradient over the whole area), and a 1.25 pt
 * line of rotated segments at 0.7 opacity, both faded in from the left.
 */
function Spark({ values }: { values: readonly (number | null)[] }) {
  const { cardMutedRgb, cardMuted } = useHomePalette()
  const [width, setWidth] = useState(0)
  const points = width ? sparkPoints(values, width, SPARK_HEIGHT) : []
  const floor = SPARK_HEIGHT - 6
  const top = points.length ? Math.min(...points.map((p) => p.y)) : 0
  const columns = points.length ? Math.ceil(width / STEP) : 0
  return (
    <View pointerEvents="none" style={styles.spark} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {Array.from({ length: columns }, (_, i) => {
        const x = i * STEP
        const y = sparkAt(points, x + STEP / 2)
        const start = 0.28 * ((floor - y) / (floor - top || 1))
        return (
          <View
            key={i}
            style={{
              position: 'absolute', left: x, top: y, width: STEP + 0.5, height: Math.max(0, floor - y),
              opacity: fade(x, width),
              backgroundImage: `linear-gradient(to bottom, rgba(${cardMutedRgb}, ${start.toFixed(3)}), rgba(${cardMutedRgb}, 0))`,
            }}
          />
        )
      })}
      {points.slice(1).map((b, i) => {
        const a = points[i]
        const length = Math.hypot(b.x - a.x, b.y - a.y)
        const angle = Math.atan2(b.y - a.y, b.x - a.x)
        return (
          <View
            key={`line${i}`}
            style={{
              position: 'absolute', left: (a.x + b.x) / 2 - length / 2, top: (a.y + b.y) / 2 - 0.625, width: length + 0.6, height: 1.25,
              borderRadius: 0.625, backgroundColor: cardMuted, opacity: 0.7 * fade((a.x + b.x) / 2, width), transform: [{ rotate: `${angle}rad` }],
            }}
          />
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH, borderRadius: 14, padding: 20, gap: 6, overflow: 'hidden' },
  // Web: text-sm (14/20), font-heading text-3xl semibold tabular (30/36), text-xs (12/16).
  label: { fontSize: 14, lineHeight: 20 },
  value: { fontSize: 30, lineHeight: 36, fontWeight: '600', letterSpacing: -0.75, fontVariant: ['tabular-nums'] },
  change: { fontSize: 12, lineHeight: 16, minHeight: 16, fontVariant: ['tabular-nums'] },
  spark: { position: 'absolute', right: 0, bottom: 0, width: '80%', height: SPARK_HEIGHT },
})
