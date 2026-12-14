import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, AppState, KeyboardAvoidingView, PanResponder, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { Empty, Pending } from '../teaching/ui.tsx'
import type { Message, Person } from './api.ts'
import { DetailsSheet } from './DetailsSheet.tsx'
import { Face } from './Faces.tsx'
import type { ThreadModel } from './models.ts'
import {
  activityPortraits, bubbleLayouts, completeMention, cornerRadii, decodeMentions, encodeMentions, formatBytes, formatDuration, mentionQuery,
  messageActions, previewText, QUICK_REACTIONS, segments, type MentionPick,
} from './present.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset'>

/**
 * chat.html / workflows.md Concern conversations: separate rounded bubbles (facing corners tighten only where the
 * edges align), small gaps within a sender's run and larger between senders, a time break after 30 minutes,
 * right-aligned times, activity portraits at each person's latest sent or viewed message, replies (drag right),
 * mentions, reactions and permitted actions on hold, and the details sheet. Read-only once settled.
 */
export function ConversationView({ model, title, direct, pinned, userId, platform }: {
  model: ThreadModel; title: string; direct: boolean; pinned: boolean; userId: string; platform: Platform
}) {
  const theme = useTheme()
  useModel(model)
  const bottom = platform.useBottomInset()
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [draft, setDraft] = useState('')
  const [picks, setPicks] = useState<MentionPick[]>([])
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [held, setHeld] = useState<Message | null>(null)
  const [details, setDetails] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const widths = useRef(new Map<string, number>())
  const [, setMeasured] = useState(0)
  useEffect(() => void model.load(), [model])
  // Foreground catch-up: apply what changed while away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void model.catchUp())
    return () => sub.remove()
  }, [model])
  useEffect(() => {
    if (model.returned === null) return
    setDraft((d) => d || model.returned!)
    model.returned = null
  })

  const detail = model.detail
  const people = new Map<string, Person>((detail?.participants ?? []).map((p) => [p.userId, p]))
  const nameOf = (id: string) => (id === userId ? 'You' : people.get(id)?.name ?? null)
  const group = !direct
  const settled = model.settled
  const header = (
    <platform.Header title={direct ? title : pinned ? 'Staff room' : title}
      trailing={{ title: 'Conversation details', icon: 'hugeicons-more-horizontal', onPress: () => setDetails(true) }} />
  )

  if (model.state.kind === 'failed') {
    return <View style={{ flex: 1, backgroundColor: theme.canvas }}>{header}<Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /></View>
  }
  if (model.state.kind === 'loading' && !model.messages.length) {
    return <View style={{ flex: 1, backgroundColor: theme.canvas }}>{header}<Pending label="Loading messages" /></View>
  }

  const messages = model.messages
  const layouts = bubbleLayouts(messages, userId, group)
  const portraits = activityPortraits(messages, detail?.participants ?? [], userId)
  const query = mentionQuery(draft)
  const suggestions = query === null ? [] : (detail?.participants ?? [])
    .filter((p) => p.userId !== userId && !p.suspended && (p.name ?? '').toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 5)

  const send = async () => {
    const { body, mentions } = encodeMentions(draft, picks)
    if (!body) return
    if (editing) {
      const outcome = await model.edit(editing.id, body, mentions)
      if (outcome.ok) { setEditing(null); setDraft(''); setPicks([]) } else setNotice(outcome.message || "Couldn't edit the message.")
      return
    }
    if (await model.send({ body, mentions, replyToId: replyTo?.id ?? null })) {
      setDraft('')
      setPicks([])
      setReplyTo(null)
    }
  }
  const startEdit = (m: Message) => {
    const { text, picks: p } = decodeMentions(m.body ?? '', nameOf)
    setEditing(m)
    setReplyTo(null)
    setDraft(text)
    setPicks(p)
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      {header}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={styles.thread} keyboardDismissMode="interactive"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
          {model.hasMore && (
            <Pressable accessibilityRole="button" onPress={() => void model.loadEarlier()} disabled={model.loadingEarlier} style={styles.earlier}>
              {model.loadingEarlier ? <ActivityIndicator /> : <Text variant="callout" color={theme.accentText}>Load earlier messages</Text>}
            </Pressable>
          )}
          {!messages.length && <Text variant="small" color={theme.muted} style={styles.center}>No messages yet</Text>}
          {messages.map((m, i) => {
            const layout = layouts[i]!
            const own = m.authorId === userId
            const width = widths.current.get(m.id) ?? 0
            const prev = messages[i - 1]
            const next = messages[i + 1]
            const radii = cornerRadii(own, layout.joinsPrevious, layout.joinsNext, width,
              prev ? widths.current.get(prev.id) ?? null : null, next ? widths.current.get(next.id) ?? null : null)
            return (
              <View key={m.id}>
                {layout.timeBreak && <Text variant="caption" color={theme.muted} style={styles.timeBreak}>{breakLabel(m.createdAt)}</Text>}
                <Bubble message={m} own={own} group={group} layout={layout} radii={radii} nameOf={nameOf} people={people} userId={userId}
                  readers={portraits.get(m.id) ?? []} canReply={!settled}
                  onMeasure={(w) => { if (Math.abs((widths.current.get(m.id) ?? 0) - w) > 0.5) { widths.current.set(m.id, w); setMeasured((n) => n + 1) } }}
                  onReply={() => { setEditing(null); setReplyTo(m) }} onHold={() => setHeld(m)} />
              </View>
            )
          })}
          {model.outgoing && (
            <View style={[styles.pending, { alignSelf: 'flex-end' }]}>
              <View style={[styles.bubble, { backgroundColor: theme.soft, opacity: 0.7 }]}>
                <Text variant="body">{previewText({ body: model.outgoing.body, deleted: false, media: null }, nameOf)}</Text>
              </View>
              {model.sending ? <Text variant="caption" color={theme.muted}>Sending…</Text> : model.sendError && (
                <View style={styles.retryLine}>
                  <Text variant="caption" color={theme.danger}>{model.sendError.message}</Text>
                  {model.sendError.uncertain && <Pressable accessibilityRole="button" onPress={() => void model.send()}><Text variant="caption" color={theme.accentText}>Retry</Text></Pressable>}
                  <Pressable accessibilityRole="button" onPress={() => model.discardOutgoing()}><Text variant="caption" color={theme.muted}>Discard</Text></Pressable>
                </View>
              )}
            </View>
          )}
        </ScrollView>
        {notice && <View style={styles.noticeBox}><Notice icon="alert-02" tone="warning" title={notice} action="Dismiss" onAction={() => setNotice(null)} /></View>}
        {model.sendError && !model.sendError.uncertain && !model.outgoing && (
          <View style={styles.noticeBox}><Notice icon="alert-02" tone="warning" title={model.sendError.message} /></View>
        )}
        {settled ? (
          <View style={[styles.settled, { borderColor: theme.border, paddingBottom: bottom + 12 }]}>
            <Text variant="title">Settled</Text>
            {detail?.outcome && <Text variant="small" color={theme.muted}>{detail.outcome}</Text>}
          </View>
        ) : (
          <View style={{ paddingBottom: bottom + 8 }}>
            {suggestions.length > 0 && (
              <View style={[styles.suggestions, { backgroundColor: theme.card, borderColor: theme.border }]}>
                {suggestions.map((p) => (
                  <Pressable key={p.userId} accessibilityRole="button" accessibilityLabel={`Mention ${p.name ?? 'Staff'}`} style={styles.suggestion}
                    onPress={() => { const pick = { userId: p.userId, name: p.name ?? 'Staff' }; setDraft((d) => completeMention(d, pick)); setPicks((x) => [...x, pick]) }}>
                    <Face person={p} size={28} />
                    <Text variant="title" numberOfLines={1}>{p.name ?? 'Staff'}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {(replyTo || editing) && (
              <View style={[styles.context, { borderColor: theme.accentText }]}>
                <View style={styles.flex}>
                  <Text variant="label" color={theme.accentText}>{editing ? 'Editing' : `Replying to ${nameOf(replyTo!.authorId) ?? 'Staff'}`}</Text>
                  <Text variant="small" numberOfLines={1} color={theme.muted}>{previewText({ body: (editing ?? replyTo)!.body, deleted: false, media: null }, nameOf)}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={editing ? 'Cancel editing' : 'Cancel reply'} hitSlop={8}
                  onPress={() => { if (editing) { setDraft(''); setPicks([]) } setEditing(null); setReplyTo(null) }}>
                  <FeatureIcon name="cancel-01" size={18} color={theme.muted} />
                </Pressable>
              </View>
            )}
            <View style={styles.composer}>
              <View style={[styles.field, { backgroundColor: theme.fill }]}>
                <TextInput value={draft} onChangeText={setDraft} placeholder="Message" placeholderTextColor={theme.muted} multiline maxLength={4000}
                  accessibilityLabel="Message" style={[type.field, styles.input, { color: theme.text }]} />
              </View>
              {!!draft.trim() && (
                <Pressable accessibilityRole="button" accessibilityLabel={editing ? 'Save edit' : 'Send'} disabled={model.sending || model.busy || (!!model.outgoing && !editing)}
                  onPress={() => void send()} style={[styles.send, { backgroundColor: theme.accent, opacity: model.sending || (!!model.outgoing && !editing) ? 0.4 : 1 }]}>
                  <FeatureIcon name="arrow-up-02" size={22} color={theme.dark ? '#000000' : theme.onAccent} />
                </Pressable>
              )}
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
      <platform.Sheet visible={!!held} detent="medium" onDismiss={() => setHeld(null)}>
        {held && <MessageActions message={held} model={model} userId={userId} onClose={() => setHeld(null)} platform={platform}
          onReply={() => { setEditing(null); setReplyTo(held); setHeld(null) }} onEdit={() => { startEdit(held); setHeld(null) }} onNotice={setNotice} />}
      </platform.Sheet>
      <platform.Sheet visible={details} onDismiss={() => setDetails(false)}>
        {details && <DetailsSheet model={model} title={title} direct={direct} pinned={pinned} userId={userId} platform={platform} onClose={() => setDetails(false)} />}
      </platform.Sheet>
    </View>
  )
}

const breakLabel = (iso: string) => {
  const d = new Date(iso)
  const same = d.toDateString() === new Date().toDateString()
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return same ? time : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function Bubble({ message: m, own, group, layout, radii, nameOf, people, userId, readers, canReply, onMeasure, onReply, onHold }: {
  message: Message; own: boolean; group: boolean; layout: ReturnType<typeof bubbleLayouts>[number]; radii: Record<string, number>
  nameOf: (id: string) => string | null; people: Map<string, Person>; userId: string; readers: Person[]; canReply: boolean
  onMeasure: (w: number) => void; onReply: () => void; onHold: () => void
}) {
  const theme = useTheme()
  const deleted = !!m.deletedAt
  // Drag right to reply.
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => canReply && g.dx > 12 && Math.abs(g.dy) < 10,
    onPanResponderRelease: (_e, g) => { if (g.dx > 60) onReply() },
  })).current
  const sender = people.get(m.authorId) ?? { userId: m.authorId, name: m.authorName, avatarUrl: null }
  const label = [own ? 'You' : nameOf(m.authorId) ?? m.authorName ?? 'Staff', deleted ? 'Message deleted' : previewText({ body: m.body, deleted: false, media: m.attachments.length ? { count: m.attachments.length, voice: m.attachments.some((a) => a.kind === 'voice') } : null }, nameOf), clock(m.createdAt), m.editedAt ? 'Edited' : null].filter(Boolean).join(', ')
  return (
    <View style={[styles.messageRow, { marginTop: layout.gap === 'small' ? 3 : layout.gap === 'large' ? 12 : 4 }, own ? styles.ownRow : null]} {...pan.panHandlers}>
      {group && !own && <View style={styles.portrait}>{layout.showPortrait && <Face person={sender} size={30} />}</View>}
      <View style={[styles.column, own && { alignItems: 'flex-end' }]}>
        <View style={styles.bubbleLine}>
          <Pressable accessibilityRole="text" accessibilityLabel={label} accessibilityHint={deleted ? undefined : 'Hold for reactions and actions'}
            accessibilityActions={deleted ? undefined : [{ name: 'activate', label: 'Reactions and actions' }]}
            onAccessibilityAction={onHold} onLongPress={deleted ? undefined : onHold} delayLongPress={300}
            onLayout={(e) => onMeasure(e.nativeEvent.layout.width)}
            style={[styles.bubble, radii, { backgroundColor: own ? theme.soft : theme.card }]}>
            {layout.showName && <Text variant="label" color={theme.accentText} style={styles.name}>{nameOf(m.authorId) ?? m.authorName ?? 'Staff'}</Text>}
            {m.replyTo && (
              <View style={[styles.quote, { borderColor: theme.accentText, backgroundColor: theme.fill }]}>
                <Text variant="label" color={theme.accentText}>{m.replyTo.authorId === userId ? 'You' : nameOf(m.replyTo.authorId) ?? m.replyTo.authorName ?? 'Staff'}</Text>
                <Text variant="small" numberOfLines={2} color={theme.muted}>{previewText({ body: m.replyTo.body, deleted: m.replyTo.deleted, media: m.replyTo.media }, nameOf)}</Text>
              </View>
            )}
            {m.attachments.map((a) => (
              <View key={a.id} style={[styles.attachment, { backgroundColor: theme.fill }]}>
                <FeatureIcon name={a.kind === 'voice' ? 'music-note-01' : 'file-01'} size={20} color={theme.accentText} />
                <View style={styles.flex}>
                  <Text variant="callout" numberOfLines={1}>{a.kind === 'voice' ? 'Voice note' : a.name}</Text>
                  <Text variant="caption" color={theme.muted}>{a.kind === 'voice' ? formatDuration(a.durationSeconds) : formatBytes(a.bytes)}</Text>
                </View>
              </View>
            ))}
            <View style={styles.textLine}>
              {deleted ? <Text variant="body" color={theme.muted} style={styles.italic}>Message deleted</Text> : m.body ? (
                <Text variant="body" style={styles.text}>
                  {segments(m.body, nameOf).map((s, k) => (s.kind === 'text' ? s.text
                    : <Text key={k} variant="body" color={theme.accentText} style={styles.mention}>@{s.name}</Text>))}
                </Text>
              ) : null}
              <Text variant="caption" color={theme.muted} style={styles.time}>{m.editedAt && !deleted ? 'Edited · ' : ''}{clock(m.createdAt)}</Text>
            </View>
          </Pressable>
          {!own && readers.length > 0 && <Readers people={readers} />}
        </View>
        {m.reactions.length > 0 && (
          <View style={[styles.reactions, own && { alignSelf: 'flex-end' }]}>
            {m.reactions.map((r) => (
              <View key={r.emoji} style={[styles.reaction, { backgroundColor: r.userIds.includes(userId) ? theme.soft : theme.fill }]}
                accessible accessibilityLabel={`${r.emoji} ${r.userIds.length}`}>
                <Text variant="caption">{`${r.emoji} ${r.userIds.length}`}</Text>
              </View>
            ))}
          </View>
        )}
        {own && readers.length > 0 && <Readers people={readers} />}
      </View>
    </View>
  )
}

function Readers({ people }: { people: Person[] }) {
  return (
    <View style={styles.readers} accessible accessibilityLabel={`Seen by ${people.map((p) => p.name ?? 'Staff').join(', ')}`}>
      {people.slice(0, 6).map((p) => <Face key={p.userId} person={p} size={14} />)}
    </View>
  )
}

function MessageActions({ message, model, userId, onClose, onReply, onEdit, onNotice, platform }: {
  message: Message; model: ThreadModel; userId: string; onClose: () => void; onReply: () => void; onEdit: () => void; onNotice: (text: string) => void; platform: Platform
}) {
  const theme = useTheme()
  const actions = messageActions(message, userId, model.settled ? 'settled' : 'ongoing', Date.now())
  const react = async (emoji: string) => {
    const on = !message.reactions.some((r) => r.emoji === emoji && r.userIds.includes(userId))
    onClose()
    const outcome = await model.react(message.id, emoji, on)
    if (!outcome.ok && outcome.message) onNotice(outcome.message)
  }
  const remove = () => platform.present({
    style: 'alert', title: 'Delete this message?',
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Delete', role: 'destructive', onPress: async () => {
      onClose()
      const outcome = await model.remove(message.id)
      if (!outcome.ok && outcome.message) onNotice(outcome.message)
    } }],
  })
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Message" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.sheet}>
        {!model.settled && (
          <View style={styles.quick}>
            {QUICK_REACTIONS.map((e) => (
              <Pressable key={e} accessibilityRole="button" accessibilityLabel={`React ${e}`} onPress={() => void react(e)}
                style={[styles.quickReaction, { backgroundColor: message.reactions.some((r) => r.emoji === e && r.userIds.includes(userId)) ? theme.soft : theme.fill }]}>
                <Text variant="title">{e}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {actions.includes('reply') && <ActionRow title="Reply" icon="arrow-turn-backward" onPress={onReply} />}
        {actions.includes('edit') && <ActionRow title="Edit" icon="edit-02" onPress={onEdit} />}
        {actions.includes('delete') && <ActionRow title="Delete" icon="delete-02" danger onPress={remove} />}
        {!actions.length && <Text variant="small" color={theme.muted}>{model.settled ? 'Settled conversations are read-only.' : ''}</Text>}
      </View>
    </View>
  )
}

function ActionRow({ title, icon, onPress, danger }: { title: string; icon: string; onPress: () => void; danger?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.action, { backgroundColor: pressed ? theme.fill : theme.card, borderColor: theme.border }]}>
      <FeatureIcon name={icon} size={20} color={danger ? theme.danger : theme.accentText} />
      <Text variant="title" color={danger ? theme.danger : theme.text}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  thread: { paddingHorizontal: 12, paddingVertical: 12 },
  earlier: { alignSelf: 'center', padding: 10 },
  center: { textAlign: 'center', paddingVertical: 32 },
  timeBreak: { textAlign: 'center', marginVertical: 12 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  ownRow: { justifyContent: 'flex-end' },
  portrait: { width: 30 },
  column: { maxWidth: '82%', flexShrink: 1 },
  bubbleLine: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  bubble: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, flexShrink: 1 },
  name: { marginBottom: 3 },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, marginBottom: 5, gap: 1 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 8, marginBottom: 5, minWidth: 180 },
  textLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'flex-end', columnGap: 8 },
  text: { flexShrink: 1 },
  italic: { fontStyle: 'italic' },
  mention: { fontWeight: '600' },
  time: { marginLeft: 'auto' },
  readers: { flexDirection: 'row', gap: 2, marginTop: 3 },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3 },
  reaction: { borderRadius: 11, paddingHorizontal: 7, paddingVertical: 2 },
  pending: { marginTop: 8, gap: 3, maxWidth: '82%' },
  retryLine: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' },
  noticeBox: { paddingHorizontal: 12, paddingBottom: 6 },
  settled: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, gap: 2 },
  suggestions: { marginHorizontal: 12, marginBottom: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  context: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginBottom: 6, borderLeftWidth: 3, paddingLeft: 10 },
  flex: { flex: 1, minWidth: 0 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12 },
  field: { flex: 1, borderRadius: 22, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  input: { maxHeight: 140, paddingVertical: 10 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sheet: { padding: 16, gap: 10 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  quickReaction: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2 },
})
