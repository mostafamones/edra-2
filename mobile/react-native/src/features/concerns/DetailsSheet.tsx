import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { Notice, PrimaryButton, SecondaryButton, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import {
  RecordCard, RecordCardList, recordKey, RecordPicker, RecordSearchController, toRecordRef,
  type ConcernLinkRecord, type ConcernLinkRef, type ConcernRecord,
} from '../records/index.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import { Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { HistoryItem, SearchHit, StaffMember } from './api.ts'
import { ConversationFaces, Face } from './Faces.tsx'
import { RECORD_LIMITS, type CommandOutcome, type ThreadModel } from './models.ts'
import { previewText, sharedConversationRecords } from './present.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Icon' | 'present' | 'useBottomInset'>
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
export function DetailsSheet({ model, title, direct, pinned, userId, academyIcon, academyName, platform, onClose, onOpenRecord }: {
  model: ThreadModel; title: string; direct: boolean; pinned: boolean; userId: string; academyIcon: string; academyName: string | null; platform: Platform; onClose: () => void
  onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  useModel(model)
  const [page, setPage] = useState<Page>('main')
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

  if (!detail) return <View style={{ flex: 1, backgroundColor: theme.canvas }}><platform.Header title="Details" leading={close} /><Pending label="Loading" /></View>

  if (page === 'search') return <SearchPage model={model} userId={userId} leading={back} platform={platform} />
  if (page === 'history') return <HistoryPage model={model} leading={back} platform={platform} onOpenRecord={onOpenRecord} />
  if (page === 'add') return <AddPage model={model} leading={back} platform={platform} onDone={() => setPage('main')} />
  if (page === 'records' && manage && ongoing) {
    return (
      <RecordsSettingsPage
        model={model}
        platform={platform}
        onBack={() => { setPage('main'); setMessage(null) }}
        onSaved={() => { setPage('main'); setMessage(null) }}
        onOpenRecord={onOpenRecord}
      />
    )
  }
  if (page === 'rename' || page === 'settle' || page === 'reopen') {
    const config = {
      rename: { title: 'Rename', label: 'Title', initial: detail.title, max: 120, action: 'Save', run: (v: string) => model.rename(v) },
      settle: { title: 'Settle concern', label: 'Outcome', initial: '', max: 4000, action: 'Settle', run: (v: string) => model.settle(v) },
      reopen: { title: 'Reopen concern', label: 'Reason', initial: '', max: 4000, action: 'Reopen', run: (v: string) => model.reopen(v) },
    }[page]
    return <TextPage key={page} {...config} leading={back} busy={model.busy} message={message} platform={platform}
      onSubmit={async (value) => report(await config.run(value), () => { setPage('main'); setMessage(null) })} />
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={direct ? 'Chat details' : pinned ? 'Room details' : 'Concern details'} leading={close} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.identity}>
          <ConversationFaces faces={others.slice(0, direct ? 1 : 2)} pinned={pinned} academyIcon={academyIcon} size={52} />
          <View style={styles.flex}>
            <Text variant="section" numberOfLines={2}>{pinned ? 'Staff room' : direct ? others[0]?.name ?? title : detail.title}</Text>
            <Text variant="small" color={theme.muted}>{direct ? 'Private chat' : [academyName, detail.status === 'settled' ? 'Settled' : pinned ? 'Staff room' : 'Ongoing'].filter(Boolean).join(' · ')}</Text>
          </View>
          {manage && ongoing && (
            <Pressable accessibilityRole="button" accessibilityLabel="Rename concern" hitSlop={8} onPress={() => setPage('rename')}>
              <FeatureIcon name="pencil-edit-02" size={20} color={theme.accentText} />
            </Pressable>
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
            <SectionTitle
              gap={14}
              title="Linked records"
              detail={String(model.links.length)}
              trailing={manage && ongoing ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Manage linked records"
                  hitSlop={8}
                  onPress={() => setPage('records')}
                >
                  <FeatureIcon name="pencil-edit-02" size={20} color={theme.accentText} />
                </Pressable>
              ) : undefined}
            />
            {model.linksState.kind === 'loading' && !model.links.length ? (
              <Pending label="Loading records" />
            ) : model.linksState.kind === 'failed' && !model.links.length ? (
              <Notice icon="cloud-off" title={model.linksState.message} action="Retry" onAction={() => void model.loadLinks()} />
            ) : !model.links.length ? (
              <Text variant="small" color={theme.muted}>No linked records</Text>
            ) : (
              <RecordCardList
                records={model.links}
                platform={platform}
                onPressRecord={onOpenRecord ? (r) => onOpenRecord(r as ConcernRecord) : undefined}
              />
            )}
          </>
        )}
        {!direct && <SectionTitle gap={14} title="Participants" detail={String(detail.participants.length)}
          trailing={manage && ongoing ? <Pressable accessibilityRole="button" accessibilityLabel="Add participants" hitSlop={8} onPress={() => setPage('add')}><FeatureIcon name="user-add-01" size={20} color={theme.accentText} /></Pressable> : undefined} />}
        {!direct && <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {detail.participants.map((p, i) => (
            <View key={p.userId}>
              {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
              <View style={styles.line} accessible={!manage} accessibilityLabel={[p.name ?? 'Staff', p.userId === userId ? 'You' : null, p.suspended ? 'Suspended' : null].filter(Boolean).join(', ')}>
                <Face person={p} size={32} />
                <Text variant="title" numberOfLines={1} style={styles.flex}>{p.userId === userId ? `${p.name ?? 'You'} (you)` : p.name ?? 'Staff'}</Text>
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
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <SearchField value={q} onChange={setQ} label="Search messages" />
        {needle && current === null && <Pending label="Searching" />}
        {typeof current === 'string' && current && <Notice icon="cloud-off" title={current} />}
        {Array.isArray(current) && !current.length && <Text variant="small" color={theme.muted}>No matches</Text>}
        {Array.isArray(current) && current.map((h) => (
          <View key={h.messageId!} style={[styles.card, styles.pad, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text variant="label" color={theme.muted}>{`${h.authorName ?? 'Staff'} · ${new Date(h.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}</Text>
            <Text variant="body">{previewText({ body: h.body, deleted: false, media: h.media }, nameOf)}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  )
}

function HistoryPage({ model, leading, platform, onOpenRecord }: {
  model: ThreadModel; leading: HeaderProps['leading']; platform: Platform; onOpenRecord?: (record: ConcernRecord) => void
}) {
  const theme = useTheme()
  const [items, setItems] = useState<readonly HistoryItem[] | string | null>(null)
  useEffect(() => void model.history().then(setItems), [model])
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="History" leading={leading} />
      <ScrollView contentContainerStyle={styles.content}>
        {items === null ? <Pending label="Loading history" /> : typeof items === 'string' ? <Notice icon="cloud-off" title={items} action="Retry" onAction={() => { setItems(null); void model.history().then(setItems) }} /> : !items.length ? (
          <Text variant="small" color={theme.muted}>No history yet</Text>
        ) : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {items.map((h, i) => (
              <View key={h.id}>
                {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
                <View style={styles.pad}>
                  <Text variant="title">{[HISTORY[h.kind] ?? h.kind, h.subjectName].filter(Boolean).join(' · ')}</Text>
                  <Text variant="small" color={theme.muted}>{[h.actorName, new Date(h.occurredAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}</Text>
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

  if (picking) {
    return (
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
    )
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
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Math.max(bottom, 16) + 20 }]}>
        {error && (
          <Notice
            icon="alert-02"
            tone="warning"
            title={error}
            action={uncertain && hasChanges ? 'Retry' : undefined}
            onAction={uncertain && hasChanges ? () => void handleSave() : undefined}
          />
        )}

        <SectionTitle
          title="Linked records"
          detail={`${current.length} / ${RECORD_LIMITS.perConcern}`}
        />

        <SecondaryButton
          title="Link a record"
          disabled={model.busy || full}
          onPress={() => {
            searchController.setQuery('')
            setPicking(true)
          }}
        />

        {current.length === 0 ? (
          <Text variant="small" color={theme.muted}>No linked records</Text>
        ) : (
          <View style={styles.recordRows}>
            {current.map((record) => {
              const linkable = isLinkableRecord(record)
              return (
                <View key={recordKey(record)} style={styles.recordActionRow}>
                  <View style={styles.flex}>
                    <RecordCard
                      record={record}
                      platform={platform}
                      onPress={record.label !== null && onOpenRecord ? () => handleOpen(record) : undefined}
                    />
                  </View>
                  {linkable && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${record.label ?? 'unavailable record'}`}
                      disabled={model.busy}
                      onPress={() => removeRecord(record)}
                      style={({ pressed }) => [
                        styles.squareBtn,
                        { backgroundColor: theme.card, borderColor: theme.border, opacity: model.busy ? 0.4 : pressed ? 0.65 : 1 },
                      ]}
                    >
                      <FeatureIcon name="cancel-01" size={18} color={theme.danger} />
                    </Pressable>
                  )}
                </View>
              )
            })}
          </View>
        )}

        {shared.length > 0 && (
          <>
            <SectionTitle gap={14} title="From this conversation" detail={String(shared.length)} />
            <View style={styles.recordRows}>
              {shared.map((record) => (
                <View key={recordKey(record)} style={styles.recordActionRow}>
                  <View style={styles.flex}>
                    <RecordCard
                      record={record}
                      platform={platform}
                      onPress={onOpenRecord ? () => handleOpen(record) : undefined}
                    />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${record.label ?? 'record'}`}
                    disabled={model.busy || full}
                    onPress={() => addRecord(record)}
                    style={({ pressed }) => [
                      styles.squareBtn,
                      { backgroundColor: theme.card, borderColor: theme.border, opacity: model.busy || full ? 0.4 : pressed ? 0.65 : 1 },
                    ]}
                  >
                    <FeatureIcon name="add-01" size={18} color={theme.accentText} />
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  )
}

function AddPage({ model, leading, platform, onDone }: { model: ThreadModel; leading: HeaderProps['leading']; platform: Platform; onDone: () => void }) {
  const theme = useTheme()
  const [staff, setStaff] = useState<readonly StaffMember[] | string | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => void model.staff().then(setStaff), [model])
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
      <ScrollView contentContainerStyle={styles.content}>
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {staff === null ? <Pending label="Loading staff" /> : typeof staff === 'string' ? <Notice icon="cloud-off" title={staff} action="Retry" onAction={() => { setStaff(null); void model.staff().then(setStaff) }} /> : !options.length ? <Text variant="small" color={theme.muted}>Everyone is already here.</Text> : (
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
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  pad: { paddingHorizontal: 16, paddingVertical: 12, gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 52 },
  flex: { flex: 1, minWidth: 0 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 },
  area: { minHeight: 120, textAlignVertical: 'top' },
  historyRecord: { marginTop: 6 },
  recordRows: { gap: 8 },
  recordActionRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  squareBtn: { width: 44, minHeight: 44, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
})
