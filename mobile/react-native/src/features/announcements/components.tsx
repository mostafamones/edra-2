import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Card, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { formatShortDate } from './cairoTime.ts'
import {
  QUICK_REACTIONS,
  type AnnouncementListItem,
  type AnnouncementRecord,
  type AnnouncementRecordKind,
  type AnnouncementState,
  type Counts,
  type ReactionEntry,
} from './contract.ts'

export function initialsFor(name: string | null | undefined): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase()
}

export function AuthorAvatar({ name, size = 32 }: { name: string | null | undefined; size?: number }) {
  const theme = useTheme()
  return (
    <View
      accessible={false}
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.soft,
        },
      ]}
    >
      <Text variant="label" color={theme.accentText} style={{ fontSize: Math.round(size * 0.38) }}>
        {initialsFor(name)}
      </Text>
    </View>
  )
}

export function stateLabel(state: AnnouncementState): string {
  switch (state) {
    case 'draft':
      return 'Draft'
    case 'scheduled':
      return 'Scheduled'
    case 'failed':
      return 'Not published'
    case 'published':
      return 'Published'
    case 'withdrawn':
      return 'Withdrawn'
  }
}

export function StatusPill({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'accent' | 'warning' | 'danger' }) {
  const theme = useTheme()
  const bg =
    tone === 'accent'
      ? theme.soft
      : tone === 'danger'
        ? theme.dark
          ? 'rgba(255,69,58,0.18)'
          : 'rgba(220,38,38,0.1)'
        : tone === 'warning'
          ? theme.dark
            ? 'rgba(253,184,99,0.18)'
            : 'rgba(154,91,0,0.1)'
          : theme.fill
  const fg =
    tone === 'accent'
      ? theme.accentText
      : tone === 'danger'
        ? theme.danger
        : tone === 'warning'
          ? theme.dark
            ? '#FDB863'
            : '#9A5B00'
          : theme.muted
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text variant="label" color={fg}>
        {label}
      </Text>
    </View>
  )
}

