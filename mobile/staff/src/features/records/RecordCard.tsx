import { Pressable, StyleSheet, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { FONTS } from '../../design/fonts.ts'
import { useTheme } from '../../design/theme.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { recordKey, type NormalizedRecord } from './contract.ts'
import { shortLevel } from '../students/present.ts'
import { LevelBadge } from '../students/ui.tsx'
import {
  formatRecordDetail,
  formatRecordMeta,
  recordAccessibilityLabel,
  recordIconName,
  recordKindLabel,
  recordStripSubtitle,
} from './present.ts'

export type RecordCardVariant = 'default' | 'strip' | 'compact'
export type RecordCardSurface = 'default' | 'bubble' | 'bubble-own' | 'grouped'

export type RecordCardProps = Readonly<{
  record: NormalizedRecord
  platform: Pick<SessionsPlatform, 'Icon'>
  /** Visual density: `default` for full rows/bubbles, `strip` for formal header links, `compact` for composer/inline lists. */
  variant?: RecordCardVariant
  /** Surface contrast: `bubble` adapts background inside chat bubbles; `grouped` renders as a flush row inside a grouped card. */
  surface?: RecordCardSurface
  /** Marks a record that is already linked to the active concern (picker / inline `#` search). */
  linked?: boolean
  /** Open mode: navigates to the record when available. When paired with `onRemove` or `onAdd`, body opens and trailing button acts independently. */
  onPress?: () => void
  /** Removable mode: renders an explicit 44pt neutral remove button (allowed even when unavailable). */
  onRemove?: () => void
  /** Addable mode: renders an explicit 44pt neutral add button. */
  onAdd?: () => void
  /** Disables the trailing add/remove action button. */
  actionDisabled?: boolean
  /** Picker selection mode: selects the row when available. */
  onSelect?: () => void
  /** Highlights the picker row as already selected. */
  selected?: boolean
}>

export function RecordCard({
  record,
  platform,
  variant = 'default',
  surface = 'default',
  linked = false,
  onPress,
  onRemove,
  onAdd,
  actionDisabled = false,
  onSelect,
  selected = false,
}: RecordCardProps) {
  const theme = useTheme()
  const unavailable = record.label === null
  const kindLabel = recordKindLabel(record.kind)
  const meta = formatRecordMeta(record)
  const strip = variant === 'strip'
  const compact = variant === 'compact'
  const grouped = surface === 'grouped'
  const isOwnBubble = surface === 'bubble-own'
  const isBubble = surface === 'bubble' || isOwnBubble
  const useChatTitleFont = strip || isBubble
  const stripSubtitle = strip ? recordStripSubtitle(record) : null
  // Search results carry a record's level in `info` (sent messages carry it in `level`): read it from either, so a
  // staged or pending card matches the sent one.
  const info = record.info?.trim() || null
  const levelName = record.level?.trim() || (info && shortLevel(info) !== info ? info : null)
  const bubbleLevel = isBubble && levelName ? shortLevel(levelName) : null
  const bubbleDetail = isBubble ? formatRecordDetail(record, levelName) : null

  const mode: 'remove' | 'add' | 'select' | 'open' | 'preview' = onRemove
    ? 'remove'
    : onAdd
      ? 'add'
      : onSelect
        ? 'select'
        : onPress
          ? 'open'
          : 'preview'

  const splitRow = (mode === 'remove' || mode === 'add') && !unavailable && !!onPress
  const rowPressable = !unavailable && (mode === 'select' || mode === 'open')
  const a11yLabel = recordAccessibilityLabel(record, { selected: mode === 'select' && selected, linked })

  const tileSize = strip ? 34 : compact ? 36 : 40
  const tileRadius = strip ? 8 : compact ? 9 : 10
  const iconSize = strip ? 18 : compact ? 18 : 20
  const cardBg = grouped
    ? 'transparent'
    : isOwnBubble
      ? (theme.dark ? 'rgba(0, 0, 0, 0.18)' : 'rgba(0, 0, 0, 0.12)')
      : surface === 'bubble'
        ? (theme.dark ? theme.fill : theme.card)
        : strip
          ? (theme.dark ? theme.card : theme.fill)
          : theme.fill
  const cardBorder = isOwnBubble
    ? 'transparent'
    : strip && !theme.dark
      ? 'rgba(0, 0, 0, 0.12)'
      : theme.border
  const iconBg = grouped
    ? theme.fill
    : isOwnBubble
      ? (theme.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.07)')
      : surface === 'bubble'
        ? (theme.dark ? theme.card : theme.fill)
        : strip
          ? (theme.dark ? theme.fill : theme.card)
          : theme.card
  const mutedColor = isOwnBubble
    ? (theme.dark ? 'rgba(250, 250, 250, 0.72)' : 'rgba(10, 10, 10, 0.65)')
    : theme.muted

  const fallbackIcon = (
    <View style={[styles.iconBox, { width: tileSize, height: tileSize, borderRadius: tileRadius, backgroundColor: iconBg }]}>
      <platform.Icon name={recordIconName(record.kind)} size={iconSize} color={mutedColor} />
    </View>
  )

  const subtitle = !unavailable
    ? [record.pending ? 'Pending release' : null, meta].filter(Boolean).join(' · ') || null
    : null

  const leadingAndBody = (
    <>
      {record.kind === 'content_lesson' && !unavailable ? (
        <Artwork
          artwork={record.artwork}
          artwork_color={record.artworkColor}
          radius={tileRadius}
          size={tileSize}
          fallback={fallbackIcon}
        />
      ) : (
        fallbackIcon
      )}
      <View style={styles.body}>
        <Text
          variant="callout"
          color={unavailable ? mutedColor : theme.text}
          numberOfLines={strip || compact || isBubble ? 1 : 2}
          style={isBubble ? styles.bubbleTitle : useChatTitleFont ? styles.chatTitle : styles.title}
        >
          {unavailable ? 'Unavailable' : record.label}
        </Text>
        {isBubble ? (
          !unavailable && (!!bubbleLevel || !!bubbleDetail) && (
            // Chat bubbles: one line of meta, the level as a badge before the details.
            <View style={styles.bubbleMeta}>
              {bubbleLevel && <LevelBadge name={bubbleLevel} />}
              {!!bubbleDetail && (
                <Text variant="caption" color={mutedColor} numberOfLines={1} style={styles.bubbleDetail}>{bubbleDetail}</Text>
              )}
            </View>
          )
        ) : strip ? (
          !!stripSubtitle && (
            <Text variant="caption" color={mutedColor} numberOfLines={1}>
              {stripSubtitle}
            </Text>
          )
        ) : (
          !!subtitle && (
            <Text variant="caption" color={mutedColor} numberOfLines={compact ? 1 : 2}>
              {subtitle}
            </Text>
          )
        )}
      </View>
    </>
  )

  const trailing = (
    <>
      {linked && !unavailable && mode !== 'remove' && mode !== 'add' && (
        <View style={styles.linkedMark} accessible={false}>
          <platform.Icon name="hugeicons-link-01" size={16} color={theme.muted} />
        </View>
      )}
      {mode === 'remove' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={unavailable ? `Remove unavailable ${kindLabel}` : `Remove ${record.label}`}
          disabled={actionDisabled}
          onPress={onRemove}
          style={({ pressed }) => [styles.actionBtn, { opacity: actionDisabled ? 0.35 : pressed ? 0.55 : 1 }]}
        >
          <platform.Icon name="hugeicons-cancel-01" size={18} color={theme.muted} />
        </Pressable>
      ) : mode === 'add' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add ${record.label ?? kindLabel}`}
          disabled={actionDisabled}
          onPress={onAdd}
          style={({ pressed }) => [styles.actionBtn, { opacity: actionDisabled ? 0.35 : pressed ? 0.55 : 1 }]}
        >
          <platform.Icon name="hugeicons-add-01" size={18} color={theme.text} />
        </Pressable>
      ) : mode === 'select' && !unavailable ? (
        <View style={styles.selectIcon} accessible={false}>
          <platform.Icon
            name={selected ? 'hugeicons-tick-02' : 'hugeicons-add-01'}
            size={18}
            color={selected ? theme.text : theme.muted}
          />
        </View>
      ) : mode === 'open' && !unavailable && !strip ? (
        <platform.Icon name="hugeicons-chevron-right" size={16} color={mutedColor} />
      ) : null}
    </>
  )

  const rowStyle = [
    grouped ? styles.groupedRow : styles.card,
    !grouped && strip && styles.cardStrip,
    !grouped && compact && styles.cardCompact,
    !grouped && isOwnBubble && styles.cardBorderless,
    !grouped && { backgroundColor: cardBg, borderColor: cardBorder },
  ]

  if (splitRow) {
    return (
      <View style={rowStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={a11yLabel}
          onPress={onPress}
          style={({ pressed }) => [styles.splitMain, { opacity: pressed ? 0.7 : 1 }]}
        >
          {leadingAndBody}
        </Pressable>
        {trailing}
      </View>
    )
  }

  const content = (
    <View style={rowStyle}>
      {leadingAndBody}
      {trailing}
    </View>
  )

  if (!rowPressable) {
    return (
      <View accessible={mode === 'preview'} accessibilityLabel={mode === 'preview' ? a11yLabel : undefined}>
        {content}
      </View>
    )
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={mode === 'select' ? { selected } : undefined}
      onPress={mode === 'select' ? onSelect : onPress}
      style={({ pressed }) => [
        grouped ? pressed && { backgroundColor: theme.fill } : { opacity: pressed ? 0.75 : 1 },
      ]}
    >
      {content}
    </Pressable>
  )
}

export function RecordCardList({
  records,
  platform,
  variant = 'default',
  surface = 'default',
  onPressRecord,
  onRemoveRecord,
}: {
  records: readonly NormalizedRecord[]
  platform: Pick<SessionsPlatform, 'Icon'>
  variant?: RecordCardVariant
  surface?: RecordCardSurface
  onPressRecord?: (record: NormalizedRecord) => void
  onRemoveRecord?: (record: NormalizedRecord) => void
}) {
  const theme = useTheme()
  if (records.length === 0) return null
  if (surface === 'grouped') {
    return (
      <View style={[styles.groupedCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {records.map((record, i) => (
          <View key={recordKey(record)}>
            {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
            <RecordCard
              record={record}
              platform={platform}
              variant={variant}
              surface="grouped"
              onPress={onPressRecord ? () => onPressRecord(record) : undefined}
              onRemove={onRemoveRecord ? () => onRemoveRecord(record) : undefined}
            />
          </View>
        ))}
      </View>
    )
  }
  const isBubble = surface === 'bubble' || surface === 'bubble-own'
  return (
    <View style={[styles.stack, variant === 'compact' && styles.stackCompact, isBubble && styles.stackBubble]}>
      {records.map((record) => (
        <RecordCard
          key={recordKey(record)}
          record={record}
          platform={platform}
          variant={variant}
          surface={surface}
          onPress={onPressRecord ? () => onPressRecord(record) : undefined}
          onRemove={onRemoveRecord ? () => onRemoveRecord(record) : undefined}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  groupedCard: {
    width: '100%',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth * 2,
    overflow: 'hidden',
  },
  groupedRow: {
    width: '100%',
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  splitMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  card: {
    width: '100%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardStrip: {
    minHeight: 52,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
    borderRadius: 12,
  },
  cardCompact: {
    minHeight: 50,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
    borderRadius: 12,
  },
  cardBorderless: {
    borderWidth: 0,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontWeight: '600',
  },
  bubbleTitle: {
    fontFamily: FONTS.pageTitle,
    includeFontPadding: false,
    fontSize: 15,
    lineHeight: 20,
  },
  bubbleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  bubbleDetail: {
    flexShrink: 1,
  },
  chatTitle: {
    fontFamily: FONTS.pageTitle,
    includeFontPadding: false,
  },
  linkedMark: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: -10,
  },
  selectIcon: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stack: {
    width: '100%',
    gap: 8,
  },
  stackCompact: {
    gap: 6,
  },
  stackBubble: {
    gap: 4,
  },
})
