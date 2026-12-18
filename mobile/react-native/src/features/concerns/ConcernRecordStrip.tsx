import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import { I18nManager, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { RecordCard, recordKey, type ConcernRecord } from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { ThreadModel } from './models.ts'

const GAP = 8
const H_PAD = 12

/**
 * Formal concern linked-records header strip, independent from message records.
 * Renders nothing when there are no linked records. One or two cards share full width equally;
 * three or more page horizontally with prev/next controls and a collapsible "Show N attachments" toggle.
 */
export function ConcernRecordStrip({
  model,
  platform,
  onOpenRecord,
}: {
  model: ThreadModel
  platform: Pick<SessionsPlatform, 'Icon'>
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  useModel(model)
  const [collapsed, setCollapsed] = useState(false)
  const [stripWidth, setStripWidth] = useState(0)
  const [pageIndex, setPageIndex] = useState(1)
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)

  const records = model.links
  const paginated = records.length >= 3

  useEffect(() => {
    setPageIndex((prev) => Math.min(Math.max(1, prev), Math.max(1, records.length)))
  }, [records.length])

  const cardWidth = stripWidth > 0 ? Math.min(272, Math.max(196, Math.round((stripWidth - H_PAD * 2) * 0.82))) : 240
  const snapStep = cardWidth + GAP

  const stepBy = useCallback(
    (delta: -1 | 1) => {
      if (!paginated) return
      const next = Math.min(records.length, Math.max(1, pageIndex + delta))
      if (next === pageIndex) return
      setPageIndex(next)
      scrollRef.current?.scrollTo({ x: (next - 1) * snapStep, animated: true })
    },
    [paginated, pageIndex, records.length, snapStep],
  )

  if (!model.isFormal) return null

  if (model.linksState.kind === 'failed' && records.length === 0) {
    return (
      <View style={[styles.wrap, styles.errorWrap, { borderBottomColor: theme.border }]}>
        <Notice
          icon="cloud-off"
          tone="warning"
          title="Couldn't load linked records"
          action="Retry"
          onAction={() => void model.loadLinks()}
        />
      </View>
    )
  }

  if (records.length === 0) return null

  const attachmentLabel = `Show ${records.length} attachment${records.length === 1 ? '' : 's'}`

  if (collapsed) {
    return (
      <View style={[styles.wrap, styles.collapsedWrap, { borderBottomColor: theme.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: false }}
          accessibilityLabel={attachmentLabel}
          onPress={() => setCollapsed(false)}
          style={({ pressed }) => [styles.toggleBtn, { opacity: pressed ? 0.65 : 1 }]}
        >
          <FeatureIcon name="link-01" size={16} color={theme.muted} />
          <Text variant="caption" color={theme.muted} style={styles.toggleText}>
            {attachmentLabel}
          </Text>
          <FeatureIcon name="arrow-down-01" size={14} color={theme.muted} />
        </Pressable>
      </View>
    )
  }

  const rtl = I18nManager.isRTL

  return (
    <View
      style={[styles.wrap, { borderBottomColor: theme.border }]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width
        if (Math.abs(w - stripWidth) > 1) setStripWidth(w)
      }}
    >
      {model.linksState.kind === 'failed' && (
        <View style={styles.errorWrap}>
          <Notice
            icon="cloud-off"
            tone="warning"
            title="Couldn't refresh linked records"
            action="Retry"
            onAction={() => void model.loadLinks()}
          />
        </View>
      )}

      {!paginated ? (
        <View style={styles.equalRow}>
          {records.map((record) => (
            <View key={recordKey(record)} style={styles.equalCell}>
              <RecordCard
                record={record}
                platform={platform}
                variant="strip"
                onPress={record.label !== null && onOpenRecord ? () => onOpenRecord(record) : undefined}
              />
            </View>
          ))}
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={snapStep}
          snapToAlignment="start"
          contentContainerStyle={styles.pagedRow}
          scrollEventThrottle={32}
          onMomentumScrollEnd={(e) => {
            const x = Math.max(0, e.nativeEvent.contentOffset.x)
            const idx = Math.min(records.length, Math.max(1, Math.round(x / snapStep) + 1))
            setPageIndex(idx)
          }}
          onScrollEndDrag={(e) => {
            const x = Math.max(0, e.nativeEvent.contentOffset.x)
            const idx = Math.min(records.length, Math.max(1, Math.round(x / snapStep) + 1))
            setPageIndex(idx)
          }}
        >
          {records.map((record) => (
            <View key={recordKey(record)} style={{ width: cardWidth }}>
              <RecordCard
                record={record}
                platform={platform}
                variant="strip"
                onPress={record.label !== null && onOpenRecord ? () => onOpenRecord(record) : undefined}
              />
            </View>
          ))}
        </ScrollView>
      )}

      <View style={styles.footerBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: true }}
          accessibilityLabel="Collapse linked records"
          onPress={() => setCollapsed(true)}
          style={({ pressed }) => [styles.toggleBtn, { opacity: pressed ? 0.65 : 1 }]}
        >
          <FeatureIcon name="arrow-up-01" size={14} color={theme.muted} />
          <Text variant="caption" color={theme.muted} style={styles.toggleText}>
            Collapse
          </Text>
        </Pressable>

        {paginated && (
          <View style={styles.pager}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous linked record"
              disabled={pageIndex <= 1}
              hitSlop={6}
              onPress={() => stepBy(-1)}
              style={[styles.pageBtn, pageIndex <= 1 && styles.disabled]}
            >
              <FeatureIcon name={rtl ? 'chevron-right' : 'chevron-left'} size={15} color={theme.muted} />
            </Pressable>
            <Text variant="caption" color={theme.muted} style={styles.tabular}>
              {`${pageIndex} / ${records.length}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next linked record"
              disabled={pageIndex >= records.length}
              hitSlop={6}
              onPress={() => stepBy(1)}
              style={[styles.pageBtn, pageIndex >= records.length && styles.disabled]}
            >
              <FeatureIcon name={rtl ? 'chevron-left' : 'chevron-right'} size={15} color={theme.muted} />
            </Pressable>
          </View>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingTop: 6,
    paddingBottom: 2,
  },
  collapsedWrap: {
    paddingHorizontal: H_PAD,
    paddingVertical: 4,
  },
  errorWrap: {
    paddingHorizontal: H_PAD,
    paddingBottom: 6,
  },
  equalRow: {
    flexDirection: 'row',
    gap: GAP,
    paddingHorizontal: H_PAD,
  },
  equalCell: {
    flex: 1,
    minWidth: 0,
  },
  pagedRow: {
    paddingHorizontal: H_PAD,
    gap: GAP,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: H_PAD,
    minHeight: 32,
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
  },
  toggleText: {
    fontWeight: '500',
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pageBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.35,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
})
