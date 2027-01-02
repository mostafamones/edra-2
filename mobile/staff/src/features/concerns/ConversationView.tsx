import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics'
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  Animated, AppState, Easing, Keyboard, PanResponder, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, Text as RNText, useWindowDimensions, View,
} from 'react-native'
import { Bone, InlineBone, Notice, Text } from '../../design/components.tsx'
import { FONTS } from '../../design/fonts.ts'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../../design/theme.ts'
import { GlassCapsule } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import {
  RecordCardList, RecordPicker, RecordSearchController,
  type ConcernLinkRecord, type ConcernRecord,
} from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { Empty } from '../teaching/ui.tsx'
import type { Attachment, Message, Person } from './api.ts'
import { Composer } from './Composer.tsx'
import { DetailsSheet } from './DetailsSheet.tsx'
import { EdgeFade } from './EdgeFade'
import { ThreadBackdrop } from './ThreadBackdrop.tsx'
import { ConversationFaces, Face } from './Faces.tsx'
import { MessageMenu, type HoldAnchor, type MessageMenuItem } from './MessageMenu.tsx'
import { assignColors, PersonColors, usePersonColor } from './participantColors.ts'
import { openFile } from '../../platform/services/media.ts'
import { AttachmentRow, ImageViewer, VoiceNote, type Playback } from './Media.tsx'
import type { ThreadModel } from './models.ts'
import {
  activityPortraits, bubbleLayouts, cornerRadii, decodeMentions, formatDuration, messageActions,
  messageMediaSummary, previewText, QUICK_REACTIONS, segments,
} from './present.ts'
import { clockTime } from '../../core/clock.ts'
import { useHalfSheetTop } from '../../platform/chrome/halfSheetEdge.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Icon' | 'Sheet' | 'present' | 'useBottomInset' | 'openSettings'>

const READERS_SHOWN = 3
// Navigation bar geometry (iOS 26): bar buttons sit 16 pt from the screen edges, 44 pt wide; the title keeps 12 pt
// clear of them on both sides (the bar centres it, so the same space is reserved on the trailing side).
const BAR_EDGE = 16
const BAR_BUTTON = 44
const TITLE_GAP = 12

// In-memory header metadata cache per concern id so reopening a chat immediately shows faces and counts.
const headerCache = new Map<string, { faces: readonly Person[]; participants: number; links: number | null; settled: boolean }>()

/**
 * chat.html / workflows.md Concern conversations: separate rounded bubbles (facing corners tighten only where the
 * edges align), small gaps within a sender's run and larger between senders, a time break after 30 minutes,
 * right-aligned times, activity portraits at each person's latest sent or viewed message, replies (drag right),
 * mentions, reactions and permitted actions on hold, files, photos and voice notes, and the details sheet.
 * Read-only once settled, and cleared when access ends.
 */
