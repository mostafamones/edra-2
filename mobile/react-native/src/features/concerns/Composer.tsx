import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { GlassCapsule, GlassButton } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { mediaAvailable, microphoneAccess, pickDocument, pickPhoto, VoiceRecording } from '../../platform/services/media.ts'
import {
  mergeLinkedAndSearchRecords, RecordCard, recordKey, RecordSearchController,
  type ConcernLinkRecord,
} from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { Message } from './api.ts'
import { Face } from './Faces.tsx'
import { VoiceNote, type Playback } from './Media.tsx'
import { ATTACHMENT_LIMITS, type LocalFile, type ThreadModel } from './models.ts'
import {
  completeMention, decodeMentions, encodeMentions, formatBytes, formatDuration, mentionQuery,
  messageMediaSummary, previewText, recordHashQuery, removeHashQuery, type MentionPick,
} from './present.ts'

type Platform = Pick<SessionsPlatform, 'Icon' | 'present' | 'openSettings'>
type Mode = { kind: 'text' } | { kind: 'recording'; seconds: number } | { kind: 'preview'; file: LocalFile; levels: number[] }

/**
 * chat.html composer: the field with the microphone inside it while empty (the send arrow once there is something
 * to send), the attachment plus outside it on the right, reply/edit context and pending attachments/records above.
 * Recording replaces the row with Discard · timer · Stop; a stopped note previews before it is sent on its own.
 */
