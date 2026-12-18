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
} from './present.ts'

export type RecordCardProps = Readonly<{
  record: NormalizedRecord
  platform: SessionsPlatform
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
  onPress,
  onRemove,
  onSelect,
  selected = false,
}: RecordCardProps) {
  const theme = useTheme()
  const unavailable = record.label === null
  const kindLabel = recordKindLabel(record.kind)
  const meta = formatRecordMeta(record)

  const mode: 'remove' | 'select' | 'open' | 'preview' = onRemove
    ? 'remove'
    : onSelect
      ? 'select'
      : onPress
        ? 'open'
        : 'preview'

  const rowPressable = !unavailable && (mode === 'select' || mode === 'open')
  const a11yLabel = recordAccessibilityLabel(record, { selected: mode === 'select' && selected })

  const fallbackIcon = (
    <View style={[styles.iconBox, { backgroundColor: theme.card }]}>
      <platform.Icon name={recordIconName(record.kind)} size={20} color={theme.muted} />
    </View>
  )

  const content = (
    <View style={[styles.card, { backgroundColor: theme.fill, borderColor: theme.border }]}>
      {record.kind === 'content_lesson' && !unavailable ? (
        <Artwork
          artwork={record.artwork}
          artwork_color={record.artworkColor}
          size={44}
          fallback={fallbackIcon}
        />
      ) : (
        fallbackIcon
      )}
      <View style={styles.body}>
        <Text variant="label" color={theme.muted}>
          {kindLabel}
          {!unavailable && record.pending ? ' · Pending release' : ''}
        </Text>
        <Text
          variant="callout"
          color={unavailable ? theme.muted : theme.text}
          numberOfLines={2}
          style={styles.title}
        >
          {unavailable ? 'Unavailable' : record.label}
        </Text>
        {!!meta && (
          <Text variant="caption" color={theme.muted} numberOfLines={2}>
            {meta}
          </Text>
        )}
      </View>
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
      ) : mode === 'open' && !unavailable ? (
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
  onPressRecord,
  onRemoveRecord,
}: {
  records: readonly NormalizedRecord[]
  platform: SessionsPlatform
  onPressRecord?: (record: NormalizedRecord) => void
  onRemoveRecord?: (record: NormalizedRecord) => void
}) {
  if (records.length === 0) return null
  return (
    <View style={styles.stack}>
      {records.map((record) => (
        <RecordCard
          key={recordKey(record)}
          record={record}
          platform={platform}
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
})
