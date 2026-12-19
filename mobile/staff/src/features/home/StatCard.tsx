import { useId, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg'
import { Card, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { STAT_CARD_WIDTH } from './layout.ts'
import { monotonePath, sparkPoints, type Stat } from './present.ts'

export const CARD_WIDTH = STAT_CARD_WIDTH
const SPARK_HEIGHT = 48

/**
 * A web Staff Home stat tile (`home/components/stats.tsx`): label, figure, change against the prior period, and
 * the faint twelve-week sparkline texture behind them. Not a link: the matching mobile destinations don't exist.
 */
export function StatCard({ stat, width = CARD_WIDTH }: { stat: Stat; width?: number }) {
  const theme = useTheme()
  const { fontScale } = useWindowDimensions()
  const lines = fontScale > 1.2 ? 2 : 1
  const tone = stat.tone === 'up' ? theme.accentText : stat.tone === 'down' ? theme.danger : theme.muted
  const label = [stat.label, stat.value, stat.change && `${stat.change} ${stat.versus}`].filter(Boolean).join(', ')
  return (
    <Card style={[styles.card, { width }]}>
      <View accessible accessibilityLabel={label} style={styles.body}>
        {stat.spark && <Spark values={stat.spark} color={theme.muted} />}
        <Text variant="small" color={theme.muted} numberOfLines={lines}>{stat.label}</Text>
        <Text variant="number" numberOfLines={1}>{stat.value}</Text>
        <Text variant="label" color={tone} style={styles.change} numberOfLines={lines}>
          {stat.change ?? ''}
          {stat.change && stat.spark ? <Text variant="label" color={theme.muted} style={styles.versus}>{` ${stat.versus}`}</Text> : null}
        </Text>
      </View>
    </Card>
  )
}

/**
 * The web texture: a monotone curve (recharts `type="monotone"`) at 0.7 opacity over an area fading from 0.28 to
 * nothing, all masked in from the left (`linear-gradient(to right, transparent, black 45%)`). Missing weeks are
 * skipped so the trend spans the tile.
 */
function Spark({ values, color }: { values: readonly (number | null)[]; color: string }) {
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
              <Stop offset="0" stopColor={color} stopOpacity={0.28} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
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
            <Path d={line} stroke={color} strokeOpacity={0.7} strokeWidth={1.25} fill="none" />
          </G>
        </Svg>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { width: CARD_WIDTH },
  body: { padding: 20, gap: 6 },
  change: { minHeight: 16, fontVariant: ['tabular-nums'] },
  versus: { fontWeight: '400' },
  spark: { position: 'absolute', right: 0, bottom: 0, width: '80%', height: SPARK_HEIGHT },
})