export function ConversationView({ model, title: initialTitle, direct: initialDirect, pinned, initialFaces, userId, academyIcon, academyName, platform, onOpenRecord }: {
  model: ThreadModel; title: string; direct: boolean; pinned: boolean; initialFaces?: readonly Person[]; userId: string; academyIcon: string; academyName: string | null; platform: Platform
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  useModel(model)
  const { width: screenWidth, height: screenHeight } = useWindowDimensions()
  // iOS: the bar is transparent over the thread (`overlayHeader`); the safe area's top includes it.
  const insets = useSafeAreaInsets()
  const barInset = RNPlatform.OS === 'ios' ? insets.top : 0
  const bottom = platform.useBottomInset()
  const [composerHeight, setComposerHeight] = useState(bottom + 54)
  const [trayExtra, setTrayExtra] = useState(0)
  const scrollY = useRef(0)
  const onComposerLayout = (height: number) => {
    setComposerHeight((prev) => (Math.abs(prev - height) > 1 ? height : prev))
  }
  const onTrayChange = (phase: 'open' | 'closing' | 'closed', extraHeight: number) => {
    if (phase === 'open') {
      setTrayExtra(extraHeight)
      if (atEnd.current) requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }))
    } else if (phase === 'closing') {
      // Scroll smoothly down in lockstep with the GPU tray slide-down before releasing the extra bottom padding.
      if (atEnd.current && extraHeight > 0) {
        scroll.current?.scrollTo({ y: Math.max(0, scrollY.current - extraHeight), animated: true })
      }
    } else {
      setTrayExtra(0)
    }
  }
  // Native-driver keyboard shift: tracks keyboardWillShow/Hide/ChangeFrame synchronously on CoreAnimation with zero
  // measureInWindow round-trip or full-tree LayoutAnimation lag.
  const keyboardShift = useRef(new Animated.Value(0)).current
  const keyboardTranslate = useMemo(() => Animated.multiply(keyboardShift, -1), [keyboardShift])
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const initialScrolled = useRef(false)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [editingDirty, setEditingDirty] = useState(false)
  const [held, setHeld] = useState<{ id: string; anchor: HoldAnchor } | null>(null)
  // While a bubble is dragged to reply the thread stops scrolling, so drifting upwards no longer cancels the drag.
  const [replyDragging, setReplyDragging] = useState(false)
  const [activity, setActivity] = useState<string | null>(null)
  const [details, setDetails] = useState<false | 'main' | 'settle'>(false)
  const [recordPickerOpen, setRecordPickerOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [image, setImage] = useState<{ uri: string; attachment: Attachment } | null>(null)
  const pendingRecordAfterDetails = useRef<ConcernRecord | null>(null)
  const widths = useRef(new Map<string, number>())
  const [, setMeasured] = useState(0)
  const measureFrame = useRef<number | null>(null)
  const scheduleMeasure = () => {
    if (measureFrame.current !== null) return
    measureFrame.current = requestAnimationFrame(() => {
      measureFrame.current = null
      setMeasured((n) => n + 1)
    })
  }
  useEffect(() => () => {
    if (measureFrame.current !== null) cancelAnimationFrame(measureFrame.current)
  }, [])
  // Own sends spring in from the composer; once acknowledged, a tick shows beside the bubble and fades out.
  const arriving = useRef(new Set<string>())
  const outgoingId = useRef<string | null>(null)
  const [justSent, setJustSent] = useState<string | null>(null)
  const currentOutgoing = model.outgoing?.messageId ?? null
  // Dividers and grouping for this device's sends use the moment Send was tapped, so a confirmed message keeps the
  // place its pending bubble already took instead of shifting when the server time arrives.
  const sentAt = useRef(new Map<string, string>())
  const knownLast = useRef<string | null | undefined>(undefined)
  // A voice note shows from the moment it starts uploading; the message that follows takes over its bubble (same
  // time, no second entrance).
  const voiceDraft = model.voiceDraft
  const lastVoice = useRef<{ key: string; id: string } | null>(null)
  if (voiceDraft && !sentAt.current.has(`voice:${voiceDraft.id}`)) {
    const key = `voice:${voiceDraft.id}`
    sentAt.current.set(key, new Date().toISOString())
    arriving.current.add(key)
    lastVoice.current = { key, id: voiceDraft.id }
  }
  if (currentOutgoing && !sentAt.current.has(currentOutgoing)) {
    const voice = lastVoice.current
    const handoff = voice && model.outgoing!.attachments.some((a) => a.id === voice.id) ? voice.key : null
    if (handoff) {
      sentAt.current.set(currentOutgoing, sentAt.current.get(handoff)!)
      widths.current.set(currentOutgoing, widths.current.get(handoff) ?? 0)
    } else {
      sentAt.current.set(currentOutgoing, new Date().toISOString())
      arriving.current.add(currentOutgoing)
    }
  }
  useEffect(() => {
    const previous = outgoingId.current
    outgoingId.current = currentOutgoing
    if (previous && !currentOutgoing && model.messages.some((m) => m.id === previous)) setJustSent(previous)
  }, [currentOutgoing, model.messages])
  const playback = usePlayback()
  const pickerSearch = useMemo(() => new RecordSearchController<ConcernLinkRecord>(model.createRecordSource()), [model])
  useEffect(() => () => pickerSearch.dispose(), [pickerSearch])
  // Scroll: follow the newest message only when it changes or the reader is already at the end.
  const lastId = useRef<string | null>(null)
  const atEnd = useRef(true)
  const [following, setFollowing] = useState(true)
  // The top soft edge shows only once messages scroll up under the bar (not over the first one at rest).
  const scrolledDown = useRef(false)
  const [fadeTop, setFadeTop] = useState(false)
  useEffect(() => {
    if (RNPlatform.OS !== 'ios') return
    // Matches iOS keyboard curve closely on CoreAnimation without JS layout round-trips or post-show snaps.
    const curve = Easing.bezier(0.38, 0.7, 0.125, 1)
    const animateTo = (screenY: number | null, duration: number) => {
      const covered = screenY === null ? 0 : Math.max(0, screenHeight - screenY)
      const shift = Math.max(0, covered - bottom)
      Animated.timing(keyboardShift, {
        toValue: shift,
        duration: duration > 0 ? duration : 250,
        easing: curve,
        useNativeDriver: true,
      }).start()
      if (covered > 0 && atEnd.current) {
        requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }))
      }
    }
    const subs = [
      Keyboard.addListener('keyboardWillShow', (e) => animateTo(e.endCoordinates.screenY, e.duration)),
      Keyboard.addListener('keyboardWillChangeFrame', (e) => animateTo(e.endCoordinates.screenY, e.duration)),
      Keyboard.addListener('keyboardWillHide', (e) => animateTo(null, e.duration)),
    ]
    return () => subs.forEach((s) => s.remove())
  }, [bottom, keyboardShift, screenHeight])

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
  const cached = headerCache.get(model.concernId)
  const title = detail?.title ?? initialTitle
  const direct = detail?.direct ?? initialDirect
  const people = new Map<string, Person>((detail?.participants ?? []).map((p) => [p.userId, p]))
  const nameOf = (id: string) => (id === userId ? 'You' : people.get(id)?.name ?? null)
  const others = (detail?.participants ?? []).filter((p) => p.userId !== userId)
  const headerFaces = others.length > 0 ? others : (cached?.faces ?? initialFaces ?? [])
  const name = direct ? headerFaces[0]?.name ?? initialTitle : pinned ? 'Staff room' : title
  const linksReady = !model.isFormal || model.linksState.kind === 'loaded' || model.linksState.kind === 'failed'
  // Cache header metadata once both participants and formal links (when applicable) have settled.
  if (detail && linksReady) {
    headerCache.set(model.concernId, {
      faces: others,
      participants: detail.participants.length,
      links: model.isFormal ? model.links.length : null,
      settled: model.settled,
    })
  }
  // A private chat is just the person; a formal concern waits until both participant and attachment counts are known
  // (or cached) so the title never flashes a partial subtitle.
  const participantCount = detail ? detail.participants.length : cached?.participants ?? null
  const linkedCount = detail && linksReady
    ? (model.isFormal ? model.links.length : 0)
    : (!detail && cached ? cached.links : null)
  const isSettled = detail ? model.settled : cached?.settled ?? false
  const subtitle = direct ? null
    : pinned ? (detail || cached ? [academyName, 'All staff'].filter(Boolean).join(' · ') : null)
    : isSettled ? 'Settled'
    : participantCount !== null && (!model.isFormal || linkedCount !== null)
      ? [`${participantCount} participants`, linkedCount ? `${linkedCount} ${linkedCount === 1 ? 'attachment' : 'attachments'}` : null].filter(Boolean).join(' · ')
      : null
  // No two people in this conversation share a colour (avatars, names, quotes, mentions, details). Assigned from
  // the current participants, as the Concerns list and Home do, so a person has the same colour everywhere; someone
  // who has left keeps their own colour.
  const colorKey = (detail?.participants ?? []).map((p) => p.userId).join()
  const colors = useMemo(() => assignColors(colorKey ? colorKey.split(',') : []), [colorKey])
  const faceKey = direct ? headerFaces[0]?.userId : headerFaces.slice(0, 2).map((p) => p.userId).join()
  const canSettle = !direct && !pinned && !!detail?.canManage && detail.status === 'ongoing'
  // WhatsApp/web: the title is a glass button opening the conversation's details, aligned to the leading side next
  // to Back with a clear gap before the settle button. The bar centres its title view, so it spans that whole space
  // and the capsule hugs its content at the leading edge.
  const titleSpace = screenWidth - 2 * (BAR_EDGE + BAR_BUTTON + TITLE_GAP)
  const titleView = useMemo(() => (
    <View style={[styles.titleSpace, { width: titleSpace }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={[name, subtitle].filter(Boolean).join(', ')} accessibilityHint="Conversation details"
      onPress={() => setDetails('main')} style={({ pressed }) => [styles.titleButton, pressed && styles.pressedTitle]}>
      <GlassCapsule interactive style={styles.titleView}>
        <ConversationFaces faces={direct ? headerFaces.slice(0, 1) : headerFaces.slice(0, 2)} pinned={pinned} academyIcon={academyIcon} size={34} inset={1} />
        <View style={styles.titleText}>
          <Text variant="title" numberOfLines={1} style={styles.headerName}>{name}</Text>
          {subtitle && <Text variant="caption" color={theme.muted} numberOfLines={1} style={styles.headerSubtitle}>{subtitle}</Text>}
        </View>
      </GlassCapsule>
    </Pressable>
    </View>
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [name, subtitle, faceKey, pinned, academyIcon, direct, theme, titleSpace])
  const header = (
    <platform.Header title={name} titleView={titleView}
      trailing={canSettle ? { title: 'Settle concern', icon: 'hugeicons-tick-02', disabled: model.busy, onPress: () => setDetails('settle') } : undefined} />
  )
  const linkableFormalLinks = useMemo<ConcernLinkRecord[]>(() => {
    if (!model.isFormal) return []
    return model.links.filter((r): r is ConcernLinkRecord => r.label !== null && r.kind !== 'submission' && r.kind !== 'result')
  }, [model.isFormal, model.links])

  if (model.state.kind === 'failed') {
    return <View style={{ flex: 1, backgroundColor: theme.canvas }}>{header}<Empty text={model.state.message} action={model.lost ? undefined : 'Retry'} onAction={() => void model.load()} /></View>
  }
  if (model.state.kind === 'loading' && !model.messages.length) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas }}>
        <ThreadBackdrop />
        {header}
        <ThreadSkeleton topInset={barInset} bottomInset={bottom} />
      </View>
    )
  }

  const messages = model.messages
  const group = !direct
  const settled = model.settled
  const floating = RNPlatform.OS === 'ios' && model.writable && !notice && !model.sendError
  const shownAt = (id: string, createdAt: string) => sentAt.current.get(id) ?? createdAt
  const unconfirmed = model.outgoing && !messages.some((m) => m.id === model.outgoing!.messageId) ? model.outgoing : null
  // The pending bubble: the unconfirmed message, or before it exists a voice note still uploading.
  const draftVoice = !unconfirmed && voiceDraft ? voiceDraft : null
  const pendingKey = unconfirmed?.messageId ?? (draftVoice ? `voice:${draftVoice.id}` : null)
  const outgoingVoice = unconfirmed?.attachments.find((a) => a.kind === 'voice')
  const pendingVoice = draftVoice
    ? { id: draftVoice.id, durationSeconds: draftVoice.file.durationSeconds, uri: draftVoice.file.uri }
    : outgoingVoice ? { id: outgoingVoice.id, durationSeconds: outgoingVoice.durationSeconds, uri: model.pending.find((p) => p.id === outgoingVoice.id)?.file.uri ?? null } : null
  const pendingFiles = unconfirmed?.attachments.filter((a) => a.kind !== 'voice') ?? []
  const pendingRecords = unconfirmed?.previewRecords ?? []
  const pendingBody = unconfirmed?.body ?? null
  // Messages that arrive while the thread is open (live, or a catch-up) rise in as own sends do; the first load and
  // earlier pages don't animate.
  if (model.state.kind === 'loaded') {
    const newest = messages.at(-1)?.id ?? null
    if (knownLast.current === undefined) knownLast.current = newest
    else if (newest !== knownLast.current) {
      const from = knownLast.current ? messages.findIndex((m) => m.id === knownLast.current) : -1
      if (from >= 0 || knownLast.current === null) {
        for (const m of messages.slice(from + 1)) if (!sentAt.current.has(m.id)) arriving.current.add(m.id)
      }
      knownLast.current = newest
    }
  }
  const timeline = messages.map((m) => ({ authorId: m.authorId, createdAt: shownAt(m.id, m.createdAt) }))
  if (pendingKey) timeline.push({ authorId: userId, createdAt: shownAt(pendingKey, new Date().toISOString()) })
  const layouts = bubbleLayouts(timeline, userId, group)
  const outgoingLayout = pendingKey ? layouts[messages.length]! : null
  // The pending bubble quotes the message it answers, as the confirmed reply will (no jump when it lands).
  const pendingReplyId = unconfirmed?.replyToId ?? draftVoice?.replyToId ?? null
  const repliedTo = pendingReplyId ? messages.find((m) => m.id === pendingReplyId) : undefined
  const pendingReply: Message['replyTo'] = repliedTo ? {
    id: repliedTo.id, authorId: repliedTo.authorId, authorName: repliedTo.authorName, body: repliedTo.body,
    deleted: !!repliedTo.deletedAt, media: messageMediaSummary(repliedTo),
  } : null
  const portraits = activityPortraits(messages, detail?.participants ?? [], userId)
  const bubbleProps = (m: Message, i: number) => {
    const layout = layouts[i]!
    const own = m.authorId === userId
    const prev = messages[i - 1]
    const next = messages[i + 1] ?? (pendingKey ? { id: pendingKey } : undefined)
    const radii = cornerRadii(own, layout.joinsPrevious, layout.joinsNext, widths.current.get(m.id) ?? 0,
      prev ? widths.current.get(prev.id) ?? null : null, next ? widths.current.get(next.id) ?? null : null, layout.showPortrait)
    return {
      message: m, own, group, layout, radii, nameOf, people, userId, readers: portraits.get(m.id) ?? [], canReply: !settled && !m.deletedAt,
      playback, model, platform,
      onMeasure: (w: number) => { if (Math.abs((widths.current.get(m.id) ?? 0) - w) > 0.5) { widths.current.set(m.id, w); scheduleMeasure() } },
      onReply: () => { setEditing(null); setReplyTo(m) }, onReaders: () => setActivity(m.id),
      onOpen: openAttachment, onOpenRecord: onOpenRecord ? openRecordFromThread : undefined, onNotice: setNotice,
    }
  }
  const heldIndex = held ? messages.findIndex((m) => m.id === held.id) : -1
  const heldMessage = heldIndex >= 0 ? messages[heldIndex]! : null
  const heldMenu = () => {
    if (!held || !heldMessage) return null
    const m = heldMessage
    const actions = messageActions(m, userId, settled ? 'settled' : 'ongoing', Date.now())
    const react = async (emoji: string, on: boolean) => {
      const outcome = await model.react(m.id, emoji, on)
      if (!outcome.ok && outcome.message) setNotice(outcome.message)
    }
    const remove = () => platform.present({
      style: 'alert', title: 'Delete this message?',
      actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Delete', role: 'destructive', onPress: async () => {
        const outcome = await model.remove(m.id)
        if (!outcome.ok && outcome.message) setNotice(outcome.message)
      } }],
    })
    const items: MessageMenuItem[] = [
      ...(actions.includes('reply') ? [{ key: 'reply', title: 'Reply', icon: 'arrow-turn-backward', onPress: () => { setEditing(null); setReplyTo(m) } }] : []),
      ...(actions.includes('edit') ? [{ key: 'edit', title: 'Edit', icon: 'edit-02', onPress: () => startEdit(m) }] : []),
      ...((portraits.get(m.id) ?? []).length > 0 ? [{ key: 'activity', title: 'Chat activity', icon: 'user-group', onPress: () => setActivity(m.id) }] : []),
      ...(actions.includes('delete') ? [{ key: 'delete', title: 'Delete', icon: 'delete-02', destructive: true, onPress: remove }] : []),
    ]
    const reactions = model.writable ? QUICK_REACTIONS.map((emoji) => {
      const selected = m.reactions.some((r) => r.emoji === emoji && r.userIds.includes(userId))
      return { emoji, selected, onPress: () => void react(emoji, !selected) }
    }) : null
    return (
      <MessageMenu anchor={held.anchor} own={m.authorId === userId} reactions={reactions} items={items} onClose={() => setHeld(null)}
        preview={<Bubble {...bubbleProps(m, heldIndex)} preview canReply={false} onMeasure={() => {}} onHold={() => {}} onDragging={() => {}} />} />
    )
  }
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
    <PersonColors.Provider value={colors}>
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <ThreadBackdrop />
      {header}
      <View style={styles.flex}>
        <View style={styles.flex}>
          <ScrollView ref={scroll} style={styles.flex} scrollEnabled={!replyDragging} contentInsetAdjustmentBehavior="never"
            automaticallyAdjustKeyboardInsets={RNPlatform.OS === 'ios'}
            contentContainerStyle={[styles.thread, { paddingTop: barInset + 12 }, floating && { paddingBottom: composerHeight + trayExtra + 12 }]}
            scrollIndicatorInsets={{ top: barInset, bottom: floating ? composerHeight + trayExtra : 0 }} keyboardDismissMode="interactive"
            maintainVisibleContentPosition={following ? undefined : { minIndexForVisible: 1 }}
            onLayout={() => {
              if (!initialScrolled.current && atEnd.current) {
                initialScrolled.current = true
                scroll.current?.scrollToEnd({ animated: false })
              }
            }}
            scrollEventThrottle={64}
            onScroll={(e) => {
              const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent
              scrollY.current = contentOffset.y
              const nearEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80
              if (nearEnd !== atEnd.current) {
                atEnd.current = nearEnd
                setFollowing(nearEnd)
              }
              const below = contentOffset.y > 4
              if (below !== scrolledDown.current) {
                scrolledDown.current = below
                setFadeTop(below)
              }
            }}
            onContentSizeChange={() => {
              const last = messages.at(-1)?.id ?? null
              const sending = !!model.outgoing || !!model.voiceDraft
              const firstLoad = lastId.current === null
              if (last !== lastId.current || atEnd.current || sending) {
                lastId.current = last
                // Native UIScrollView 120fps scroll on arrivals, sends, and composer height changes.
                scroll.current?.scrollToEnd({ animated: !firstLoad })
              }
            }}>
            {model.hasMore && (
              <Pressable accessibilityRole="button" onPress={() => void model.loadEarlier()} disabled={model.loadingEarlier} style={styles.earlier}>
                {model.loadingEarlier ? <InlineBone width={120} height={14} radius={7} label="Loading earlier messages" /> : <Text variant="callout" color={theme.accentText}>Load earlier messages</Text>}
              </Pressable>
            )}
            {model.earlierError && <View style={styles.noticeBox}><Notice icon="cloud-off" tone="warning" title={model.earlierError} action="Retry" onAction={() => void model.loadEarlier()} /></View>}
            {!messages.length && <Text variant="small" color={theme.muted} style={styles.center}>No messages yet</Text>}
            {[...messages.map((m, i) => {
              const props = bubbleProps(m, i)
              return (
                <Arrival key={m.id} own={props.own} animate={arriving.current.has(m.id)}>
                  {props.layout.timeBreak && <Text variant="caption" color={theme.muted} style={styles.timeBreak}>{breakLabel(shownAt(m.id, m.createdAt))}</Text>}
                  <Bubble {...props} lifted={held?.id === m.id} onHold={(anchor) => setHeld({ id: m.id, anchor })} onDragging={setReplyDragging}
                    status={justSent === m.id ? <SendStatus key="sent" sent onDone={() => setJustSent(null)} /> : null} />
                </Arrival>
              )
            }), pendingKey && outgoingLayout && (
              <Arrival key={pendingKey} own animate={arriving.current.has(pendingKey)}>
              {outgoingLayout.timeBreak && <Text variant="caption" color={theme.muted} style={styles.timeBreak}>{breakLabel(shownAt(pendingKey, ''))}</Text>}
              <View style={[styles.pending, { marginTop: outgoingLayout.gap === 'small' ? 3 : outgoingLayout.gap === 'large' ? 12 : 4 }]}>
                <View style={[styles.bubbleLine, styles.ownRow]}>
                {(model.sending || !!draftVoice) && <SendStatus />}
                <View onLayout={(e) => { const w = e.nativeEvent.layout.width; if (Math.abs((widths.current.get(pendingKey) ?? 0) - w) > 0.5) { widths.current.set(pendingKey, w); scheduleMeasure() } }}
                  style={[styles.bubble, cornerRadii(true, outgoingLayout.joinsPrevious, false, widths.current.get(pendingKey) ?? 0,
                    messages.at(-1) ? widths.current.get(messages.at(-1)!.id) ?? null : null, null),
                    (pendingRecords.length > 0 || pendingFiles.length > 0 || !!pendingReply) && styles.insetBubble,
                    pendingRecords.length > 0 && styles.wideBubble, { backgroundColor: theme.soft }]}>
                  {pendingReply && <Quote reply={pendingReply} own userId={userId} nameOf={nameOf} named={(id) => people.get(id)?.name ?? nameOf(id)} />}
                  {pendingRecords.length > 0 && (
                    <View style={[styles.bubbleRecords, styles.bubbleRecordsGap]}>
                      <RecordCardList records={pendingRecords} platform={platform} surface="bubble-own" />
                    </View>
                  )}
                  {/* The same pieces the confirmed bubble will show, so nothing changes shape when it lands. */}
                  {pendingFiles.map((a) => <AttachmentRow key={a.id} attachment={a} onOpen={async () => {}} />)}
                  {pendingVoice && (
                    <VoiceNote id={pendingVoice.id} width={210} durationSeconds={pendingVoice.durationSeconds} playback={playback}
                      time={pendingBody ? null : clock(shownAt(pendingKey, new Date().toISOString()))}
                      load={async () => (pendingVoice.uri ? { uri: pendingVoice.uri } : { error: "Couldn't play the voice note." })} />
                  )}
                  {(!pendingVoice || pendingBody) && (
                    <TimedText inset={pendingRecords.length > 0 || pendingFiles.length > 0 || !!pendingReply}
                      time={clock(shownAt(pendingKey, new Date().toISOString()))} text={pendingBody} />
                  )}
                </View>
                </View>
                {!model.sending && unconfirmed && model.sendError && (
                  <View style={styles.retryLine}>
                    <Text variant="caption" color={theme.danger}>{model.sendError.message}</Text>
                    {model.sendError.uncertain && <Pressable accessibilityRole="button" onPress={() => void model.send()}><Text variant="caption" color={theme.accentText}>Retry</Text></Pressable>}
                    <Pressable accessibilityRole="button" onPress={() => model.discardOutgoing()}><Text variant="caption" color={theme.muted}>Discard</Text></Pressable>
                  </View>
                )}
              </View>
              </Arrival>
            )]}
          </ScrollView>
          {/* Soft scroll edges: messages fade out under the bar and behind the floating composer + keyboard corners. */}
          {(barInset > 0 || fadeTop) && <EdgeFade edge="top" color={theme.canvas} style={[styles.topFade, barInset > 0 && { height: barInset + 44 }]} />}
          {floating && (
            <Animated.View pointerEvents="none" style={[styles.bottomFade, { height: composerHeight + 56, bottom: -40, transform: [{ translateY: keyboardTranslate }] }]}>
              <EdgeFade edge="bottom" color={theme.canvas} style={StyleSheet.absoluteFill} />
            </Animated.View>
          )}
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
            <Animated.View pointerEvents="box-none" style={[floating ? styles.floating : undefined, RNPlatform.OS === 'ios' && { transform: [{ translateY: keyboardTranslate }] }]}>
              <Composer model={model} userId={userId} bottom={bottom} platform={platform} playback={playback}
                replyTo={replyTo} editing={editing} nameOf={nameOf}
                onClearContext={() => { setEditing(null); setReplyTo(null) }} onRestoreReply={(m) => setReplyTo((r) => r ?? m)} onNotice={setNotice}
                decodeEdit={(m) => decodeMentions(m.body ?? '', nameOf)}
                onOpenRecordPicker={openRecordPicker}
                onEditingDirtyChange={setEditingDirty}
                onHeightChange={onComposerLayout}
                onTrayChange={onTrayChange} />
            </Animated.View>
          ) : null}
        </View>
      </View>
      {heldMenu()}
      <platform.Sheet visible={!!activity} detent="medium" onDismiss={() => setActivity(null)}>
        {activity && <ActivitySheet model={model} messageId={activity} userId={userId} platform={platform} onClose={() => setActivity(null)} />}
      </platform.Sheet>
      <platform.Sheet visible={!!image} onDismiss={() => setImage(null)}>
        {image && <ImageViewer uri={image.uri} attachment={image.attachment} platform={platform} onClose={() => setImage(null)} onNotice={setNotice}
          onRelease={() => model.close(image.uri)} />}
      </platform.Sheet>
      <platform.Sheet
        visible={!!details}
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
            initialPage={details}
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
    </PersonColors.Provider>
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

