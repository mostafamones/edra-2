import { useId, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg'
import { useColors } from '../sessions/screens/theme.ts'
import { useHomePalette } from './palette.ts'
import { monotonePath, sparkPoints, type Stat } from './present.ts'

export const CARD_WIDTH = 246
const SPARK_HEIGHT = 48

/**
 * A web Staff Home stat tile (`home/components/stats.tsx`): label, figure, change against the prior period, and
 * the faint twelve-week sparkline texture behind them. Not a link: the matching mobile destinations don't exist.
 */
export function StatCard({ stat }: { stat: Stat }) {
  const colors = useColors()
  const palette = useHomePalette()
  const tone = stat.tone === 'up' ? palette.up : stat.tone === 'down' ? palette.down : colors.secondary
  const label = [stat.label, stat.value, stat.change && `${stat.change} ${stat.versus}`].filter(Boolean).join(', ')
  return (
    <View accessible accessibilityLabel={label} style={[styles.card, { backgroundColor: colors.tile }]}>
      {stat.spark && <Spark values={stat.spark} />}
      <Text style={[styles.label, { color: colors.secondary }]} numberOfLines={1}>{stat.label}</Text>
      <Text style={[styles.value, { color: colors.label }]} numberOfLines={1}>{stat.value}</Text>
      <Text style={styles.change} numberOfLines={1}>
        {stat.change && <Text style={{ color: tone, fontWeight: '500' }}>{stat.change}</Text>}
        {stat.change && stat.spark && <Text style={{ color: colors.secondary }}> {stat.versus}</Text>}
      </Text>
    </View>
  )
}

/**
 * The web texture: a monotone curve (recharts `type="monotone"`) at 0.7 opacity over an area fading from 0.28 to
 * nothing, all masked in from the left (`linear-gradient(to right, transparent, black 45%)`). Missing weeks are
 * skipped so the trend spans the tile.
 */
function Spark({ values }: { values: readonly (number | null)[] }) {
  const { cardMuted } = useHomePalette()
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const [width, setWidth] = useState(0)
  const points = width ? sparkPoints(values, width, SPARK_HEIGHT) : []
  const line = monotonePath(points)
  const floor = SPARK_HEIGHT - 6
  return (
    <View pointerEvents="none" style={styles.spark} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {!!line && (
        <Svg width={width} height={SPARK_HEIGHT}>
          <Defs>
            <LinearGradient id={`fill${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={cardMuted} stopOpacity={0.28} />
              <Stop offset="1" stopColor={cardMuted} stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id={`fade${id}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
              <Stop offset="0.45" stopColor="#FFFFFF" stopOpacity={1} />
            </LinearGradient>
            <Mask id={`mask${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={SPARK_HEIGHT}>
              <Rect x="0" y="0" width={width} height={SPARK_HEIGHT} fill={`url(#fade${id})`} />
            </Mask>
          </Defs>
          <G mask={`url(#mask${id})`}>
            <Path d={`${line}L${width},${floor}L0,${floor}Z`} fill={`url(#fill${id})`} />
            <Path d={line} stroke={cardMuted} strokeOpacity={0.7} strokeWidth={1.25} fill="none" />
          </G>
        </Svg>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH, borderRadius: 18, padding: 20, gap: 6, overflow: 'hidden' },
  // Web: text-sm (14/20), text-3xl semibold tabular (30/36), text-xs (12/16); platform font and tracking.
  label: { fontSize: 14, lineHeight: 20 },
  value: { fontSize: 30, lineHeight: 36, fontWeight: '600', fontVariant: ['tabular-nums'] },
  change: { fontSize: 12, lineHeight: 16, minHeight: 16, fontVariant: ['tabular-nums'] },
  spark: { position: 'absolute', right: 0, bottom: 0, width: '80%', height: SPARK_HEIGHT },
})
