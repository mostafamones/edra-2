import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { AppState, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextStyle } from 'react-native'
import { useThemeColors } from '../../design/colors.ts'
import { Card as Surface, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useKeyboardInset } from '../../platform/chrome/useKeyboardInset.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE, sheetBottomEdge } from '../../platform/chrome/scrollEdgeLayout.ts'
import { choiceLetter, isWrittenWork, markFor, studentStatus, takesAnswers, takesTotal, type Question } from './api.ts'
import { MODE_TITLES, NOT_ENTERED, type Entry, type Quick } from './marking.ts'
import type { MarkingSurface } from './surface.ts'
import { systemConfirm, type AssessmentPlatform, type BarItem, type IconName } from './platform.ts'
import { displayScore } from './score.ts'
import { useModel } from './ui.tsx'
import { enteredText, leaveTitle, questionRange, replaceMessage, showsQuickBar, translucent } from './views.ts'
import type { NoteSeed } from '../notes/contract.ts'
import type { NoteRecord } from '../records/contract.ts'

/** Renders the note composer over this sheet (a full-screen cover presented from the sheet), open while `seed` is set. */
export type NoteSheetRenderer = (seed: NoteSeed | null, close: () => void) => ReactNode

const FAST_FIELD = 'fast'
const PAGE_SIZE = 5
const QUICK_BAR_EDGE = 66

/**
 * Full-height marking sheet for one student (MarkingSheet.swift): part, By question / Fast mark, entry,
 * feedback, Save. The shortcut chips sit in a bottom bar that stays above the keyboard.
 */