/** Day dividers (WhatsApp): Today, Yesterday, then the date; the year only when it isn't this year. */
const breakLabel = (iso: string) => {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
}
export const clock = (iso: string) => clockTime(iso)

/** A drag must start this far from the leading edge, which belongs to the system back gesture. */
const EDGE = 28
const REPLY_DISTANCE = 60

/** iMessage-style entrance: the bubble rises from the composer and grows out of its trailing corner. */
function Arrival({ animate, own, children }: { animate: boolean; own: boolean; children: ReactNode }) {
  const [progress] = useState(() => new Animated.Value(animate ? 0 : 1))
  useEffect(() => {
    if (!animate) return
    Animated.spring(progress, { toValue: 1, useNativeDriver: true, damping: 16, stiffness: 220, mass: 0.8 }).start()
    // Mount-only: the entrance plays once for the message's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Animated.View style={{
      opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
      transformOrigin: own ? 'bottom right' : 'bottom left',
      transform: [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
      ],
    }}>
      {children}
    </Animated.View>
  )
}

/** Pulsing bubble placeholders while a conversation first loads (replaces the centered spinner). */
function ThreadSkeleton({ topInset, bottomInset }: { topInset: number; bottomInset: number }) {
  return (
    <View accessible accessibilityLabel="Loading messages" style={[styles.skeletonThread, { paddingTop: topInset + 20, paddingBottom: bottomInset + 72 }]}>
      <Bone style={{ alignSelf: 'center', width: 76, height: 12, borderRadius: 6, marginBottom: 8 }} />
      <Bone style={{ alignSelf: 'flex-start', width: '68%', height: 56, borderRadius: 18 }} />
      <Bone style={{ alignSelf: 'flex-start', width: '52%', height: 42, borderRadius: 18 }} />
      <Bone style={{ alignSelf: 'flex-end', width: '60%', height: 44, borderRadius: 18, borderBottomRightRadius: 4, marginTop: 8 }} />
      <Bone style={{ alignSelf: 'flex-start', width: '74%', height: 64, borderRadius: 18, marginTop: 8 }} />
      <Bone style={{ alignSelf: 'flex-end', width: '44%', height: 38, borderRadius: 18, marginTop: 8 }} />
      <Bone style={{ alignSelf: 'flex-end', width: '58%', height: 40, borderRadius: 18, borderBottomRightRadius: 4 }} />
    </View>
  )
}