export function Composer({
  model, userId, bottom, platform, playback, replyTo, editing, nameOf,
  onClearContext, onNotice, decodeEdit, onOpenRecordPicker, onEditingDirtyChange,
}: {
  model: ThreadModel; userId: string; bottom: number; platform: Platform; playback: Playback
  replyTo: Message | null; editing: Message | null; nameOf: (id: string) => string | null
  onClearContext: () => void; onNotice: (text: string) => void; decodeEdit: (m: Message) => { text: string; picks: MentionPick[] }
  onOpenRecordPicker: () => void
  onEditingDirtyChange?: (dirty: boolean) => void
}) {
  const theme = useTheme()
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
  const pending = model.pending
  const pendingRecords = model.pendingRecords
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
    const result = await model.send({ body, mentions, replyToId: replyTo?.id ?? null })
    // Accepted (sent, or waiting to be confirmed with Retry): the text and records now live in the pending bubble.
    if (result === 'sent' || result === 'pending') {
      clear()
      onClearContext()
    }
  }
  const attach = () => platform.present({
    style: 'actionSheet', title: 'Attach',
    actions: [
      ...(canAttachPhotos ? [{ title: 'Photos', onPress: () => void choose(pickPhoto) }] : []),
      ...(canAttachFiles ? [{ title: 'Files', onPress: () => void choose(pickDocument) }] : []),
      ...(canAttachRecord ? [{ title: 'Edra record', onPress: onOpenRecordPicker }] : []),
      { title: 'Cancel', role: 'cancel' as const },
    ],
  })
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
    const result = await model.sendVoice(file, replyTo?.id ?? null)
    if (result === 'sent' || result === 'pending') onClearContext()
    else if (result !== 'refused' && result !== 'ignored') onNotice(result)
  }

  if (mode.kind !== 'text') {
    return (
      <View style={[styles.row, { paddingBottom: bottom + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Discard voice note" onPress={() => void discard()} style={[styles.round, { backgroundColor: theme.fill }]}>
          <FeatureIcon name="delete-02" size={20} color={theme.danger} />
        </Pressable>
        {mode.kind === 'recording' ? (
          <View style={[styles.recording, { backgroundColor: theme.fill }]} accessible accessibilityLiveRegion="polite"
            accessibilityLabel={`Recording, ${formatDuration(mode.seconds)}`}>
            <View style={[styles.dot, { backgroundColor: theme.danger }]} />
            <Text variant="body" style={styles.tabular}>{formatDuration(mode.seconds)}</Text>
          </View>
        ) : (
          <View style={styles.previewBox}>
            <VoiceNote id={`preview:${mode.file.uri}`} durationSeconds={mode.file.durationSeconds} time={null} playback={playback} levels={mode.levels}
              load={async () => ({ uri: mode.file.uri })} />
          </View>
        )}
        {mode.kind === 'recording' ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Stop recording" onPress={() => void stop()} style={[styles.round, { backgroundColor: theme.danger }]}>
            <FeatureIcon name="stop" size={18} color="#FFFFFF" />
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Send voice note" onPress={() => void sendVoice(mode.file)}
            style={[styles.round, { backgroundColor: theme.accent }]}>
            <FeatureIcon name="arrow-up-02" size={20} color={theme.dark ? '#000000' : theme.onAccent} />
          </Pressable>
        )}
      </View>
    )
  }

  return (
    <View style={{ paddingBottom: bottom + 8 }}>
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
            <View style={styles.hashState}>
              <ActivityIndicator size="small" />
            </View>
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
                  <ActivityIndicator size="small" />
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
      {(replyTo || editing) && (
        <View style={[styles.context, { backgroundColor: theme.canvas, borderColor: theme.accentText }]}>
          <View style={styles.flex}>
            <Text variant="label" color={theme.accentText}>{editing ? 'Editing' : `Replying to ${nameOf(replyTo!.authorId) ?? 'Staff'}`}</Text>
            <Text variant="small" numberOfLines={1} color={theme.muted}>{previewText({ body: (editing ?? replyTo)!.body, deleted: false,
              media: messageMediaSummary((editing ?? replyTo)!) }, nameOf)}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={editing ? 'Cancel editing' : 'Cancel reply'} hitSlop={8}
            onPress={() => { if (editing) clear(); onClearContext() }}>
            <FeatureIcon name="cancel-01" size={18} color={theme.muted} />
          </Pressable>
        </View>
      )}
      {!editing && pendingRecords.length > 0 && (
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          style={styles.stagedRecordsScroll}
          contentContainerStyle={styles.stagedRecordsContent}
          accessibilityLabel="Records to send"
        >
          {pendingRecords.map((record) => (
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
      {!editing && pending.map((p) => (
        <View key={p.id} style={[styles.context, { backgroundColor: theme.canvas, borderColor: p.state === 'failed' ? theme.danger : theme.accentText }]}>
          <FeatureIcon name={p.file.kind === 'voice' ? 'mic-01' : p.file.mimeType?.startsWith('image/') ? 'image-01' : 'file-02'} size={20} color={theme.accentText} />
          <View style={styles.flex}>
            <Text variant="callout" numberOfLines={1}>{p.file.kind === 'voice' ? 'Voice note' : p.file.name}</Text>
            <Text variant="caption" color={p.state === 'failed' ? theme.danger : theme.muted} numberOfLines={1}>
              {p.state === 'failed' ? p.error ?? "Couldn't upload." : p.state === 'uploading' ? 'Uploading…' : formatBytes(p.file.bytes)}
            </Text>
          </View>
          {p.state === 'uploading' && <ActivityIndicator size="small" />}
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
      <View style={styles.row}>
        <GlassCapsule style={styles.field}>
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
            style={[type.field, styles.input, { color: theme.text }]}
          />
          {showSend ? (
            <Pressable accessibilityRole="button" accessibilityLabel={editing ? 'Save edit' : 'Send'} disabled={!canSend}
              onPress={() => void send()} style={[styles.send, { backgroundColor: theme.accent, opacity: canSend ? 1 : 0.4 }]}>
              <FeatureIcon name={editing ? 'tick-02' : 'arrow-up-02'} size={20} color={theme.dark ? '#000000' : theme.onAccent} />
            </Pressable>
          ) : voice ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Record voice note" hitSlop={6} onPress={() => void record()} style={styles.send}>
              <FeatureIcon name="mic-01" size={22} color={theme.muted} />
            </Pressable>
          ) : null}
        </GlassCapsule>
        {attachable && (RNPlatform.OS === 'ios' ? (
          <GlassButton icon="add-01" diameter={46} accessibilityLabel="Attach" onPress={attach} />
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel="Attach" onPress={attach} style={[styles.round, { backgroundColor: theme.fill }]}>
            <FeatureIcon name="add-01" size={22} color={theme.accentText} />
          </Pressable>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12 },
  // Dim scrolling messages without fading the text, controls or native glass rim.
  glassBacking: { ...StyleSheet.absoluteFill, borderRadius: 24, opacity: 0.4 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, paddingLeft: 15, paddingRight: 4, minHeight: 46 },
  input: { flex: 1, alignSelf: 'center', maxHeight: 140, paddingVertical: 10 },
  send: { width: 38, height: 38, borderRadius: 19, marginBottom: 4, alignItems: 'center', justifyContent: 'center' },
  round: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  recording: { flex: 1, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  previewBox: { flex: 1, minWidth: 0, justifyContent: 'center', minHeight: 46 },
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
  stagedRecordsScroll: { maxHeight: 248, marginBottom: 6 },
  stagedRecordsContent: { paddingHorizontal: 12, gap: 6 },
  context: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginBottom: 6, borderStartWidth: 3, paddingStart: 10 },
})
