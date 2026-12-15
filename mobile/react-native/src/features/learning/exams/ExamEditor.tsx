import { useEffect, useRef, useState } from 'react'
import { BackHandler, KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, SecondaryButton, Text } from '../../../design/components.tsx'
import { useThemeColors as useColors } from '../../../design/colors.ts'
import { useTheme } from '../../../design/theme.ts'
import { type } from '../../../design/type.ts'
import { FeatureIcon } from '../../../platform/chrome/FeatureIcon.tsx'
import { useModel } from '../../sessions/screens/hooks.ts'
import type { GroupsPage } from '../../teaching/contract.ts'
import { ActionButton, Pending, SectionTitle } from '../../teaching/ui.tsx'
import { ACADEMY_ZONE, Box, Line, type Platform } from '../LessonScreen.tsx'
import { choiceLetter } from './present.ts'
import { newPart, newQuestion, zonedInstant, zonedParts, type EditorOutcome, type ExamDraft, type ExamEditorModel } from './editor.ts'

type Choice = { kind: 'audience' } | { kind: 'level' } | { kind: 'track' } | { kind: 'groups' }
const AUDIENCE: Record<NonNullable<ExamDraft['audience']>, string> = { level: 'Whole grade', program: 'Grade and track', groups: 'Groups' }

/**
 * The web exam editor on the phone: title, instructions, timer and audience; ordered Question Sheet (choices, one
 * correct) and Written Work (marks, model answer) parts. Save creates the exam the first time, then saves against the
 * version read; locks (work started, answers exist) disable what the server would refuse. Managers set the window
 * (academy time) and archive.
 */
