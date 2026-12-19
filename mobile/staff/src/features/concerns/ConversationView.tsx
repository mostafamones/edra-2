import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator, Animated, AppState, Keyboard, PanResponder, Platform as RNPlatform, Pressable, RefreshControl, ScrollView, StyleSheet, View,
} from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { FONTS } from '../../design/fonts.ts'
import { useKeyboardInset } from '../../platform/chrome/useKeyboardInset.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import {
  RecordCardList, RecordPicker, RecordSearchController,
  type ConcernLinkRecord, type ConcernRecord,
} from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { Empty, Pending as Loading } from '../teaching/ui.tsx'
import type { Attachment, Message, Person } from './api.ts'
import { Composer } from './Composer.tsx'
import { ConcernRecordStrip } from './ConcernRecordStrip.tsx'
import { DetailsSheet } from './DetailsSheet.tsx'
import { ConversationFaces, Face } from './Faces.tsx'
import { personColor } from './participantColors.ts'
import { openFile } from '../../platform/services/media.ts'
import { AttachmentRow, ImageViewer, VoiceNote, type Playback } from './Media.tsx'
import type { ThreadModel } from './models.ts'
import {
  activityPortraits, bubbleLayouts, cornerRadii, decodeMentions, formatDuration, messageActions,
  messageMediaSummary, previewText, QUICK_REACTIONS, segments,
} from './present.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Icon' | 'Sheet' | 'present' | 'useBottomInset' | 'openSettings'>

const READERS_SHOWN = 3

/**
 * chat.html / workflows.md Concern conversations: separate rounded bubbles (facing corners tighten only where the
 * edges align), small gaps within a sender's run and larger between senders, a time break after 30 minutes,
 * right-aligned times, activity portraits at each person's latest sent or viewed message, replies (drag right),
 * mentions, reactions and permitted actions on hold, files, photos and voice notes, and the details sheet.
 * Read-only once settled, and cleared when access ends.
 */
