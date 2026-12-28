import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Animated, Easing, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { GlassCapsule, Pill } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { mediaAvailable, microphoneAccess, pickDocument, pickPhoto, VoiceRecording } from '../../platform/services/media.ts'
import {
  mergeLinkedAndSearchRecords, RecordCard, recordKey, RecordSearchController,
  type ConcernLinkRecord,
} from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import type { Message } from './api.ts'
import { ComposerBackdrop } from './ComposerBackdrop'
import { Face } from './Faces.tsx'
import { usePersonColor } from './participantColors.ts'
import { VoiceNote, type Playback } from './Media.tsx'
import { ATTACHMENT_LIMITS, type LocalFile, type ThreadModel } from './models.ts'
import {
  completeMention, decodeMentions, encodeMentions, formatBytes, formatDuration, mentionQuery,
  messageMediaSummary, previewText, recordHashQuery, removeHashQuery, type MentionPick,
} from './present.ts'

type Platform = Pick<SessionsPlatform, 'Icon' | 'present' | 'openSettings'>
type Mode = { kind: 'text' } | { kind: 'recording'; seconds: number } | { kind: 'preview'; file: LocalFile; levels: number[] }

/**
 * Composer: the attach plus on the left (a menu morphing out of it), the field with the microphone inside it while
 * empty, and the send button outside it on the right only while there is something to send; reply/edit context and
 * pending attachments/records above.
 * Recording replaces the row with Discard · timer · Stop; a stopped note previews before it is sent on its own.
 */
