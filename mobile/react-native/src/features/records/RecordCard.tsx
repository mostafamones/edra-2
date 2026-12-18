import { Pressable, StyleSheet, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { recordKey, type NormalizedRecord } from './contract.ts'
import {
  formatRecordMeta,
  recordAccessibilityLabel,
  recordIconName,
  recordKindLabel,
  recordStripSubtitle,
} from './present.ts'

export type RecordCardVariant = 'default' | 'strip' | 'compact'
export type RecordCardSurface = 'default' | 'bubble'

export type RecordCardProps = Readonly<{
  record: NormalizedRecord
  platform: Pick<SessionsPlatform, 'Icon'>
  /** Visual density: `default` for full rows/bubbles, `strip` for formal header links, `compact` for composer/inline lists. */
  variant?: RecordCardVariant
  /** Surface contrast: `bubble` adapts background inside chat bubbles for light and dark modes. */
  surface?: RecordCardSurface
  /** Marks a record that is already linked to the active concern (picker / inline `#` search). */
  linked?: boolean
  /** Open mode: navigates to the record when available. Ignored when `onRemove` or `onSelect` is set. */
  onPress?: () => void
  /** Removable mode: renders an explicit 44pt remove button (allowed even when unavailable). */
  onRemove?: () => void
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
  onSelect,
  selected = false,
}: RecordCardProps) {
  const theme = useTheme()
  const unavailable = record.label === null
  const kindLabel = recordKindLabel(record.kind)
  const meta = formatRecordMeta(record)
  const strip = variant === 'strip'
  const compact = variant === 'compact'
  const stripSubtitle = strip ? recordStripSubtitle(record) : null

  const mode: 'remove' | 'select' | 'open' | 'preview' = onRemove
    ? 'remove'
    : onSelect
      ? 'select'
      : onPress
        ? 'open'
        : 'preview'

  const rowPressable = !unavailable && (mode === 'select' || mode === 'open')
  const a11yLabel = recordAccessibilityLabel(record, { selected: mode === 'select' && selected, linked })

  const tileSize = strip ? 34 : compact ? 36 : 44
  const tileRadius = strip ? 8 : compact ? 9 : 11
  const iconSize = strip ? 18 : compact ? 18 : 20
  const cardBg = surface === 'bubble' ? (theme.dark ? theme.fill : theme.card) : theme.fill
  const iconBg = surface === 'bubble' ? (theme.dark ? theme.card : theme.fill) : theme.card

  const fallbackIcon = (
    <View style={[styles.iconBox, { width: tileSize, height: tileSize, borderRadius: tileRadius, backgroundColor: iconBg }]}>
      <platform.Icon name={recordIconName(record.kind)} size={iconSize} color={theme.muted} />
    </View>
  )

  const compactMeta = compact && !unavailable
    ? [kindLabel, record.pending ? 'Pending release' : null, meta].filter(Boolean).join(' · ')
    : null

  const content = (
    <View
      style={[
        styles.card,
        strip && styles.cardStrip,
        compact && styles.cardCompact,
        { backgroundColor: cardBg, borderColor: theme.border },
      ]}
    >
      {record.kind === 'content_lesson' && !unavailable ? (
        <Artwork
          artwork={record.artwork}
          artwork_color={record.artworkColor}
          size={tileSize}
          fallback={fallbackIcon}
        />
      ) : (
        fallbackIcon
      )}
      <View style={styles.body}>
        {!strip && !compact && (
          <Text variant="label" color={theme.muted} numberOfLines={1}>
            {kindLabel}
            {!unavailable && record.pending ? ' · Pending release' : ''}
          </Text>
        )}
        <Text
          variant="callout"
          color={unavailable ? theme.muted : theme.text}
          numberOfLines={strip || compact ? 1 : 2}
          style={styles.title}
        >
          {unavailable ? 'Unavailable' : record.label}
        </Text>
        {strip ? (
          !!stripSubtitle && (
            <Text variant="caption" color={theme.muted} numberOfLines={1}>
              {stripSubtitle}
            </Text>
          )
        ) : compact ? (
          !!compactMeta && (
            <Text variant="caption" color={theme.muted} numberOfLines={1}>
              {compactMeta}
            </Text>
          )
        ) : (
          !!meta && (
            <Text variant="caption" color={theme.muted} numberOfLines={2}>
              {meta}
            </Text>
          )
        )}
      </View>
      {linked && !unavailable && mode !== 'remove' && (
        <View style={styles.linkedMark} accessible={false}>
          <platform.Icon name="hugeicons-link-01" size={16} color={theme.accentText} />
        </View>
      )}
      {mode === 'remove' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={unavailable ? `Remove unavailable ${kindLabel}` : `Remove ${kindLabel}: ${record.label}`}
          onPress={onRemove}
          style={({ pressed }) => [styles.removeBtn, { opacity: pressed ? 0.6 : 1 }]}
        >
          <platform.Icon name="hugeicons-cancel-01" size={18} color={theme.muted} />
        </Pressable>
      ) : mode === 'select' && !unavailable ? (
        <platform.Icon
          name={selected ? 'hugeicons-tick-02' : 'hugeicons-add-01'}
          size={18}
          color={selected ? theme.accentText : theme.muted}
        />
      ) : mode === 'open' && !unavailable && !strip ? (
        <platform.Icon name="hugeicons-chevron-right" size={16} color={theme.muted} />
      ) : null}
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
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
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
  if (records.length === 0) return null
  return (
    <View style={[styles.stack, variant === 'compact' && styles.stackCompact]}>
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
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 11,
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
  linkedMark: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginEnd: -6,
  },
  stack: {
    width: '100%',
    gap: 8,
  },
  stackCompact: {
    gap: 6,
  },
})