export function MarkingSheet({ model, platform, onClose, noteSheet, noteRecord, assessmentTitle }: {
  model: MarkingSurface; platform: AssessmentPlatform; onClose: () => void
  /** Add note starts a note about this student with `noteRecord` attached; the draft marks stay as they are. */
  noteSheet?: NoteSheetRenderer; noteRecord?: NoteRecord
  /** The assignment or exam, under the student's name (the sheet title). */
  assessmentTitle?: string
}) {
  useModel(model)
  const [noteSeed, setNoteSeed] = useState<NoteSeed | null>(null)
  const theme = useTheme()
  const confirm = platform.confirm ?? systemConfirm
  const [focus, setFocus] = useState<string | null>(null)
  // Feedback stays out of the way until asked for, or when the student already has some.
  const [showFeedback, setShowFeedback] = useState(() => model.feedback !== '')
  // An exam's sheet reads its work first: feedback saved earlier appears once it arrives.
  useEffect(() => { if (model.feedback !== '') setShowFeedback(true) }, [model.feedback !== ''])
  const inputs = useRef(new Map<string, ComponentRef<typeof TextInput>>())
  const body = useRef<ComponentRef<typeof View>>(null)
  const keyboard = useKeyboardInset(body)

  const requestSave = () => {
    if (model.needsReplaceConfirmation) {
      confirm({
        title: 'Replace saved marks?',
        message: replaceMessage(model.replacements),
        actions: [{ title: 'Replace and save', onPress: () => void model.save() }, { title: 'Keep editing', role: 'cancel' }],
      })
    } else void model.save()
  }
  const close = () => {
    // An in-flight save or work status must answer first: closing (or Discard) can't drop it.
    if (model.isBusy) return
    if (!model.needsLeaveConfirmation) return onClose()
    if (model.isWorkUncertain) {
      // No marks are unsaved here (work changes only with nothing unsaved): Retry repeats the same request, or the
      // sheet closes deliberately without confirmation and the list is reread.
      return confirm({
        title: 'Work status not confirmed',
        actions: [
          { title: 'Retry', onPress: () => void model.retryWork() },
          {
            title: 'Close without confirming',
            role: 'destructive',
            onPress: () => {
              if (model.isBusy) return
              model.discard()
              onClose()
            },
          },
          { title: 'Keep open', role: 'cancel' },
        ],
      })
    }
    confirm({
      title: leaveTitle(model.student.fullName),
      actions: [
        { title: 'Save', disabled: !model.canRequestSave, onPress: requestSave },
        {
          title: 'Discard',
          role: 'destructive',
          onPress: () => {
            // The dialog may outlive a save started meanwhile (Save, foreground retry).
            if (model.isBusy) return
            model.discard()
            onClose()
          },
        },
        { title: 'Keep editing', role: 'cancel' },
      ],
    })
  }

  // Back in the foreground: settle an unacknowledged save before anything else.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void model.resumed()
    })
    return () => sub.remove()
  }, [model])
  // A shortcut that moves the current Written Work question moves the keyboard with it.
  const current = model.currentQuestion?.id
  const written = isWrittenWork(model.part)
  useEffect(() => {
    if (focus !== null && focus !== FAST_FIELD && written && current !== undefined && focus !== current) inputs.current.get(current)?.focus()
    // Only a question change moves focus; typing into another field must not.
  }, [current])

  const focusProps = (id: string) => ({
    onFocus: () => setFocus(id),
    onBlur: () => setFocus((f) => (f === id ? null : f)),
  })

  const leading: BarItem = { kind: 'icon', icon: 'cancel-01', label: 'Close', disabled: model.isBusy, onPress: close }
  const trailing: BarItem = model.isBusy
    ? { kind: 'progress' }
    : model.isWorkUncertain
      ? { kind: 'text', title: 'Retry', prominent: true, onPress: () => void model.retryWork() }
      : model.needsLeaveConfirmation
      ? { kind: 'text', title: model.isUncertain ? 'Retry' : 'Save', prominent: true, disabled: !model.canRequestSave, onPress: requestSave }
      : // Nothing unsaved: finish with this student.
        { kind: 'text', title: 'Done', prominent: true, onPress: onClose }

  const part = model.part
  const announceSelf = model.announceSelf
  const quickBar = showsQuickBar(focus !== null, model.mode, part)
  return (
    <platform.NavigationBar title="Marking" leading={leading} trailing={trailing}>
      <View ref={body} style={[styles.fill, { backgroundColor: theme.card, paddingBottom: keyboard }]}>
        <ScrollView style={styles.fill} contentContainerStyle={[styles.content, quickBar && styles.underQuickBar]} keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'} keyboardShouldPersistTaps="handled">
          {/* The student is the linked record under the short sheet title. */}
          <SheetIdentity title="Marking" name={model.student.fullName}
            detail={[assessmentTitle, model.student.studentCode].filter(Boolean).join(' · ')} />
          <Header model={model} />
          <Work model={model} confirm={confirm} />
          {model.saveState.status === 'conflict' && <Conflict model={model} />}
          {model.modes.length > 1 && (
            <platform.Segmented
              accessibilityLabel="Entry"
              values={model.modes.map((m) => MODE_TITLES[m])}
              selectedIndex={model.modes.indexOf(model.mode)}
              onChange={(i) => {
                const mode = model.modes[i]
                if (mode) model.selectMode(mode)
              }}
            />
          )}
          {model.mode === 'byQuestion' && part && takesAnswers(part) ? (
            <Questions model={model} inputs={inputs.current} focusProps={focusProps} />
          ) : part && takesTotal(part) ? (
            <FastMark model={model} focusProps={focusProps} />
          ) : null}
          {showFeedback ? (
            <Card>
              <View style={styles.between}>
                <CardTitle title="Feedback" />
                {model.canEditFeedback && (
                  // Removing clears the text; a saved feedback is removed on the next Save.
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove feedback"
                    hitSlop={12}
                    onPress={() => {
                      model.setFeedback('')
                      setShowFeedback(false)
                    }}
                  >
                    <platform.Icon name="cancel-01" size={16} color={theme.muted} />
                  </Pressable>
                )}
              </View>
              <TextInput
                style={[type.field, styles.feedback, { color: theme.text }]}
                placeholder="Feedback"
                placeholderTextColor={theme.muted}
                value={model.feedback}
                onChangeText={(t) => model.setFeedback(t)}
                editable={model.canEditFeedback}
                multiline
                accessibilityLabel="Feedback"
              />
            </Card>
          ) : null}
          {(!showFeedback && model.canEditFeedback) || noteSheet || announceSelf ? (
            <View style={styles.links}>
              {announceSelf && (
                <LinkButton title={announceSelf.busy ? 'Announcing…' : announceSelf.title} disabled={announceSelf.busy || model.hasChanges}
                  onPress={() => confirm({ title: `${announceSelf.title}?`, message: announceSelf.message, actions: [{ title: 'Announce', onPress: () => void announceSelf.run() }, { title: 'Cancel', role: 'cancel' }] })} />
              )}
              {!showFeedback && model.canEditFeedback && <LinkButton title="Add feedback" onPress={() => setShowFeedback(true)} />}
              {noteSheet && (
                <LinkButton title="Add note"
                  onPress={() => setNoteSeed({ kind: 'student', student: { id: model.student.id, name: model.student.fullName }, records: noteRecord ? [noteRecord] : [] })} />
              )}
            </View>
          ) : null}
          <Status model={model} />
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        {quickBar && <ScrollEdge edge="bottom" height={sheetBottomEdge(0, QUICK_BAR_EDGE)} />}
        {quickBar && <QuickBar model={model} platform={platform} />}
      </View>
      {noteSheet?.(noteSeed, () => setNoteSeed(null))}
    </platform.NavigationBar>
  )
}

