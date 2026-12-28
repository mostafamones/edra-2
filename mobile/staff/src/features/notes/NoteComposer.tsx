import { useCallback, useEffect, useState } from 'react'
import { BackHandler, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { Bone, BoneLine, CenterState, InlineBone, Notice, PrimaryButton, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type as designType } from '../../design/type.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { RecordCard, RecordPicker } from '../records/index.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { SectionTitle } from '../teaching/ui.tsx'
import { Badge, Group, Initials } from '../students/ui.tsx'
import { NOTE_BODY_MAX, type NoteDeps, type NoteSeed, type NoteStudent } from './contract.ts'
import { bodyProblem, NoteComposerModel, NoteStudentSearch } from './models.ts'
import { audienceLabel, sessionDetail, studentDetail } from './present.ts'

export type NoteRequest = Readonly<{ key: number; seed: NoteSeed }>

/** The native field counts UTF-16 units, so it only bounds input; the model clamps to the server's code-point limit. */
const NOTE_BODY_INPUT_MAX = NOTE_BODY_MAX * 2

/** Back outside a cover (platforms without `useBackHandler`): a plain `BackHandler` listener. */
function useHardwareBack(handler: () => boolean) {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handler)
    return () => sub.remove()
  }, [handler])
}

/**
 * The academic note composer, presented as a full-screen native sheet over the current screen. Its routes (note,
 * student picker, record picker, preview) live inside the one sheet, so the draft survives the pickers. Closing an
 * unsaved note asks Keep editing / Discard; an unconfirmed save asks Retry or Close without confirming.
 */
export function NoteComposerSheet({ request, deps, platform, onClose }: {
  request: NoteRequest | null
  deps: NoteDeps | null
  platform: SessionsPlatform
  onClose: () => void
}) {
  return (
    <platform.Sheet visible={!!request && !!deps} onDismiss={onClose} fullScreen dismissDisabled>
      {request && deps && <NoteComposer key={request.key} deps={deps} seed={request.seed} platform={platform} onClose={onClose} />}
    </platform.Sheet>
  )
}