export function ConversationView({ model, title: initialTitle, direct: initialDirect, pinned, userId, academyIcon, academyName, platform, onOpenRecord }: {
  model: ThreadModel; title: string; direct: boolean; pinned: boolean; userId: string; academyIcon: string; academyName: string | null; platform: Platform
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  useModel(model)
  const viewport = useRef<ComponentRef<typeof View>>(null)
  const keyboard = useKeyboardInset(viewport)
  const bottom = Math.max(0, platform.useBottomInset() - keyboard)
  const [composerHeight, setComposerHeight] = useState(bottom + 54)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [editingDirty, setEditingDirty] = useState(false)
  const [held, setHeld] = useState<Message | null>(null)
  const [activity, setActivity] = useState<string | null>(null)
  const [details, setDetails] = useState(false)
  const [recordPickerOpen, setRecordPickerOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [image, setImage] = useState<{ uri: string; attachment: Attachment } | null>(null)
  const pendingRecordAfterDetails = useRef<ConcernRecord | null>(null)
  const widths = useRef(new Map<string, number>())
  const [, setMeasured] = useState(0)
  const playback = usePlayback()
  const pickerSearch = useMemo(() => new RecordSearchController<ConcernLinkRecord>(model.createRecordSource()), [model])
  useEffect(() => () => pickerSearch.dispose(), [pickerSearch])
  // Scroll: follow the newest message only when it changes or the reader is already at the end.
  const lastId = useRef<string | null>(null)
  const atEnd = useRef(true)
  const [following, setFollowing] = useState(true)
  // Shrinking a bottom-aligned short list moves every bubble. Anchoring the first
  // visible row during that change can put the newest messages behind the keyboard.
  useEffect(() => {
    if (RNPlatform.OS !== 'ios') return
    let followOnShow = false
    const willShow = Keyboard.addListener('keyboardWillShow', () => { followOnShow = atEnd.current })
    const didShow = Keyboard.addListener('keyboardDidShow', () => {
      if (followOnShow) scroll.current?.scrollToEnd({ animated: false })
      followOnShow = false
    })
    return () => { willShow.remove(); didShow.remove() }
  }, [])

  // Opens in flight end with the screen; a download that lands afterwards is deleted, not shown.
  const mounted = useRef(new AbortController())
  useEffect(() => {
    const opens = new AbortController()
    mounted.current = opens
    void model.load()
    return () => {
      opens.abort()
      model.dispose()
    }
  }, [model])
  // Foreground catch-up: apply what changed while away.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void model.catchUp())
    return () => sub.remove()
  }, [model])

  const detail = model.detail
  const title = detail?.title ?? initialTitle
  const direct = detail?.direct ?? initialDirect
  const people = new Map<string, Person>((detail?.participants ?? []).map((p) => [p.userId, p]))
  const nameOf = (id: string) => (id === userId ? 'You' : people.get(id)?.name ?? null)
  const others = (detail?.participants ?? []).filter((p) => p.userId !== userId)
  const name = direct ? others[0]?.name ?? initialTitle : pinned ? 'Staff room' : title
  const subtitle = !detail ? null : direct ? 'Private chat' : model.settled ? 'Settled'
    : pinned ? [academyName, 'All staff'].filter(Boolean).join(' · ') : `${detail.participants.length} participants`
  const faceKey = direct ? others[0]?.userId : others.slice(0, 2).map((p) => p.userId).join()
  const titleView = useMemo(() => (
    <View style={styles.titleView} accessible accessibilityRole="header" accessibilityLabel={[name, subtitle].filter(Boolean).join(', ')}>
      <ConversationFaces faces={direct ? others.slice(0, 1) : others.slice(0, 2)} pinned={pinned} academyIcon={academyIcon} size={36} />
      <View style={styles.flex}>
        <Text variant="title" numberOfLines={1} style={styles.headerName}>{name}</Text>
        {subtitle && <Text variant="caption" color={theme.muted} numberOfLines={1}>{subtitle}</Text>}
      </View>
    </View>
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [name, subtitle, faceKey, pinned, academyIcon, direct, theme])
  const header = (
    <platform.Header title={name} titleView={titleView}
      trailing={{ title: 'Conversation details', icon: 'hugeicons-more-horizontal', onPress: () => setDetails(true) }} />
  )
  const linkableFormalLinks = useMemo<ConcernLinkRecord[]>(() => {
    if (!model.isFormal) return []
    return model.links.filter((r): r is ConcernLinkRecord => r.label !== null && r.kind !== 'submission' && r.kind !== 'result')
  }, [model.isFormal, model.links])

  if (model.state.kind === 'failed') {
    return <View style={{ flex: 1, backgroundColor: theme.canvas }}>{header}<Empty text={model.state.message} action={model.lost ? undefined : 'Retry'} onAction={() => void model.load()} /></View>
  }
  if (model.state.kind === 'loading' && !model.messages.length) {
    return <View style={{ flex: 1, backgroundColor: theme.canvas }}>{header}<Loading label="Loading messages" /></View>
  }

  const messages = model.messages
  const group = !direct
  const settled = model.settled
  const floating = RNPlatform.OS === 'ios' && model.writable && !notice && !model.sendError
  const layouts = bubbleLayouts(messages, userId, group)
  const portraits = activityPortraits(messages, detail?.participants ?? [], userId)
  const startEdit = (m: Message) => {
    setEditing(m)
    setReplyTo(null)
  }
  const openRecordFromThread = (record: ConcernRecord) => {
    if (record.label === null || !onOpenRecord) return
    if (editing && editingDirty) {
      platform.present({
        style: 'alert',
        title: 'Leave while editing?',
        message: 'Your unsaved edit will stay in this chat when you return.',
        actions: [
          { title: 'Keep editing', role: 'cancel' },
          { title: 'Open record', onPress: () => onOpenRecord(record) },
        ],
      })
      return
    }
    onOpenRecord(record)
  }
  const openRecordFromDetails = (record: ConcernRecord) => {
    if (record.label === null || !onOpenRecord) return
    pendingRecordAfterDetails.current = record
    setDetails(false)
  }
  const openRecordPicker = () => {
    if (!model.canAttachRecord) return
    pickerSearch.setQuery('')
    setRecordPickerOpen(true)
  }
  const openAttachment = async (attachment: Attachment) => {
    const signal = mounted.current.signal
    const result = await model.open(attachment, signal)
    if (signal.aborted) return
    if ('error' in result) return void (result.error && setNotice(result.error))
    // The viewer deletes its copy when it closes; the system sheet's copy goes once the sheet returns.
    if (attachment.contentType.startsWith('image/')) return setImage({ uri: result.uri, attachment })
    try {
      await openFile(result.uri, attachment)
    } catch {
      if (!signal.aborted) setNotice("Couldn't open the attachment.")
    } finally {
      model.close(result.uri)
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      {header}
      <ConcernRecordStrip model={model} platform={platform} onOpenRecord={onOpenRecord ? openRecordFromThread : undefined} />
      <View ref={viewport} collapsable={false} style={{ flex: 1, paddingBottom: keyboard }}>
        <View style={styles.flex}>
          <ScrollView ref={scroll} style={styles.flex} contentContainerStyle={[styles.thread, floating && { paddingBottom: composerHeight + 12 }]}
            scrollIndicatorInsets={floating ? { bottom: composerHeight } : undefined} keyboardDismissMode="interactive"
            maintainVisibleContentPosition={following ? undefined : { minIndexForVisible: 1 }}
            refreshControl={<RefreshControl refreshing={model.refreshing} onRefresh={() => void model.catchUp()} tintColor={theme.muted} />}
            onLayout={() => { if (atEnd.current) scroll.current?.scrollToEnd({ animated: false }) }}
            scrollEventThrottle={64}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent
              const nearEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80
              if (nearEnd !== atEnd.current) {
                atEnd.current = nearEnd
                setFollowing(nearEnd)
              }
            }}
            onContentSizeChange={() => {
              const last = messages.at(-1)?.id ?? null
              if (last !== lastId.current || atEnd.current || model.outgoing) {
                lastId.current = last
                scroll.current?.scrollToEnd({ animated: false })
              }
            }}>
            {model.hasMore && (
              <Pressable accessibilityRole="button" onPress={() => void model.loadEarlier()} disabled={model.loadingEarlier} style={styles.earlier}>
                {model.loadingEarlier ? <ActivityIndicator /> : <Text variant="callout" color={theme.accentText}>Load earlier messages</Text>}
              </Pressable>
            )}
            {model.earlierError && <View style={styles.noticeBox}><Notice icon="cloud-off" tone="warning" title={model.earlierError} action="Retry" onAction={() => void model.loadEarlier()} /></View>}
            {!messages.length && <Text variant="small" color={theme.muted} style={styles.center}>No messages yet</Text>}
            {messages.map((m, i) => {
              const layout = layouts[i]!
              const own = m.authorId === userId
              const width = widths.current.get(m.id) ?? 0
              const prev = messages[i - 1]
              const next = messages[i + 1]
              const radii = cornerRadii(own, layout.joinsPrevious, layout.joinsNext, width,
                prev ? widths.current.get(prev.id) ?? null : null, next ? widths.current.get(next.id) ?? null : null, layout.showPortrait)
              return (
                <View key={m.id}>
                  {layout.timeBreak && <Text variant="caption" color={theme.muted} style={styles.timeBreak}>{breakLabel(m.createdAt)}</Text>}
                  <Bubble message={m} own={own} group={group} layout={layout} radii={radii} nameOf={nameOf} people={people} userId={userId}
                    readers={portraits.get(m.id) ?? []} canReply={!settled && !m.deletedAt} playback={playback} model={model} platform={platform}
                    onMeasure={(w) => { if (Math.abs((widths.current.get(m.id) ?? 0) - w) > 0.5) { widths.current.set(m.id, w); setMeasured((n) => n + 1) } }}
                    onReply={() => { setEditing(null); setReplyTo(m) }} onHold={() => setHeld(m)} onReaders={() => setActivity(m.id)}
                    onOpen={openAttachment} onOpenRecord={onOpenRecord ? openRecordFromThread : undefined} />
                </View>
              )
            })}
            {model.outgoing && (
              <View style={[styles.pending, { alignSelf: 'flex-end' }]}>
                <View style={[styles.bubble, { backgroundColor: theme.soft, opacity: 0.7 }]}>
                  {model.outgoing.previewRecords.length > 0 && (
                    <View style={styles.bubbleRecords}>
                      <RecordCardList records={model.outgoing.previewRecords} platform={platform} surface="bubble-own" />
                    </View>
                  )}
                  {(model.outgoing.body || model.outgoing.attachments.length > 0) && (
                    <Text variant="body">{previewText({ body: model.outgoing.body, deleted: false, media: model.outgoing.attachments.length
                      ? { count: model.outgoing.attachments.length, voice: model.outgoing.attachments.some((a) => a.kind === 'voice'),
                        ...(model.outgoing.records.length ? { records: model.outgoing.records.length } : {}) } : null }, nameOf)}</Text>
                  )}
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
              <View style={styles.settledTitle}>
                <FeatureIcon name="checkmark-badge-01" size={18} color={theme.accentText} />
                <Text variant="title">Settled</Text>
              </View>
              {detail?.outcome && <Text variant="small" color={theme.muted}>{detail.outcome}</Text>}
            </View>
          ) : model.writable ? (
            <View pointerEvents="box-none" style={floating ? styles.floating : undefined}
              onLayout={(e) => setComposerHeight(e.nativeEvent.layout.height)}>
              <Composer model={model} userId={userId} bottom={bottom} platform={platform} playback={playback}
                replyTo={replyTo} editing={editing} nameOf={nameOf}
                onClearContext={() => { setEditing(null); setReplyTo(null) }} onNotice={setNotice}
                decodeEdit={(m) => decodeMentions(m.body ?? '', nameOf)}
                onOpenRecordPicker={openRecordPicker}
                onEditingDirtyChange={setEditingDirty} />
            </View>
          ) : null}
        </View>
      </View>
      <platform.Sheet visible={!!held} detent="medium" onDismiss={() => setHeld(null)}>
        {held && <MessageActions message={held} model={model} userId={userId} onClose={() => setHeld(null)} platform={platform}
          readers={(portraits.get(held.id) ?? []).length > 0} onReaders={() => { setActivity(held.id); setHeld(null) }}
          onReply={() => { setEditing(null); setReplyTo(held); setHeld(null) }} onEdit={() => { startEdit(held); setHeld(null) }} onNotice={setNotice} />}
      </platform.Sheet>
      <platform.Sheet visible={!!activity} detent="medium" onDismiss={() => setActivity(null)}>
        {activity && <ActivitySheet model={model} messageId={activity} userId={userId} platform={platform} onClose={() => setActivity(null)} />}
      </platform.Sheet>
      <platform.Sheet visible={!!image} onDismiss={() => setImage(null)}>
        {image && <ImageViewer uri={image.uri} attachment={image.attachment} platform={platform} onClose={() => setImage(null)} onNotice={setNotice}
          onRelease={() => model.close(image.uri)} />}
      </platform.Sheet>
      <platform.Sheet
        visible={details}
        onDismiss={() => {
          setDetails(false)
          const next = pendingRecordAfterDetails.current
          pendingRecordAfterDetails.current = null
          if (next) openRecordFromThread(next)
        }}
      >
        {details && (
          <DetailsSheet
            model={model}
            title={title}
            direct={direct}
            pinned={pinned}
            userId={userId}
            academyIcon={academyIcon}
            academyName={academyName}
            platform={platform}
            onClose={() => setDetails(false)}
            onOpenRecord={onOpenRecord ? openRecordFromDetails : undefined}
          />
        )}
      </platform.Sheet>
      <platform.Sheet visible={recordPickerOpen} onDismiss={() => { pickerSearch.cancel(); setRecordPickerOpen(false) }}>
        {recordPickerOpen && (
          <RecordPicker
            controller={pickerSearch}
            platform={platform}
            title="Attach record"
            selectedRefs={model.pendingRecords}
            linkedRecords={linkableFormalLinks}
            omitSelected
            bottomInset={bottom}
            onSelect={(record) => {
              const err = model.attachRecord(record)
              if (err) setNotice(err)
              pickerSearch.cancel()
              setRecordPickerOpen(false)
            }}
            onBack={() => {
              pickerSearch.cancel()
              setRecordPickerOpen(false)
            }}
          />
        )}
      </platform.Sheet>
    </View>
  )
}

