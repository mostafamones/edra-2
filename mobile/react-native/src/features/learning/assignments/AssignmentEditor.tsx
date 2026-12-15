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
import { zonedInstant, zonedParts } from '../exams/editor.ts'
import { choiceLetter } from '../exams/present.ts'
import { newPart, newQuestion, PART_LABEL, type AssignmentDraft, type AssignmentEditorModel, type EditorOutcome, type PartKind } from './editor.ts'

type Choice = 'audience' | 'level' | 'track' | 'groups'
const AUDIENCE: Record<AssignmentDraft['audience'], string> = { level: 'Whole grade', program: 'Grade and track', groups: 'Groups' }

/**
 * The web assignment editor on the phone: title, instructions, audience, optional due date (academy time) and
 * ordered parts — Online questions and Answer sheet (choices, one correct) and Essay (uploaded answers, model answer).
 * Save creates the assignment the first time, then saves against the version read; once a recipient has activity or
 * the assignment is closed, structure is locked (the server decides what may still change). Managers close, reopen
 * and archive.
 */
export function AssignmentEditor({ model, structure, manager, onDone, platform }: {
  model: AssignmentEditorModel; structure: GroupsPage | null; manager: boolean; onDone: () => void; platform: Platform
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
  const due0 = model.draft.due_at ? zonedParts(model.draft.due_at, ACADEMY_ZONE) : { date: '', time: '' }
  const [due, setDue] = useState(due0)
  useEffect(() => {
    setDue(model.draft.due_at ? zonedParts(model.draft.due_at, ACADEMY_ZONE) : { date: '', time: '' })
  }, [model.draft.due_at])
  const leave = useRef(() => {})
  leave.current = () => {
    if (!model.dirty) return onDone()
    platform.present({
      style: 'actionSheet', title: 'Discard your changes?', message: 'This assignment has unsaved changes.',
      actions: [{ title: 'Discard changes', role: 'destructive', onPress: onDone }, { title: 'Keep editing', role: 'cancel' }],
    })
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { leave.current(); return true })
    return () => sub.remove()
  }, [])
  const run = (command: () => Promise<EditorOutcome | null>) => void command()
  const doc = model.doc
  const locked = model.structureLocked
  // Once work exists or it is closed, only managers may still save (text details); others see it read-only.
  const readOnly = !!doc && (doc.state === 'archived' || !doc.year_open || (locked && !manager))
  const dueProblem = (due.date || due.time) && !zonedInstant(due.date, due.time, ACADEMY_ZONE) ? 'Enter the due date as YYYY-MM-DD and a 24-hour time.' : null
  const header = (
    <platform.Header title={model.isNew ? 'New assignment' : 'Edit assignment'} leading={{ title: 'Done', onPress: () => leave.current() }}
      trailing={readOnly ? undefined : model.pending
        ? { title: 'Retry', role: 'confirm', busy: !!model.busy, disabled: !!model.busy, onPress: () => run(() => model.retry()) }
        : { title: 'Save', role: 'confirm', busy: model.busy === 'save', disabled: !!model.busy || model.problems.length > 0 || !!dueProblem || (!model.dirty && !model.isNew), onPress: () => run(() => model.save()) }} />
  )
  if (model.state.kind !== 'loaded') {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Notice icon="cloud-off" title={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading assignment" />}
      </View>
    )
  }
  const draft = model.draft
  const edit = model.edit.bind(model)
  const setPart = (key: string, change: (p: AssignmentDraft['parts'][number]) => AssignmentDraft['parts'][number]) =>
    edit((d) => ({ ...d, parts: d.parts.map((p) => (p.key === key ? change(p) : p)) }))
  const setDueParts = (next: { date: string; time: string }) => {
    setDue(next)
    if (!next.date && !next.time) return edit((d) => ({ ...d, due_at: null }))
    const instant = zonedInstant(next.date, next.time, ACADEMY_ZONE)
    if (instant) edit((d) => ({ ...d, due_at: instant }))
  }
  const field = [type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]
  const levels = structure?.levels ?? []
  const tracks = (structure?.tracks ?? []).filter((t) => t.level_id === draft.level_id)
  const groups = structure?.groups ?? []
  const disabled = readOnly || locked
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
          {doc && !doc.ready && !model.dirty && <Notice icon="clock-01" title="Not ready: finish every part’s questions and answers" />}
          {doc && (doc.state === 'archived' || !doc.year_open) && <Notice icon="archive-02" title={doc?.state === 'archived' ? 'This assignment is archived.' : 'This academic year is closed.'} />}
          {locked && <Notice icon="square-lock-02" title={manager ? 'Students have work or the assignment is closed, so its parts and audience can’t change.' : 'Students have work or the assignment is closed. Only managers can change it.'} />}

          <Text variant="label" color={colors.secondary}>Title</Text>
          <TextInput value={draft.title} editable={!readOnly} maxLength={200} onChangeText={(title) => edit((d) => ({ ...d, title }))} accessibilityLabel="Title" placeholder="Title" placeholderTextColor={colors.secondary} style={field} />
          <Text variant="label" color={colors.secondary}>Instructions</Text>
          <TextInput value={draft.instructions} editable={!readOnly} maxLength={10000} multiline onChangeText={(instructions) => edit((d) => ({ ...d, instructions }))} accessibilityLabel="Instructions" placeholder="Instructions" placeholderTextColor={colors.secondary} style={[...field, styles.area]} />
          <Text variant="label" color={colors.secondary}>Due (academy time, optional)</Text>
          <View style={styles.row}>
            <TextInput value={due.date} editable={!readOnly} onChangeText={(date) => setDueParts({ ...due, date })} placeholder="YYYY-MM-DD" placeholderTextColor={colors.secondary} accessibilityLabel="Due date" style={[...field, styles.flex]} />
            <TextInput value={due.time} editable={!readOnly} onChangeText={(time) => setDueParts({ ...due, time })} placeholder="HH:MM" placeholderTextColor={colors.secondary} accessibilityLabel="Due time" style={[...field, styles.time]} />
          </View>
          {dueProblem && <Text variant="small" color={colors.red}>{dueProblem}</Text>}
          <Box>
            <Line title="Audience" detail={AUDIENCE[draft.audience]} onPress={disabled ? undefined : () => setChoice('audience')} />
            {draft.audience !== 'groups' && <Line title="Grade" detail={levels.find((l) => l.id === draft.level_id)?.name ?? 'Choose a grade'} onPress={disabled ? undefined : () => setChoice('level')} />}
            {draft.audience === 'program' && <Line title="Track" detail={(structure?.tracks ?? []).find((t) => t.id === draft.track_id)?.name ?? 'Choose a track'} onPress={disabled || !draft.level_id ? undefined : () => setChoice('track')} />}
            {draft.audience === 'groups' && <Line title="Groups" detail={groups.filter((g) => draft.group_ids.includes(g.id)).map((g) => g.name).join(', ') || 'Choose groups'} onPress={disabled ? undefined : () => setChoice('groups')} />}
          </Box>

          {draft.parts.map((part, pi) => (
            <View key={part.key} style={styles.part}>
              <SectionTitle gap={10} title={`${pi + 1}. ${part.kind ? PART_LABEL[part.kind] : 'Marks only'}`}
                trailing={!disabled && draft.parts.length > 1 ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove part ${pi + 1}`} hitSlop={8} onPress={() => edit((d) => ({ ...d, parts: d.parts.filter((p) => p.key !== part.key) }))}>
                    <FeatureIcon name="delete-02" size={18} color={colors.red} />
                  </Pressable>
                ) : undefined} />
              <TextInput value={part.title} editable={!readOnly} maxLength={200} onChangeText={(title) => setPart(part.key, (p) => ({ ...p, title }))} accessibilityLabel={`Part ${pi + 1} title`} placeholder="Part title" placeholderTextColor={colors.secondary} style={field} />
              {part.kind === null ? <Text variant="small" color={colors.secondary}>{`Out of ${part.max_score}`}</Text> : part.questions.map((q, qi) => (
                <View key={q.key} style={[styles.question, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
                  <View style={styles.line}>
                    <Text variant="callout" style={styles.flex}>{part.kind === 'file_upload' ? `Entry ${qi + 1}` : `Question ${qi + 1}`}</Text>
                    <TextInput value={q.max_score} editable={!disabled} keyboardType="decimal-pad" accessibilityLabel={`Question ${qi + 1} maximum`}
                      onChangeText={(t) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, max_score: t.replace(/[^0-9.]/g, '').slice(0, 7) } : x)) }))}
                      style={[...field, styles.small]} />
                    <Text variant="small" color={colors.secondary}>marks</Text>
                    {!disabled && part.questions.length > 1 && (
                      <Pressable accessibilityRole="button" accessibilityLabel={`Remove question ${qi + 1}`} hitSlop={8} onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.filter((x) => x.key !== q.key) }))}>
                        <FeatureIcon name="cancel-01" size={18} color={colors.secondary} />
                      </Pressable>
                    )}
                  </View>
                  {part.kind !== 'answer_sheet' && (
                    <TextInput value={q.prompt} editable={!disabled} maxLength={2000} multiline accessibilityLabel={`Question ${qi + 1} prompt`} placeholder="Question" placeholderTextColor={colors.secondary}
                      onChangeText={(prompt) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, prompt } : x)) }))} style={[...field, styles.area]} />
                  )}
                  {part.kind === 'file_upload' ? !part.response_mode ? null : (
                    <TextInput value={q.model_answer} editable={!disabled} maxLength={10000} multiline accessibilityLabel={`Entry ${qi + 1} model answer`} placeholder="Model answer" placeholderTextColor={colors.secondary}
                      onChangeText={(model_answer) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, model_answer } : x)) }))} style={[...field, styles.area]} />
                  ) : q.choices.map((c, ci) => (
                    <View key={ci} style={styles.line}>
                      <Pressable accessibilityRole="radio" accessibilityState={{ checked: c.is_correct }} accessibilityLabel={`Choice ${choiceLetter(ci)} is correct`} disabled={disabled} hitSlop={6}
                        onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: x.choices.map((y, yi) => ({ ...y, is_correct: yi === ci })) } : x)) }))}>
                        <FeatureIcon name={c.is_correct ? 'checkmark-circle-02' : 'circle'} size={22} color={c.is_correct ? colors.green : colors.secondary} />
                      </Pressable>
                      <TextInput value={c.label} editable={!disabled} maxLength={500} accessibilityLabel={`Choice ${choiceLetter(ci)}`} placeholder={`Choice ${choiceLetter(ci)}`} placeholderTextColor={colors.secondary}
                        onChangeText={(label) => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: x.choices.map((y, yi) => (yi === ci ? { ...y, label } : y)) } : x)) }))}
                        style={[...field, styles.flex]} />
                      {!disabled && q.choices.length > 2 && (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Remove choice ${choiceLetter(ci)}`} hitSlop={8}
                          onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: x.choices.filter((_, yi) => yi !== ci) } : x)) }))}>
                          <FeatureIcon name="cancel-01" size={16} color={colors.secondary} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                  {part.kind !== 'file_upload' && !disabled && q.choices.length < 10 && (
                    <Pressable accessibilityRole="button" onPress={() => setPart(part.key, (p) => ({ ...p, questions: p.questions.map((x) => (x.key === q.key ? { ...x, choices: [...x.choices, { label: '', is_correct: false }] } : x)) }))}>
                      <Text variant="callout" color={theme.accentText}>Add choice</Text>
                    </Pressable>
                  )}
                </View>
              ))}
              {part.kind !== null && !disabled && <ActionButton title="Add question" onPress={() => setPart(part.key, (p) => ({ ...p, questions: [...p.questions, newQuestion(p.kind as PartKind)] }))} />}
            </View>
          ))}
          {!disabled && (
            <View style={styles.wrap}>
              {(['answer_sheet', 'online_questions', 'file_upload'] as PartKind[]).map((k) => (
                <View key={k} style={styles.third}><SecondaryButton title={`Add ${PART_LABEL[k].toLowerCase()}`} onPress={() => edit((d) => ({ ...d, parts: [...d.parts, newPart(k)] }))} /></View>
              ))}
            </View>
          )}
          {manager && doc && doc.year_open && doc.state !== 'archived' && (
            <Box>
              {doc.state === 'active' && <Line icon="square-lock-02" title="Close assignment" onPress={() => platform.present({
                style: 'alert', title: 'Close this assignment?', message: 'Received work can still be marked and announced; no new physical work.',
                actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Close', onPress: () => run(() => model.lifecycle('close')) }],
              })} />}
              {doc.state === 'closed' && <Line icon="repeat" title="Reopen assignment" onPress={() => run(() => model.lifecycle('reopen'))} />}
              <Line icon="archive-02" title="Archive assignment" danger onPress={() => platform.present({
                style: 'alert', title: 'Archive this assignment?', message: 'Work and results stay; the assignment becomes read-only.',
                actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Archive', role: 'destructive', onPress: () => run(() => model.lifecycle('archive')) }],
              })} />
            </Box>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <platform.Sheet visible={!!choice} detent="large" onDismiss={() => setChoice(null)}>
        {choice && (
          <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
            <platform.Header title={choice === 'audience' ? 'Audience' : choice === 'level' ? 'Grade' : choice === 'track' ? 'Track' : 'Groups'} leading={{ title: 'Done', role: 'confirm', onPress: () => setChoice(null) }} />
            <ScrollView contentContainerStyle={styles.sheet}>
              <Box>
                {choice === 'audience' && (Object.keys(AUDIENCE) as AssignmentDraft['audience'][]).map((a) => (
                  <Line key={a} title={AUDIENCE[a]} trailing={draft.audience === a ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined}
                    onPress={() => { edit((d) => ({ ...d, audience: a, track_id: a === 'program' ? d.track_id : null, group_ids: a === 'groups' ? d.group_ids : [], level_id: a === 'groups' ? null : d.level_id })); setChoice(null) }} />
                ))}
                {choice === 'level' && levels.map((l) => (
                  <Line key={l.id} title={l.name} trailing={draft.level_id === l.id ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined}
                    onPress={() => { edit((d) => ({ ...d, level_id: l.id, track_id: null })); setChoice(null) }} />
                ))}
                {choice === 'track' && tracks.map((t) => (
                  <Line key={t.id} title={t.name} trailing={draft.track_id === t.id ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined}
                    onPress={() => { edit((d) => ({ ...d, track_id: t.id })); setChoice(null) }} />
                ))}
                {choice === 'groups' && groups.map((g) => (
                  <Line key={g.id} title={g.name} detail={[g.level_name, g.track_name].filter(Boolean).join(' · ')}
                    trailing={<FeatureIcon name={draft.group_ids.includes(g.id) ? 'checkmark-square-02' : 'square'} size={22} color={draft.group_ids.includes(g.id) ? theme.accentText : colors.secondary} />}
                    onPress={() => edit((d) => ({ ...d, group_ids: d.group_ids.includes(g.id) ? d.group_ids.filter((x) => x !== g.id) : [...d.group_ids, g.id] }))} />
                ))}
              </Box>
              {choice !== 'audience' && !structure && <Pending label="Loading academy structure" />}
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  third: { flexGrow: 1, flexBasis: 140 },
  sheet: { padding: 16, gap: 10 },
})
