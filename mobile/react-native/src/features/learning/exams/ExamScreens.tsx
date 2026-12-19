import { useEffect, useRef, useState } from 'react'
import { BackHandler, FlatList, KeyboardAvoidingView, Platform as RNPlatform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, PrimaryButton, SecondaryButton, Text } from '../../../design/components.tsx'
import { useThemeColors as useColors } from '../../../design/colors.ts'
import { useTheme } from '../../../design/theme.ts'
import { type } from '../../../design/type.ts'
import { FeatureIcon } from '../../../platform/chrome/FeatureIcon.tsx'
import { useDebounced, useModel } from '../../sessions/screens/hooks.ts'
import { useRefresh } from '../../sessions/screens/SessionsHomeScreen.tsx'
import { Empty, Pending, SearchField } from '../../teaching/ui.tsx'
import { CorrectionsSheet } from '../CorrectionsSheet.tsx'
import { Box, Line, type Platform } from '../LessonScreen.tsx'
import type { ExamStudent, ExamSummary } from './contract.ts'
import { examEvents } from './events.ts'
import type { ExamListModel, ExamOutcome, ExamSheetModel, ExamWorkspace } from './models.ts'
import {
  announceable, choiceLetter, decimal, filterStudents, markProblem, PHASE_FILTERS, PHASE_LABEL, physicalEditable, scoreLine, WORK_FILTERS, WORK_LABEL,
  workState, type WorkFilter, type WorkState,
} from './present.ts'

type Colors = ReturnType<typeof useColors>

const phaseTint = (phase: ExamSummary['phase'], colors: Colors) =>
  phase === 'open' || phase === 'headroom' ? colors.green : phase === 'scheduled' || phase === 'ready' ? colors.blue : phase === 'preparing' ? colors.orange : colors.secondary
const workTint = (state: WorkState, colors: Colors) =>
  state === 'announced' ? colors.green : state === 'needs_marking' || state === 'correction' ? colors.orange : state === 'ready' ? colors.blue : colors.secondary

/** A small dot and coloured text leading a metadata line (no pill), as the Lessons rows. */
function Status({ text, tint }: { text: string; tint: string }) {
  return (
    <View style={styles.status}>
      <View style={[styles.dot, { backgroundColor: tint }]} />
      <Text variant="small" color={tint}>{text}</Text>
    </View>
  )
}

function Chips<K extends string>({ options, value, onChange, label }: { options: { key: K; title: string }[]; value: K; onChange: (key: K) => void; label: string }) {
  const theme = useTheme()
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.bleed}>
      {options.map((o) => (
        <Pressable key={o.key} accessibilityRole="button" accessibilityState={{ selected: value === o.key }} accessibilityLabel={`${label}, ${o.title}`} onPress={() => onChange(o.key)}
          style={[styles.chip, { backgroundColor: value === o.key ? theme.soft : theme.fill }]}>
          <Text variant="callout" color={value === o.key ? theme.accentText : theme.text}>{o.title}</Text>
        </Pressable>
      ))}
    </ScrollView>
  )
}

