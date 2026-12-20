import { useEffect, useState } from 'react'
import { AppState, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { Empty, Pending, SearchField } from '../teaching/ui.tsx'
import type { InboxRow, SearchHit } from './api.ts'
import { ConversationFaces } from './Faces.tsx'
import type { InboxModel, SearchModel } from './models.ts'
import { inboxRows, previewText, rowFaces, rowName, visibleChips, type Chip } from './present.ts'

const CHIP: Record<Chip, string> = { unread: 'Unread', ongoing: 'Ongoing', private: 'Private' }

export type OpenConversation = (row: Pick<InboxRow, 'id' | 'title' | 'direct' | 'pinned' | 'lastReadSeq' | 'participants'> & { name: string }) => void

/**
 * chips.html / workflows.md Concerns inbox: search, then Unread (only while there are unread) · Ongoing · Private
 * chips, Settled in the filter menu; with no chip, ongoing concerns and private chats by recent activity with the
 * Staff room pinned. Rows show the last message, unread and mention indicators. Search runs on the server.
 */
export function ConcernsScreen({ inbox, search, userId, academyIcon, onOpen, platform }: {
  inbox: InboxModel
  search: SearchModel
  userId: string
  academyIcon: string
  onOpen: OpenConversation
  platform: Pick<SessionsPlatform, 'Menu' | 'useBottomInset'>
}) {
  const theme = useTheme()
  useModel(inbox)
  useModel(search)
  const [query, setQuery] = useState('')
  const [chips, setChips] = useState<ReadonlySet<Chip>>(new Set())
  const [settled, setSettled] = useState(false)
  useEffect(() => void inbox.load(), [inbox])
  useDebounced(query, query ? 350 : 0, () => void search.search(query))
  const refresh = useRefresh(() => inbox.load(settled || inbox.settledLoaded))
  // Back in the foreground: reread the inbox (unread counts and order may have changed while away).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && void inbox.load(inbox.settledLoaded))
    return () => sub.remove()
  }, [inbox])
  const bottom = platform.useBottomInset()
  const names = new Map(inbox.rows.flatMap((r) => r.participants.map((p) => [p.userId, p.name] as const)))
  const nameOf = (id: string) => names.get(id) ?? null
  const available = visibleChips(inbox.rows)
  const shownChips = new Set([...chips].filter((c) => available.includes(c)))
  const rows = inboxRows(inbox.rows, { chips: shownChips, settled })
  const toggle = (chip: Chip) => setChips((current) => { const next = new Set(current); if (next.has(chip)) next.delete(chip); else next.add(chip); return next })
  const showSettled = (on: boolean) => {
    setSettled(on)
    if (on && !inbox.settledLoaded) void inbox.load(true)
  }
  const searching = !!query.trim()

  const header = (
    <View style={styles.header}>
      <View style={styles.searchRow}>
        <View style={styles.flex}><SearchField value={query} onChange={setQuery} label="Search" /></View>
        <platform.Menu accessibilityLabel={settled ? 'Filter, Settled' : 'Filter'}
          items={[{ key: 'open', title: 'Ongoing and private', checked: !settled, onPress: () => showSettled(false) }, { key: 'settled', title: 'Settled', checked: settled, onPress: () => showSettled(true) }]}>
          <View style={[styles.filter, { backgroundColor: settled ? theme.soft : theme.fill }]}>
            <FeatureIcon name="filter-horizontal" size={20} color={settled ? theme.accentText : theme.text} />
          </View>
        </platform.Menu>
      </View>
      {!searching && (
        <View style={styles.chips}>
          {settled && <ChipButton title="Settled" on onPress={() => showSettled(false)} />}
          {available.filter((c) => !settled || c === 'unread').map((c) => <ChipButton key={c} title={CHIP[c]} on={shownChips.has(c)} onPress={() => toggle(c)} />)}
        </View>
      )}
      {inbox.state.kind === 'failed' && rows.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh conversations" action="Retry" onAction={() => void inbox.load(settled || inbox.settledLoaded)}
          detail={inbox.loadedAt ? `Last updated ${inbox.loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : inbox.state.message} />
      )}
    </View>
  )

  if (searching) {
    return (
      <FlatList style={{ flex: 1, backgroundColor: theme.canvas }} data={search.hits} keyExtractor={(h) => `${h.concernId}:${h.messageId ?? 'title'}`}
        ListHeaderComponent={header} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + 24 }}
        ListEmptyComponent={search.state.kind === 'failed' ? <Empty text={search.state.message} action="Retry" onAction={() => void search.search(query)} />
          : search.state.kind === 'loading' ? <Pending label="Searching" /> : <Empty text="No matches" action="Clear search" onAction={() => setQuery('')} />}
        renderItem={({ item, index }) => <HitRow hit={item} first={index === 0} rows={inbox.rows} userId={userId} onOpen={onOpen} nameOf={nameOf} />} />
    )
  }

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: theme.canvas }}
      data={rows}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={header}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + 24 }}
      refreshControl={<RefreshControl {...refresh} />}
      ListEmptyComponent={inbox.state.kind === 'failed' ? <Empty text={inbox.state.message} action="Retry" onAction={() => void inbox.load(settled || inbox.settledLoaded)} />
        : inbox.state.kind !== 'loaded' ? <Pending label="Loading conversations" />
          : shownChips.size || settled ? <Empty text="No matching conversations" action="Clear filters" onAction={() => { setChips(new Set()); setSettled(false) }} />
            : <Empty text="No conversations yet" />}
      renderItem={({ item, index }) => (
        <ConversationRow row={item} first={index === 0} userId={userId} academyIcon={academyIcon} nameOf={nameOf}
          onPress={() => onOpen({ ...item, name: rowName(item, userId) })} />
      )}
    />
  )
}

function ChipButton({ title, on, onPress }: { title: string; on: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={[styles.chip, { backgroundColor: on ? theme.soft : theme.fill }]}>
      <Text variant="callout" color={on ? theme.accentText : theme.text}>{title}</Text>
    </Pressable>
  )
}

const timeLabel = (iso: string) => {
  const d = new Date(iso)
  const today = new Date()
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

function ConversationRow({ row, first, userId, academyIcon, nameOf, onPress }: {
  row: InboxRow; first: boolean; userId: string; academyIcon: string; nameOf: (id: string) => string | null; onPress: () => void
}) {
  const theme = useTheme()
  const name = rowName(row, userId)
  const last = row.last
  const author = last && !row.direct && last.authorId !== userId ? (last.authorName ?? 'Staff').split(/\s+/)[0] : last?.authorId === userId ? 'You' : null
  const preview = last ? previewText(last, nameOf) : ''
  const text = author && preview ? `${author}: ${preview}` : preview
  const unread = row.unread > 0
  const secondary = text || (row.status === 'settled' ? 'Settled' : '')
  const showSecondary = !!secondary || row.unreadMentions > 0 || unread
  return (
    <View>
      {!first && <View style={[DIVIDER, styles.rowDivider, { backgroundColor: theme.border }]} />}
      <Pressable accessibilityRole="button" onPress={onPress}
        accessibilityLabel={[name, row.status === 'settled' ? 'Settled' : null, unread ? `${row.unread} unread` : null, row.unreadMentions ? 'Mentioned' : null, text].filter(Boolean).join(', ')}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
        <ConversationFaces faces={rowFaces(row, userId)} pinned={row.pinned} academyIcon={academyIcon} />
        <View style={styles.flex}>
          <View style={styles.line}>
            <Text variant="title" numberOfLines={1} style={styles.shrink}>{name}</Text>
            {row.pinned && <FeatureIcon name="pin" size={14} color={theme.muted} />}
            {row.muted && <FeatureIcon name="notification-off-01" size={14} color={theme.muted} />}
            <View style={styles.flex} />
            {last && <Text variant="caption" color={unread ? theme.accentText : theme.muted}>{timeLabel(last.createdAt)}</Text>}
          </View>
          {showSecondary && (
            <View style={styles.line}>
              <Text variant="small" numberOfLines={2} color={unread ? theme.text : theme.muted} style={styles.flex}>{secondary || ' '}</Text>
              {row.unreadMentions > 0 && <Text variant="callout" color={theme.accentText}>@</Text>}
              {unread && (
                <View style={[styles.badge, { backgroundColor: theme.accent }]}>
                  <Text variant="label" color={theme.dark ? '#000000' : theme.onAccent}>{row.unread > 99 ? '99+' : String(row.unread)}</Text>
                </View>
              )}
            </View>
          )}
        </View>
      </Pressable>
    </View>
  )
}

function HitRow({ hit, first, rows, userId, onOpen, nameOf }: {
  hit: SearchHit; first: boolean; rows: readonly InboxRow[]; userId: string; onOpen: OpenConversation; nameOf: (id: string) => string | null
}) {
  const theme = useTheme()
  const row = rows.find((r) => r.id === hit.concernId)
  const name = row ? rowName(row, userId) : hit.title
  const preview = hit.messageId ? previewText({ body: hit.body, deleted: false, media: hit.media }, nameOf) : ''
  const text = preview ? `${hit.authorName ? `${hit.authorName.split(/\s+/)[0]}: ` : ''}${preview}` : hit.status === 'settled' ? 'Settled' : 'Title match'
  return (
    <View>
      {!first && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${text}`} style={({ pressed }) => [styles.hit, pressed && { opacity: 0.7 }]}
        onPress={() => onOpen({ id: hit.concernId, title: hit.title, direct: row?.direct ?? false, pinned: row?.pinned ?? false, lastReadSeq: row?.lastReadSeq ?? -1, participants: row?.participants ?? [], name })}>
        <Text variant="title" numberOfLines={1}>{name}</Text>
        <Text variant="small" numberOfLines={2} color={theme.muted}>{text}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: 8, paddingBottom: 8, gap: 12 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filter: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 72 },
  rowDivider: { marginLeft: 60 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  hit: { paddingVertical: 12, gap: 2 },
})