export function stateTone(state: AnnouncementState): 'neutral' | 'accent' | 'warning' | 'danger' {
  switch (state) {
    case 'scheduled':
      return 'accent'
    case 'failed':
      return 'danger'
    case 'withdrawn':
      return 'warning'
    default:
      return 'neutral'
  }
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (next: T) => void
  accessibilityLabel: string
}) {
  const theme = useTheme()
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.segmentWrap, { backgroundColor: theme.fill, borderColor: theme.border }]}
    >
      {options.map((opt) => {
        const selected = opt.value === value
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(opt.value)}
            style={[
              styles.segmentItem,
              selected && { backgroundColor: theme.card, borderColor: theme.border, borderWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <Text
              variant="callout"
              numberOfLines={1}
              color={selected ? theme.text : theme.muted}
              style={selected ? { fontWeight: '600' } : undefined}
            >
              {opt.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function recordIconName(kind: AnnouncementRecordKind): string {
  switch (kind) {
    case 'content_lesson':
      return 'hugeicons-book-open-01'
    case 'schedule':
      return 'hugeicons-calendar-03'
    case 'session':
      return 'hugeicons-clock-01'
    case 'assignment':
      return 'hugeicons-file-edit'
    case 'exam':
      return 'hugeicons-checkmark-badge-01'
  }
}

function recordKindLabel(kind: AnnouncementRecordKind): string {
  switch (kind) {
    case 'content_lesson':
      return 'Lesson'
    case 'schedule':
      return 'Class'
    case 'session':
      return 'Session'
    case 'assignment':
      return 'Assignment'
    case 'exam':
      return 'Exam'
  }
}

export function RecordCard({
  record,
  platform,
  onPress,
  onRemove,
}: {
  record: AnnouncementRecord
  platform: SessionsPlatform
  onPress?: () => void
  onRemove?: () => void
}) {
  const theme = useTheme()
  const unavailable = record.label === null
  const interactive = !unavailable && !!onPress

  const content = (
    <View style={[styles.recordRow, { backgroundColor: theme.fill, borderColor: theme.border }]}>
      {record.kind === 'content_lesson' && !unavailable ? (
        <Artwork
          artwork={record.artwork}
          artwork_color={record.artwork_color}
          size={40}
          fallback={
            <View style={[styles.recordIconBox, { backgroundColor: theme.soft }]}>
              <platform.Icon name={recordIconName(record.kind)} size={20} color={theme.accentText} />
            </View>
          }
        />
      ) : (
        <View style={[styles.recordIconBox, { backgroundColor: unavailable ? theme.card : theme.soft }]}>
          <platform.Icon
            name={recordIconName(record.kind)}
            size={20}
            color={unavailable ? theme.muted : theme.accentText}
          />
        </View>
      )}
      <View style={styles.recordBody}>
        <Text variant="label" color={theme.muted}>
          {recordKindLabel(record.kind)}
          {record.pending ? ' · Pending release' : ''}
        </Text>
        <Text variant="callout" color={unavailable ? theme.muted : theme.text} numberOfLines={2}>
          {unavailable ? 'Unavailable' : record.label}
        </Text>
        {!unavailable && !!record.info && (
          <Text variant="caption" color={theme.muted} numberOfLines={1}>
            {record.info}
          </Text>
        )}
      </View>
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove attached record"
          hitSlop={8}
          onPress={onRemove}
          style={styles.recordAction}
        >
          <platform.Icon name="hugeicons-cancel-01" size={18} color={theme.muted} />
        </Pressable>
      ) : interactive ? (
        <platform.Icon name="hugeicons-chevron-right" size={16} color={theme.muted} />
      ) : null}
    </View>
  )

  if (!interactive) return content
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${recordKindLabel(record.kind)}: ${record.label}`}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
    >
      {content}
    </Pressable>
  )
}

export function formatReadSummary(recipients: (Counts & { read: Counts | null }) | null): string | null {
  if (!recipients || !recipients.read) return null
  const total = recipients.students + recipients.parents + recipients.staff
  const read = recipients.read.students + recipients.read.parents + recipients.read.staff
  if (total === 0) return null
  return `${read}/${total} read`
}

export function AnnouncementCard({
  item,
  platform,
  onPress,
}: {
  item: AnnouncementListItem
  platform: SessionsPlatform
  onPress: () => void
}) {
  const theme = useTheme()
  const dateText = formatShortDate(item.published_at ?? item.scheduled_for ?? item.sort_at)
  const readSummary = formatReadSummary(item.recipients)
  const attached = item.records[0]

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        item.unread ? 'Unread' : null,
        item.title,
        item.author.name,
        dateText,
        item.state !== 'published' ? stateLabel(item.state) : null,
        item.edited_at ? 'Edited' : null,
        item.audience,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <Card padded style={styles.cardGap}>
        <View style={styles.cardHeader}>
          <AuthorAvatar name={item.author.name} size={30} />
          <View style={styles.cardAuthorWrap}>
            <Text variant="callout" numberOfLines={1}>
              {item.author.name ?? 'Staff'}
            </Text>
            <Text variant="caption" color={theme.muted}>
              {dateText}
            </Text>
          </View>
          <View style={styles.cardBadges}>
            {item.unread === true && (
              <View
                accessibilityLabel="Unread"
                style={[styles.unreadDot, { backgroundColor: theme.accent }]}
              />
            )}
            {item.state !== 'published' && (
              <StatusPill label={stateLabel(item.state)} tone={stateTone(item.state)} />
            )}
            {!!item.edited_at && <StatusPill label="Edited" />}
          </View>
        </View>

        <Text variant="title" numberOfLines={2}>
          {item.title}
        </Text>
        <Text variant="small" color={theme.muted} numberOfLines={2}>
          {item.body}
        </Text>

        {!!item.publish_on && (
          <View style={styles.inlineMeta}>
            <platform.Icon name="hugeicons-clock-01" size={14} color={theme.accentText} />
            <Text variant="caption" color={theme.accentText} numberOfLines={1}>
              {attached?.label ? `Publishes with ${attached.label}` : 'Publishes on record release'}
            </Text>
          </View>
        )}

        {!!item.audience && (
          <Text variant="caption" color={theme.muted} numberOfLines={1}>
            {item.audience}
          </Text>
        )}

        {(!!readSummary || item.reactions.length > 0) && (
          <View style={styles.cardFooter}>
            <View style={styles.reactionRow}>
              {item.reactions.slice(0, 4).map((r) => {
                const mine = item.my_reaction === r.emoji
                return (
                  <View
                    key={r.emoji}
                    style={[
                      styles.reactionChipSmall,
                      {
                        backgroundColor: mine ? theme.soft : theme.fill,
                        borderColor: mine ? theme.accent : 'transparent',
                        borderWidth: mine ? 1 : 0,
                      },
                    ]}
                  >
                    <Text variant="caption">{`${r.emoji} ${r.count}`}</Text>
                  </View>
                )
              })}
            </View>
            {!!readSummary && (
              <Text variant="caption" color={theme.muted}>
                {readSummary}
              </Text>
            )}
          </View>
        )}
      </Card>
    </Pressable>
  )
}

export function ReactionBar({
  reactions,
  myReaction,
  canReact,
  canSeeReactors,
  busy,
  onToggle,
  onCustomEmoji,
  onOpenReactors,
  platform,
}: {
  reactions: ReactionEntry[]
  myReaction: string | null
  canReact: boolean
  canSeeReactors: boolean
  busy: boolean
  onToggle: (emoji: string) => void
  onCustomEmoji: () => void
  onOpenReactors: () => void
  platform: SessionsPlatform
}) {
  const theme = useTheme()
  if (!canReact && reactions.length === 0) return null

  return (
    <View style={styles.reactionsSection}>
      {reactions.length > 0 && (
        <View style={styles.reactionRow}>
          {reactions.map((r) => {
            const mine = myReaction === r.emoji
            const chip = (
              <View
                style={[
                  styles.reactionChip,
                  {
                    backgroundColor: mine ? theme.soft : theme.fill,
                    borderColor: mine ? theme.accent : theme.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text variant="callout">{`${r.emoji} ${r.count}`}</Text>
              </View>
            )
            if (!canReact) return <View key={r.emoji}>{chip}</View>
            return (
              <Pressable
                key={r.emoji}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`${r.emoji} ${r.count}${mine ? ', selected' : ''}`}
                onPress={() => onToggle(r.emoji)}
                style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
              >
                {chip}
              </Pressable>
            )
          })}
          {canSeeReactors && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View who reacted"
              onPress={onOpenReactors}
              style={({ pressed }) => [styles.reactorsLink, { opacity: pressed ? 0.7 : 1 }]}
            >
              <Text variant="caption" color={theme.accentText}>
                Who reacted
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {canReact && (
        <View style={styles.quickRow}>
          {QUICK_REACTIONS.map((emoji) => {
            const mine = myReaction === emoji
            return (
              <Pressable
                key={emoji}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={`React with ${emoji}${mine ? ', selected' : ''}`}
                onPress={() => onToggle(emoji)}
                style={({ pressed }) => [
                  styles.quickBtn,
                  {
                    backgroundColor: mine ? theme.soft : theme.fill,
                    borderColor: mine ? theme.accent : theme.border,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text variant="body">{emoji}</Text>
              </Pressable>
            )
          })}
          <Pressable
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Choose custom emoji"
            onPress={onCustomEmoji}
            style={({ pressed }) => [
              styles.quickBtn,
              { backgroundColor: theme.fill, borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <platform.Icon name="hugeicons-add-01" size={18} color={theme.text} />
          </Pressable>
        </View>
      )}
    </View>
  )
}

export function SectionCard({ title, children }: { title?: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={styles.sectionBlock}>
      {!!title && (
        <Text variant="label" color={theme.muted} style={styles.sectionTitle}>
          {title}
        </Text>
      )}
      <Card padded style={styles.sectionContent}>
        {children}
      </Card>
    </View>
  )
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  segmentWrap: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 3,
    gap: 3,
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 9,
  },
  recordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  recordIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordBody: { flex: 1, minWidth: 0, gap: 2 },
  recordAction: { padding: 4 },
  cardGap: { gap: 8 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardAuthorWrap: { flex: 1, minWidth: 0 },
  cardBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  inlineMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 },
  reactionsSection: { gap: 10 },
  reactionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  reactionChipSmall: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  reactionChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  reactorsLink: { paddingHorizontal: 6, paddingVertical: 4 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  quickBtn: {
    width: 40,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionBlock: { gap: 6 },
  sectionTitle: { paddingHorizontal: 4, textTransform: 'uppercase' },
  sectionContent: { gap: 10 },
})
