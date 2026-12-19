import { useMemo, useState } from "react";
import { PixelRatio, StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import type { PublishedResult } from "../../api/results.ts";
import { LAYOUT, Text, useTheme } from "../../design/index.ts";
import { chartData, chartSegments, initialPlotWidth, shortDate } from "./present.ts";

const HEIGHT = 116;
const EDGE = 5;
const AXIS_GAP = 2;

export function ResultsChart({ items }: { items: readonly PublishedResult[] }) {
  const { colors } = useTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const axisWidth = 35 * Math.max(1, fontScale);
  // The chart spans the screen inset and its axis has a fixed width, so the plot width is known before layout.
  // Drawing on the first render keeps the trend visible when Android delivers the plot's onLayout late or not at all.
  const [measured, setMeasured] = useState<number | null>(null);
  const width = measured ?? initialPlotWidth(windowWidth, axisWidth, LAYOUT.screenInset, AXIS_GAP);
  const inner = Math.max(0, width - EDGE * 2);
  const { points, ticks } = useMemo(() => chartData(items, inner, HEIGHT), [items, inner]);
  const segments = useMemo(() => chartSegments(points), [points]);
  const dashCount = Math.max(1, Math.floor(inner / 7));
  const first = points[0]?.date;
  const last = points.at(-1)?.date;
  const middle = points.find((p) => p.x >= inner * 0.35 && p.x <= inner * 0.65 && p.date !== first && p.date !== last)?.date;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Score trend for ${items.length} ${items.length === 1 ? "result" : "results"}. Dates and scores are in Recent results below.`}
      style={styles.chart}
    >
      <View style={[styles.axis, { minWidth: axisWidth }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {ticks.map((tick, index) => (
          <View key={tick} style={[styles.axisTick, { top: index * HEIGHT / 2 }]}>
            <Text variant="overline" tone="muted">{`${tick}%`}</Text>
          </View>
        ))}
      </View>
      <View style={styles.plotColumn} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.plot} onLayout={(event) => {
          const next = event.nativeEvent.layout.width;
          if (next > 0) setMeasured(next);
        }}>
          {inner > 0 && (
            <>
              {segments.map(({ from, to }, index) => to.x === from.x ? null : (
                <View key={index} style={[styles.fill, { left: EDGE + PixelRatio.roundToNearestPixel(from.x), top: (from.y + to.y) / 2 + EDGE,
                  width: PixelRatio.roundToNearestPixel(to.x) - PixelRatio.roundToNearestPixel(from.x), backgroundColor: colors.primary }]} />
              ))}
              {segments.length > 0 && <LinearGradient colors={[`${colors.background}00`, colors.background]} style={StyleSheet.absoluteFill} />}
              {ticks.map((tick, index) => (
                <View key={tick} style={[styles.grid, { top: EDGE + index * HEIGHT / 2 }]}>
                  {Array.from({ length: dashCount }, (_, dash) => (
                    <View key={dash} style={[styles.dash, { backgroundColor: colors.foreground }]} />
                  ))}
                </View>
              ))}
              {segments.map(({ from, to }, index) => {
                const dx = to.x - from.x, dy = to.y - from.y;
                const lineWidth = Math.hypot(dx, dy) + 1;
                return <View key={index} style={[styles.line, {
                  left: EDGE + (from.x + to.x - lineWidth) / 2, top: EDGE + (from.y + to.y) / 2 - 1,
                  width: lineWidth, backgroundColor: colors.primary, transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
                }]} />;
              })}
              {points.map((point, index) => {
                const size = index === points.length - 1 ? 10 : 7;
                return <View key={index} style={[styles.dot, {
                  left: EDGE + point.x - size / 2, top: EDGE + point.y - size / 2,
                  width: size, height: size, backgroundColor: colors.primary, borderColor: colors.background,
                }]} />;
              })}
            </>
          )}
        </View>
        <View style={[styles.dates, { justifyContent: first === last ? "center" : "space-between" }]}>
          {first && <Text variant="overline" tone="muted">{shortDate(first)}</Text>}
          {middle && fontScale < 1.6 && <Text variant="overline" tone="muted">{shortDate(middle)}</Text>}
          {last && first !== last && <Text variant="overline" tone="muted">{shortDate(last)}</Text>}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { flexDirection: "row", marginTop: 8, minHeight: 152 },
  axis: { marginRight: AXIS_GAP, paddingTop: EDGE },
  axisTick: { position: "absolute", right: 3, height: 24, marginTop: EDGE - 12, justifyContent: "center" },
  plotColumn: { flex: 1, minWidth: 0 },
  plot: { height: HEIGHT + 2 * EDGE },
  grid: { position: "absolute", left: EDGE, right: EDGE, flexDirection: "row", justifyContent: "space-between" },
  dash: { width: 3, height: 1, opacity: 0.12 },
  fill: { position: "absolute", bottom: EDGE, opacity: 0.25 },
  line: { position: "absolute", height: 2, borderRadius: 1 },
  dot: { position: "absolute", borderWidth: 1, borderRadius: 8 },
  dates: { flexDirection: "row", flexWrap: "wrap", marginTop: 3, marginHorizontal: EDGE, columnGap: 6 },
});