/** One voice note plays at a time across the conversation; each note keeps its own speed. */
function usePlayback(): Playback {
  const [active, setActive] = useState<string | null>(null)
  const rates = useRef(new Map<string, number>())
  const [, bump] = useState(0)
  return useMemo(() => ({
    active,
    setActive,
    rate: (id: string) => rates.current.get(id) ?? 1,
    cycleRate: (id: string) => {
      const now = rates.current.get(id) ?? 1
      rates.current.set(id, now === 1 ? 1.5 : now === 1.5 ? 2 : 1)
      bump((n) => n + 1)
    },
  }), [active])
}

const breakLabel = (iso: string) => {
  const d = new Date(iso)
  const same = d.toDateString() === new Date().toDateString()
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return same ? time : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`
}
export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** A drag must start this far from the leading edge, which belongs to the system back gesture. */
const EDGE = 28
const REPLY_DISTANCE = 60

function Bubble({ message: m, own, group, layout, radii, nameOf, people, userId, readers, canReply, playback, model, platform, onMeasure, onReply, onHold, onReaders, onOpen, onOpenRecord }: {
  message: Message; own: boolean; group: boolean; layout: ReturnType<typeof bubbleLayouts>[number]; radii: Record<string, number>
  nameOf: (id: string) => string | null; people: Map<string, Person>; userId: string; readers: Person[]; canReply: boolean
  playback: Playback; model: ThreadModel; platform: Pick<SessionsPlatform, 'Icon'>
  onMeasure: (w: number) => void; onReply: () => void; onHold: () => void; onReaders: () => void; onOpen: (a: Attachment) => Promise<void>
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  const deleted = !!m.deletedAt
  // The responder is made once; it reads the latest props through this ref.
  const latest = useRef({ canReply, onReply })
  latest.current = { canReply, onReply }
  // The bubble follows the finger (up to the reply distance) with the reply arrow fading in, then springs back.
  const drag = useRef(new Animated.Value(0)).current
  const settle = () => Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start()
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (e, g) => latest.current.canReply && g.dx > 12 && Math.abs(g.dy) < 10 && e.nativeEvent.pageX - g.dx > EDGE,
    onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, Math.min(REPLY_DISTANCE + 12, g.dx))),
    onPanResponderRelease: (_e, g) => {
      settle()
      if (g.dx > REPLY_DISTANCE && latest.current.canReply) latest.current.onReply()
    },
    onPanResponderTerminate: settle,
  })).current
  const senderColor = personColor(m.authorId, theme.dark)
  const quoteColor = m.replyTo ? personColor(m.replyTo.authorId, theme.dark) : undefined
  // In mixed-direction text let the native bidi engine place the time so it cannot cover Arabic text.
  const bidi = !deleted && /[\u0590-\u08ff]/.test(m.body ?? '')
  const reacted = m.reactions.length > 0 && !deleted
  const sender = people.get(m.authorId) ?? { userId: m.authorId, name: m.authorName, avatarUrl: null }
  // Mentions read as names, including the viewer's own (never "@You").
  const named = (id: string) => people.get(id)?.name ?? nameOf(id)
  const voice = !deleted ? m.attachments.find((a) => a.kind === 'voice') : undefined
  const files = deleted ? [] : m.attachments.filter((a) => a.kind !== 'voice')
  const records = deleted ? [] : m.records
  const media = deleted ? null : messageMediaSummary(m)
  const label = [own ? 'You' : nameOf(m.authorId) ?? m.authorName ?? 'Staff', deleted ? 'Message deleted' : previewText({ body: m.body, deleted: false, media }, nameOf),
    voice ? formatDuration(voice.durationSeconds) : null, clock(m.createdAt), m.editedAt ? 'Edited' : null].filter(Boolean).join(', ')
  const time = `${m.editedAt && !deleted ? 'Edited · ' : ''}${clock(m.createdAt)}`
  const hasInteractiveChildren = !!voice || records.length > 0
  return (
    <Animated.View style={[styles.messageRow, { marginTop: layout.gap === 'small' ? 3 : layout.gap === 'large' ? 12 : 4 },
      { transform: [{ translateX: drag }] }]} {...pan.panHandlers}>
      <Animated.View pointerEvents="none" style={[styles.replyCue, { opacity: drag.interpolate({ inputRange: [12, REPLY_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <FeatureIcon name="arrow-turn-backward" size={18} color={theme.accentText} />
      </Animated.View>
      <View style={[styles.bubbleLine, own && styles.ownRow]}>
        {group && !own && <View style={styles.portrait}>{layout.showPortrait && <Face person={sender} size={30} />}</View>}
        <Pressable accessible={!hasInteractiveChildren} accessibilityRole="text" accessibilityLabel={hasInteractiveChildren ? undefined : label} accessibilityHint={deleted ? undefined : 'Hold for reactions and actions'}
          accessibilityActions={deleted ? undefined : [{ name: 'activate', label: 'Reactions and actions' }]}
          onAccessibilityAction={onHold} onLongPress={deleted ? undefined : onHold} delayLongPress={300}
          onLayout={(e) => onMeasure(e.nativeEvent.layout.width)}
          style={[styles.bubble, radii, own && m.replyTo && !deleted && styles.replyTop, reacted && styles.reacted, { backgroundColor: own ? theme.soft : theme.dark ? theme.card : theme.fill }]}>
          {layout.showName && <Text variant="label" color={senderColor} style={styles.name}>{nameOf(m.authorId) ?? m.authorName ?? 'Staff'}</Text>}
          {m.replyTo && !deleted && (
            <View
              style={[
                styles.quote,
                {
                  borderColor: own
                    ? (theme.dark ? 'rgba(250, 250, 250, 0.32)' : 'rgba(0, 130, 54, 0.45)')
                    : quoteColor,
                  backgroundColor: own
                    ? (theme.dark ? 'rgba(0, 0, 0, 0.18)' : 'rgba(0, 0, 0, 0.12)')
                    : (theme.dark ? theme.fill : theme.card),
                },
              ]}
            >
              <Text variant="label" color={own ? theme.text : quoteColor} style={styles.quoteAuthor}>
                {m.replyTo.authorId === userId ? 'You' : nameOf(m.replyTo.authorId) ?? m.replyTo.authorName ?? 'Staff'}
              </Text>
              <Text
                variant="small"
                numberOfLines={2}
                color={own ? (theme.dark ? 'rgba(250, 250, 250, 0.72)' : 'rgba(10, 10, 10, 0.65)') : theme.muted}
              >
                {previewText({ body: m.replyTo.body, deleted: m.replyTo.deleted, media: m.replyTo.media }, named)}
              </Text>
            </View>
          )}
          {records.length > 0 && (
            <View style={[styles.bubbleRecords, (!!m.body || files.length > 0 || !!voice) && styles.bubbleRecordsGap]}>
              <RecordCardList
                records={records}
                platform={platform}
                surface={own ? 'bubble-own' : 'bubble'}
                onPressRecord={onOpenRecord ? (r) => onOpenRecord(r as ConcernRecord) : undefined}
              />
            </View>
          )}
          {files.map((a) => <AttachmentRow key={a.id} attachment={a} onOpen={() => onOpen(a)} />)}
          {voice && <VoiceNote id={voice.id} width={210} messageActions={{ label, onHold }} durationSeconds={voice.durationSeconds} time={m.body ? null : time} playback={playback}
            load={(signal) => model.open(voice, signal)} release={(uri) => model.close(uri)} />}
          {(deleted || m.body || (!voice && records.length === 0)) ? (
            <View
              style={styles.textLine}
              accessible={!deleted && hasInteractiveChildren}
              accessibilityLabel={!deleted && hasInteractiveChildren ? label : undefined}
              accessibilityHint={!deleted && hasInteractiveChildren ? 'Activate for reactions and actions' : undefined}
              accessibilityActions={!deleted && hasInteractiveChildren ? [{ name: 'activate', label: 'Reactions and actions' }] : undefined}
              onAccessibilityAction={!deleted && hasInteractiveChildren ? onHold : undefined}
            >
              <Text variant="body" color={deleted ? theme.muted : theme.text} style={deleted && styles.italic}>
                {deleted ? 'Message deleted' : m.body && segments(m.body, named).map((s, k) => (s.kind === 'text' ? s.text
                  : <Text key={k} variant="body" color={personColor(s.userId, theme.dark)} style={styles.mention}>@{s.name}</Text>))}
                {/* Reserve the timestamp as one unbreakable span in the native line layout. */}
                <Text variant="caption" style={styles.stamp} color={bidi ? theme.muted : 'transparent'}>{'  ' + time.replaceAll(' ', '\u00a0')}</Text>
              </Text>
              {!bidi && <Text variant="caption" color={theme.muted} style={[styles.stamp, styles.time]}>{time}</Text>}
            </View>
          ) : !voice ? (
            <View
              accessible
              accessibilityLabel={label}
              accessibilityHint="Activate for reactions and actions"
              accessibilityActions={[{ name: 'activate', label: 'Reactions and actions' }]}
              onAccessibilityAction={onHold}
              style={styles.recordsTime}
            >
              <Text variant="caption" color={theme.muted} style={styles.stamp}>{time}</Text>
            </View>
          ) : null}
        </Pressable>
        {!own && readers.length > 0 && <Readers incoming people={readers} onPress={onReaders} />}
      </View>
      <View style={[styles.footer, (own || !reacted) && styles.ownRow]}>
        {reacted && (
          <View style={[styles.reactions, group && !own && styles.groupReactions, own && styles.ownReactions]}>
            {m.reactions.map((r) => (
              <View key={r.emoji} style={[styles.reaction, { borderColor: theme.canvas, backgroundColor: r.userIds.includes(userId) ? theme.soft : theme.fill }]}
                accessible accessibilityLabel={`${r.emoji} ${r.userIds.length}`}>
                <Text variant="caption">{`${r.emoji} ${r.userIds.length}`}</Text>
              </View>
            ))}
          </View>
        )}
        {own && readers.length > 0 && <Readers people={readers} onPress={onReaders} />}
      </View>
    </Animated.View>
  )
}

function Readers({ people, onPress, incoming }: { incoming?: boolean; people: Person[]; onPress: () => void }) {
  const theme = useTheme()
  const extra = people.length - READERS_SHOWN
  return (
    <Pressable style={[styles.readers, incoming && styles.incomingReaders]} accessibilityRole="button" accessibilityLabel={`Chat activity: ${people.map((p) => p.name ?? 'Staff').join(', ')}`}
      hitSlop={8} onPress={onPress}>
      {people.slice(0, READERS_SHOWN).map((p) => <Face key={p.userId} person={p} size={14} />)}
      {extra > 0 && <Text variant="caption" color={theme.muted} style={styles.more}>+{extra}</Text>}
    </Pressable>
  )
}

/** chat.html "Chat activity": who sent or viewed up to this message, newest activity of each person. */
function ActivitySheet({ model, messageId, userId, platform, onClose }: { model: ThreadModel; messageId: string; userId: string; platform: Platform; onClose: () => void }) {
  const theme = useTheme()
  useModel(model)
  const messages = model.messages
  const at = messages.find((m) => m.id === messageId)
  const rows = (model.detail?.participants ?? []).filter((p) => p.userId !== userId).flatMap((p) => {
    const sent = [...messages].reverse().find((m) => m.authorId === p.userId)
    const latest = Math.max(sent?.seq ?? 0, p.lastReadSeq)
    if (!at || latest < at.seq) return []
    const viewed = p.lastReadSeq > (sent?.seq ?? 0)
    const when = viewed ? p.readAt : sent?.createdAt ?? null
    return [{ person: p, kind: viewed ? 'Viewed' : 'Sent', when }]
  })
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Chat activity" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <ScrollView contentContainerStyle={styles.sheet}>
        {rows.map(({ person, kind, when }) => (
          <View key={person.userId} style={styles.activityRow}>
            <Face person={person} size={32} />
            <Text variant="title" style={styles.flex} numberOfLines={1}>{person.name ?? 'Staff'}</Text>
            <Text variant="small" color={theme.muted}>{when ? `${kind} · ${clock(when)}` : kind}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  )
}

function MessageActions({ message, model, userId, readers, onClose, onReply, onEdit, onReaders, onNotice, platform }: {
  message: Message; model: ThreadModel; userId: string; readers: boolean; onClose: () => void; onReply: () => void; onEdit: () => void
  onReaders: () => void; onNotice: (text: string) => void; platform: Platform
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
        {model.writable && (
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
        {readers && <ActionRow title="Chat activity" icon="user-group" onPress={onReaders} />}
        {actions.includes('delete') && <ActionRow title="Delete" icon="delete-02" danger onPress={remove} />}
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
  titleView: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 260 },
  headerName: { fontFamily: FONTS.pageTitle, includeFontPadding: false },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  thread: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 12, paddingVertical: 12 },
  earlier: { alignSelf: 'center', padding: 10 },
  center: { textAlign: 'center', paddingVertical: 32 },
  timeBreak: { textAlign: 'center', marginVertical: 12 },
  messageRow: { alignSelf: 'stretch' },
  ownRow: { justifyContent: 'flex-end' },
  portrait: { width: 30 },
  footer: { width: '100%', flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  bubbleLine: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  replyTop: { paddingTop: 12 },
  reacted: { paddingBottom: 15 },
  bubble: { maxWidth: '82%', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, flexShrink: 1 },
  bubbleRecords: { minWidth: 230, alignSelf: 'stretch' },
  bubbleRecordsGap: { marginBottom: 6 },
  recordsTime: { alignSelf: 'flex-end', marginTop: 4 },
  name: { marginBottom: 3, fontFamily: FONTS.pageTitle, includeFontPadding: false },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, marginBottom: 5, gap: 1 },
  quoteAuthor: { fontFamily: FONTS.pageTitle, includeFontPadding: false },
  textLine: { position: 'relative' },
  italic: { fontStyle: 'italic' },
  mention: { fontWeight: '600' },
  stamp: { fontSize: 11, lineHeight: 14, fontVariant: ['tabular-nums'] },
  time: { position: 'absolute', right: 0, bottom: 1 },
  replyCue: { position: 'absolute', left: -30, top: 0, bottom: 0, justifyContent: 'center' },
  // Only incoming receipts need to cross the row. The outgoing footer aligns both controls together.
  incomingReaders: { marginLeft: 'auto' },
  readers: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 3 },
  more: { marginLeft: 2 },
  groupReactions: { marginLeft: 44 },
  ownReactions: { marginLeft: 0, marginRight: 8, justifyContent: 'flex-end' },
  // Keep the pills in normal flow so the next grouped bubble clears their lower edge.
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, transform: [{ translateY: -11 }], marginBottom: -7, marginLeft: 8, flexShrink: 1 },
  reaction: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 2 },
  pending: { marginTop: 8, gap: 3, maxWidth: '82%' },
  retryLine: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' },
  noticeBox: { paddingHorizontal: 12, paddingBottom: 6 },
  settled: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, gap: 2 },
  settledTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1, minWidth: 0 },
  sheet: { padding: 16, gap: 10 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  quickReaction: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  action: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2 },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
})