export function NoteComposer({ deps, seed, platform, onClose }: { deps: NoteDeps; seed: NoteSeed; platform: SessionsPlatform; onClose: () => void }) {
  const theme = useTheme()
  const bottom = platform.useBottomInset()
  const [model] = useState(() => new NoteComposerModel(deps, seed, { onSaved: () => onClose() }))
  useModel(model)
  useEffect(() => {
    model.start()
    return () => model.dispose()
  }, [model])

  const requestClose = useCallback(() => {
    switch (model.back()) {
      case 'close':
        return onClose()
      case 'confirmDiscard':
        return platform.present({
          style: 'alert',
          title: 'Discard this note?',
          actions: [
            { title: 'Keep editing', role: 'cancel' },
            { title: 'Discard', role: 'destructive', onPress: onClose },
          ],
        })
      case 'confirmUnconfirmed':
        return platform.present({
          style: 'alert',
          title: 'Note not confirmed',
          message: 'It may already be saved.',
          actions: [
            { title: 'Retry', onPress: () => void model.retry() },
            {
              title: 'Close without confirming',
              role: 'destructive',
              onPress: () => {
                if (model.sending) return
                model.dropUnconfirmed()
                onClose()
              },
            },
            { title: 'Keep open', role: 'cancel' },
          ],
        })
      case 'busy':
      case 'handled':
        return
    }
  }, [model, onClose, platform])

  const handleBack = useCallback(() => {
    requestClose()
    return true
  }, [requestClose])
  // Android Back walks the sheet's routes and asks before discarding; the cover forwards it while dismissal is disabled.
  const useBack = platform.useBackHandler ?? useHardwareBack
  useBack(handleBack)

  if (model.route === 'students') {
    return <StudentPicker search={model.students} selectedId={model.student?.id ?? null} platform={platform} bottom={bottom}
      onSelect={(s) => model.chooseStudent(s)} onBack={() => model.returnToCompose()} />
  }
  if (model.route === 'records') {
    return <RecordPicker controller={model.recordSearch} platform={platform} title="Attach record" selectedRefs={model.records} omitSelected
      onSelect={(record) => model.attach(record)} onBack={() => model.returnToCompose()} bottomInset={bottom} />
  }
  if (model.route === 'preview') return <Preview model={model} platform={platform} bottom={bottom} onBack={requestClose} />

  const problem = model.showProblems ? model.problem : null
  const bodyError = model.showProblems && bodyProblem(model.body) !== null
  const locked = model.locked
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <platform.Header
        title={model.subject === 'session' ? 'New session note' : 'New note'}
        leading={{ title: 'Cancel', role: 'cancel', onPress: requestClose, disabled: model.sending }}
        trailing={{ title: 'Preview', role: 'confirm', onPress: () => void model.openPreview(), disabled: model.sending || model.studentPending }}
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <View style={styles.root}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
          <SubmitNotice model={model} />
          <Subject model={model} platform={platform} editable={!locked} />
          <View style={[styles.field, { backgroundColor: theme.card, borderColor: bodyError ? theme.danger : theme.border }]}>
            <TextInput
              value={model.body}
              onChangeText={(t) => model.setBody(t)}
              placeholder="Note"
              accessibilityLabel="Note"
              placeholderTextColor={theme.muted}
              maxLength={NOTE_BODY_INPUT_MAX}
              multiline
              textAlignVertical="top"
              editable={!locked}
              style={[designType.body, styles.body, { color: theme.text }]}
            />
          </View>
          {problem && <Text variant="small" color={theme.danger} accessibilityRole="alert">{problem}</Text>}
          {model.subject === 'student' && (
            <View>
              <SectionTitle title="Share with" gap={12} />
              <Group>
                <ShareRow title="Student" value={model.shareStudent} disabled={locked} onChange={(v) => model.setShareStudent(v)} />
                <ShareRow title="Parent" value={model.shareParent} disabled={locked} onChange={(v) => model.setShareParent(v)} />
              </Group>
            </View>
          )}
          <View style={styles.section}>
            <SectionTitle title="Records" detail={model.records.length ? `${model.records.length} of 10` : undefined} gap={12} />
            {model.records.length > 0 && (
              <View style={[styles.group, { backgroundColor: theme.card, borderColor: theme.border }]}>
                {model.records.map((record) => (
                  <RecordCard key={`${record.kind}:${record.id}`} record={record} platform={platform} variant="compact" surface="grouped"
                    actionDisabled={locked} onRemove={() => model.detach(record)} />
                ))}
              </View>
            )}
            {model.canAttachMore && <SecondaryButton title="Attach record" onPress={() => model.openRecords()} />}
          </View>
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}

function ShareRow({ title, value, disabled, onChange }: { title: string; value: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  const theme = useTheme()
  return (
    <View style={styles.shareRow}>
      <Text variant="body" style={styles.flex}>{title}</Text>
      <Switch value={value} disabled={disabled} onValueChange={onChange} accessibilityLabel={`Share with ${title.toLowerCase()}`}
        trackColor={{ true: theme.accent, false: undefined }} />
    </View>
  )
}

function SubmitNotice({ model }: { model: NoteComposerModel }) {
  const { submit } = model
  if (submit.kind === 'failed') return <Notice icon="alert-02" tone="warning" title="Couldn't save the note" detail={submit.message} />
  if (submit.kind === 'uncertain') {
    return <Notice icon="alert-02" tone="warning" title="Note not confirmed" detail={submit.message} action="Retry" onAction={() => void model.retry()} />
  }
  return null
}

/** The note's subject: the student (with level and group) or the session (title, time, location). */
function Subject({ model, platform, editable }: { model: NoteComposerModel; platform: SessionsPlatform; editable: boolean }) {
  const theme = useTheme()
  if (model.session) {
    const detail = sessionDetail(model.session)
    return (
      <View style={[styles.subject, styles.card, { backgroundColor: theme.card, borderColor: theme.border }]} accessible
        accessibilityLabel={[model.session.title, detail, 'Staff only'].filter(Boolean).join(', ')}>
        <View style={styles.flex}>
          <Text variant="title" numberOfLines={3}>{model.session.title}</Text>
          {!!detail && <Text variant="small" color={theme.muted}>{detail}</Text>}
        </View>
        <Badge text="Staff only" tone="muted" />
      </View>
    )
  }
  const { student, studentState } = model
  if (!student && studentState === 'resolving') {
    return (
      <View style={[styles.subject, styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.flex}><Text variant="title">{model.seedName ?? 'Student'}</Text></View>
        <InlineBone width={20} height={20} radius={10} label="Loading student" />
      </View>
    )
  }
  if (!student && (studentState === 'failed' || studentState === 'unavailable')) {
    return (
      <View style={styles.section}>
        <Notice icon="alert-02" tone="warning"
          title={studentState === 'failed' ? "Couldn't load the student" : 'This student isn’t available in the open year'}
          detail={model.studentError}
          action={studentState === 'failed' ? 'Retry' : undefined} onAction={studentState === 'failed' ? () => void model.resolveStudent() : undefined} />
        <SecondaryButton title="Choose student" disabled={!editable} onPress={() => model.openStudents()} />
      </View>
    )
  }
  if (!student) return <SecondaryButton title="Choose student" disabled={!editable} onPress={() => model.openStudents()} />
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[student.label, studentDetail(student)].filter(Boolean).join(', ')} accessibilityHint="Choose another student"
      disabled={!editable} onPress={() => model.openStudents()}
      style={({ pressed }) => [styles.subject, styles.card, { backgroundColor: pressed ? theme.fill : theme.card, borderColor: theme.border }]}>
      <StudentIdentity student={student} />
      {editable && <platform.Icon name="hugeicons-chevron-right" size={16} color={theme.muted} />}
    </Pressable>
  )
}