export function Composer({
  model, userId, bottom, platform, playback, replyTo, editing, nameOf,
  onClearContext, onRestoreReply, onNotice, decodeEdit, onOpenRecordPicker, onEditingDirtyChange, onHeightChange, onTrayChange,
}: {
  model: ThreadModel; userId: string; bottom: number; platform: Platform; playback: Playback
  replyTo: Message | null; editing: Message | null; nameOf: (id: string) => string | null
  onClearContext: () => void
  /** A refused send gives its reply target back to the composer, with its text. */
  onRestoreReply?: (message: Message) => void
  onNotice: (text: string) => void; decodeEdit: (m: Message) => { text: string; picks: MentionPick[] }
  onOpenRecordPicker: () => void
  onEditingDirtyChange?: (dirty: boolean) => void
  /** Reports the input bar's own height (excluding the floating reply/attachment overlay). */
  onHeightChange?: (height: number) => void
  /** Reports reply/attachment tray lifecycle so the thread can scroll smoothly in lockstep without snapping. */
  onTrayChange?: (phase: 'open' | 'closing' | 'closed', extraHeight: number) => void
}) {
  const theme = useTheme()
  const colorOf = usePersonColor()
  useModel(model)
  const [draft, setDraft] = useState('')
  const [picks, setPicks] = useState<MentionPick[]>([])
  const [mode, setMode] = useState<Mode>({ kind: 'text' })
  const [focused, setFocused] = useState(false)
  const [caret, setCaret] = useState<{ start: number; end: number }>({ start: 0, end: 0 })
  const [dismissedHashStart, setDismissedHashStart] = useState<number | null>(null)
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null)
  const selectionRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 })
  const editInitialTextRef = useRef('')
  const recording = useRef<VoiceRecording | null>(null)
  const preview = useRef<LocalFile | null>(null)

  const hashSearch = useMemo(() => new RecordSearchController<ConcernLinkRecord>(model.createRecordSource()), [model])
  useModel(hashSearch)
  useEffect(() => () => hashSearch.dispose(), [hashSearch])

  // Editing loads the message text (mentions as names); cancelling clears it.
  const editingId = editing?.id ?? null
  useEffect(() => {
    if (!editing) {
      editInitialTextRef.current = ''
      onEditingDirtyChange?.(false)
      return
    }
    const { text, picks: p } = decodeEdit(editing)
    editInitialTextRef.current = text
    setDraft(text)
    setPicks(p)
    const end = text.length
    selectionRef.current = { start: end, end }
    setCaret({ start: end, end })
    onEditingDirtyChange?.(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId])

  useEffect(() => {
    if (!editing) return
    onEditingDirtyChange?.(draft.trim() !== editInitialTextRef.current.trim())
  }, [draft, editing, onEditingDirtyChange])

  // A retried message the server refused comes back once, as names rather than tokens.
  useEffect(() => {
    const returned = model.returned
    if (!returned) return
    model.returned = null
    const { text, picks: p } = decodeMentions(returned.body, nameOf)
    setDraft((d) => {
      const next = d.trim() ? `${d}\n${text}` : text
      selectionRef.current = { start: next.length, end: next.length }
      setCaret({ start: next.length, end: next.length })
      return next
    })
    setPicks((x) => [...x, ...p])
  })
  // Leaving (or the conversation becoming read-only) discards an unfinished recording and its preview file.
  useEffect(() => () => {
    void recording.current?.discard()
    if (preview.current) model.release(preview.current)
  }, [model])

  const participants = model.detail?.participants ?? []
  // Attachments and records that went out with the message being sent live in its pending bubble, not here (a
  // refused send unlocks them and they come back for editing).
  const outgoing = model.outgoing
  const voiceDraftId = model.voiceDraft?.id ?? null
  // A voice note uploading to send on its own already shows as a bubble in the thread.
  const pending = useMemo(() => model.pending.filter((p) => !model.isLocked(p.id) && p.id !== voiceDraftId), [model, model.pending, outgoing, voiceDraftId]) // eslint-disable-line react-hooks/exhaustive-deps
  const pendingRecords = useMemo(() => model.pendingRecords.filter((r) => !model.isRecordLocked(r)), [model, model.pendingRecords, outgoing]) // eslint-disable-line react-hooks/exhaustive-deps
  const uploading = pending.some((p) => p.state !== 'ready')
  const hasText = !!draft.trim()
  const canClearEditedText = !!editing && (editing.attachments.length > 0 || editing.records.length > 0)
  const canSend = !model.sending && !model.busy && !model.outgoing && !uploading
    && (hasText || canClearEditedText || (!editing && (pending.length > 0 || pendingRecords.length > 0)))
  const showSend = hasText || !!editing || pending.length > 0 || pendingRecords.length > 0
  const voice = !editing && !pending.length && !pendingRecords.length && mediaAvailable.voice()
  const canAttachPhotos = model.canAttach && mediaAvailable.photos()
  const canAttachFiles = model.canAttach && mediaAvailable.documents()
  const canAttachRecord = model.canAttachRecord
  const attachable = !editing && model.writable && (canAttachPhotos || canAttachFiles || canAttachRecord)

  const hashMatch = mode.kind === 'text' && !editing && focused && canAttachRecord
    ? recordHashQuery(draft, caret)
    : null

  // Reset dismissal when the user leaves that `#` token or deletes it.
  useEffect(() => {
    if (dismissedHashStart === null) return
    if (!hashMatch || hashMatch.start !== dismissedHashStart) {
      setDismissedHashStart(null)
    }
  }, [hashMatch, dismissedHashStart])

  const showHashSuggestions = !!hashMatch && hashMatch.start !== dismissedHashStart
  const hashQueryText = showHashSuggestions ? hashMatch.query : null

  useEffect(() => {
    if (hashQueryText === null) {
      hashSearch.cancel()
      return
    }
    if (hashSearch.state === 'idle' && hashQueryText === '') {
      hashSearch.start()
      return
    }
    hashSearch.setQuery(hashQueryText)
  }, [hashQueryText, hashSearch])

  const linkableFormalLinks = useMemo<ConcernLinkRecord[]>(() => {
    if (!model.isFormal) return []
    return model.links.filter((r): r is ConcernLinkRecord => r.label !== null && r.kind !== 'submission' && r.kind !== 'result')
  }, [model.isFormal, model.links])

  const { items: hashItems, linkedKeys: hashLinkedKeys } = useMemo(() => {
    if (!showHashSuggestions || !hashMatch) {
      return { items: [] as ConcernLinkRecord[], linkedKeys: new Set<string>() as ReadonlySet<string> }
    }
    return mergeLinkedAndSearchRecords({
      linked: linkableFormalLinks,
      searchItems: hashSearch.items,
      query: hashMatch.query,
      selectedRefs: pendingRecords,
      omitSelected: true,
    })
  }, [showHashSuggestions, hashMatch, linkableFormalLinks, hashSearch.items, pendingRecords])

  const query = mode.kind === 'text' && !showHashSuggestions ? mentionQuery(draft) : null
  const suggestions = query === null ? [] : participants
    .filter((p) => p.userId !== userId && !p.suspended && (p.name ?? '').toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 5)

  const clear = () => {
    setDraft('')
    setPicks([])
    selectionRef.current = { start: 0, end: 0 }
    setCaret({ start: 0, end: 0 })
    setDismissedHashStart(null)
  }
  const handleChangeText = (next: string) => {
    const prev = draft
    const sel = selectionRef.current
    if (sel.start === sel.end) {
      const delta = next.length - prev.length
      const estimated = Math.max(0, Math.min(next.length, sel.start + delta))
      selectionRef.current = { start: estimated, end: estimated }
      setCaret({ start: estimated, end: estimated })
    } else {
      const end = Math.max(0, Math.min(next.length, sel.start + Math.max(0, next.length - (prev.length - (sel.end - sel.start)))))
      selectionRef.current = { start: end, end }
      setCaret({ start: end, end })
    }
    setDraft(next)
  }
  const pickInlineRecord = (record: ConcernLinkRecord) => {
    if (!hashMatch) return
    const err = model.attachRecord(record)
    if (err) {
      onNotice(err)
      return
    }
    const { text, caret: nextCaret } = removeHashQuery(draft, hashMatch)
    selectionRef.current = { start: nextCaret, end: nextCaret }
    setCaret({ start: nextCaret, end: nextCaret })
    setDismissedHashStart(null)
    setDraft(text)
    requestAnimationFrame(() => {
      inputRef.current?.setSelection(nextCaret, nextCaret)
    })
  }
  const send = async () => {
    const { body, mentions } = encodeMentions(draft, picks)
    if (editing) {
      if (!body && !canClearEditedText) return
      const outcome = await model.edit(editing.id, body || null, mentions)
      if (outcome.ok) { onClearContext(); clear() } else onNotice(outcome.message || "Couldn't edit the message.")
      return
    }
    // The field and the reply card empty at once, as the pending bubble takes them; a refused send puts them back.
    const kept = { draft, picks, replyTo }
    clear()
    onClearContext()
    const result = await model.send({ body, mentions, replyToId: replyTo?.id ?? null })
    if (result !== 'sent' && result !== 'pending') {
      if (kept.replyTo) onRestoreReply?.(kept.replyTo)
      setDraft((d) => {
        if (d) return d
        const end = kept.draft.length
        selectionRef.current = { start: end, end }
        setCaret({ start: end, end })
        return kept.draft
      })
      setPicks((p) => (p.length ? p : kept.picks))
    }
  }
  const attachItems: MenuItem[] = [
    ...(canAttachPhotos ? [{ key: 'photos', title: 'Photos', icon: 'image-01', onPress: () => void choose(pickPhoto) }] : []),
    ...(canAttachFiles ? [{ key: 'files', title: 'Files', icon: 'file-02', onPress: () => void choose(pickDocument) }] : []),
    ...(canAttachRecord ? [{ key: 'record', title: 'Edra record', icon: 'link-01', onPress: onOpenRecordPicker }] : []),
  ]
  const choose = async (pick: () => Promise<LocalFile | null>) => {
    try {
      const file = await pick()
      if (!file) return
      const refused = await model.attach(file)
      if (refused) onNotice(refused)
    } catch {
      onNotice("Couldn't add the file.")
    }
  }
  const record = async () => {
    const access = await microphoneAccess().catch(() => 'denied' as const)
    if (access !== 'granted') {
      return platform.present({
        style: 'alert', title: 'Microphone access is off',
        message: access === 'blocked' ? 'Turn on microphone access for Edra in Settings to record voice notes.' : undefined,
        actions: access === 'blocked'
          ? [{ title: 'Cancel', role: 'cancel' }, { title: 'Open Settings', onPress: () => platform.openSettings() }]
          : [{ title: 'OK', role: 'cancel' }],
      })
    }
    playback.setActive(null)
    const session = new VoiceRecording((seconds, _level, atLimit) => {
      setMode((m) => (m.kind === 'recording' ? { kind: 'recording', seconds } : m))
      if (atLimit) void stop()
    })
    recording.current = session
    try {
      await session.start(ATTACHMENT_LIMITS.voiceSeconds)
      setMode({ kind: 'recording', seconds: 0 })
    } catch {
      recording.current = null
      onNotice("Couldn't start recording.")
    }
  }
  const stop = async () => {
    const session = recording.current
    if (!session) return
    recording.current = null
    const file = await session.stop()
    if (!file || (file.durationSeconds ?? 0) < 0.5) {
      if (file) model.release(file)
      setMode({ kind: 'text' })
      return
    }
    preview.current = file
    setMode({ kind: 'preview', file, levels: session.levels })
  }
  const discard = async () => {
    await recording.current?.discard()
    recording.current = null
    if (preview.current) model.release(preview.current)
    preview.current = null
    playback.setActive(null)
    setMode({ kind: 'text' })
  }
  const sendVoice = async (file: LocalFile) => {
    preview.current = null
    playback.setActive(null)
    setMode({ kind: 'text' })
    const kept = replyTo
    onClearContext()
    const result = await model.sendVoice(file, replyTo?.id ?? null)
    if (result === 'sent' || result === 'pending') return
    if (kept) onRestoreReply?.(kept)
    if (result !== 'refused' && result !== 'ignored') onNotice(result)
  }

  const hasContext = mode.kind === 'text' && !!(replyTo || editing || (!editing && (pendingRecords.length > 0 || pending.length > 0)))
  const showMic = !showSend && voice
  const [rowHeight, setRowHeight] = useState(bottom + 54)

  // 100% native-driver (GPU) slide + fade overlay behind the input row: opening or cancelling a reply/attachment
  // glides smoothly at 60/120fps without resizing the thread ScrollView or snapping messages.
  const trayAnim = useRef(new Animated.Value(hasContext ? 1 : 0)).current
  const [trayMounted, setTrayMounted] = useState(hasContext)
  const trayExtraRef = useRef(0)
  const lastReplyRef = useRef<{ target: Message; editing: boolean } | null>(null)
  const lastRecordsRef = useRef<readonly ConcernLinkRecord[]>([])
  const lastPendingRef = useRef<typeof pending>([])
  if (replyTo || editing) {
    lastReplyRef.current = { target: (editing ?? replyTo)!, editing: !!editing }
  }
  if (!editing && pendingRecords.length > 0) lastRecordsRef.current = pendingRecords
  if (!editing && pending.length > 0) lastPendingRef.current = pending

  useEffect(() => {
    if (hasContext) {
      setTrayMounted(true)
      if (trayExtraRef.current > 0) onTrayChange?.('open', trayExtraRef.current)
      Animated.timing(trayAnim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    } else if (trayMounted) {
      onTrayChange?.('closing', trayExtraRef.current)
      Animated.timing(trayAnim, {
        toValue: 0,
        duration: 220,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          setTrayMounted(false)
          trayExtraRef.current = 0
          lastReplyRef.current = null
          lastRecordsRef.current = []
          lastPendingRef.current = []
          onTrayChange?.('closed', 0)
        }
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasContext, trayAnim])

  const traySlide = useMemo(() => ({
    opacity: trayAnim,
    transform: [{ translateY: trayAnim.interpolate({ inputRange: [0, 1], outputRange: [44, 0] }) }],
  }), [trayAnim])

  if (mode.kind !== 'text') {
    return (
      <View style={[styles.row, { paddingBottom: bottom + 8 }]}>
        {/* Recording keeps the composer's Liquid Glass: the discard button and the field stay glass. */}
        <Pressable accessibilityRole="button" accessibilityLabel="Discard voice note" onPress={() => void discard()}>
          <GlassCapsule interactive style={styles.round}>
            <FeatureIcon name="delete-02" size={20} color={theme.danger} />
          </GlassCapsule>
        </Pressable>
        {mode.kind === 'recording' ? (
          <GlassCapsule style={styles.recording}>
            <View style={styles.recordingInner} accessible accessibilityLiveRegion="polite" accessibilityLabel={`Recording, ${formatDuration(mode.seconds)}`}>
              <View style={[styles.dot, { backgroundColor: theme.danger }]} />
              <Text variant="body" style={styles.tabular}>{formatDuration(mode.seconds)}</Text>
            </View>
          </GlassCapsule>
        ) : (
          <GlassCapsule style={styles.previewBox}>
            <VoiceNote id={`preview:${mode.file.uri}`} durationSeconds={mode.file.durationSeconds} time={null} playback={playback} levels={mode.levels}
              load={async () => ({ uri: mode.file.uri })} />
          </GlassCapsule>
        )}
        {mode.kind === 'recording' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Stop recording" onPress={() => void stop()}>
            <GlassCapsule interactive tintColor={theme.danger} style={styles.round}>
              <FeatureIcon name="stop" size={18} color="#FFFFFF" />
            </GlassCapsule>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Send voice note" onPress={() => void sendVoice(mode.file)}>
            <GlassCapsule interactive tintColor={theme.accent} style={styles.round}>
              <FeatureIcon name="arrow-up-02" size={20} color={theme.dark ? '#000000' : theme.onAccent} />
            </GlassCapsule>
          </Pressable>
        )}
      </View>
    )
  }

  const activeQuote = (replyTo || editing)
    ? { target: (editing ?? replyTo)!, editing: !!editing }
    : (trayMounted ? lastReplyRef.current : null)
  const shownRecords = !editing && pendingRecords.length > 0
    ? pendingRecords
    : (trayMounted && !hasContext ? lastRecordsRef.current : [])
  const shownPending = !editing && pending.length > 0
    ? pending
    : (trayMounted && !hasContext ? lastPendingRef.current : [])

  return (
    <View pointerEvents="box-none">
      {trayMounted && (
        <Animated.View
          pointerEvents={hasContext ? 'auto' : 'none'}
          style={[styles.trayOverlay, { paddingBottom: rowHeight }, traySlide]}
          onLayout={(e) => {
            const extra = Math.max(0, e.nativeEvent.layout.height - rowHeight)
            if (hasContext && extra > 0 && Math.abs(extra - trayExtraRef.current) > 1) {
              trayExtraRef.current = extra
              onTrayChange?.('open', extra)
            }
          }}
        >
          <ComposerBackdrop dark={theme.dark} />
          <View style={[styles.trayBorder, { backgroundColor: theme.dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)' }]} />
          <View style={styles.trayTop} />
          {activeQuote && (() => {
            const target = activeQuote.target
            const isEdit = activeQuote.editing
            const accent = isEdit ? theme.accentText : colorOf(target.authorId, theme.dark)
            const media = messageMediaSummary(target)
            const icon = media?.voice ? 'mic-01' : media?.records && !media.count ? 'link-01' : media ? 'file-02' : null
            return (
              <View style={[styles.quoteCard, { backgroundColor: theme.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)' }]}
                accessible accessibilityLabel={isEdit ? 'Editing message' : `Replying to ${nameOf(target.authorId) ?? 'Staff'}`}>
                <View style={[styles.quoteBar, { backgroundColor: accent }]} />
                <View style={styles.quoteBody}>
                  <Text variant="label" color={accent} numberOfLines={1} style={styles.quoteName}>
                    {isEdit ? 'Editing' : nameOf(target.authorId) ?? target.authorName ?? 'Staff'}
                  </Text>
                  <View style={styles.quoteLine}>
                    {icon && <FeatureIcon name={icon} size={14} color={theme.muted} />}
                    <Text variant="small" numberOfLines={1} color={theme.muted} style={styles.flex}>
                      {previewText({ body: target.body, deleted: false, media }, nameOf)}
                    </Text>
                  </View>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={isEdit ? 'Cancel editing' : 'Cancel reply'} hitSlop={10}
                  onPress={() => { if (isEdit) clear(); onClearContext() }} style={styles.quoteClose}>
                  <FeatureIcon name="cancel-01" size={18} color={theme.text} />
                </Pressable>
              </View>
            )
          })()}
          {shownRecords.length > 0 && (
            <ScrollView
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              style={styles.stagedRecordsScroll}
              contentContainerStyle={styles.stagedRecordsContent}
              accessibilityLabel="Records to send"
            >
              {shownRecords.map((record) => (
                <RecordCard
                  key={recordKey(record)}
                  record={record}
                  platform={platform}
                  variant="compact"
                  onRemove={model.isRecordLocked(record) ? undefined : () => model.removePendingRecord(record)}
                />
              ))}
            </ScrollView>
          )}
          {shownPending.map((p) => (
            <View key={p.id} style={[styles.context, { backgroundColor: theme.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)', borderColor: p.state === 'failed' ? theme.danger : theme.accentText }]}>
              <FeatureIcon name={p.file.kind === 'voice' ? 'mic-01' : p.file.mimeType?.startsWith('image/') ? 'image-01' : 'file-02'} size={20} color={theme.accentText} />
              <View style={styles.flex}>
                <Text variant="callout" numberOfLines={1}>{p.file.kind === 'voice' ? 'Voice note' : p.file.name}</Text>
                <Text variant="caption" color={p.state === 'failed' ? theme.danger : theme.muted} numberOfLines={1}>
                  {p.state === 'failed' ? p.error ?? "Couldn't upload." : p.state === 'uploading' ? 'Uploading…' : formatBytes(p.file.bytes)}
                </Text>
              </View>
              {p.state === 'uploading' && <InlineBone width={18} height={18} radius={9} label={`Uploading ${p.file.name}`} />}
              {p.state === 'failed' && !model.isLocked(p.id) && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Retry ${p.file.name}`} hitSlop={8} onPress={() => model.retryAttachment(p.id)}>
                  <Text variant="callout" color={theme.accentText}>Retry</Text>
                </Pressable>
              )}
              {/* Part of a message waiting for confirmation: kept until it is sent or the message is discarded. */}
              {!model.isLocked(p.id) && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.file.name}`} hitSlop={8} onPress={() => model.discardAttachment(p.id)}>
                  <FeatureIcon name="cancel-01" size={18} color={theme.muted} />
                </Pressable>
              )}
            </View>
          ))}
        </Animated.View>
      )}
      {showHashSuggestions && hashMatch && (
        <View style={[styles.suggestions, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <View style={[styles.hashHeader, { borderBottomColor: theme.border }]}>
            <Text variant="label" color={theme.muted} numberOfLines={1} style={styles.flex}>
              {hashMatch.query.trim() ? `Records matching "${hashMatch.query.trim()}"` : 'Attach record'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss record suggestions"
              hitSlop={8}
              onPress={() => setDismissedHashStart(hashMatch.start)}
              style={styles.hashDismiss}
            >
              <FeatureIcon name="cancel-01" size={16} color={theme.muted} />
            </Pressable>
          </View>
          {hashSearch.partialError && (
            <View style={styles.hashNotice}>
              <Notice icon="alert-02" tone="warning" title={hashSearch.partialError} action="Retry" onAction={() => hashSearch.retry()} />
            </View>
          )}
          {(hashSearch.state === 'loading' || hashSearch.state === 'idle') && hashItems.length === 0 ? (
            <HashRecordsSkeleton />
          ) : hashSearch.state === 'failed' && hashItems.length === 0 ? (
            <View style={styles.hashNotice}>
              <Notice icon="cloud-off" tone="warning" title={hashSearch.error ?? "Couldn't load records"} action="Retry" onAction={() => hashSearch.retry()} />
            </View>
          ) : hashItems.length === 0 ? (
            <View style={styles.hashState}>
              <Text variant="caption" color={theme.muted}>No matching records</Text>
            </View>
          ) : (
            <ScrollView
              nestedScrollEnabled
              keyboardShouldPersistTaps="always"
              style={styles.hashScroll}
              contentContainerStyle={styles.hashList}
            >
              {hashItems.map((record) => (
                <RecordCard
                  key={recordKey(record)}
                  record={record}
                  platform={platform}
                  variant="compact"
                  linked={hashLinkedKeys.has(recordKey(record))}
                  onSelect={() => pickInlineRecord(record)}
                />
              ))}
              {hashSearch.state === 'loading' && (
                <View style={styles.hashLoadingMore}>
                  <InlineBone width={24} height={12} radius={6} label="Loading more records" />
                </View>
              )}
            </ScrollView>
          )}
        </View>
      )}
      {suggestions.length > 0 && (
        <View style={[styles.suggestions, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {suggestions.map((p) => (
            <Pressable key={p.userId} accessibilityRole="button" accessibilityLabel={`Mention ${p.name ?? 'Staff'}`} style={styles.suggestion}
              onPress={() => {
                const pick = { userId: p.userId, name: p.name ?? 'Staff' }
                setDraft((d) => {
                  const next = completeMention(d, pick)
                  selectionRef.current = { start: next.length, end: next.length }
                  setCaret({ start: next.length, end: next.length })
                  return next
                })
                setPicks((x) => [...x, pick])
              }}>
              <Face person={p} size={28} />
              <Text variant="title" numberOfLines={1}>{p.name ?? 'Staff'}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View
        style={[styles.row, { paddingBottom: bottom + 8 }]}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height
          setRowHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev))
          onHeightChange?.(h)
        }}
      >
        {attachable && (
          <View style={styles.attachSlot}>
            <Pill bare iconOnly icon="add-01" height={46} title="Attach" accessibilityLabel="Attach" items={attachItems} />
          </View>
        )}
        <GlassCapsule style={[styles.field, showMic && styles.fieldWithMic]}>
          {RNPlatform.OS === 'ios' && (
            <View pointerEvents="none" style={[styles.glassBacking, { backgroundColor: theme.canvas }]} />
          )}
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={handleChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSelectionChange={(e) => {
              const sel = e.nativeEvent.selection
              selectionRef.current = sel
              setCaret(sel)
            }}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === 'Escape' && showHashSuggestions && hashMatch) {
                setDismissedHashStart(hashMatch.start)
              }
            }}
            placeholder={editing ? 'Edit message' : 'Message'}
            placeholderTextColor={theme.muted}
            multiline
            maxLength={4000}
            accessibilityLabel="Message"
            style={[type.field, styles.input, !draft && styles.inputEmpty, { color: theme.text }]}
          />
          {showMic && (
            <Pressable accessibilityRole="button" accessibilityLabel="Record voice note" hitSlop={6} onPress={() => void record()} style={styles.send}>
              <FeatureIcon name="mic-01" size={22} color={theme.muted} />
            </Pressable>
          )}
        </GlassCapsule>
        {showSend && (
          <Pressable accessibilityRole="button" accessibilityLabel={editing ? 'Save edit' : 'Send'} disabled={!canSend}
            onPress={() => void send()} style={{ opacity: canSend ? 1 : 0.4 }}>
            {/* Tinted Liquid Glass, as the system's prominent buttons, rather than a flat fill. */}
            <GlassCapsule interactive tintColor={theme.accent} style={styles.round}>
              <FeatureIcon name={editing ? 'tick-02' : 'arrow-up-02'} size={22} color={theme.dark ? '#000000' : theme.onAccent} />
            </GlassCapsule>
          </Pressable>
        )}
      </View>
    </View>
  )
}

/** Matches compact RecordCard suggestions inside the inline `#` popover. */
function HashRecordsSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading records" style={styles.hashList}>
      {(['62%', '48%'] as const).map((w, i) => (
        <View key={i} style={styles.hashSkeletonRow}>
          <Bone style={styles.hashSkeletonIcon} />
          <View style={styles.flex}>
            <BoneLine height={18} size={12} width={w} />
            <BoneLine height={14} size={10} width="38%" />
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  trayOverlay: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  trayTop: { height: 8 },
  trayBorder: { position: 'absolute', left: 0, right: 0, top: 0, height: StyleSheet.hairlineWidth },
  attachSlot: { alignSelf: 'flex-end' },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12 },
  // Dim scrolling messages without fading the text, controls or native glass rim.
  glassBacking: { ...StyleSheet.absoluteFill, borderRadius: 24, opacity: 0.4 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, paddingLeft: 15, paddingRight: 15, minHeight: 46, overflow: 'hidden' },
  fieldWithMic: { paddingRight: 4 },
  // Caps at ~4.3 lines (21pt line height); vertical margin keeps scrolled text clear of the glass rim.
  input: { flex: 1, alignSelf: 'center', lineHeight: 21, maxHeight: 96, marginVertical: 10, paddingVertical: 0 },
  // Forces iOS multiline UITextView back to single-line height when cleared programmatically after a tall send.
  inputEmpty: { height: 22 },
  send: { width: 38, height: 38, borderRadius: 19, marginBottom: 4, alignItems: 'center', justifyContent: 'center' },
  round: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  recording: { flex: 1, height: 46, borderRadius: 23, justifyContent: 'center', paddingHorizontal: 16 },
  recordingInner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  previewBox: { flex: 1, minWidth: 0, justifyContent: 'center', minHeight: 46, borderRadius: 23, paddingHorizontal: 10 },
  tabular: { fontVariant: ['tabular-nums'] },
  suggestions: { marginHorizontal: 12, marginBottom: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  hashHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  hashDismiss: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  hashNotice: { padding: 8 },
  hashState: { paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  hashLoadingMore: { paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
  hashScroll: { maxHeight: 220 },
  hashList: { padding: 8, gap: 6 },
  hashSkeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 6 },
  hashSkeletonIcon: { width: 32, height: 32, borderRadius: 10 },
  stagedRecordsScroll: { maxHeight: 248, marginBottom: 6 },
  stagedRecordsContent: { paddingHorizontal: 12, gap: 6 },
  quoteCard: { flexDirection: 'row', alignItems: 'stretch', marginHorizontal: 12, marginBottom: 8, borderRadius: 14, overflow: 'hidden' },
  quoteBar: { width: 4 },
  quoteBody: { flex: 1, minWidth: 0, paddingVertical: 8, paddingLeft: 10, gap: 2 },
  quoteName: { fontWeight: '600' },
  quoteLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  quoteClose: { paddingHorizontal: 12, paddingTop: 8 },
  context: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginBottom: 8, borderStartWidth: 3, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10 },
})