/** Learning › Exams: the academy's exams with phase chips and title search, newest first; rows open the workspace. */
export function ExamsView({ list, onOpen, bottom }: { list: ExamListModel; onOpen: (exam: ExamSummary) => void; bottom: number }) {
  const colors = useColors()
  useModel(list)
  const [search, setSearch] = useState(list.search)
  useEffect(() => {
    if (list.state.kind === 'idle') void list.load()
  }, [list])
  useEffect(() => examEvents.subscribe(() => void list.load()), [list])
  useDebounced(search, search ? 300 : 0, () => {
    if (search !== list.search) void list.load({ search })
  })
  const refresh = useRefresh(() => list.load())
  let empty
  if (list.state.kind === 'failed') empty = <Empty text={list.state.message} action="Retry" onAction={() => void list.load()} />
  else if (list.state.kind !== 'loaded') empty = <Pending label="Loading exams" />
  else empty = list.filter !== 'all' || list.search ? <Empty text="No matching exams" action="Clear filters" onAction={() => { setSearch(''); void list.load({ filter: 'all', search: '' }) }} /> : <Empty text="No exams yet" />
  return (
    <FlatList
      data={list.state.kind === 'loaded' ? list.exams : []}
      keyExtractor={(e) => e.id}
      contentContainerStyle={[styles.list, { paddingBottom: bottom + 24 }]}
      keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.secondary} />}
      ListHeaderComponent={(
        <View style={styles.head}>
          <SearchField value={search} onChange={setSearch} label="Search exams" />
          <Chips options={PHASE_FILTERS} value={list.filter} label="Phase" onChange={(filter) => void list.load({ filter })} />
        </View>
      )}
      ListEmptyComponent={empty}
      ListFooterComponent={list.state.kind === 'loaded' && !list.done ? (
        <View style={styles.footer}>
          {list.more.kind === 'failed' ? <Notice icon="cloud-off" title="Couldn't load more exams" detail={list.more.message} action="Retry" onAction={() => void list.loadMore()} />
            : <SecondaryButton title={list.more.kind === 'loading' ? 'Loading…' : 'Show more'} disabled={list.more.kind === 'loading'} onPress={() => void list.loadMore()} />}
        </View>
      ) : undefined}
      renderItem={({ item, index }) => {
        const counts = [`${item.question_count} ${item.question_count === 1 ? 'question' : 'questions'}`, item.submitted ? `${item.submitted} submitted` : null, item.announced ? `${item.announced} announced` : null].filter(Boolean).join(' · ')
        return (
          <View style={[styles.shell, { backgroundColor: colors.tile, borderColor: colors.separator }, index === 0 && styles.first, index === list.exams.length - 1 && styles.last]}>
            {index > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
            <Pressable accessibilityRole="button" accessibilityLabel={[item.title, PHASE_LABEL[item.phase], counts].join(', ')} onPress={() => onOpen(item)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
              <View style={styles.flex}>
                <Text variant="title" numberOfLines={2}>{item.title}</Text>
                <View style={styles.meta}>
                  <Status text={PHASE_LABEL[item.phase]} tint={phaseTint(item.phase, colors)} />
                  <Text variant="small" color={colors.secondary} numberOfLines={1} style={styles.shrink}>{`· ${counts}`}</Text>
                </View>
              </View>
              <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />
            </Pressable>
          </View>
        )
      }}
    />
  )
}

/**
 * One exam: its students with work and result state (All, Not received, Needs marking, Marked, Unannounced), search
 * by name or code, and announcement. A long press starts selection of announceable rows; Announce always reviews the
 * selection first, even for one student. Rows open the marking sheet. Managers open the Answer key for key
 * corrections and exclusions once the structure is locked; exams are authored on the web.
 */