type FocusProps = (id: string) => { onFocus: () => void; onBlur: () => void }

/** The sheet's colors on the design theme: tones for verdicts and warnings beside the web-derived surface tokens. */
function useMarkingColors() {
  const theme = useTheme()
  const named = useThemeColors()
  return { ...theme, warning: named.orange, onFill: theme.dark ? '#000000' : theme.onAccent }
}

const digits: TextStyle = { fontVariant: ['tabular-nums'] }

/** A raised group of the sheet (the design `Card`), padded, its children spaced. */
function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Surface padded style={styles.card}>
      {title !== undefined && <CardTitle title={title} />}
      {children}
    </Surface>
  )
}

function CardTitle({ title }: { title: string }) {
  const colors = useMarkingColors()
  return <Text variant="label" color={colors.muted} accessibilityRole="header" style={styles.cardTitle}>{title}</Text>
}

/** An accent text action. */
function LinkButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const colors = useMarkingColors()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={8}>
      {({ pressed }) => <Text variant="button" color={colors.accentText} style={{ opacity: disabled ? 0.4 : pressed ? 0.5 : 1 }}>{title}</Text>}
    </Pressable>
  )
}

/** A pill button: `prominent` is the Edra green primary, otherwise filled; `small` for the pager. */
function PillButton({ title, onPress, prominent, disabled, small }: { title: string; onPress: () => void; prominent?: boolean; disabled?: boolean; small?: boolean }) {
  const colors = useMarkingColors()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [small ? styles.pillSmall : styles.pill, { backgroundColor: prominent ? colors.accent : colors.fill, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}>
      <Text variant={small ? 'small' : 'button'} color={prominent ? colors.onFill : colors.accentText} style={small ? styles.medium : undefined}>{title}</Text>
    </Pressable>
  )
}

/**
 * The scores at a glance: the student's total as the headline number, then a card per part (when there are several)
 * that selects it. The student and the assessment are named above, under the sheet title.
 */
