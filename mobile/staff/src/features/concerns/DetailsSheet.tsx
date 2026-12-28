import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { Bone, BoneLine, Notice, PrimaryButton, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import {
  RecordCard, RecordCardList, recordKey, RecordPicker, RecordSearchController, toRecordRef,
  type ConcernLinkRecord, type ConcernLinkRef, type ConcernRecord,
} from '../records/index.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import { SearchField } from '../teaching/ui.tsx'
import type { HistoryItem, SearchHit, StaffMember } from './api.ts'
import { ConversationFaces, Face } from './Faces.tsx'
import { RECORD_LIMITS, type CommandOutcome, type ThreadModel } from './models.ts'
import { previewText, sharedConversationRecords } from './present.ts'
import { clockDateTime } from '../../core/clock.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Icon' | 'Sheet' | 'present' | 'useBottomInset'>
type Page = 'main' | 'search' | 'history' | 'rename' | 'settle' | 'reopen' | 'add' | 'records'

const HISTORY: Record<string, string> = {
  created: 'Created',
  participant_added: 'Added',
  participant_removed: 'Removed',
  owner_recovered: 'Joined by the owner',
  settled: 'Settled',
  reopened: 'Reopened',
  renamed: 'Renamed',
  record_linked: 'Linked record',
  record_unlinked: 'Unlinked record',
}

/**
 * workflows.md Conversation details: message search and muting; for concerns, linked records, participants and
 * history. While ongoing, participating leadership renames, links/unlinks concern records, adds and removes staff,
 * and settles with a required outcome; reopening needs a reason. Private chats and the Staff room have no
 * settlement, linked records or membership controls.
 */
export function DetailsSheet({ model, title, direct, pinned, userId, academyIcon, academyName, platform, initialPage = 'main', onClose, onOpenRecord }: {
  model: ThreadModel; title: string; direct: boolean; pinned: boolean; userId: string; academyIcon: string; academyName: string | null; platform: Platform; onClose: () => void
  onOpenRecord?: (record: ConcernRecord) => void
  /** `settle`: opened from the conversation's settle button, straight onto the outcome form. */
  initialPage?: 'main' | 'settle'
}) {
  const theme = useTheme()
  useModel(model)
  const [page, setPage] = useState<Page>(initialPage)
  const recordAfterRecords = useRef<ConcernRecord | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const detail = model.detail
  const concern = !direct && !pinned
  const others = (detail?.participants ?? []).filter((p) => p.userId !== userId)
  const manage = concern && !!detail?.canManage
  const ongoing = detail?.status === 'ongoing'
  useEffect(() => {
    if (concern && model.linksState.kind === 'idle') void model.loadLinks()
  }, [concern, model])
  const back: HeaderProps['leading'] = { title: 'Back', icon: 'chevron-left', onPress: () => { setPage('main'); setMessage(null) } }
  const close: HeaderProps['leading'] = { title: 'Close', role: 'cancel', onPress: onClose }
  const report = (outcome: CommandOutcome, done: () => void) => (outcome.ok ? done() : setMessage(outcome.message || "Couldn't complete this change."))

  if (!detail) return <View style={{ flex: 1, backgroundColor: theme.canvas }}><platform.Header title="Details" leading={close} /><DetailsSkeleton /></View>

  if (page === 'search') return <SearchPage model={model} userId={userId} leading={back} platform={platform} />
  if (page === 'history') return <HistoryPage model={model} leading={back} platform={platform} onOpenRecord={onOpenRecord} />
  if (page === 'rename' || page === 'settle' || page === 'reopen') {
    const config = {
      rename: { title: 'Rename', label: 'Title', initial: detail.title, max: 120, action: 'Save', run: (v: string) => model.rename(v) },
      settle: { title: 'Settle concern', label: 'Outcome', initial: '', max: 4000, action: 'Settle', run: (v: string) => model.settle(v) },
      reopen: { title: 'Reopen concern', label: 'Reason', initial: '', max: 4000, action: 'Reopen', run: (v: string) => model.reopen(v) },
    }[page]
    // Opened from the conversation's settle button: a focused flow that returns to the conversation either way.
    const fromButton = page === 'settle' && initialPage === 'settle'
    return <TextPage key={page} {...config} leading={fromButton ? { title: 'Cancel', role: 'cancel', onPress: onClose } : back} busy={model.busy} message={message} platform={platform}
      onSubmit={async (value) => report(await config.run(value), () => { if (fromButton) onClose(); else { setPage('main'); setMessage(null) } })} />
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={direct ? 'Chat details' : pinned ? 'Room details' : 'Concern details'} leading={close} />
      <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.identity}>
          <ConversationFaces faces={others.slice(0, direct ? 1 : 2)} pinned={pinned} academyIcon={academyIcon} size={52} />
          <View style={styles.flex}>
            <Text variant="section" numberOfLines={2}>{pinned ? 'Staff room' : direct ? others[0]?.name ?? title : detail.title}</Text>
            <Text variant="small" color={theme.muted}>{direct ? 'Private chat' : [academyName, detail.status === 'settled' ? 'Settled' : pinned ? 'Staff room' : 'Ongoing'].filter(Boolean).join(' · ')}</Text>
          </View>
          {manage && ongoing && (
            <HeaderIconButton
              icon="pencil-edit-02"
              label="Rename concern"
              onPress={() => setPage('rename')}
            />
          )}
        </View>
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {detail.status === 'settled' && detail.outcome && (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.pad}>
              <Text variant="label" color={theme.muted}>{`Outcome${detail.settledByName ? ` · ${detail.settledByName}` : ''}`}</Text>
              <Text variant="body">{detail.outcome}</Text>
            </View>
          </View>
        )}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Line title="Search messages" icon="search-01" onPress={() => setPage('search')} />
          <View style={[DIVIDER, { backgroundColor: theme.border }]} />
          <View style={styles.line}>
            <FeatureIcon name={detail.muted ? 'notification-off-01' : 'notification-02'} size={20} color={theme.muted} />
            <Text variant="title" style={styles.flex}>Mute notifications</Text>
            <Switch value={detail.muted} disabled={model.busy} accessibilityLabel="Mute notifications"
              onValueChange={async (v) => report(await model.mute(v), () => setMessage(null))} />
          </View>
          {concern && (
            <>
              <View style={[DIVIDER, { backgroundColor: theme.border }]} />
              <Line title="History" icon="clock-01" onPress={() => setPage('history')} />
            </>
          )}
        </View>
        {concern && (
          <>
            <ConcernSectionHeader
              gap={14}
              title="Linked records"
              trailing={manage && ongoing ? (
                <HeaderIconButton
                  icon="pencil-edit-02"
                  label="Manage linked records"
                  onPress={() => setPage('records')}
                />
              ) : undefined}
            />
            {model.linksState.kind === 'loading' && !model.links.length ? (
              <LinkedRecordsSkeleton />
            ) : model.linksState.kind === 'failed' && !model.links.length ? (
              <Notice icon="cloud-off" title={model.linksState.message} action="Retry" onAction={() => void model.loadLinks()} />
            ) : !model.links.length ? (
              <Text variant="small" color={theme.muted}>No linked records</Text>
            ) : (
              <RecordCardList
                records={model.links}
                platform={platform}
                surface="grouped"
                onPressRecord={onOpenRecord ? (r) => onOpenRecord(r as ConcernRecord) : undefined}
              />
            )}
          </>
        )}
        {!direct && (
          <ConcernSectionHeader
            gap={14}
            title="Participants"
            trailing={manage && ongoing ? (
              <HeaderIconButton
                icon="user-add-01"
                label="Add participants"
                onPress={() => setPage('add')}
              />
            ) : undefined}
          />
        )}
        {!direct && <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {/* You first (with a badge), then everyone else in the server's order. */}
          {[...detail.participants.filter((p) => p.userId === userId), ...detail.participants.filter((p) => p.userId !== userId)].map((p, i) => (
            <View key={p.userId}>
              {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
              <View style={styles.line} accessible={!manage} accessibilityLabel={[p.name ?? 'Staff', p.userId === userId ? 'You' : null, p.suspended ? 'Suspended' : null].filter(Boolean).join(', ')}>
                <Face person={p} size={32} />
                <View style={styles.nameRow}>
                  <Text variant="title" numberOfLines={1} style={styles.shrink}>{p.name ?? (p.userId === userId ? 'You' : 'Staff')}</Text>
                  {p.userId === userId && (
                    <View style={[styles.youBadge, { backgroundColor: theme.fill }]}>
                      <Text variant="caption" color={theme.muted}>You</Text>
                    </View>
                  )}
                </View>
                {p.suspended && <Text variant="caption" color={theme.muted}>Suspended</Text>}
                {manage && ongoing && p.userId !== userId && (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name ?? 'staff member'}`} hitSlop={8}
                    onPress={() => platform.present({
                      style: 'alert', title: `Remove ${p.name ?? 'this person'}?`, message: 'They lose access to this concern.',
                      actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Remove', role: 'destructive', onPress: async () => report(await model.removeParticipant(p.userId), () => setMessage(null)) }],
                    })}>
                    <FeatureIcon name="user-remove-01" size={20} color={theme.danger} />
                  </Pressable>
                )}
              </View>
            </View>
          ))}
        </View>}
        {manage && (ongoing
          ? <PrimaryButton title="Settle concern" disabled={model.busy} onPress={() => setPage('settle')} />
          : <PrimaryButton title="Reopen concern" disabled={model.busy} onPress={() => setPage('reopen')} />)}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
      <platform.Sheet visible={page === 'add'} onDismiss={() => { setPage('main'); setMessage(null) }}>
        {page === 'add' && <AddPage model={model} leading={back} platform={platform} onDone={() => setPage('main')} />}
      </platform.Sheet>
      <platform.Sheet
        visible={page === 'records' && manage && ongoing}
        onDismiss={() => {
          setPage('main')
          setMessage(null)
          // A record opened from here leaves once this nested sheet is gone, never while it is still presented.
          const next = recordAfterRecords.current
          recordAfterRecords.current = null
          if (next) onOpenRecord?.(next)
        }}
      >
        {page === 'records' && manage && ongoing && (
          <RecordsSettingsPage
            model={model}
            platform={platform}
            onBack={() => { setPage('main'); setMessage(null) }}
            onSaved={() => { setPage('main'); setMessage(null) }}
            onOpenRecord={onOpenRecord ? (record) => { recordAfterRecords.current = record; setPage('main') } : undefined}
          />
        )}
      </platform.Sheet>
    </View>
  )
}

function Line({ title, icon, onPress }: { title: string; icon: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.line, pressed && { backgroundColor: theme.fill }]}>
      <FeatureIcon name={icon} size={20} color={theme.muted} />
      <Text variant="title" style={styles.flex}>{title}</Text>
      <FeatureIcon name="chevron-right" size={16} color={theme.muted} />
    </Pressable>
  )
}

function TextPage({ title, label, initial, max, action, leading, busy, message, platform, onSubmit }: {
  title: string; label: string; initial: string; max: number; action: string; leading: HeaderProps['leading']; busy: boolean; message: string | null
  platform: Platform; onSubmit: (value: string) => void
}) {
  const theme = useTheme()
  const [value, setValue] = useState(initial)
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title} leading={leading} />
      <View style={styles.content}>
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        <TextInput value={value} onChangeText={setValue} placeholder={label} accessibilityLabel={label} maxLength={max} multiline={max > 200}
          placeholderTextColor={theme.muted} style={[type.field, styles.input, max > 200 && styles.area, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
        <PrimaryButton title={action} disabled={busy || !value.trim() || value.trim() === initial} onPress={() => onSubmit(value)} />
      </View>
    </View>
  )
}

function SearchPage({ model, userId, leading, platform }: { model: ThreadModel; userId: string; leading: HeaderProps['leading']; platform: Platform }) {
  const theme = useTheme()
  const [q, setQ] = useState('')
  const [result, setResult] = useState<{ query: string; hits: readonly SearchHit[] | string } | null>(null)
  const names = new Map((model.detail?.participants ?? []).map((p) => [p.userId, p.name]))
  const nameOf = (id: string) => (id === userId ? 'You' : names.get(id) ?? null)
  const needle = q.trim()
  useDebounced(needle, needle ? 350 : 0, () => {
    if (!needle) return setResult(null)
    void model.search(needle).then((hits) => setResult({ query: needle, hits }))
  })
  const current = result?.query === needle ? result.hits : null
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Search messages" leading={leading} />
      <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <SearchField value={q} onChange={setQ} label="Search messages" />
        {needle && current === null && <MessageHitsSkeleton />}
        {typeof current === 'string' && current && <Notice icon="cloud-off" title={current} />}
        {Array.isArray(current) && !current.length && <Text variant="small" color={theme.muted}>No matches</Text>}
        {Array.isArray(current) && current.map((h) => (
          <View key={h.messageId!} style={[styles.card, styles.pad, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text variant="label" color={theme.muted}>{`${h.authorName ?? 'Staff'} · ${clockDateTime(h.createdAt, { day: 'numeric', month: 'short' })}`}</Text>
            <Text variant="body">{previewText({ body: h.body, deleted: false, media: h.media }, nameOf)}</Text>
          </View>
        ))}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function HistoryPage({ model, leading, platform, onOpenRecord }: {
  model: ThreadModel; leading: HeaderProps['leading']; platform: Platform; onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  // The read made while the chat was open shows at once; a fresh read replaces it (a failure keeps it).
  const [items, setItems] = useState<readonly HistoryItem[] | string | null>(() => model.cachedHistory)
  useEffect(() => void model.history().then((next) => setItems((shown) => (typeof next === 'string' && shown && typeof shown !== 'string' ? shown : next))), [model])
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="History" leading={leading} />
      <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content}>
        {items === null ? <ConcernHistorySkeleton /> : typeof items === 'string' ? <Notice icon="cloud-off" title={items} action="Retry" onAction={() => { setItems(null); void model.history().then(setItems) }} /> : !items.length ? (
          <Text variant="small" color={theme.muted}>No history yet</Text>
        ) : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {items.map((h, i) => (
              <View key={h.id}>
                {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                <View style={styles.pad}>
                  <Text variant="title">{[HISTORY[h.kind] ?? h.kind, h.subjectName].filter(Boolean).join(' · ')}</Text>
                  <Text variant="small" color={theme.muted}>{[h.actorName, clockDateTime(h.occurredAt, { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}</Text>
                  {h.note && <Text variant="small">{h.note}</Text>}
                  {h.record && (
                    <View style={styles.historyRecord}>
                      <RecordCard
                        record={h.record}
                        platform={platform}
                        variant="compact"
                        onPress={h.record.label !== null && onOpenRecord ? () => onOpenRecord(h.record!) : undefined}
                      />
                    </View>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function isLinkableRecord(record: ConcernRecord): record is ConcernLinkRecord {
  return record.kind !== 'submission' && record.kind !== 'result'
}

/**
 * Formal concern linked-records editor (participating Owner/Head Admin/Admin, ongoing only).
 * Stages additions (from conversation messages or combined search) and removals until explicit Save;
 * Back discards pending settings changes only. Partial saves reload server truth and retain only unapplied edits.
 */
function RecordsSettingsPage({
  model,
  platform,
  onBack,
  onSaved,
  onOpenRecord,
}: {
  model: ThreadModel
  platform: Platform
  onBack: () => void
  onSaved: () => void
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  useModel(model)
  const bottom = platform.useBottomInset()
  const [draft, setDraft] = useState<ConcernRecord[] | null>(null)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)

  const searchController = useMemo(() => new RecordSearchController<ConcernLinkRecord>(model.createRecordSource()), [model])
  useEffect(() => () => searchController.dispose(), [searchController])

  const saved = model.links
  const current = draft ?? [...saved]
  const savedKeys = new Set(saved.map((r) => recordKey(r)))
  const currentKeys = new Set(current.map((r) => recordKey(r)))

  const additions: ConcernLinkRef[] = current
    .filter((r): r is ConcernLinkRecord => isLinkableRecord(r) && !savedKeys.has(recordKey(r)))
    .map(toRecordRef)
  const removals: ConcernLinkRef[] = saved
    .filter((r): r is ConcernLinkRecord => isLinkableRecord(r) && !currentKeys.has(recordKey(r)))
    .map(toRecordRef)
  const hasChanges = additions.length + removals.length > 0
  const full = current.length >= RECORD_LIMITS.perConcern
  const shared = useMemo(() => sharedConversationRecords(model.messages, current), [model.messages, current])

  const addRecord = (record: ConcernLinkRecord) => {
    setError(null)
    setUncertain(false)
    setDraft((prev) => {
      const base = prev ?? [...model.links]
      if (base.length >= RECORD_LIMITS.perConcern) return base
      const key = recordKey(record)
      if (base.some((item) => recordKey(item) === key)) return base
      return [...base, record]
    })
  }

  const removeRecord = (record: ConcernRecord) => {
    if (!isLinkableRecord(record)) return
    setError(null)
    setUncertain(false)
    const key = recordKey(record)
    setDraft((prev) => (prev ?? [...model.links]).filter((item) => recordKey(item) !== key))
  }

  const handleSave = async () => {
    if (!hasChanges || model.busy) return
    setError(null)
    setUncertain(false)
    const desired = current
    const outcome = await model.saveLinks(additions, removals)
    if (outcome.ok) {
      setDraft(null)
      onSaved()
      return
    }
    setError(outcome.message)
    setUncertain(outcome.uncertain)
    if (outcome.code === 'CONCERN_SETTLED' || outcome.code === 'NOT_PERMITTED') {
      setDraft(null)
      return
    }
    if (outcome.partial) {
      // Rebase pending edits onto freshly reloaded server truth so already-applied changes stay reflected.
      const appliedAddKeys = new Set(outcome.appliedAdd.map((r) => recordKey(r)))
      const appliedRemoveKeys = new Set(outcome.appliedRemove.map((r) => recordKey(r)))
      const pendingRemoveKeys = new Set(removals.map((r) => recordKey(r)).filter((k) => !appliedRemoveKeys.has(k)))
      const rebased: ConcernRecord[] = model.links.filter((r) => !pendingRemoveKeys.has(recordKey(r)))
      const seen = new Set(rebased.map((r) => recordKey(r)))
      for (const r of desired) {
        const k = recordKey(r)
        if (!savedKeys.has(k) && !appliedAddKeys.has(k) && !seen.has(k)) {
          seen.add(k)
          rebased.push(r)
        }
      }
      setDraft(rebased)
    }
  }

  const handleOpen = (record: ConcernRecord) => {
    if (record.label === null || !onOpenRecord) return
    if (hasChanges) {
      platform.present({
        style: 'alert',
        title: 'Discard unsaved record changes?',
        message: 'Your pending linked-record changes have not been saved.',
        actions: [
          { title: 'Keep editing', role: 'cancel' },
          {
            title: 'Discard and open',
            role: 'destructive',
            onPress: () => {
              setDraft(null)
              onOpenRecord(record)
            },
          },
        ],
      })
      return
    }
    onOpenRecord(record)
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header
        title="Linked records"
        leading={{
          title: 'Back',
          icon: 'chevron-left',
          disabled: model.busy,
          onPress: () => {
            // Back discards pending settings edits only, leaving chat drafts untouched.
            setDraft(null)
            onBack()
          },
        }}
        trailing={{
          title: 'Save',
          role: 'confirm',
          busy: model.busy,
          disabled: !hasChanges || model.busy,
          onPress: () => void handleSave(),
        }}
      />
      <View style={styles.flex}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(bottom, 16) + 20 }]}
      >
        {error && (
          <Notice
            icon="alert-02"
            tone="warning"
            title={error}
            action={uncertain && hasChanges ? 'Retry' : undefined}
            onAction={uncertain && hasChanges ? () => void handleSave() : undefined}
          />
        )}

        <ConcernSectionHeader
          title="Linked records"
          count={`${current.length} / ${RECORD_LIMITS.perConcern}`}
          trailing={(
            <HeaderIconButton
              icon="add-01"
              label="Link a record"
              disabled={model.busy || full}
              onPress={() => {
                searchController.setQuery('')
                setPicking(true)
              }}
            />
          )}
        />

        {current.length === 0 ? (
          <Text variant="small" color={theme.muted}>No linked records</Text>
        ) : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {current.map((record, i) => {
              const linkable = isLinkableRecord(record)
              return (
                <View key={recordKey(record)}>
                  {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                  <RecordCard
                    record={record}
                    platform={platform}
                    surface="grouped"
                    onPress={record.label !== null && onOpenRecord ? () => handleOpen(record) : undefined}
                    onRemove={linkable ? () => removeRecord(record) : undefined}
                    actionDisabled={model.busy}
                  />
                </View>
              )
            })}
          </View>
        )}

        {shared.length > 0 && (
          <>
            <ConcernSectionHeader gap={14} title="From this conversation" count={String(shared.length)} />
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {shared.map((record, i) => (
                <View key={recordKey(record)}>
                  {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                  <RecordCard
                    record={record}
                    platform={platform}
                    surface="grouped"
                    onPress={onOpenRecord ? () => handleOpen(record) : undefined}
                    onAdd={() => addRecord(record)}
                    actionDisabled={model.busy || full}
                  />
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
      <platform.Sheet visible={picking} onDismiss={() => setPicking(false)}>
        {picking && (
          <RecordPicker
            controller={searchController}
            platform={platform}
            title="Link a record"
            selectedRefs={current}
            omitSelected
            bottomInset={bottom}
            onSelect={(record) => {
              addRecord(record)
              setPicking(false)
            }}
            onBack={() => setPicking(false)}
          />
        )}
      </platform.Sheet>
    </View>
  )
}

function AddPage({ model, leading, platform, onDone }: { model: ThreadModel; leading: HeaderProps['leading']; platform: Platform; onDone: () => void }) {
  const theme = useTheme()
  const [staff, setStaff] = useState<readonly StaffMember[] | string | null>(() => model.cachedStaff)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => void model.staff().then((next) => setStaff((shown) => (typeof next === 'string' && shown && typeof shown !== 'string' ? shown : next))), [model])
  const inside = new Set((model.detail?.participants ?? []).map((p) => p.userId))
  const options = typeof staff === 'object' && staff ? staff.filter((s) => !inside.has(s.userId)) : []
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Add participants" leading={leading}
        trailing={{ title: 'Add', role: 'confirm', busy: model.busy, disabled: !chosen.size || model.busy, onPress: async () => {
          const outcome = await model.addParticipants([...chosen])
          if (outcome.ok) onDone()
          else setMessage(outcome.message || "Couldn't add them.")
        } }} />
      <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.content}>
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {staff === null ? <StaffPickerSkeleton /> : typeof staff === 'string' ? <Notice icon="cloud-off" title={staff} action="Retry" onAction={() => { setStaff(null); void model.staff().then(setStaff) }} /> : !options.length ? <Text variant="small" color={theme.muted}>Everyone is already here.</Text> : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {options.map((s, i) => {
              const on = chosen.has(s.userId)
              return (
                <View key={s.userId}>
                  {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={s.name ?? 'Staff'} style={styles.line}
                    onPress={() => setChosen((c) => { const n = new Set(c); if (n.has(s.userId)) n.delete(s.userId); else n.add(s.userId); return n })}>
                    <FeatureIcon name={on ? 'checkmark-square-02' : 'square'} size={22} color={on ? theme.accentText : theme.muted} />
                    <Face person={s} size={30} />
                    <Text variant="title" numberOfLines={1} style={styles.flex}>{s.name ?? 'Staff'}</Text>
                  </Pressable>
                </View>
              )
            })}
          </View>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

/** Matches DetailsSheet's identity row, action card, and participants section card. */
function DetailsSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading" style={styles.content}>
      <View style={styles.identity}>
        <Bone style={styles.skeletonFace} />
        <View style={styles.flex}>
          <BoneLine height={24} size={16} width="58%" />
          <BoneLine height={16} size={11} width="40%" />
        </View>
      </View>
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {[0, 1, 2].map((i) => (
          <View key={i}>
            {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
            <View style={styles.line}>
              <Bone style={styles.skeletonIcon} />
              <BoneLine height={20} size={14} width={i === 1 ? '48%' : '38%'} />
            </View>
          </View>
        ))}
      </View>
      <BoneLine height={22} size={14} width={104} />
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {(['54%', '46%'] as const).map((w, i) => (
          <View key={i}>
            {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
            <View style={styles.line}>
              <Bone style={styles.skeletonSmallFace} />
              <BoneLine height={20} size={14} width={w} />
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

/** Matches grouped compact RecordCard rows in DetailsSheet. */
function LinkedRecordsSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading records" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['60%', '48%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
          <View style={styles.line}>
            <Bone style={styles.skeletonRecordIcon} />
            <View style={styles.flex}>
              <BoneLine height={18} size={13} width={w} />
              <BoneLine height={14} size={10} width="38%" />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

/** Matches SearchPage message hit cards: author/time line and message preview lines. */
function MessageHitsSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Searching" style={styles.skeletonList}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.card, styles.pad, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <BoneLine height={16} size={10} width={132} />
          <BoneLine height={18} size={12} width={i % 2 === 0 ? '88%' : '72%'} />
        </View>
      ))}
    </View>
  )
}

/** Matches HistoryPage's grouped activity rows: action title and actor/date line. */
function ConcernHistorySkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading history" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['56%', '44%', '62%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
          <View style={styles.pad}>
            <BoneLine height={20} size={14} width={w} />
            <BoneLine height={16} size={11} width="42%" />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Matches AddPage staff picker rows: checkbox icon, 30pt face, and name line. */
function StaffPickerSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading staff" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['58%', '46%', '68%', '52%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
          <View style={styles.line}>
            <Bone style={styles.skeletonCheck} />
            <Bone style={styles.skeletonSmallFace} />
            <BoneLine height={20} size={14} width={w} />
          </View>
        </View>
      ))}
    </View>
  )
}

export function HeaderIconButton({
  icon,
  label,
  disabled = false,
  onPress,
}: {
  icon: string
  label: string
  disabled?: boolean
  onPress: () => void
}) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.headerIconHit, { opacity: disabled ? 0.35 : pressed ? 0.65 : 1 }]}
    >
      <View style={[styles.headerIconCircle, { backgroundColor: theme.fill }]}>
        <FeatureIcon name={icon} size={17} color={theme.text} />
      </View>
    </Pressable>
  )
}

export function ConcernSectionHeader({
  title,
  count,
  trailing,
  gap = 0,
}: {
  title: string
  count?: string
  trailing?: ReactNode
  gap?: number
}) {
  const theme = useTheme()
  return (
    // Home's rhythm: 26 pt above a section title and 10 pt to its list, net of the parent's own gap.
    <View style={[styles.sectionHeader, gap ? { marginTop: Math.max(0, 26 - gap), marginBottom: 10 - gap } : null]}>
      <View style={styles.sectionLabelRow}>
        <Text variant="section" accessibilityRole="header" color={theme.heading} numberOfLines={1}>
          {title}
        </Text>
        {!!count && (
          <Text variant="small" color={theme.muted}>
            {count}
          </Text>
        )}
      </View>
      {trailing}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  // Home's section headings: the title inset 6 pt from the cards below, no count.
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingStart: 6 },
  nameRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  shrink: { flexShrink: 1 },
  youBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10 },
  sectionLabelRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  // The 44 pt target overhangs the title line so the header keeps Home's height.
  headerIconHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginEnd: 4, marginVertical: -10 },
  headerIconCircle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  pad: { paddingHorizontal: 16, paddingVertical: 12, gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52 },
  flex: { flex: 1, minWidth: 0 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 },
  area: { minHeight: 120, textAlignVertical: 'top' },
  historyRecord: { marginTop: 6 },
  skeletonFace: { width: 52, height: 52, borderRadius: 26 },
  skeletonSmallFace: { width: 32, height: 32, borderRadius: 16 },
  skeletonIcon: { width: 20, height: 20, borderRadius: 6 },
  skeletonRecordIcon: { width: 32, height: 32, borderRadius: 10 },
  skeletonCheck: { width: 22, height: 22, borderRadius: 6 },
  skeletonList: { gap: 10 },
})
