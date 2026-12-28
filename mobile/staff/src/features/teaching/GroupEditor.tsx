import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { Bone, Notice, Text } from '../../design/components.tsx'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { GroupsPage } from './contract.ts'
import { GroupCommands, groupEvents, groupProblem, parseCapacity } from './groupManagement.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { FormCard, FormDestructiveRow, FormDivider, FormMenuRow, formStyles } from './form.tsx'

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
  const colors = useColors()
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
  // The server refuses archiving while schedules or students use the group, so the action only shows when it can work.
  const archivable = !!group && !group.archived_at && group.active_students === 0 && group.meetings.length === 0
  const input = [formStyles.body, formStyles.inlineInput, { color: colors.secondary }]
  return (
    <View style={{ flex: 1, backgroundColor: colors.grouped }}>
      <platform.Header title={groupId ? 'Edit group' : 'New group'} leading={{ title: 'Cancel', role: 'cancel', disabled: commands.busy, onPress: cancel }}
        trailing={draft ? { title: groupId ? 'Save' : 'Create', role: 'confirm', busy: commands.busy, disabled: commands.busy || (!!groupId && !dirty), onPress: () => void save() } : undefined} />
      {!draft ? (
        groups.state.kind === 'failed' ? <Notice icon="cloud-off" title="Couldn't load the group" detail={groups.state.message} action="Retry" onAction={() => void groups.load()} />
          // Loaded without it: archived elsewhere or no longer in this academy.
          : page && groupId && !group ? <Notice icon="alert-02" title="This group is no longer available" action="Close" onAction={() => onDone({})} />
          : <GroupEditorSkeleton />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.scrollWrap}>
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[formStyles.content, { paddingBottom: bottom + 32 }]}>
            {message && <Text accessibilityLiveRegion="polite" style={[formStyles.message, { color: colors.red }]}>{message}</Text>}

            <FormCard>
              <TextInput value={draft.name} onChangeText={(name) => set({ name })} accessibilityLabel="Name" placeholder="Name"
                placeholderTextColor={colors.secondary} maxLength={100} style={[formStyles.title, { color: colors.label }]} />
            </FormCard>

            <FormCard>
              <FormMenuRow label="Grade" value={levels.find((l) => l.id === draft.levelId)?.name ?? null}
                options={levels.map((l) => ({ key: l.id, title: l.name }))} current={draft.levelId}
                onPick={(levelId) => { if (levelId !== draft.levelId) set({ levelId, trackId: null }) }} />
              {tracks.length > 0 && <>
                <FormDivider />
                <FormMenuRow label="Track" value={tracks.find((t) => t.id === draft.trackId)?.name ?? 'All tracks'}
                  options={[{ key: ALL_TRACKS, title: 'All tracks' }, ...tracks.map((t) => ({ key: t.id, title: t.name }))]} current={draft.trackId ?? ALL_TRACKS}
                  onPick={(trackId) => set({ trackId: trackId === ALL_TRACKS ? null : trackId })} />
              </>}
              <FormDivider />
              <View style={formStyles.row}>
                <Text style={[formStyles.body, { color: colors.label }]}>Capacity</Text>
                <TextInput value={draft.capacity} onChangeText={(capacity) => set({ capacity })} accessibilityLabel="Capacity, empty for no limit"
                  placeholder="No limit" placeholderTextColor={colors.secondary} keyboardType="number-pad" maxLength={5} style={input} />
              </View>
            </FormCard>

            <FormCard>
              <TextInput value={draft.notes} onChangeText={(notes) => set({ notes })} accessibilityLabel="Notes" placeholder="Notes"
                placeholderTextColor={colors.secondary} multiline maxLength={2000} style={[formStyles.body, styles.notes, { color: colors.label }]} />
            </FormCard>

            {archivable && <FormDestructiveRow title="Archive group" disabled={commands.busy} onPress={archive} />}
          </ScrollView>
          <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
          </View>
        </KeyboardAvoidingView>
      )}
    </View>
  )
}

/** Matches GroupEditor's three grouped cards: name field, Grade/Track/Capacity rows, and multiline notes. */
function GroupEditorSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading group" style={formStyles.content}>
      <FormCard>
        <View style={styles.skeletonTitleRow}>
          <Bone style={{ width: '48%', height: 20, borderRadius: 8 }} />
        </View>
      </FormCard>
      <FormCard>
        {[64, 78, 56].map((valueWidth, i) => (
          <View key={i}>
            {i > 0 && <FormDivider />}
            <View style={formStyles.row}>
              <Bone style={{ width: i === 2 ? 72 : 56, height: 15, borderRadius: 6 }} />
              <Bone style={{ width: valueWidth, height: 15, borderRadius: 6 }} />
            </View>
          </View>
        ))}
      </FormCard>
      <FormCard>
        <View style={[styles.notes, styles.skeletonNotes]}>
          <Bone style={{ width: '72%', height: 14, borderRadius: 6 }} />
          <Bone style={{ width: '46%', height: 14, borderRadius: 6 }} />
        </View>
      </FormCard>
    </View>
  )
}

/** The Track menu's key for a group open to every track. */
const ALL_TRACKS = '__all__'

const styles = StyleSheet.create({
  scrollWrap: { flex: 1 },
  notes: { minHeight: 120, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 16, textAlignVertical: 'top' },
  skeletonTitleRow: { minHeight: 56, paddingHorizontal: 16, justifyContent: 'center' },
  skeletonNotes: { gap: 10 },
})
