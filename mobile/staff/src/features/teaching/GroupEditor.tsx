import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { GroupsPage } from './contract.ts'
import { GroupCommands, groupEvents, groupProblem, parseCapacity } from './groupManagement.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { ActionButton, Pending } from './ui.tsx'

export type GroupEditorProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  /** Null creates a group (in `levelId` when given). */
  groupId: string | null
  levelId?: string | null
  /** Leaves the editor; `createdId` names a new group to open. Called after the list reloads. */
  onDone: (result: { createdId?: string | null; archived?: boolean }) => void
  platform: Pick<SessionsPlatform, 'Header' | 'PillMenu' | 'present' | 'useBottomInset'>
}>

type Draft = { name: string; levelId: string | null; trackId: string | null; capacity: string; notes: string }

/**
 * managegroups.html editor (Owners, Head Admins, Admins; the server re-checks): name, grade, track, capacity and
 * notes, saved with the group's last-read version so another person's newer edit is never overwritten. Archiving is
 * refused while schedules or students use the group. Unsaved edits are protected.
 */
export function GroupEditor({ context, deps, groupId, levelId, onDone, platform }: GroupEditorProps) {
  const theme = useTheme()
  const [groups] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups?archive=all` }))
  useModel(groups)
  useEffect(() => void groups.load(), [groups])
  const [commands] = useState(() => new GroupCommands(context, deps))
  useModel(commands)
  const page = groups.value
  const group = groupId ? page?.groups.find((g) => g.id === groupId) ?? null : null
  const [initial, setInitial] = useState<Draft | null>(groupId ? null : { name: '', levelId: levelId ?? null, trackId: null, capacity: '', notes: '' })
  const [draft, setDraft] = useState<Draft | null>(initial)
  const [message, setMessage] = useState<string | null>(null)
  // An existing group's fields arrive with the list.
  useEffect(() => {
    if (!group || initial) return
    const loaded = { name: group.name, levelId: group.level_id, trackId: group.track_id, capacity: group.capacity ? String(group.capacity) : '', notes: group.notes ?? '' }
    setInitial(loaded)
    setDraft(loaded)
  }, [group, initial])
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(initial)
  const cancel = useEditorGuard({ dirty, busy: commands.busy, onLeave: () => onDone({}), present: platform.present })
  const bottom = platform.useBottomInset()
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d))

  const save = async () => {
    if (!draft) return
    const problem = groupProblem(draft)
    if (problem) return setMessage(problem)
    const input = { name: draft.name.trim(), level_id: draft.levelId!, track_id: draft.trackId, capacity: parseCapacity(draft.capacity) as number | null, notes: draft.notes.trim() || null }
    setMessage(null)
    if (group && !group.updated_at) return setMessage('This server can’t take group edits yet.')
    const outcome = group ? await commands.update(group.id, input, group.updated_at!) : await commands.create(input)
    if (!outcome) return
    if (!outcome.ok) {
      setMessage(outcome.message)
      // A stale or unanswered change: reload so the latest group (and version) is what the next save sends.
      await groups.load()
      return
    }
    groupEvents.emit()
    onDone({ createdId: group ? null : outcome.id })
  }

  const archive = () => {
    if (!group) return
    platform.present({
      style: 'actionSheet',
      title: `Archive “${group.name}”?`,
      message: 'Groups with schedules or students can’t be archived.',
      actions: [{
        title: 'Archive group', role: 'destructive', onPress: async () => {
          const outcome = await commands.archive(group.id)
          if (!outcome) return
          if (!outcome.ok) return setMessage(outcome.message)
          groupEvents.emit()
          onDone({ archived: true })
        },
      }],
    })
  }

  const levels = page?.levels ?? []
  const tracks = (page?.tracks ?? []).filter((t) => t.level_id === draft?.levelId)
  const field = [type.field, styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={groupId ? 'Edit group' : 'New group'} leading={{ title: 'Cancel', role: 'cancel', disabled: commands.busy, onPress: cancel }}
        trailing={draft ? { title: groupId ? 'Save' : 'Create', role: 'confirm', busy: commands.busy, disabled: commands.busy || (!!groupId && !dirty), onPress: () => void save() } : undefined} />
      {!draft ? (
        groups.state.kind === 'failed' ? <Notice icon="cloud-off" title="Couldn't load the group" detail={groups.state.message} action="Retry" onAction={() => void groups.load()} />
          // Loaded without it: archived elsewhere or no longer in this academy.
          : page && groupId && !group ? <Notice icon="alert-02" title="This group is no longer available" action="Close" onAction={() => onDone({})} />
          : <Pending label="Loading group" />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
            {message && <Notice icon="alert-02" tone="warning" title={message} />}
            <Field label="Group name"><TextInput value={draft.name} onChangeText={(name) => set({ name })} accessibilityLabel="Group name" maxLength={100} style={field} /></Field>
            <Field label="Grade and track">
              <View style={styles.pills}>
                <platform.PillMenu title={levels.find((l) => l.id === draft.levelId)?.name ?? 'Choose grade'} accessibilityLabel="Grade"
                  items={levels.map((l) => ({ key: l.id, title: l.name, checked: l.id === draft.levelId, onPress: () => set({ levelId: l.id, trackId: null }) }))} />
                {tracks.length > 0 && (
                  <platform.PillMenu title={tracks.find((t) => t.id === draft.trackId)?.name ?? 'All tracks'} accessibilityLabel="Track"
                    items={[{ key: 'all', title: 'All tracks', checked: !draft.trackId, onPress: () => set({ trackId: null }) },
                      ...tracks.map((t) => ({ key: t.id, title: t.name, checked: t.id === draft.trackId, onPress: () => set({ trackId: t.id }) }))]} />
                )}
              </View>
            </Field>
            <Field label="Capacity">
              <TextInput value={draft.capacity} onChangeText={(capacity) => set({ capacity })} accessibilityLabel="Capacity, empty for no limit" keyboardType="number-pad" maxLength={5} style={field} />
            </Field>
            <Field label="Notes">
              <TextInput value={draft.notes} onChangeText={(notes) => set({ notes })} accessibilityLabel="Notes" multiline maxLength={2000} style={[field, styles.notes]} />
            </Field>
            {group && <ActionButton destructive title="Archive group" busy={commands.busy} onPress={archive} />}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </View>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const theme = useTheme()
  return (
    <View style={styles.field}>
      <Text variant="label" color={theme.muted} style={styles.label}>{label}</Text>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  field: { gap: 6 },
  label: { marginHorizontal: 4 },
  input: { minHeight: 48, borderRadius: 14, paddingHorizontal: 14, borderWidth: StyleSheet.hairlineWidth * 2 },
  notes: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