export function ExamEditor({ model, structure, manager, onDone, platform }: {
  model: ExamEditorModel; structure: GroupsPage | null; manager: boolean; onDone: () => void; platform: Platform
}) {
  const theme = useTheme()
  const bottom = platform.useBottomInset()
  const colors = useColors()
  useModel(model)
  useEffect(() => {
    if (model.state.kind === 'idle') void model.load()
  }, [model])
  const [choice, setChoice] = useState<Choice | null>(null)
  const outcome = model.outcome
  const exam = model.exam
  const window0 = exam?.opens_at && exam.closes_at ? { opens: zonedParts(exam.opens_at, ACADEMY_ZONE), closes: zonedParts(exam.closes_at, ACADEMY_ZONE) } : null
  const [win, setWin] = useState({ od: window0?.opens.date ?? '', ot: window0?.opens.time ?? '', cd: window0?.closes.date ?? '', ct: window0?.closes.time ?? '' })
  // The fields follow the stored window, including a cleared one.
  useEffect(() => {
    setWin(window0 ? { od: window0.opens.date, ot: window0.opens.time, cd: window0.closes.date, ct: window0.closes.time } : { od: '', ot: '', cd: '', ct: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam?.opens_at, exam?.closes_at])
  const leave = useRef(() => {})
  leave.current = () => {
    if (!model.dirty) return onDone()
    platform.present({
      style: 'actionSheet', title: 'Discard your changes?', message: 'This exam has unsaved changes.',
      actions: [{ title: 'Discard changes', role: 'destructive', onPress: onDone }, { title: 'Keep editing', role: 'cancel' }],
    })
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { leave.current(); return true })
    return () => sub.remove()
  }, [])
  const run = (command: () => Promise<EditorOutcome | null>) => void command()
  const draft = model.draft
  const readOnly = !!exam && (!!exam.archived_at || !exam.year_open)
  const { structure: structureLocked, target: targetLocked } = model.locked
  const header = (
    <platform.Header title={model.isNew ? 'New exam' : 'Edit exam'} leading={{ title: 'Done', onPress: () => leave.current() }}
      trailing={readOnly ? undefined : model.pending
        ? { title: 'Retry', role: 'confirm', busy: !!model.busy, disabled: !!model.busy, onPress: () => run(() => model.retry()) }
        : { title: 'Save', role: 'confirm', busy: model.busy === 'save', disabled: !!model.busy || model.problems.length > 0 || (!model.dirty && !model.isNew), onPress: () => run(() => model.save()) }} />
  )
  if (model.state.kind !== 'loaded') {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Notice icon="cloud-off" title={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading exam" />}
      </View>
    )
  }
  const field = [type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]
  const edit = model.edit.bind(model)
  const setPart = (key: string, change: (p: ExamDraft['parts'][number]) => ExamDraft['parts'][number]) =>
    edit((d) => ({ ...d, parts: d.parts.map((p) => (p.key === key ? change(p) : p)) }))
  const levels = structure?.levels ?? []
  const tracks = (structure?.tracks ?? []).filter((t) => t.level_id === draft.level_id)
  const groups = structure?.groups ?? []
  const levelName = levels.find((l) => l.id === draft.level_id)?.name
  const trackName = (structure?.tracks ?? []).find((t) => t.id === draft.track_id)?.name
  const groupNames = groups.filter((g) => draft.group_ids.includes(g.id)).map((g) => g.name)
  const opensAt = zonedInstant(win.od, win.ot, ACADEMY_ZONE)
  const closesAt = zonedInstant(win.cd, win.ct, ACADEMY_ZONE)
  const windowValid = !!opensAt && !!closesAt && Date.parse(opensAt) < Date.parse(closesAt)
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <KeyboardAvoidingView style={styles.fill} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]} keyboardShouldPersistTaps="handled">
          {outcome && !outcome.ok && <Notice icon="alert-02" tone="warning" title={outcome.message}
            detail={outcome.conflict && model.dirty ? 'Reloading keeps your unsaved edits on top of the latest version.' : undefined}
            action={outcome.conflict ? 'Reload latest' : outcome.uncertain && model.pending ? 'Retry' : undefined}
            onAction={outcome.conflict ? () => void model.rebase() : outcome.uncertain ? () => run(() => model.retry()) : undefined} />}
          {model.problems.length > 0 && model.dirty && <Notice icon="alert-02" tone="warning" title={model.problems[0]!} />}
          {exam && !exam.ready && !model.dirty && <Notice icon="clock-01" title={`Not ready: ${exam.issues.length} ${exam.issues.length === 1 ? 'item' : 'items'} to finish`} />}
          {readOnly && <Notice icon="archive-02" title={exam?.archived_at ? 'This exam is archived.' : 'This academic year is closed.'} />}
          {structureLocked && !readOnly && <Notice icon="square-lock-02" title="Answers or marks exist, so parts, questions, choices and marks can’t change." />}

          <Text variant="label" color={colors.secondary}>Title</Text>
          <TextInput value={draft.title} editable={!readOnly} maxLength={200} onChangeText={(title) => edit((d) => ({ ...d, title }))} accessibilityLabel="Title" placeholder="Title" placeholderTextColor={colors.secondary} style={field} />
          <Text variant="label" color={colors.secondary}>Instructions</Text>
          <TextInput value={draft.instructions} editable={!readOnly} maxLength={10000} multiline onChangeText={(instructions) => edit((d) => ({ ...d, instructions }))} accessibilityLabel="Instructions" placeholder="Instructions" placeholderTextColor={colors.secondary} style={[...field, styles.area]} />
          <Text variant="label" color={colors.secondary}>Timer (minutes)</Text>
          <TextInput value={draft.time_limit_minutes === null ? '' : String(draft.time_limit_minutes)} editable={!readOnly && !targetLocked} keyboardType="number-pad" accessibilityLabel="Timer in minutes"
            placeholder="Minutes" placeholderTextColor={colors.secondary} style={field}
            onChangeText={(t) => { const n = t.replace(/[^0-9]/g, '').slice(0, 3); edit((d) => ({ ...d, time_limit_minutes: n ? Number(n) : null })) }} />
          <Box>
            <Line title="Audience" detail={draft.audience ? AUDIENCE[draft.audience] : 'Choose who the exam is for'} onPress={readOnly || targetLocked ? undefined : () => setChoice({ kind: 'audience' })} />
            {(draft.audience === 'level' || draft.audience === 'program') && <Line title="Grade" detail={levelName ?? 'Choose a grade'} onPress={readOnly || targetLocked ? undefined : () => setChoice({ kind: 'level' })} />}
            {draft.audience === 'program' && <Line title="Track" detail={trackName ?? 'Choose a track'} onPress={readOnly || targetLocked || !draft.level_id ? undefined : () => setChoice({ kind: 'track' })} />}
            {draft.audience === 'groups' && <Line title="Groups" detail={groupNames.length ? groupNames.join(', ') : 'Choose groups'} onPress={readOnly || targetLocked ? undefined : () => setChoice({ kind: 'groups' })} />}
          </Box>

          {draft.parts.map((part, pi) => (
            <View key={part.key} style={styles.part}>
              <SectionTitle gap={10} title={`${pi + 1}. ${part.kind === 'question_sheet' ? 'Question Sheet' : 'Written Work'}`}
                trailing={!readOnly && !structureLocked ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove part ${pi + 1}`} hitSlop={8} onPress={() => edit((d) => ({ ...d, parts: d.parts.filter((p) => p.key !== part.key) }))}>
                    <FeatureIcon name="delete-02" size={18} color={colors.red} />
                  </Pressable>
                ) : undefined} />
              <TextInput value={part.title} editable={!readOnly && !structureLocked} maxLength={200} onChangeText={(title) => setPart(part.key, (p) => ({ ...p, title }))} accessibilityLabel={`Part ${pi + 1} title`} placeholder="Part title" placeholderTextColor={colors.secondary} style={field} />
              {part.questions.map((q, qi) => (
                <View key={q.key} style={[styles.question, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
                  <View style={styles.line}>
                    <Text variant="callout" style={styles.flex}>{`Question ${qi + 1}`}</Text>
                    <TextInput value={q.max_score} editable={!readOnly && !structureLocked} keyboardType="decimal-pad" accessibilityLabel={`Question ${qi + 1} marks`}
                      onChangeText={(t) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, max_score: t.replace(/[^0-9.]/g, '').slice(0, 7) } : x)) }))}
                      style={[...field, styles.small]} />
                    <Text variant="small" color={colors.secondary}>marks</Text>
                    {!readOnly && !structureLocked && (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Remove question ${qi + 1}`} hitSlop={8} onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.filter((x) => x.key !== q.key) }))}>
                        <FeatureIcon name="cancel-01" size={18} color={colors.secondary} />
                      </Pressable>
                    )}
                  </View>
                  <TextInput value={q.prompt} editable={!readOnly && !structureLocked} maxLength={5000} multiline accessibilityLabel={`Question ${qi + 1} prompt`} placeholder="Question" placeholderTextColor={colors.secondary}
                    onChangeText={(prompt) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, prompt } : x)) }))} style={[...field, styles.area]} />
                  {part.kind === 'question_sheet' ? q.choices.map((c, ci) => (
                    <View key={ci} style={styles.line}>
                      <Pressable accessibilityRole="radio" accessibilityState={{ checked: c.is_correct }} accessibilityLabel={`Choice ${choiceLetter(ci)} is correct`} disabled={readOnly || structureLocked} hitSlop={6}
                        onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: x.choices.map((y, yi) => ({ ...y, is_correct: yi === ci })) } : x)) }))}>
                        <FeatureIcon name={c.is_correct ? 'checkmark-circle-02' : 'circle'} size={22} color={c.is_correct ? colors.green : colors.secondary} />
                      </Pressable>
                      <TextInput value={c.label} editable={!readOnly && !structureLocked} maxLength={1000} accessibilityLabel={`Choice ${choiceLetter(ci)}`} placeholder={`Choice ${choiceLetter(ci)}`} placeholderTextColor={colors.secondary}
                        onChangeText={(label) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: x.choices.map((y, yi) => (yi === ci ? { ...y, label } : y)) } : x)) }))}
                        style={[...field, styles.flex]} />
                      {!readOnly && !structureLocked && q.choices.length > 2 && (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Remove choice ${choiceLetter(ci)}`} hitSlop={8}
                          onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: x.choices.filter((_, yi) => yi !== ci) } : x)) }))}>
                          <FeatureIcon name="cancel-01" size={16} color={colors.secondary} />
                        </Pressable>
                      )}
                    </View>
                  )) : (
                    <TextInput value={q.model_answer} editable={!readOnly && !structureLocked} maxLength={10000} multiline accessibilityLabel={`Question ${qi + 1} model answer`} placeholder="Model answer" placeholderTextColor={colors.secondary}
                      onChangeText={(model_answer) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, model_answer } : x)) }))} style={[...field, styles.area]} />
                  )}
                  {part.kind === 'question_sheet' && !readOnly && !structureLocked && q.choices.length < 10 && (
                    <Pressable accessibilityRole="button" onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: [...x.choices, { label: '', is_correct: false }] } : x)) }))}>
                      <Text variant="callout" color={theme.accentText}>Add choice</Text>
                    </Pressable>
                  )}
                </View>
              ))}
              {!readOnly && !structureLocked && <ActionButton title="Add question" onPress={() => setPart(part.key, (p) => ({ ...p, questions: [...p.questions, newQuestion(p.kind)] }))} />}
            </View>
          ))}
          {!readOnly && !structureLocked && (
            <View style={styles.row}>
              <View style={styles.flex}><SecondaryButton title="Add Question Sheet" onPress={() => edit((d) => ({ ...d, parts: [...d.parts, newPart('question_sheet')] }))} /></View>
              <View style={styles.flex}><SecondaryButton title="Add Written Work" onPress={() => edit((d) => ({ ...d, parts: [...d.parts, newPart('written_work')] }))} /></View>
            </View>
          )}

          {manager && exam && !readOnly && (
            <>
              <SectionTitle gap={14} title="Window" />
              <View style={styles.row}>
                <TextInput value={win.od} onChangeText={(od) => setWin((w) => ({ ...w, od }))} placeholder="Opens YYYY-MM-DD" placeholderTextColor={colors.secondary} accessibilityLabel="Opening date" style={[...field, styles.flex]} />
                <TextInput value={win.ot} onChangeText={(ot) => setWin((w) => ({ ...w, ot }))} placeholder="HH:MM" placeholderTextColor={colors.secondary} accessibilityLabel="Opening time" style={[...field, styles.time]} />
              </View>
              <View style={styles.row}>
                <TextInput value={win.cd} onChangeText={(cd) => setWin((w) => ({ ...w, cd }))} placeholder="Closes YYYY-MM-DD" placeholderTextColor={colors.secondary} accessibilityLabel="Closing date" style={[...field, styles.flex]} />
                <TextInput value={win.ct} onChangeText={(ct) => setWin((w) => ({ ...w, ct }))} placeholder="HH:MM" placeholderTextColor={colors.secondary} accessibilityLabel="Closing time" style={[...field, styles.time]} />
              </View>
              {(win.od || win.cd) && !windowValid && <Text variant="small" color={colors.red}>Enter an opening before the closing, as dates and 24-hour times.</Text>}
              <View style={styles.row}>
                <View style={styles.flex}><SecondaryButton title={model.busy === 'window' ? 'Saving…' : 'Save window'} disabled={!windowValid || !!model.busy || model.dirty} onPress={() => run(() => model.setWindow(opensAt, closesAt))} /></View>
                {window0 && exam.phase !== 'open' && <View style={styles.flex}><SecondaryButton title="Clear window" disabled={!!model.busy || model.dirty} onPress={() => run(() => model.setWindow(null, null))} /></View>}
              </View>
              <Box>
                <Line icon="archive-02" title="Archive exam" danger onPress={() => platform.present({
                  style: 'alert', title: 'Archive this exam?', message: 'Work and results stay; the exam becomes read-only.',
                  actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Archive', role: 'destructive', onPress: () => run(() => model.archive()) }],
                })} />
              </Box>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <platform.Sheet visible={!!choice} detent="large" onDismiss={() => setChoice(null)}>
        {choice && (
          <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
            <platform.Header title={choice.kind === 'audience' ? 'Audience' : choice.kind === 'level' ? 'Grade' : choice.kind === 'track' ? 'Track' : 'Groups'}
              leading={{ title: 'Done', role: 'confirm', onPress: () => setChoice(null) }} />
            <ScrollView contentContainerStyle={styles.sheet}>
              <Box>
                {choice.kind === 'audience' && (Object.keys(AUDIENCE) as NonNullable<ExamDraft['audience']>[]).map((a) => (
                  <Line key={a} title={AUDIENCE[a]} trailing={draft.audience === a ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined}
                    onPress={() => { edit((d) => ({ ...d, audience: a, track_id: a === 'program' ? d.track_id : null, group_ids: a === 'groups' ? d.group_ids : [], level_id: a === 'groups' ? null : d.level_id })); setChoice(null) }} />
                ))}
                {choice.kind === 'level' && levels.map((l) => (
                  <Line key={l.id} title={l.name} trailing={draft.level_id === l.id ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined}
                    onPress={() => { edit((d) => ({ ...d, level_id: l.id, track_id: null })); setChoice(null) }} />
                ))}
                {choice.kind === 'track' && tracks.map((t) => (
                  <Line key={t.id} title={t.name} trailing={draft.track_id === t.id ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined}
                    onPress={() => { edit((d) => ({ ...d, track_id: t.id })); setChoice(null) }} />
                ))}
                {choice.kind === 'groups' && groups.map((g) => (
                  <Line key={g.id} title={g.name} detail={[g.level_name, g.track_name].filter(Boolean).join(' · ')}
                    trailing={<FeatureIcon name={draft.group_ids.includes(g.id) ? 'checkmark-square-02' : 'square'} size={22} color={draft.group_ids.includes(g.id) ? theme.accentText : colors.secondary} />}
                    onPress={() => edit((d) => ({ ...d, group_ids: d.group_ids.includes(g.id) ? d.group_ids.filter((x) => x !== g.id) : [...d.group_ids, g.id] }))} />
                ))}
              </Box>
              {(choice.kind !== 'audience' && !structure) && <Pending label="Loading academy structure" />}
            </ScrollView>
          </View>
        )}
      </platform.Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 46 },
  area: { minHeight: 80, paddingTop: 12, textAlignVertical: 'top' },
  small: { width: 72, textAlign: 'center' },
  time: { width: 92, textAlign: 'center' },
  part: { gap: 8, marginTop: 8 },
  question: { gap: 8, padding: 12, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  sheet: { padding: 16, gap: 10 },
})