export function ExamScreen({ model, onOpenStudent, platform }: { model: ExamWorkspace; onOpenStudent: (student: ExamStudent) => void; platform: Platform }) {
  const colors = useColors()
  const theme = useTheme()
  useModel(model)
  // The answer key's own changes (sending, unconfirmed) drive its sheet's dismissal guard; subscribed before any return.
  const corrections = useModel(model.corrections)
  useEffect(() => {
    if (model.state.kind === 'idle') void model.load()
  }, [model])
  const [filter, setFilter] = useState<WorkFilter>('all')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [message, setMessage] = useState<ExamOutcome | null>(null)
  const [correcting, setCorrecting] = useState(false)
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const exam = model.exam
  const rows = filterStudents(model.students, filter, search)
  // Selection never reaches hidden rows: only loaded, visible, announceable students stay selected.
  const visible = new Set(rows.filter(announceable).map((s) => s.annual_student_record_id))
  const chosen = selected ? [...selected].filter((id) => visible.has(id)) : []
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s ?? []); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const announce = async (ids: string[]) => {
    const outcome = await model.announce(ids)
    if (!outcome) return
    setMessage(outcome.ok ? null : outcome)
    if (outcome.ok || !outcome.uncertain) { setReviewing(false); setSelected(null) }
  }
  const header = <platform.Header title={exam?.title ?? 'Exam'}
    trailing={selected ? { title: 'Cancel', onPress: () => setSelected(null) } : corrections ? { title: 'Answer key', onPress: () => setCorrecting(true) } : undefined} />
  // Swipe and Android Back never close over a sending or unconfirmed correction; the sheet's own Close offers the
  // explicit exit (Retry, Close without confirming, Keep open), which settles the model before calling this.
  const closeCorrections = () => {
    if (corrections?.locked) return
    corrections?.select(null)
    setCorrecting(false)
  }
  if (!exam) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading exam" />}
      </View>
    )
  }
  const readOnly = !exam.year_open || !!exam.archived_at
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <FlatList
        data={rows}
        keyExtractor={(s) => s.annual_student_record_id}
        contentContainerStyle={[styles.list, { paddingBottom: bottom + (selected ? 110 : 24) }]}
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.secondary} />}
        ListHeaderComponent={(
          <View style={styles.head}>
            <View style={styles.meta}>
              <Status text={PHASE_LABEL[exam.phase]} tint={phaseTint(exam.phase, colors)} />
              <Text variant="small" color={colors.secondary} numberOfLines={2} style={styles.shrink}>
                {`· ${exam.counts.submitted} submitted · ${exam.counts.announced} announced · out of ${decimal(exam.effective_max_score)}`}
              </Text>
            </View>
            {readOnly && <Notice icon="archive-02" title={exam.archived_at ? 'This exam is archived. It is read-only.' : 'This academic year is closed. The exam is read-only.'} />}
            {model.state.kind === 'failed' && <Notice icon="wifi-off-01" title="Couldn't refresh this exam" detail={model.state.message} action="Retry" onAction={() => void model.load()} />}
            {message && !message.ok && (
              <Notice icon="alert-02" tone="warning" title={message.message} action={message.uncertain ? 'Retry' : undefined}
                onAction={message.uncertain ? () => void announce(chosen) : undefined} />
            )}
            <SearchField value={search} onChange={setSearch} label="Name or student code" />
            <Chips options={WORK_FILTERS} value={filter} label="Work" onChange={(f) => setFilter(f)} />
          </View>
        )}
        ListEmptyComponent={model.students.length ? <Empty text="No matching students" action="Clear filters" onAction={() => { setSearch(''); setFilter('all') }} /> : <Empty text="No students in this exam’s audience" />}
        renderItem={({ item, index }) => {
          const state = workState(item)
          const id = item.annual_student_record_id
          const on = !!selected?.has(id)
          const eligible = announceable(item) && !readOnly
          const detail = [item.group_name, item.submission ? (item.submission.source === 'physical' ? 'Physical' : 'Online') : null, item.result ? scoreLine(item) : null].filter(Boolean).join(' · ')
          return (
            <View style={[styles.shell, { backgroundColor: colors.tile, borderColor: colors.separator }, index === 0 && styles.first, index === rows.length - 1 && styles.last]}>
              {index > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
              <Pressable accessibilityRole={selected ? 'checkbox' : 'button'} accessibilityState={selected ? { checked: on, disabled: !eligible } : undefined}
                accessibilityLabel={[item.full_name, WORK_LABEL[state], detail].filter(Boolean).join(', ')}
                accessibilityActions={eligible && !selected ? [{ name: 'longpress', label: 'Select to announce' }] : undefined}
                onAccessibilityAction={() => { if (eligible) setSelected(new Set([id])) }}
                onLongPress={eligible && !selected ? () => setSelected(new Set([id])) : undefined}
                onPress={() => (selected ? eligible && toggle(id) : onOpenStudent(item))}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
                {selected && <FeatureIcon name={on ? 'checkmark-square-02' : 'square'} size={22} color={on ? theme.accentText : eligible ? colors.secondary : colors.separator} />}
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={2}>{item.full_name}</Text>
                  <View style={styles.meta}>
                    <Status text={WORK_LABEL[state]} tint={workTint(state, colors)} />
                    {!!detail && <Text variant="small" color={colors.secondary} numberOfLines={1} style={styles.shrink}>{`· ${detail}`}</Text>}
                  </View>
                </View>
                {!selected && <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />}
              </Pressable>
            </View>
          )
        }}
      />
      {selected && (
        <View style={[styles.bar, { backgroundColor: colors.tile, borderColor: colors.separator, bottom: bottom + 12 }]}>
          <Text variant="callout" style={styles.flex}>{chosen.length ? `${chosen.length} selected` : 'Select results to announce'}</Text>
          <View style={styles.barButton}>
            <PrimaryButton title={model.announcing ? 'Announcing…' : 'Announce'} disabled={!chosen.length || model.announcing}
              onPress={() => setReviewing(true)} />
          </View>
        </View>
      )}
      <platform.Sheet visible={reviewing} onDismiss={() => setReviewing(false)}>
        {reviewing && (
          <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
            <platform.Header title={chosen.length === 1 ? 'Announce 1 result' : `Announce ${chosen.length} results`} leading={{ title: 'Cancel', role: 'cancel', onPress: () => setReviewing(false), disabled: model.announcing }}
              trailing={{ title: 'Announce', role: 'confirm', busy: model.announcing, disabled: model.announcing || !chosen.length, onPress: () => void announce(chosen) }} />
            <ScrollView contentContainerStyle={styles.sheet}>
              {message && !message.ok && <Notice icon="alert-02" tone="warning" title={message.message} />}
              <Box>
                {chosen.map((id) => {
                  const s = model.students.find((x) => x.annual_student_record_id === id)!
                  return <Line key={id} title={s.full_name} detail={[scoreLine(s), s.publication_state === 'pending_correction' ? 'Correction' : null].filter(Boolean).join(' · ')} />
                })}
              </Box>
            </ScrollView>
          </View>
        )}
      </platform.Sheet>
      <platform.Sheet visible={correcting && !!corrections} dismissDisabled={!!corrections?.locked} onDismiss={closeCorrections}>
        {correcting && corrections && <CorrectionsSheet model={corrections} onClose={closeCorrections} platform={platform} />}
      </platform.Sheet>
    </View>
  )
}