function Header({ model }: { model: MarkingSurface }) {
  const colors = useMarkingColors()
  const { student } = model
  const total = `${displayScore(student.total)} of ${displayScore(model.assignment.maxScore)}`
  return (
    <Card>
      <View style={styles.totalLine} accessible accessibilityLabel={`Total, ${total}`}>
        <Text variant="label" color={colors.muted} style={styles.cardTitle}>Total</Text>
        <Text variant="number" style={digits}>
          {displayScore(student.total)}
          <Text variant="section" color={colors.muted} style={digits}>{` / ${displayScore(model.assignment.maxScore)}`}</Text>
        </Text>
      </View>
      {model.assignment.parts.length > 1 && <PartChips model={model} />}
      {student.publication !== null && student.publicationState === 'pending_correction' && (
        <Text variant="small" color={colors.warning}>{`Official result ${displayScore(student.publication.total)} until the correction is announced`}</Text>
      )}
    </Card>
  )
}

/** The student's work status, changed deliberately through a menu of the statuses the domain allows now. */
function Work({ model, confirm }: { model: MarkingSurface; confirm: NonNullable<AssessmentPlatform['confirm']> }) {
  const colors = useMarkingColors()
  const title = model.workTitle
  const options = model.workOptions
  const saving = model.workState.status === 'saving'
  const change = () => confirm({
    title: 'Work',
    message: model.hasChanges ? 'Save or discard your marks first.' : undefined,
    actions: [
      ...options.map((o) => ({ title: o.title, disabled: o.disabled || !model.canRecordWork, onPress: () => void model.recordWork(o.status) })),
      { title: 'Cancel', role: 'cancel' as const },
    ],
  })
  return (
    <Surface style={[styles.row, styles.between]}>
      <View style={[styles.between, styles.flex]} accessible={options.length === 0} accessibilityLabel={`Work, ${title}`}>
        <Text variant="body">Work</Text>
        <View style={styles.workValue}>
          <Text variant="body" color={colors.muted} numberOfLines={1} style={styles.shrink}>{saving ? 'Saving…' : title}</Text>
          {options.length > 0 && <LinkButton title="Change" disabled={saving || model.workState.status === 'uncertain'} onPress={change} />}
        </View>
      </View>
    </Surface>
  )
}

function Conflict({ model }: { model: MarkingSurface }) {
  const colors = useMarkingColors()
  if (model.saveState.status !== 'conflict') return null
  const { current } = model.saveState
  const max = model.assignment.maxScore
  const labeled = (label: string, value: string, key?: string) => (
    <View key={key} style={styles.between} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text variant="body">{label}</Text>
      <Text variant="body" color={colors.muted} style={digits}>{value}</Text>
    </View>
  )
  return (
    <View accessibilityLiveRegion="polite" style={[styles.conflict, { borderColor: colors.warning, backgroundColor: colors.card }]}>
      <Text variant="title" color={colors.warning} accessibilityRole="header">Changed on another device</Text>
      {labeled('Current total', `${displayScore(current.total)} / ${displayScore(max)}`)}
      {labeled('Current status', studentStatus(current))}
      {model.assignment.parts.map((p) => {
        const mark = markFor(current, p.id)
        return labeled(p.title, mark ? displayScore(mark.score) : 'Not marked', p.id)
      })}
      <View style={styles.conflictButtons}>
        <PillButton title="Use current work" onPress={() => model.useLatest()} />
        <PillButton prominent title="Keep my changes" onPress={() => model.reapply()} />
      </View>
      <Text variant="caption" color={colors.muted}>Your entries are kept until you choose.</Text>
    </View>
  )
}