/** Beside an own bubble: a subtle pulsing dot while sending, then a tick that fades out once confirmed. */
function SendStatus({ sent = false, onDone }: { sent?: boolean; onDone?: () => void }) {
  const theme = useTheme()
  const [fade] = useState(() => new Animated.Value(1))
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (!sent) return
    const run = Animated.sequence([Animated.delay(900), Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true })])
    run.start(({ finished }) => { if (finished) done.current?.() })
    return () => run.stop()
  }, [sent, fade])
  return (
    <Animated.View style={[styles.sendStatus, { opacity: fade }]} accessibilityLabel={sent ? 'Sent' : 'Sending'}>
      {sent ? <FeatureIcon name="tick-02" size={16} color={theme.accentText} /> : <InlineBone width={10} height={10} radius={5} />}
    </Animated.View>
  )
}

function Bubble({ message: m, own, group, layout, radii, nameOf, people, userId, readers, canReply, playback, model, platform, status, preview, lifted, onNotice, onMeasure, onReply, onHold: requestHold, onDragging, onReaders, onOpen, onOpenRecord }: {
  message: Message; own: boolean; group: boolean; layout: ReturnType<typeof bubbleLayouts>[number]; radii: Record<string, number>
  nameOf: (id: string) => string | null; people: Map<string, Person>; userId: string; readers: Person[]; canReply: boolean
  playback: Playback; model: ThreadModel; platform: Pick<SessionsPlatform, 'Icon'>; status?: ReactNode
  /** Re-drawn above the message menu: no gestures and no top margin. */
  preview?: boolean
  /** Hidden in place while its copy is lifted into the message menu. */
  lifted?: boolean
  onDragging: (active: boolean) => void
  onNotice: (text: string) => void
  onMeasure: (w: number) => void; onReply: () => void; onHold: (anchor: HoldAnchor) => void; onReaders: () => void; onOpen: (a: Attachment) => Promise<void>
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  const deleted = !!m.deletedAt
  // The responder is made once; it reads the latest props through this ref.
  const latest = useRef({ canReply, onReply, onDragging })
  latest.current = { canReply, onReply, onDragging }
  // The bubble follows the finger (up to the reply distance) with the reply arrow fading in, then springs back.
  // Crossing the reply distance ticks once (again only after dragging back under it).
  const drag = useRef(new Animated.Value(0)).current
  const armed = useRef(false)
  const settle = () => {
    latest.current.onDragging(false)
    Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start()
  }
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (e, g) => latest.current.canReply && g.dx > 12 && Math.abs(g.dy) < 10 && e.nativeEvent.pageX - g.dx > EDGE,
    onPanResponderGrant: () => {
      armed.current = false
      latest.current.onDragging(true)
    },
    onPanResponderMove: (_e, g) => {
      drag.setValue(Math.max(0, Math.min(REPLY_DISTANCE + 12, g.dx)))
      const past = g.dx > REPLY_DISTANCE
      if (past && !armed.current) void impactAsync(ImpactFeedbackStyle.Light).catch(() => {})
      armed.current = past
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_e, g) => {
      settle()
      if (g.dx > REPLY_DISTANCE && latest.current.canReply) latest.current.onReply()
    },
    onPanResponderTerminate: settle,
  })).current
  // Holding lifts the bubble into the message menu from where it sits on screen.
  const row = useRef<ComponentRef<typeof View>>(null)
  const bubble = useRef<ComponentRef<typeof View>>(null)
  const onHold = () => {
    void impactAsync(ImpactFeedbackStyle.Medium).catch(() => {})
    row.current?.measureInWindow((x, y, width, height) => {
      bubble.current?.measureInWindow((bx, by, bw, bh) => requestHold({ row: { x, y, width, height }, bubble: { x: bx, y: by, width: bw, height: bh } }))
    })
  }
  const colorOf = usePersonColor()
  const senderColor = colorOf(m.authorId, theme.dark)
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
  // Reactions already there when the bubble appears stay still; only ones added while it is on screen pop in.
  const initialReactions = useRef(new Set(m.reactions.map((r) => r.emoji)))
  // Cards (a quote, records, files) sit with the same small inset on every side, for own and incoming bubbles alike.
  const inset = !deleted && (!!m.replyTo || records.length > 0 || files.length > 0)
  const bubbleColor = own ? theme.soft : theme.dark ? theme.card : theme.fill
  return (
    <Animated.View ref={row} style={[styles.messageRow, { marginTop: preview ? 0 : layout.gap === 'small' ? 3 : layout.gap === 'large' ? 12 : 4 },
      { transform: [{ translateX: drag }] }, lifted && { opacity: 0 }]}>
      <Animated.View pointerEvents="none" style={[styles.replyCue, { opacity: drag.interpolate({ inputRange: [12, REPLY_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <FeatureIcon name="arrow-turn-backward" size={18} color={theme.accentText} />
      </Animated.View>
      <View style={[styles.bubbleLine, own && styles.ownRow]}>
        {group && !own && <View style={styles.portrait}>{layout.showPortrait && <Face person={sender} size={30} />}</View>}
        {own && status}
        {/* Only a drag that starts on the bubble replies (not one beside it in the row). */}
        <View {...(preview ? {} : pan.panHandlers)} style={[styles.bubbleSlot, records.length > 0 && styles.wideBubble]}>
        <Pressable ref={bubble} accessible={!hasInteractiveChildren} accessibilityRole="text" accessibilityLabel={hasInteractiveChildren ? undefined : label} accessibilityHint={deleted ? undefined : 'Hold for reactions and actions'}
          accessibilityActions={deleted ? undefined : [{ name: 'activate', label: 'Reactions and actions' }]}
          onAccessibilityAction={onHold} onLongPress={deleted ? undefined : onHold} delayLongPress={300}
          onLayout={(e) => onMeasure(e.nativeEvent.layout.width)}
          style={[styles.bubble, styles.fillSlot, radii, inset && styles.insetBubble, records.length > 0 && styles.fullWidth, { backgroundColor: bubbleColor }]}>
          {layout.showName && <Text variant="label" color={senderColor} style={[styles.name, inset && styles.insetName]}>{nameOf(m.authorId) ?? m.authorName ?? 'Staff'}</Text>}
          {m.replyTo && !deleted && <Quote reply={m.replyTo} own={own} userId={userId} nameOf={nameOf} named={named} />}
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
              style={[styles.textLine, inset && styles.insetText]}
              accessible={!deleted && hasInteractiveChildren}
              accessibilityLabel={!deleted && hasInteractiveChildren ? label : undefined}
              accessibilityHint={!deleted && hasInteractiveChildren ? 'Activate for reactions and actions' : undefined}
              accessibilityActions={!deleted && hasInteractiveChildren ? [{ name: 'activate', label: 'Reactions and actions' }] : undefined}
              onAccessibilityAction={!deleted && hasInteractiveChildren ? onHold : undefined}
            >
              <Text variant="body" color={deleted ? theme.muted : theme.text} style={deleted && styles.italic}>
                {deleted ? 'Message deleted' : m.body && segments(m.body, named).map((s, k) => (s.kind === 'text' ? s.text
                  : <Text key={k} variant="body" color={colorOf(s.userId, theme.dark)} style={styles.mention}>@{s.name}</Text>))}
                {/* Reserve the timestamp as one unbreakable span in the native line layout, painted in the bubble colour
            (Android draws `transparent` nested text visibly). */}
                <Text variant="caption" style={styles.stamp} color={bidi ? theme.muted : bubbleColor}>{'  ' + time.replaceAll(' ', '\u00a0')}</Text>
              </Text>
              {!bidi && <Text variant="caption" color={theme.muted} style={[styles.stamp, styles.time, inset && styles.insetTimeCorner]}>{time}</Text>}
            </View>
          ) : !voice ? (
            <View
              accessible
              accessibilityLabel={label}
              accessibilityHint="Activate for reactions and actions"
              accessibilityActions={[{ name: 'activate', label: 'Reactions and actions' }]}
              onAccessibilityAction={onHold}
              style={[styles.recordsTime, inset && styles.insetTime]}
            >
              <Text variant="caption" color={theme.muted} style={styles.stamp}>{time}</Text>
            </View>
          ) : null}
        </Pressable>
        </View>
        {!own && readers.length > 0 && <Readers incoming people={readers} onPress={onReaders} />}
      </View>
      <View style={[styles.footer, (own || !reacted) && styles.ownRow]}>
        {reacted && (
          <View style={[styles.reactions, group && !own && styles.groupReactions, own && styles.ownReactions]}>
            {m.reactions.map((r) => (
              <ReactionPill key={r.emoji} emoji={r.emoji} count={r.userIds.length} mine={r.userIds.includes(userId)}
                animate={!preview && !initialReactions.current.has(r.emoji)}
                onPress={model.writable && !preview ? () => {
                  if (model.busy) return
                  void model.react(m.id, r.emoji, !r.userIds.includes(userId)).then((outcome) => {
                    if (!outcome.ok && outcome.message) onNotice(outcome.message)
                  })
                } : undefined} />
            ))}
          </View>
        )}
        {own && readers.length > 0 && <Readers people={readers} onPress={onReaders} />}
      </View>
    </Animated.View>
  )
}

/** The quoted message a reply answers, in the reply's bubble (own replies use a neutral tint on the green). */
function Quote({ reply, own, userId, nameOf, named }: {
  reply: NonNullable<Message['replyTo']>; own: boolean; userId: string
  nameOf: (id: string) => string | null; named: (id: string) => string | null
}) {
  const theme = useTheme()
  const color = usePersonColor()(reply.authorId, theme.dark)
  return (
    <View style={[styles.quote, {
      borderColor: own ? (theme.dark ? 'rgba(250, 250, 250, 0.32)' : 'rgba(0, 130, 54, 0.45)') : color,
      backgroundColor: own ? (theme.dark ? 'rgba(0, 0, 0, 0.18)' : 'rgba(0, 0, 0, 0.12)') : (theme.dark ? theme.fill : theme.card),
    }]}>
      <Text variant="label" color={own ? theme.text : color} style={styles.quoteAuthor}>
        {reply.authorId === userId ? 'You' : nameOf(reply.authorId) ?? reply.authorName ?? 'Staff'}
      </Text>
      <Text variant="small" numberOfLines={2} color={own ? (theme.dark ? 'rgba(250, 250, 250, 0.72)' : 'rgba(10, 10, 10, 0.65)') : theme.muted}>
        {previewText({ body: reply.body, deleted: reply.deleted, media: reply.media }, named)}
      </Text>
    </View>
  )
}

/** Text with the time tucked into its last line (the pending bubble's copy of the message text layout). */
function TimedText({ text, time, inset }: { text: string | null; time: string; inset: boolean }) {
  const theme = useTheme()
  if (!text) {
    return <View style={[styles.recordsTime, inset && styles.insetTime]}><Text variant="caption" color={theme.muted} style={styles.stamp}>{time}</Text></View>
  }
  // As on confirmed bubbles: in right-to-left text the native bidi layout places the time so it cannot cover words.
  const bidi = /[\u0590-\u08ff]/.test(text)
  return (
    <View style={[styles.textLine, inset && styles.insetText]}>
      <Text variant="body">
        {text}
        <Text variant="caption" style={styles.stamp} color={bidi ? theme.muted : theme.soft}>{'  ' + time.replaceAll(' ', '\u00a0')}</Text>
      </Text>
      {!bidi && <Text variant="caption" color={theme.muted} style={[styles.stamp, styles.time, inset && styles.insetTimeCorner]}>{time}</Text>}
    </View>
  )
}

/**
 * A reaction hanging off the bubble: pops in when it appears, bumps when its count changes, and toggles the viewer's
 * own reaction when tapped (one per person: choosing another emoji replaces theirs).
 */
function ReactionPill({ emoji, count, mine, animate, onPress }: { emoji: string; count: number; mine: boolean; animate: boolean; onPress?: () => void }) {
  const theme = useTheme()
  const [scale] = useState(() => new Animated.Value(animate ? 0 : 1))
  const shown = useRef(false)
  useEffect(() => {
    if (!shown.current) {
      shown.current = true
      if (!animate) return
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, damping: 11, stiffness: 320, mass: 0.6 }).start()
      return
    }
    scale.setValue(1.18)
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, damping: 12, stiffness: 300, mass: 0.6 }).start()
  }, [count, mine, scale])
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${emoji} ${count}${mine ? ', yours' : ''}`}
      accessibilityHint={onPress ? (mine ? 'Removes your reaction' : 'Reacts with this emoji') : undefined}
      disabled={!onPress} onPress={onPress} hitSlop={4}>
      <Animated.View style={[styles.reaction, {
        borderColor: theme.canvas,
        backgroundColor: mine ? (theme.dark ? '#3a3a3c' : '#d9d9de') : theme.dark ? theme.card : theme.fill,
        transform: [{ scale }],
      }]}>
        <RNText style={styles.reactionEmoji}>{emoji}</RNText>
        {count > 1 && <Text variant="caption" color={theme.muted} style={styles.reactionCount}>{count}</Text>}
      </Animated.View>
    </Pressable>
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
  // In the half sheet the content scrolls under its bar and clear of the home indicator.
  const { bottom: sheetBottom } = useSafeAreaInsets()
  const sheetTop = useHalfSheetTop()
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
      <View style={styles.flex}>
        <ScrollView contentContainerStyle={[styles.sheet, { paddingTop: 16 + sheetTop, paddingBottom: sheetBottom }]} scrollIndicatorInsets={{ top: sheetTop }}>
          {rows.map(({ person, kind, when }) => (
            <View key={person.userId} style={styles.activityRow}>
              <Face person={person} size={32} />
              <Text variant="title" style={styles.flex} numberOfLines={1}>{person.name ?? 'Staff'}</Text>
              <Text variant="small" color={theme.muted}>{when ? `${kind} · ${clock(when)}` : kind}</Text>
            </View>
          ))}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  titleSpace: { alignItems: 'flex-start' },
  titleButton: { maxWidth: '100%' },
  pressedTitle: { opacity: 0.7 },
  // 34pt avatar inside a 44pt capsule needs 5pt on top, bottom, and left to stay concentric with the pill curve.
  titleView: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 5, paddingRight: 15, height: 44 },
  titleText: { flexShrink: 1, minWidth: 0 },
  headerName: { fontFamily: FONTS.pageTitle, includeFontPadding: false, fontSize: 15, lineHeight: 18 },
  headerSubtitle: { fontSize: 12, lineHeight: 14 },
  skeletonThread: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12, gap: 6 },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  topFade: { position: 'absolute', left: 0, right: 0, top: 0, height: 14 },
  bottomFade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  thread: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 12, paddingVertical: 12 },
  earlier: { alignSelf: 'center', padding: 10 },
  center: { textAlign: 'center', paddingVertical: 32 },
  timeBreak: { textAlign: 'center', marginVertical: 12 },
  messageRow: { alignSelf: 'stretch' },
  ownRow: { justifyContent: 'flex-end' },
  portrait: { width: 30 },
  footer: { width: '100%', flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  bubbleLine: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  insetBubble: { paddingHorizontal: 4, paddingTop: 4, paddingBottom: 4 },
  insetName: { paddingHorizontal: 8, paddingTop: 3 },
  insetText: { paddingHorizontal: 8, paddingTop: 1, paddingBottom: 3 },
  insetTime: { paddingHorizontal: 8, paddingBottom: 3 },
  bubble: { maxWidth: '82%', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, flexShrink: 1 },
  bubbleRecords: { minWidth: 230, alignSelf: 'stretch' },
  bubbleRecordsGap: { marginBottom: 4 },
  recordsTime: { alignSelf: 'flex-end', marginTop: 4 },
  name: { marginBottom: 3, fontFamily: FONTS.pageTitle, includeFontPadding: false },
  quote: { borderLeftWidth: 4, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 4, gap: 1 },
  quoteAuthor: { fontFamily: FONTS.pageTitle, includeFontPadding: false },
  textLine: { position: 'relative' },
  italic: { fontStyle: 'italic' },
  mention: { fontWeight: '600' },
  stamp: { fontSize: 11, lineHeight: 14, fontVariant: ['tabular-nums'] },
  time: { position: 'absolute', right: 0, bottom: 1 },
  // Inside an inset bubble the text line is padded: the time keeps to the same corner as the text, not the bubble edge.
  insetTimeCorner: { right: 8, bottom: 4 },
  wideBubble: { width: '82%' },
  // The bubble's slot takes the 82% limit (it carries the reply drag); the bubble fills up to it.
  bubbleSlot: { maxWidth: '82%', flexShrink: 1 },
  fillSlot: { maxWidth: '100%' },
  fullWidth: { width: '100%' },
  replyCue: { position: 'absolute', left: -30, top: 0, bottom: 0, justifyContent: 'center' },
  // Only incoming receipts need to cross the row. The outgoing footer aligns both controls together.
  incomingReaders: { marginLeft: 'auto' },
  readers: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 3 },
  more: { marginLeft: 2 },
  groupReactions: { marginLeft: 44 },
  ownReactions: { marginLeft: 0, marginRight: 8, justifyContent: 'flex-end' },
  // Keep the pills in normal flow so the next grouped bubble clears their lower edge.
  // Pills hang over the bubble's lower edge (the bubble keeps its padding); the row only reserves their lower half.
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -5, marginLeft: 8, flexShrink: 1 },
  reaction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, borderWidth: 2, borderRadius: 14, minHeight: 28, minWidth: 30, paddingHorizontal: 7, paddingVertical: 2 },
  reactionEmoji: { fontSize: 14, textAlign: 'center', includeFontPadding: false },
  reactionCount: { fontSize: 12, lineHeight: 16, includeFontPadding: false },
  pending: { gap: 3, alignSelf: 'stretch' },
  sendStatus: { width: 18, height: 18, marginBottom: 8, alignItems: 'center', justifyContent: 'center' },
  retryLine: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', flexWrap: 'wrap' },
  noticeBox: { paddingHorizontal: 12, paddingBottom: 6 },
  settled: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, gap: 2 },
  settledTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1, minWidth: 0 },
  sheet: { padding: 16, gap: 10 },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
})