/**
 * exam marking sheet for one student: Question Sheet answers by choice letter with explicit Blank (until work is
 * accepted; Confirm records received physical work), Written Work marks with maxima and feedback on accepted work,
 * and Announce for a complete saved result. Leaving with unsaved entry asks first.
 */
export function ExamSheetScreen({ model, onDone, onAddNote, platform }: {
  model: ExamSheetModel; onDone: () => void; platform: Platform
  /** Starts a note about this student with the exam attached. */
  onAddNote?: (student: { id: string; name: string }, exam: { id: string; title: string }) => void
}) {
  const colors = useColors()
  const theme = useTheme()
  const bottom = platform.useBottomInset()
  useModel(model)
  useModel(model.workspace)
  useEffect(() => {
    if (model.state.kind === 'idle') void model.load()
  }, [model])
  const [outcome, setOutcome] = useState<ExamOutcome | null>(null)
  const exam = model.workspace.exam
  const student = model.student
  const leave = useRef(() => {})
  leave.current = () => {
    if (!model.dirty) return onDone()
    platform.present({
      style: 'actionSheet', title: 'Discard unsaved entry?', message: 'Answers or marks on this sheet haven’t been saved.',
      actions: [{ title: 'Discard', role: 'destructive', onPress: onDone }, { title: 'Keep editing', role: 'cancel' }],
    })
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { leave.current(); return true })
    return () => sub.remove()
  }, [])
  const run = async (command: () => Promise<ExamOutcome | null>) => {
    const result = await command()
    if (result) setOutcome(result.ok ? null : result)
  }
  const header = <platform.Header title={student?.full_name ?? 'Student'} leading={{ title: 'Done', onPress: () => leave.current() }}
    trailing={onAddNote && student && exam ? { title: 'Add note', icon: 'hugeicons-pencil-edit-02', onPress: () => onAddNote({ id: model.recordId, name: student.full_name }, { id: model.workspace.examId, title: exam.title }) } : undefined} />
  if (!exam || !student || !model.detail) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading student" />}
      </View>
    )
  }
  const readOnly = !exam.year_open || !!exam.archived_at
  const state = workState(student)
  const enterPhysical = !readOnly && physicalEditable(student)
  const canMark = !readOnly && !!student.submission
  const byQuestion = new Map(model.detail.questions.map((q) => [q.question_id, q]))
  const problems = [...model.marks].flatMap(([id, value]) => {
    const q = exam.parts.flatMap((p) => p.questions).find((x) => x.id === id)
    const problem = q ? markProblem(value, q.max_score) : null
    return problem ? [[id, problem] as const] : []
  })
  const problemOf = new Map(problems)
  const field = [type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <KeyboardAvoidingView style={styles.fill} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]} keyboardShouldPersistTaps="handled">
          <View style={styles.meta}>
            <Status text={WORK_LABEL[state]} tint={workTint(state, colors)} />
            <Text variant="small" color={colors.secondary} numberOfLines={2} style={styles.shrink}>
              {`· ${[student.submission ? (student.submission.source === 'physical' ? 'Physical work' : 'Online work') : null, student.result ? scoreLine(student) : null, student.publication ? `Announced ${decimal(student.publication.total)} / ${decimal(student.publication.max_score)}` : null].filter(Boolean).join(' · ') || exam.title}`}
            </Text>
          </View>
          {outcome && !outcome.ok && (
            <Notice icon="alert-02" tone="warning" title={outcome.message} action={outcome.conflict ? 'Reload' : undefined} onAction={outcome.conflict ? () => { setOutcome(null); void model.load() } : undefined} />
          )}
          {readOnly && <Notice icon="archive-02" title="This exam is read-only." />}
          {exam.parts.map((part) => (
            <View key={part.id} style={styles.part}>
              <Text variant="section">{part.title || (part.kind === 'question_sheet' ? 'Question Sheet' : 'Written Work')}</Text>
              <Box>
                {part.questions.map((q) => {
                  const d = byQuestion.get(q.id)
                  if (part.kind === 'question_sheet') {
                    const entered = model.physical.has(q.id)
                    const value = model.physical.get(q.id)
                    const answer = student.submission ? d?.submitted_answer?.choice_id ?? null : entered ? value ?? null : undefined
                    return (
                      <View key={q.id} style={[styles.question, q.excluded && styles.faded]} accessible={!enterPhysical} accessibilityLabel={`Question ${q.number}${q.excluded ? ', excluded' : ''}`}>
                        <Text variant="callout" color={q.excluded ? colors.secondary : colors.label}>{`${q.number}.${q.excluded ? ' Excluded' : ''}`}</Text>
                        <View style={styles.choices}>
                          {q.choices.map((c, i) => {
                            const on = answer === c.id
                            return (
                              <Pressable key={c.id} disabled={!enterPhysical || q.excluded} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !enterPhysical || q.excluded }}
                                accessibilityLabel={`Question ${q.number}, choice ${choiceLetter(i)}`} onPress={() => model.setChoice(q.id, on ? undefined : c.id)}
                                style={[styles.choice, { backgroundColor: on ? theme.soft : colors.fill, borderColor: c.is_correct ? colors.green : 'transparent' }]}>
                                <Text variant="callout" color={on ? theme.accentText : colors.label}>{choiceLetter(i)}</Text>
                              </Pressable>
                            )
                          })}
                          <Pressable disabled={!enterPhysical || q.excluded} accessibilityRole="radio" accessibilityState={{ checked: answer === null }} accessibilityLabel={`Question ${q.number}, blank`}
                            onPress={() => model.setChoice(q.id, answer === null ? undefined : null)}
                            style={[styles.choice, styles.blank, { backgroundColor: answer === null ? theme.soft : colors.fill }]}>
                            <Text variant="callout" color={answer === null ? theme.accentText : colors.secondary}>Blank</Text>
                          </Pressable>
                        </View>
                      </View>
                    )
                  }
                  const value = model.marks.get(q.id) ?? ''
                  return (
                    <View key={q.id} style={[styles.question, q.excluded && styles.faded]}>
                      <View style={styles.flex}>
                        <Text variant="callout" numberOfLines={3}>{`${q.number}. ${q.excluded ? 'Excluded · ' : ''}${q.prompt}`}</Text>
                        {!!d?.submitted_answer?.text_answer && <Text variant="small" color={colors.secondary} numberOfLines={6}>{d.submitted_answer.text_answer}</Text>}
                        {problemOf.has(q.id) && <Text variant="small" color={colors.red}>{problemOf.get(q.id)}</Text>}
                      </View>
                      <TextInput value={value} editable={canMark && !q.excluded} onChangeText={(t) => model.setMark(q.id, t.replace(/[^0-9.]/g, '').slice(0, 8))}
                        keyboardType="decimal-pad" accessibilityLabel={`Question ${q.number} mark out of ${decimal(q.max_score)}`} placeholder="—" placeholderTextColor={colors.secondary}
                        style={[...field, styles.mark]} />
                      <Text variant="small" color={colors.secondary}>{`/ ${decimal(q.max_score)}`}</Text>
                    </View>
                  )
                })}
              </Box>
            </View>
          ))}
          {canMark && (
            <>
              <Text variant="label" color={colors.secondary}>Feedback</Text>
              <TextInput value={model.feedback} onChangeText={(t) => model.setFeedback(t.slice(0, 5000))} multiline accessibilityLabel="Feedback" placeholder="Feedback"
                placeholderTextColor={colors.secondary} style={[...field, styles.area]} />
            </>
          )}
          <View style={styles.actions}>
            {enterPhysical && (
              <>
                <SecondaryButton title={model.busy === 'physical' ? 'Saving…' : 'Save answers'} disabled={!!model.busy || !model.physicalDirty} onPress={() => void run(() => model.savePhysical())} />
                <PrimaryButton title={model.busy === 'confirm' ? 'Confirming…' : 'Confirm received work'} disabled={!!model.busy || (!model.physical.size && !student.physical_draft)}
                  onPress={() => platform.present({
                    style: 'alert', title: 'Confirm received work?', message: 'This becomes the student’s accepted submission. It does not announce a result.',
                    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Confirm', onPress: () => void run(() => model.confirm()) }],
                  })} />
              </>
            )}
            {canMark && <PrimaryButton title={model.busy === 'marks' ? 'Saving…' : 'Save marks'} disabled={!!model.busy || !model.marksDirty || problems.length > 0} onPress={() => void run(() => model.saveMarks())} />}
            {!readOnly && announceable(student) && !model.dirty && (
              <SecondaryButton title={model.busy === 'announce' ? 'Announcing…' : student.publication_state === 'pending_correction' ? 'Announce correction' : 'Announce result'}
                disabled={!!model.busy} onPress={() => platform.present({
                  // An explicit review, even for one student: the result being announced and the official one it corrects.
                  style: 'alert', title: student.publication_state === 'pending_correction' ? 'Announce correction?' : 'Announce result?',
                  message: [student.full_name, scoreLine(student), student.publication ? `Official now ${decimal(student.publication.total)} / ${decimal(student.publication.max_score)}` : null].filter(Boolean).join(' · '),
                  actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Announce', onPress: () => void run(() => model.announce()) }],
                })} />
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  shrink: { flexShrink: 1 },
  list: { paddingHorizontal: 16, paddingTop: 4 },
  head: { gap: 12, marginBottom: 12 },
  footer: { paddingTop: 14 },
  bleed: { marginHorizontal: -16 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  chip: { minHeight: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  shell: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  bar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2 },
  barButton: { minWidth: 140 },
  sheet: { padding: 16, gap: 10 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  part: { gap: 8 },
  question: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, flexWrap: 'wrap' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flex: 1 },
  choice: { minWidth: 44, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, paddingHorizontal: 10 },
  blank: { borderColor: 'transparent' },
  faded: { opacity: 0.45 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 12, minHeight: 44 },
  mark: { width: 76, textAlign: 'center' },
  area: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
  actions: { gap: 10, marginTop: 4 },
})