function StudentIdentity({ student }: { student: NoteStudent }) {
  const theme = useTheme()
  const detail = studentDetail(student)
  return (
    <>
      <Initials name={student.label} />
      <View style={styles.flex}>
        <Text variant="title" numberOfLines={2}>{student.label}</Text>
        {!!detail && <Text variant="small" color={theme.muted} numberOfLines={2}>{detail}</Text>}
      </View>
    </>
  )
}

/** Body, subject, audience and attached records as they will be saved; Save note keeps it staff-only. */
function Preview({ model, platform, bottom, onBack }: { model: NoteComposerModel; platform: SessionsPlatform; bottom: number; onBack: () => void }) {
  const theme = useTheme()
  const sending = model.sending
  const intent = model.savingIntent
  const uncertain = model.submit.kind === 'uncertain'
  const shared = model.canShare
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Preview" leading={{ title: 'Back', icon: 'hugeicons-chevron-left', role: 'cancel', onPress: onBack, disabled: sending }} />
      <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <SubmitNotice model={model} />
        {model.session ? <Subject model={model} platform={platform} editable={false} />
          : model.student && (
            <View style={[styles.subject, styles.card, { backgroundColor: theme.card, borderColor: theme.border }]} accessible
              accessibilityLabel={[model.student.label, studentDetail(model.student)].filter(Boolean).join(', ')}>
              <StudentIdentity student={model.student} />
            </View>
          )}
        <View style={[styles.card, styles.previewBody, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text variant="body" selectable>{model.body.trim()}</Text>
        </View>
        {model.subject === 'student' && (
          <Group>
            <View style={styles.shareRow} accessible accessibilityLabel={`Share with, ${audienceLabel(model.shareStudent, model.shareParent)}`}>
              <Text variant="body" style={styles.flex}>Share with</Text>
              <Text variant="callout" color={theme.muted}>{audienceLabel(model.shareStudent, model.shareParent)}</Text>
            </View>
          </Group>
        )}
        {model.records.length > 0 && (
          <View style={[styles.group, { backgroundColor: theme.card, borderColor: theme.border }]}>
            {model.records.map((record) => <RecordCard key={`${record.kind}:${record.id}`} record={record} platform={platform} variant="compact" surface="grouped" />)}
          </View>
        )}
        <View style={styles.actions}>
          {uncertain ? (
            <PrimaryButton title={sending ? 'Saving…' : 'Retry'} disabled={sending} onPress={() => void model.retry()} />
          ) : (
            <>
              <PrimaryButton title={intent === 'private' ? 'Saving…' : 'Save note'} disabled={sending} onPress={() => void model.save('private')} />
              {shared && <SecondaryButton title={intent === 'share' ? 'Saving…' : 'Save and share'} disabled={sending} onPress={() => void model.save('share')} />}
            </>
          )}
        </View>
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function StudentPicker({ search, selectedId, platform, bottom, onSelect, onBack }: {
  search: NoteStudentSearch; selectedId: string | null; platform: SessionsPlatform; bottom: number; onSelect: (student: NoteStudent) => void; onBack: () => void
}) {
  const theme = useTheme()
  useModel(search)
  const { items, state } = search
  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <platform.Header
        title="Student"
        leading={{ title: 'Back', icon: 'hugeicons-chevron-left', role: 'cancel', onPress: onBack }}
        search={{ value: search.query, onChange: (q) => search.setQuery(q), placeholder: 'Name, code or group', alwaysVisible: true }}
      />
      {(state === 'loading' || state === 'idle') && items.length === 0 ? (
        <StudentPickerSkeleton />
      ) : state === 'failed' ? (
        <CenterState icon="hugeicons-alert-02" title="Couldn't load students" detail={search.error} primary={{ title: 'Retry', onPress: () => search.retry() }} warn />
      ) : items.length === 0 ? (
        <CenterState icon="hugeicons-users" title="No matching students" primary={search.query ? { title: 'Clear search', onPress: () => search.clear() } : undefined} />
      ) : (
        <View style={styles.root}>
        <FlatList
          data={items}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[styles.list, { paddingBottom: bottom + 24 }]}
          renderItem={({ item, index }) => {
            const selected = item.id === selectedId
            return (
              <Pressable accessibilityRole="button" accessibilityState={{ selected }}
                accessibilityLabel={[item.label, studentDetail(item), item.code].filter(Boolean).join(', ')}
                onPress={() => onSelect(item)}
                style={({ pressed }) => [styles.pickRow, { backgroundColor: pressed ? theme.fill : theme.card, borderColor: theme.border },
                  index === 0 && styles.first, index === items.length - 1 && styles.last]}>
                <StudentIdentity student={item} />
                {!!item.code && <Text variant="caption" color={theme.muted}>{item.code}</Text>}
                {selected && <platform.Icon name="hugeicons-tick-02" size={20} color={theme.accentText} />}
              </Pressable>
            )
          }}
          ListHeaderComponent={state === 'loading' ? <InlineBone width={120} height={12} radius={6} label="Searching students" style={styles.inline} /> : undefined}
          ListFooterComponent={search.loadMoreError ? (
            <Notice icon="cloud-off" title="Couldn't load more students" detail={search.loadMoreError} action="Retry" onAction={() => search.retry()} />
          ) : search.hasMore ? (
            <View style={styles.inline}>
              <SecondaryButton title={state === 'loadingMore' ? 'Loading…' : 'Show more'} disabled={state === 'loadingMore'} onPress={() => search.loadMore()} />
            </View>
          ) : undefined}
        />
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      )}
    </View>
  )
}

/** Matches NoteComposer's StudentPicker grouped rows: 40pt initials circle, name + detail lines, and trailing code. */
function StudentPickerSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading students" style={styles.list}>
      {(['60%', '48%', '70%', '54%', '64%'] as const).map((w, i, arr) => (
        <View key={i} style={[styles.pickRow, { backgroundColor: theme.card, borderColor: theme.border },
          i === 0 && styles.first, i === arr.length - 1 && styles.last]}>
          <Bone style={styles.skeletonAvatar} />
          <View style={styles.flex}>
            <BoneLine height={20} size={14} width={w} />
            <BoneLine height={16} size={11} width="42%" />
          </View>
          <BoneLine height={14} size={10} width={44} />
        </View>
      ))}
    </View>
  )
}

const BORDER = StyleSheet.hairlineWidth * 2

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  content: { padding: 16, gap: 12 },
  list: { padding: 16 },
  section: { gap: 10 },
  card: { borderRadius: 20, borderWidth: BORDER },
  group: { borderRadius: 20, borderWidth: BORDER, overflow: 'hidden' },
  subject: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  field: { borderRadius: 20, borderWidth: BORDER, paddingHorizontal: 14, paddingVertical: 10 },
  body: { minHeight: 140 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, minHeight: 52 },
  previewBody: { padding: 16 },
  actions: { gap: 10, marginTop: 4 },
  pickRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 60,
    borderLeftWidth: BORDER, borderRightWidth: BORDER, borderTopWidth: BORDER,
  },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: BORDER },
  inline: { paddingVertical: 12, alignItems: 'center' },
  skeletonAvatar: { width: 40, height: 40, borderRadius: 20 },
})