function PartChips({ model }: { model: MarkingSurface }) {
  const colors = useMarkingColors()
  return (
    // The cards stretch to one height when large text wraps a title.
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {model.assignment.parts.map((p) => {
        const selected = p.id === model.partId
        const score = model.partScore(p.id)
        const text = selected ? colors.onFill : colors.text
        const value = `${score !== null ? displayScore(score) : '–'} / ${displayScore(p.maxScore)}`
        return (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={`${p.title}, ${value}`}
            accessibilityState={{ selected }}
            onPress={() => model.selectPart(p.id)}
            style={({ pressed }) => [styles.partChip, { backgroundColor: selected ? colors.accent : colors.fill, opacity: pressed ? 0.8 : 1 }]}
          >
            <Text variant="callout" color={text} numberOfLines={1}>{p.title}</Text>
            <Text variant="caption" color={text} style={[digits, styles.dim]}>{value}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

function Questions({ model, inputs, focusProps }: { model: MarkingSurface; inputs: Map<string, ComponentRef<typeof TextInput>>; focusProps: FocusProps }) {
  const colors = useMarkingColors()
  const written = isWrittenWork(model.part)
  return (
    <Card>
      <View style={styles.between}>
        <CardTitle title={questionRange(model.page, PAGE_SIZE, model.pageQuestions.length, model.questions.length)} />
        <Text variant="caption" color={colors.muted} style={digits}>
          {enteredText(model.enteredCount, model.questions.length, model.draftWrittenTotal, model.part?.maxScore)}
        </Text>
      </View>
      {model.pageQuestions.map((q, i) => (
        <View key={q.id}>
          {i > 0 && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
          {written ? <WrittenRow model={model} question={q} inputs={inputs} focusProps={focusProps} /> : <ChoiceRow model={model} question={q} />}
        </View>
      ))}
      {model.pageCount > 1 && (
        <View style={styles.between}>
          <PillButton small title="Previous page" disabled={model.page === 0} onPress={() => model.goToPage(model.page - 1)} />
          <Text variant="caption" color={colors.muted} style={digits}>{`Page ${model.page + 1} of ${model.pageCount}`}</Text>
          <PillButton small title="Next page" disabled={model.page >= model.pageCount - 1} onPress={() => model.goToPage(model.page + 1)} />
        </View>
      )}
    </Card>
  )
}

/** `verdict`: true/false colours a selected chip accent/red from the answer key; null is a neutral selection. */
function AnswerChip(props: { title: string; selected: boolean; verdict: boolean | null; label: string; disabled: boolean; onPress: () => void }) {
  const colors = useMarkingColors()
  // No answer key sent: a neutral selection that doesn't imply right or wrong.
  const fill = !props.selected ? colors.fill : props.verdict === null ? colors.text : props.verdict ? colors.accent : colors.danger
  const ink = !props.selected ? colors.text : props.verdict === null ? colors.canvas : props.verdict ? colors.onFill : '#FFFFFF'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: props.selected, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [styles.answerChip, props.title.length > 1 && styles.answerChipWide, { backgroundColor: fill, opacity: pressed ? 0.8 : 1 }]}
    >
      <Text variant="button" color={ink}>{props.title}</Text>
    </Pressable>
  )
}

function ChoiceRow({ model, question }: { model: MarkingSurface; question: Question }) {
  const entry = model.entry(question.id)
  // Only a key the server sent can mark an answer right or wrong.
  const hasKey = question.choices.some((c) => c.isCorrect === true)
  const isChoice = (id: string | null) => entry.kind === 'choice' && entry.choiceId === id
  // Tapping the selected chip again returns the question to not entered.
  const pick = (id: string | null) => model.setEntry(question.id, isChoice(id) ? NOT_ENTERED : { kind: 'choice', choiceId: id })
  // Excluded questions keep their saved answer, faded, and are never entered.
  const disabled = !model.canEdit || question.excluded
  return (
    <View style={[styles.choiceRow, question.excluded && styles.faded]}>
      <Text variant="title" style={[digits, styles.choicePosition]} accessibilityLabel={`Question ${question.position}${question.excluded ? ', excluded' : ''}`}>{String(question.position)}</Text>
      {/* Wraps only when the choices don't fit one line (many letters, large text). */}
      <View style={styles.wrap}>
        {question.choices.map((c) => (
          <AnswerChip
            key={c.id}
            title={choiceLetter(c)}
            selected={isChoice(c.id)}
            verdict={hasKey ? c.isCorrect === true : null}
            label={`Question ${question.position}, choice ${choiceLetter(c)}`}
            disabled={disabled}
            onPress={() => pick(c.id)}
          />
        ))}
        <AnswerChip title="—" selected={isChoice(null)} verdict={null} label={`Question ${question.position}, blank`} disabled={disabled} onPress={() => pick(null)} />
      </View>
    </View>
  )
}

function WrittenRow({ model, question, inputs, focusProps }: { model: MarkingSurface; question: Question; inputs: Map<string, ComponentRef<typeof TextInput>>; focusProps: FocusProps }) {
  const colors = useMarkingColors()
  const index = model.questions.findIndex((q) => q.id === question.id)
  const entry: Entry = model.entry(question.id)
  const focus = focusProps(question.id)
  return (
    <View style={[styles.writtenRow, question.excluded && styles.faded]}>
      <Text variant="title" style={[digits, styles.writtenPosition]}>{String(question.position)}</Text>
      <TextInput
        ref={(r) => {
          if (r) inputs.set(question.id, r)
          else inputs.delete(question.id)
        }}
        style={[type.field, digits, styles.input, styles.right, { color: colors.text, backgroundColor: colors.fill, borderColor: colors.accent, borderWidth: model.questionIndex === index ? 2 : 0 }]}
        placeholder="Mark"
        placeholderTextColor={colors.muted}
        keyboardType="decimal-pad"
        value={entry.kind === 'score' ? entry.text : ''}
        onChangeText={(t) => model.setEntry(question.id, t === '' ? NOT_ENTERED : { kind: 'score', text: t })}
        editable={model.canEdit && !question.excluded}
        accessibilityLabel={`Question ${question.position} mark${question.excluded ? ', excluded' : ''}`}
        onFocus={() => {
          focus.onFocus()
          model.goToQuestion(index)
        }}
        onBlur={focus.onBlur}
      />
      <Text variant="body" color={colors.muted} style={[digits, styles.max]}>{`/ ${displayScore(question.maxScore)}`}</Text>
    </View>
  )
}

function FastMark({ model, focusProps }: { model: MarkingSurface; focusProps: FocusProps }) {
  const colors = useMarkingColors()
  const total = model.total
  return (
    <Card title="Part mark">
      <View style={styles.fastRow}>
        <TextInput
          style={[type.number, digits, styles.input, styles.fastInput, { color: colors.text, backgroundColor: colors.fill }]}
          placeholder="Mark"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
          value={total.text}
          onChangeText={(text) => model.setTotal({ ...model.total, text })}
          editable={model.canEdit}
          accessibilityLabel={`${model.part?.title ?? 'Part'} mark`}
          {...focusProps(FAST_FIELD)}
        />
        <Text variant="section" color={colors.muted} style={digits}>{`/ ${displayScore(model.part?.maxScore)}`}</Text>
      </View>
      {model.needsRemark && (
        <Text variant="small" color={colors.warning}>
          {`The maximum changed after an exclusion. Re-mark this part; the earlier ${displayScore(markFor(model.student, model.partId)?.score)} no longer counts.`}
        </Text>
      )}
      {/* Excusing is no longer entered here; an earlier excused mark is shown read-only and kept as saved. */}
      {total.excused && <Text variant="small" color={colors.muted}>{total.reason === '' ? 'Excused' : `Excused · ${total.reason}`}</Text>}
    </Card>
  )
}

function Status({ model }: { model: MarkingSurface }) {
  const colors = useMarkingColors()
  const { problems, saveState, workState } = model
  const message = saveState.status === 'uncertain' || saveState.status === 'failed' ? saveState.message : null
  const work = workState.status === 'uncertain' || workState.status === 'failed' ? workState.message : null
  if (problems.length === 0 && message === null && work === null) return null
  return (
    <View style={[styles.status, { borderColor: colors.danger, backgroundColor: colors.card }]} accessibilityLiveRegion="polite">
      {problems.map((p) => <Text key={p} variant="small" color={colors.danger}>{p}</Text>)}
      {message !== null && <Text variant="small" color={colors.danger}>{message}</Text>}
      {work !== null && <Text variant="small" color={colors.danger}>{work}</Text>}
      {workState.status === 'uncertain' && (
        <View style={styles.leading}>
          <LinkButton title="Retry work status" onPress={() => void model.retryWork()} />
        </View>
      )}
    </View>
  )
}

/**
 * ‹ › | ✕ ½ ✓ — floating chips above the keyboard. They change the current question (or the total)
 * and never move on their own.
 */
function QuickBar({ model, platform }: { model: MarkingSurface; platform: AssessmentPlatform }) {
  const colors = useMarkingColors()
  const quick = (key: string, label: string, content: IconName | { text: string }, disabled: boolean, action: () => void) => {
    const off = disabled || !model.canEdit
    return (
      <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} onPress={action}>
        <platform.GlassCapsule interactive style={[styles.quick, { opacity: off ? 0.4 : 1 }]}>
          {typeof content === 'string' ? <platform.Icon name={content} size={18} color={colors.text} /> : <Text variant="button" color={colors.text}>{content.text}</Text>}
        </platform.GlassCapsule>
      </Pressable>
    )
  }
  const value = (q: Quick) => model.quickValue(q) === null
  return (
    // Soft fade into the page canvas so the chips read over scrolling content.
    <View style={[styles.quickBar, { experimental_backgroundImage: `linear-gradient(to bottom, ${translucent(colors.canvas, 0)}, ${translucent(colors.canvas, 0.85)})` }]}>
      {model.mode === 'byQuestion' && (
        <>
          {quick('prev', 'Previous question', 'chevron-left', model.questionIndex === 0, () => model.goToQuestion(model.questionIndex - 1))}
          {quick('next', 'Next question', 'chevron-right', model.questionIndex >= model.questions.length - 1, () => model.goToQuestion(model.questionIndex + 1))}
          <View style={[styles.quickDivider, { backgroundColor: colors.border }]} />
        </>
      )}
      {quick('zero', 'Zero', 'cancel-01', value('zero'), () => model.applyQuick('zero'))}
      {quick('half', 'Half marks', { text: '½' }, value('half'), () => model.applyQuick('half'))}
      {quick('full', 'Full marks', 'tick-02', value('full'), () => model.applyQuick('full'))}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  leading: { alignItems: 'flex-start' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, paddingHorizontal: 4, paddingVertical: 4 },
  card: { gap: 12 },
  cardTitle: { fontWeight: '600' },
  medium: { fontWeight: '500' },
  row: { paddingHorizontal: 16, minHeight: 52, paddingVertical: 10 },
  totalLine: { gap: 2 },
  conflict: { padding: 16, borderRadius: 20, borderWidth: 1.5, gap: 10 },
  conflictButtons: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  chips: { gap: 8, alignItems: 'stretch' },
  partChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 1, minWidth: 72 },
  pill: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  pillSmall: { minHeight: 32, paddingHorizontal: 12, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: 0.8 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  choiceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  choicePosition: { width: 26, height: 44, lineHeight: 44, textAlign: 'right' },
  wrap: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  answerChip: { minWidth: 44, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  answerChipWide: { paddingHorizontal: 8 },
  writtenRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  writtenPosition: { width: 30, textAlign: 'right' },
  input: { flex: 1, paddingHorizontal: 12, minHeight: 44, borderRadius: 12 },
  right: { textAlign: 'right' },
  max: { minWidth: 44 },
  fastRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fastInput: { minHeight: 56 },
  feedback: { minHeight: 44, maxHeight: 132, paddingVertical: 0, textAlignVertical: 'top' },
  status: { gap: 4, padding: 14, borderRadius: 18, borderWidth: 1 },
  // Content scrolls under the bar (SwiftUI safeAreaInset), so the fade reads over it.
  underQuickBar: { paddingBottom: 78 },
  quickBar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 24, paddingBottom: 6 },
  quick: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  quickDivider: { width: StyleSheet.hairlineWidth, height: 20 },
  faded: { opacity: 0.45 },
  workValue: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
})
