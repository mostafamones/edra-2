import { useEffect, useRef, useState } from 'react'
import { BackHandler, KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { FONTS } from '../../design/fonts.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { Segmented } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { BottomBarBlur, ScrollEdge, StatusBarBlur } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { mediaAvailable, pickDocument, pickVideo } from '../../platform/services/media.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { shortLevel } from '../students/present.ts'
import { FormCard, FormDivider, FormMenuRow, formStyles } from '../teaching/form.tsx'
import { ActionButton, Empty, PlainBadge, ScheduleMeta, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { DraftItem, LessonAsset, Prerequisite } from './contract.ts'
import { Box, Line, Materials, type Platform } from './LessonScreen.tsx'
import type { LessonModel } from './models.ts'
import { ASSET_STATUS, isRevision, prerequisiteGroups, programParts, suggestCoupon, togglePrerequisite } from './present.ts'
import { unsavedEdits } from '../../design/unsavedEdits.ts'
import { useSheetHandoff } from '../../design/sheetHandoff.ts'

type Tab = 'material' | 'details'
type Sheet = { kind: 'add' } | { kind: 'assessments' } | { kind: 'uploads' } | { kind: 'item'; item: DraftItem } | { kind: 'rename'; item: DraftItem }
  | { kind: 'prerequisites' }
/** Pickers are large; the menu, item actions and rename are medium. */
const sheetDetent = (sheet: Sheet) => (sheet.kind === 'assessments' || sheet.kind === 'uploads' || sheet.kind === 'prerequisites' ? 'large' : 'medium')

const DOCUMENT_TYPES = [
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'image/*',
]

/**
 * editor.html Lesson editor: Material (ordered videos and documents, attached documents under their video, existing
 * assessments with their answers; reorder, rename, attach/detach, remove) and Details (title, description, explanation
 * access). Adding material uploads an explanation video or a document, puts an already uploaded file back without uploading it again, or
 * attaches an existing assignment or exam (authoring them stays on the web). Edits save privately after a pause from
 * the version read; a conflict stops and offers Reload. Leaving waits for the save, and asks before discarding.
 */
export function LessonEditor({ model, onDone, platform }: { model: LessonModel; onDone: () => void; platform: Platform }) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  const [tab, setTab] = useState<Tab>('material')
  const [reorder, setReorder] = useState(false)
  const sheets = useSheetHandoff<Sheet>(sheetDetent)
  const sheet = sheets.shown
  const setSheet = sheets.present
  useEffect(() => {
    if (model.state.kind === 'idle') void model.load()
  }, [model])
  // Uploads still uploading or processing are rechecked while the editor is open (no background guarantee).
  const pendingAssets = (model.detail?.assets ?? []).filter((a) => a.status === 'uploading' || a.status === 'processing').map((a) => a.id).join()
  useEffect(() => {
    if (!pendingAssets) return
    const timer = setInterval(() => { for (const id of pendingAssets.split(',')) void model.refreshAsset(id) }, 15_000)
    return () => clearInterval(timer)
  }, [model, pendingAssets])
  const bottom = platform.useBottomInset()
  const safeTop = useSafeAreaInsets().top
  // iOS: the bar is transparent over the page (`overlayHeader`); the safe area's top includes it.
  const overlayTop = RNPlatform.OS === 'ios' ? safeTop : 0
  const detail = model.detail
  const draft = model.draft
  const save = model.save

  // Done (and Android Back) waits for the active save and any newer edits before leaving.
  const leaving = useRef(false)
  const done = async () => {
    if (leaving.current) return
    leaving.current = true
    try {
      if (!model.dirty || (await model.saveNow())) return onDone()
    } finally {
      leaving.current = false
    }
    platform.present({
      style: 'actionSheet', title: 'Discard your changes?', message: model.save.kind === 'saving' ? undefined : 'Your latest edits haven’t been saved.',
      actions: [{ title: 'Discard changes', role: 'destructive', onPress: async () => { await model.reload(); onDone() } }, { title: 'Keep editing', role: 'cancel' }],
    })
  }
  const latestDone = useRef(done)
  latestDone.current = done
  // Unsaved edits are visible to the shell, so an academy switch asks before dropping them.
  useEffect(() => unsavedEdits.register(() => model.dirty), [model])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      void latestDone.current()
      return true
    })
    return () => sub.remove()
  }, [])
  const header = (
    <platform.Header title="Lesson editor" leading={{ title: 'Done', onPress: () => void done() }} />
  )
  if (!detail || !draft) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <LessonEditorSkeleton top={overlayTop + 12} />}
      </View>
    )
  }
  const assets = new Map(detail.assets.map((a) => [a.id, a]))
  const unused = detail.assets.filter((a) => !draft.items.some((i) => i.asset_id === a.id) && a.status !== 'deleting' && a.status !== 'failed')
  const readOnly = !model.editable
  const program = programParts(detail.program)
  const level = shortLevel(program.level)

  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <KeyboardAvoidingView style={styles.fill} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: overlayTop + 12, paddingBottom: bottom + 32 }]} scrollIndicatorInsets={{ top: overlayTop }}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled">
          {/* The lesson, with its program as Schedules rows show it: the grade, and the track only when there is one. */}
          <View style={styles.heading}>
            <Artwork artwork={detail.artwork} artwork_color={detail.artwork_color} size={64} />
            <View style={styles.headingText}>
              <Text variant="pageTitle" style={styles.titleText} numberOfLines={2} accessibilityRole="header">{draft.title || 'Untitled lesson'}</Text>
              <ScheduleMeta level={level} audience={program.track ? { kind: 'track', name: program.track } : null}>
                {readOnly && <PlainBadge text="Read only" />}
              </ScheduleMeta>
            </View>
          </View>
          {save.kind === 'conflict' && <Notice icon="alert-02" tone="warning" title={save.message} action="Reload" onAction={() => void model.reload()} />}
          {save.kind === 'failed' && <Notice icon="alert-02" tone="warning" title={save.message} action="Retry" onAction={() => void model.saveNow()} />}
          {save.kind === 'invalid' && <Notice icon="alert-02" tone="warning" title={save.message} />}
          {model.uploads.length > 0 && (
            <Box>
              {model.uploads.map((u) => (
                <Line key={u.assetId} icon={u.state === 'failed' ? 'alert-02' : 'upload-04'} title={u.name}
                  detail={u.state === 'failed' ? u.message ?? "Couldn't upload." : 'Uploading…'}
                  trailing={(
                    <View style={styles.uploadActions}>
                      {u.state === 'failed' && model.canRetryUpload(u.assetId) && (
                        <Pressable accessibilityRole="button" accessibilityLabel={`Retry ${u.name}`} hitSlop={8} onPress={() => model.retryUpload(u.assetId)}>
                          <Text variant="callout" color={theme.accentText}>Retry</Text>
                        </Pressable>
                      )}
                      <Pressable accessibilityRole="button" accessibilityLabel={u.state === 'failed' ? `Dismiss ${u.name}` : `Cancel ${u.name}`} hitSlop={8} onPress={() => model.dismissUpload(u.assetId)}>
                        <FeatureIcon name="cancel-01" size={18} color={colors.secondary} />
                      </Pressable>
                    </View>
                  )} />
              ))}
            </Box>
          )}
          <Segmented values={['Material', 'Details']} selectedIndex={tab === 'material' ? 0 : 1} accessibilityLabel="Editor section"
            onChange={(i) => { setTab(i === 0 ? 'material' : 'details'); setReorder(false) }} />
          {tab === 'material' ? (
            <>
              <SectionTitle gap={10} title="Lesson material"
                trailing={!readOnly && draft.items.length > 1 ? (
                  <Pressable accessibilityRole="button" onPress={() => setReorder((r) => !r)} hitSlop={8}>
                    <Text variant="callout" color={theme.accentText}>{reorder ? 'Done' : 'Reorder'}</Text>
                  </Pressable>
                ) : undefined} />
              <Materials items={draft.items} assets={assets} reorder={reorder} onMove={model.move}
                onItem={readOnly ? undefined : (item) => setSheet({ kind: 'item', item })} />
              {!readOnly && <ActionButton title="Add material" onPress={() => setSheet({ kind: 'add' })} />}
            </>
          ) : (
            <Details model={model} readOnly={readOnly} onSheet={setSheet} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {/* Soft scroll edges under the transparent bar and at the bottom, as on the main pages. */}
      <StatusBarBlur />
      <BottomBarBlur height={bottom + 24} />
      {/* One sheet per detent: Add material (medium) hands off to its large pickers after it closes. */}
      {(['medium', 'large'] as const).map((detent) => (
      <platform.Sheet key={detent} visible={sheets.visible(detent)} detent={detent} onDismiss={sheets.dismissed}>
        {sheets.visible(detent) && sheet?.kind === 'add' && (
          <AddMaterial platform={platform} lessonTitle={draft.title} unused={unused.length} canUpload={model.canUpload && mediaAvailable.documents()} canUploadVideo={model.canUploadVideo}
            onClose={() => setSheet(null)}
            onUploadVideo={async () => {
              setSheet(null)
              const file = await pickVideo().catch(() => null)
              if (file) void model.uploadVideo({ uri: file.uri, name: file.name, mimeType: file.mimeType, bytes: file.bytes })
            }}
            onUpload={async () => {
              setSheet(null)
              const file = await pickDocument({ types: DOCUMENT_TYPES }).catch(() => null)
              if (file) void model.uploadDocument({ uri: file.uri, name: file.name, mimeType: file.mimeType, bytes: file.bytes })
            }}
            onAssessments={() => setSheet({ kind: 'assessments' })} onUploads={() => setSheet({ kind: 'uploads' })} />
        )}
        {sheets.visible(detent) && sheet?.kind === 'assessments' && <AssessmentPicker model={model} platform={platform} onClose={() => setSheet(null)} />}
        {sheets.visible(detent) && sheet?.kind === 'uploads' && <UploadsPage model={model} assets={unused} platform={platform} onClose={() => setSheet(null)} />}
        {sheets.visible(detent) && sheet?.kind === 'item' && <ItemActions model={model} item={sheet.item} platform={platform} onClose={() => setSheet(null)} onRename={() => setSheet({ kind: 'rename', item: sheet.item })} />}
        {sheets.visible(detent) && sheet?.kind === 'prerequisites' && <PrerequisitePicker model={model} platform={platform} onClose={() => setSheet(null)} />}
        {sheets.visible(detent) && sheet?.kind === 'rename' && <RenamePage item={sheet.item} lessonTitle={draft.title} platform={platform} onClose={() => setSheet(null)} onSave={(title) => { model.setItemTitle(sheet.item.id, title); setSheet(null) }} />}
      </platform.Sheet>
      ))}
    </View>
  )
}

/**
 * Details, as the schedule form: Calendar-style grouped cards. The name, the description, then Access (explanation
 * days, coupon type, lesson type; the web editor's Access requirements) and Prerequisites. Saved privately with the
 * draft and published with it; the server rechecks scope and cycles.
 */
function Details({ model, readOnly, onSheet }: { model: LessonModel; readOnly: boolean; onSheet: (sheet: Sheet) => void }) {
  const theme = useTheme()
  const colors = useColors()
  useEffect(() => {
    if (model.requirementsState.kind === 'idle') void model.loadRequirements()
  }, [model])
  const draft = model.draft!
  const options = model.requirements
  const [days, setDays] = useState(String(draft.access_days))
  const [dismissed, setDismissed] = useState('')
  // A reload (or another source) changes the stored value: the field follows it.
  useEffect(() => {
    if ((Number(days) || 0) !== draft.access_days) setDays(draft.access_days ? String(draft.access_days) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.access_days])
  const coupon = options?.coupon_types.find((t) => t.id === draft.coupon_type_id)
  const lessonType = options?.lesson_types.find((t) => t.id === draft.type_id)
  const suggestion = readOnly || !options ? null : suggestCoupon(draft.title, draft.coupon_type_id, options.coupon_types)
  const suggestionKey = `${isRevision(draft.title)}:${draft.coupon_type_id}:${suggestion?.id}`
  const groups = prerequisiteGroups(draft.prerequisites ?? [])
  const lessonOf = (id: string) => options?.lessons.find((l) => l.id === id)
  const couponValue = coupon?.name ?? (draft.coupon_type_id ? 'Unavailable type' : 'None')
  const typeValue = lessonType ? `${lessonType.name}${lessonType.retired ? ' (retired)' : ''}` : 'None'
  const choice = (label: string, value: string, entries: { id: string; name: string }[], current: string | null, onPick: (id: string | null) => void) => {
    if (readOnly || !options) {
      return (
        <View style={formStyles.row} accessible accessibilityLabel={`${label}, ${options ? value : 'Loading'}`}>
          <Text style={[formStyles.body, { color: colors.label }]}>{label}</Text>
          {options ? <Text numberOfLines={1} style={[formStyles.body, formStyles.valueText, { color: colors.secondary }]}>{value}</Text> : <InlineBone width={72} height={16} radius={8} />}
        </View>
      )
    }
    return (
      <FormMenuRow label={label} value={value} current={current ?? 'none'} onPick={(key) => onPick(key === 'none' ? null : key)}
        options={[{ key: 'none', title: 'None' }, ...entries.map((e) => ({ key: e.id, title: e.name }))]} />
    )
  }
  return (
    <View style={styles.form}>
      <FormCard>
        <TextInput value={draft.title} onChangeText={model.setTitle} editable={!readOnly} maxLength={200} accessibilityLabel="Lesson title" placeholder="Title"
          placeholderTextColor={colors.secondary} style={[formStyles.title, { color: colors.label }]} />
        <FormDivider />
        <TextInput value={draft.description} onChangeText={model.setDescription} editable={!readOnly} maxLength={10000} multiline accessibilityLabel="Description"
          placeholder="Description" placeholderTextColor={colors.secondary} style={[formStyles.body, styles.description, { color: colors.label }]} />
      </FormCard>

      <Text variant="section" accessibilityRole="header" color={colors.label} style={styles.sectionHead}>Access</Text>
      {suggestion && dismissed !== suggestionKey && (
        <Box>
          <Line icon="alert-02" title={`Use ${suggestion.name} for this title?`}
            trailing={(
              <View style={styles.uploadActions}>
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => model.setCouponType(suggestion.id)}><Text variant="callout" color={theme.accentText}>Use</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Keep current coupon type" hitSlop={8} onPress={() => setDismissed(suggestionKey)}><Text variant="callout" color={colors.secondary}>Keep</Text></Pressable>
              </View>
            )} />
        </Box>
      )}
      {model.requirementsState.kind === 'failed' && !options && (
        <Notice icon="cloud-off" title={model.requirementsState.message} action="Retry" onAction={() => void model.loadRequirements()} />
      )}
      <FormCard>
        {/* A compact value beside the label: the number is edited in place, followed by its unit. */}
        <View style={formStyles.row}>
          <Text style={[formStyles.body, { color: colors.label }]}>Explanation access</Text>
          <View style={styles.days}>
            <TextInput value={days} editable={!readOnly} keyboardType="number-pad" accessibilityLabel="Explanation access in days" selectTextOnFocus
              style={[formStyles.body, styles.daysInput, { color: colors.label, backgroundColor: colors.fill }]}
              onChangeText={(text) => {
                const clean = text.replace(/[^0-9]/g, '').slice(0, 5)
                setDays(clean)
                // An empty or zero value is kept as invalid (not silently ignored), so it can't be left unsaved unnoticed.
                model.setAccessDays(Number(clean) || 0)
              }} />
            <Text style={[formStyles.body, { color: colors.secondary }]}>{Number(days) === 1 ? 'day' : 'days'}</Text>
          </View>
        </View>
        <FormDivider />
        {choice('Coupon type', couponValue, (options?.coupon_types ?? []).map((t) => ({ id: t.id, name: t.name })), draft.coupon_type_id ?? null, model.setCouponType)}
        <FormDivider />
        {choice('Lesson type', typeValue,
          (options?.lesson_types ?? []).filter((t) => !t.retired || t.id === draft.type_id).map((t) => ({ id: t.id, name: t.retired ? `${t.name} (retired)` : t.name })),
          draft.type_id ?? null, model.setLessonType)}
      </FormCard>
      {(!days || Number(days) < 1) && <Text variant="small" color={colors.red} style={styles.sectionHead}>Enter at least one day of access.</Text>}

      <Text variant="section" accessibilityRole="header" color={colors.label} style={styles.sectionHead}>Prerequisites</Text>
      <FormCard>
        {groups.map((g, i) => {
          const lesson = lessonOf(g.lessonId)
          const names = g.assessments.map((a) => lesson?.assessments?.find((x) => x.id === a.assessment_id)?.title ?? (a.kind === 'exam' ? 'Exam' : 'Assignment'))
          return (
            <View key={g.lessonId}>
              {i > 0 && <FormDivider />}
              <View style={[formStyles.row, styles.prerequisite]}>
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={[formStyles.body, { color: colors.label }]}>{lesson?.title ?? (options ? 'Unavailable lesson' : 'Lesson')}</Text>
                  <Text variant="small" numberOfLines={2} color={colors.secondary}>{['Unlocked', ...names.map((n) => `${n} submitted`)].join(' · ')}</Text>
                </View>
                {!readOnly && (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${lesson?.title ?? 'prerequisite'}`} hitSlop={10}
                    onPress={() => model.setPrerequisites((draft.prerequisites ?? []).filter((p) => p.lesson_id !== g.lessonId))}>
                    <FeatureIcon name="cancel-01" size={16} color={colors.secondary} />
                  </Pressable>
                )}
              </View>
            </View>
          )
        })}
        {readOnly ? (!groups.length && (
          <View style={formStyles.row}><Text style={[formStyles.body, { color: colors.secondary }]}>None</Text></View>
        )) : (
          <>
            {groups.length > 0 && <FormDivider />}
            <Pressable accessibilityRole="button" disabled={!options} onPress={() => onSheet({ kind: 'prerequisites' })}
              style={({ pressed }) => [formStyles.row, styles.addRow, pressed && { backgroundColor: colors.fill }, !options && { opacity: 0.5 }]}>
              <FeatureIcon name="add-01" size={18} color={theme.accentText} />
              <Text style={[formStyles.body, { color: theme.accentText }]}>{groups.length ? 'Edit prerequisites' : 'Add prerequisite'}</Text>
            </Pressable>
          </>
        )}
      </FormCard>
    </View>
  )
}

/**
 * The web's prerequisite picker: searchable lessons; a lesson requires prior activation, and its assessments (shown
 * when it is opened or a search matches them) require an official submission. Removing a lesson removes them too.
 */
function PrerequisitePicker({ model, platform, onClose }: { model: LessonModel; platform: Platform; onClose: () => void }) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const chosen = model.draft?.prerequisites ?? []
  const q = search.trim().toLocaleLowerCase()
  const lessons = (model.requirements?.lessons ?? []).flatMap((l) => {
    const assessments = (l.assessments ?? []).filter((a) => !q || a.title.toLocaleLowerCase().includes(q) || l.title.toLocaleLowerCase().includes(q))
    if (q && !l.title.toLocaleLowerCase().includes(q) && !assessments.length) return []
    const assessmentMatch = !!q && (l.assessments ?? []).some((a) => a.title.toLocaleLowerCase().includes(q))
    return [{ lesson: l, assessments, expanded: open.has(l.id) || assessmentMatch }]
  })
  const has = (p: Prerequisite) => chosen.some((c) => c.lesson_id === p.lesson_id && c.kind === p.kind && c.assessment_id === p.assessment_id)
  const toggle = (p: Prerequisite) => model.setPrerequisites(togglePrerequisite(chosen, p))
  const box = (on: boolean) => <FeatureIcon name={on ? 'checkmark-square-02' : 'square'} size={22} color={on ? theme.accentText : colors.secondary} />
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Prerequisites" leading={{ title: 'Done', role: 'confirm', onPress: onClose }} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        <SheetIdentity title="Prerequisites" name={model.draft?.title} />
        <SearchField value={search} onChange={setSearch} label="Search lessons and assessments" />
        {!lessons.length ? <Empty text={q ? 'No matching lessons' : 'No lessons can be prerequisites'} /> : lessons.map(({ lesson, assessments, expanded }) => {
          const access = { lesson_id: lesson.id, kind: 'access' as const }
          return (
            <Box key={lesson.id}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: has(access) }} accessibilityLabel={`${lesson.title}, unlocked before`} onPress={() => toggle(access)} style={styles.pick}>
                {box(has(access))}
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={3}>{lesson.title}</Text>
                  <Text variant="small" color={colors.secondary}>{lesson.assessments?.length ? `${lesson.assessments.length} ${lesson.assessments.length === 1 ? 'assessment' : 'assessments'}` : 'No assessments'}</Text>
                </View>
                {!!lesson.assessments?.length && !q && (
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={`${expanded ? 'Hide' : 'Show'} assessments of ${lesson.title}`} hitSlop={10}
                    onPress={() => setOpen((s) => { const n = new Set(s); if (n.has(lesson.id)) n.delete(lesson.id); else n.add(lesson.id); return n })}>
                    <FeatureIcon name={expanded ? 'arrow-up-01' : 'arrow-down-01'} size={18} color={colors.secondary} />
                  </Pressable>
                )}
              </Pressable>
              {expanded && assessments.map((a) => {
                const p = { lesson_id: lesson.id, kind: a.kind, assessment_id: a.id }
                return (
                  <Pressable key={a.id} accessibilityRole="checkbox" accessibilityState={{ checked: has(p) }} accessibilityLabel={`${a.title}, submitted before`} onPress={() => toggle(p)} style={[styles.pick, styles.nested]}>
                    {box(has(p))}
                    <View style={styles.flex}>
                      <Text variant="body" numberOfLines={3}>{a.title}</Text>
                      <Text variant="small" color={colors.secondary}>{a.kind === 'exam' ? 'Exam submitted' : 'Assignment submitted'}</Text>
                    </View>
                  </Pressable>
                )
              })}
            </Box>
          )
        })}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function AddMaterial({ platform, lessonTitle, unused, canUpload, canUploadVideo, onClose, onUpload, onUploadVideo, onAssessments, onUploads }: {
  platform: Platform; lessonTitle?: string; unused: number; canUpload: boolean; canUploadVideo: boolean; onClose: () => void; onUpload: () => void; onUploadVideo: () => void
  onAssessments: () => void; onUploads: () => void
}) {
  const theme = useTheme()
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Add material" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.sheet}>
        <SheetIdentity title="Add material" name={lessonTitle} />
        <Box>
          {canUploadVideo && <Line icon="video-01" title="Upload a video" onPress={onUploadVideo} />}
          {canUpload && <Line icon="file-02" title="Upload a document" onPress={onUpload} />}
          {unused > 0 && <Line icon="upload-04" title="Uploaded files" detail={`${unused} not in the draft`} onPress={onUploads} />}
          <Line icon="file-edit" title="Existing assessment" onPress={onAssessments} />
        </Box>
      </View>
    </View>
  )
}

function AssessmentPicker({ model, platform, onClose }: { model: LessonModel; platform: Platform; onClose: () => void }) {
  const theme = useTheme()
  useModel(model)
  useEffect(() => void model.loadOptions(), [model])
  const attached = new Set((model.draft?.items ?? []).filter((i) => i.kind === 'assessment').map((i) => i.assessment_id))
  const options = (model.options ?? []).filter((o) => !attached.has(o.id))
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Existing assessment" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <SheetIdentity title="Existing assessment" name={model.draft?.title} />
        {model.optionsState.kind === 'failed' ? <Notice icon="cloud-off" title={model.optionsState.message} action="Retry" onAction={() => void model.loadOptions()} />
          : model.options === null ? <AssessmentOptionsSkeleton />
          : !options.length ? <Empty text="No assessments can attach to this lesson" />
          : (
            <Box>
              {options.map((o) => (
                <Line key={o.id} icon={o.kind === 'exam' ? 'clock-01' : 'file-edit'} title={o.title} detail={o.kind === 'exam' ? 'Exam' : 'Assignment'}
                  onPress={() => { model.attachAssessment(o); onClose() }} />
              ))}
            </Box>
          )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function UploadsPage({ model, assets, platform, onClose }: { model: LessonModel; assets: readonly LessonAsset[]; platform: Platform; onClose: () => void }) {
  const theme = useTheme()
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Uploaded files" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <SheetIdentity title="Uploaded files" name={model.draft?.title} />
        {!assets.length ? <Empty text="Every uploaded file is in the draft" /> : (
          <Box>
            {assets.map((a) => (
              <Line key={a.id} icon={a.kind === 'video' ? 'video-01' : 'file-02'} title={a.name} detail={`${a.kind === 'video' ? 'Video' : 'Document'} · ${ASSET_STATUS[a.status] ?? a.status}`}
                onPress={() => { model.reattach(a); onClose() }} />
            ))}
          </Box>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function ItemActions({ model, item, platform, onClose, onRename }: { model: LessonModel; item: DraftItem; platform: Platform; onClose: () => void; onRename: () => void }) {
  const theme = useTheme()
  const items = model.draft?.items ?? []
  const index = items.findIndex((i) => i.id === item.id)
  // A document can attach to the video stored right before it (directly or after other attached documents).
  let previous: DraftItem | undefined
  for (let i = index - 1; i >= 0; i--) if (!items[i]!.attached) { previous = items[i]; break }
  const canAttach = item.kind === 'document' && !item.attached && previous?.kind === 'explanation'
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={item.title} leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.sheet}>
        <SheetIdentity title={item.title} name={model.draft?.title} />
        <Box>
          <Line icon="edit-02" title="Rename" onPress={onRename} />
          {canAttach && <Line icon="link-01" title={`Attach to ${previous!.title}`} onPress={() => { model.setAttached(item.id, true); onClose() }} />}
          {item.attached && <Line icon="link-01" title="Detach from the video" onPress={() => { model.setAttached(item.id, false); onClose() }} />}
          <Line icon="delete-02" title="Remove from lesson" onPress={() => platform.present({
            style: 'alert', title: `Remove ${item.title}?`,
            message: item.kind === 'assessment' ? 'Its answer material stays in the lesson as documents.' : undefined,
            actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Remove', role: 'destructive', onPress: () => { model.remove(item.id); onClose() } }],
          })} />
        </Box>
      </View>
    </View>
  )
}

function RenamePage({ item, lessonTitle, platform, onClose, onSave }: {
  item: DraftItem; lessonTitle?: string; platform: Platform; onClose: () => void; onSave: (title: string) => void
}) {
  const theme = useTheme()
  const colors = useColors()
  const [title, setTitle] = useState(item.title)
  const valid = !!title.trim() && title.trim().length <= 250
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Rename" leading={{ title: 'Cancel', role: 'cancel', onPress: onClose }}
        trailing={{ title: 'Save', role: 'confirm', disabled: !valid, onPress: () => onSave(title.trim()) }} />
      <View style={styles.sheet}>
        <SheetIdentity title="Rename" name={lessonTitle} />
        <TextInput value={title} onChangeText={setTitle} maxLength={250} autoFocus accessibilityLabel="Material title" placeholderTextColor={colors.secondary}
          style={[type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
      </View>
    </View>
  )
}

/** Matches LessonEditor's artwork heading, segmented tabs, section title, and material rows. */
function LessonEditorSkeleton({ top }: { top: number }) {
  return (
    <View accessible accessibilityLabel="Loading lesson" style={[styles.content, { paddingTop: top }]}>
      <View style={styles.heading}>
        <Bone style={styles.skeletonArtwork} />
        <View style={styles.headingText}>
          <BoneLine height={26} size={18} width="72%" />
          <View style={styles.skeletonBadges}>
            <Bone style={styles.skeletonBadge} />
            <Bone style={styles.skeletonBadgeWide} />
          </View>
        </View>
      </View>
      <Bone style={styles.skeletonSegments} />
      <BoneLine height={24} size={14} width={118} />
      <Box>
        {(['66%', '54%', '62%'] as const).map((w, i) => (
          <View key={i} style={styles.skeletonRow}>
            <Bone style={styles.skeletonIcon} />
            <View style={styles.flex}>
              <BoneLine height={20} size={14} width={w} />
              <BoneLine height={16} size={11} width="34%" />
            </View>
          </View>
        ))}
      </Box>
    </View>
  )
}

/** Matches AssessmentPicker's grouped list of icon + title + kind rows. */
function AssessmentOptionsSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading assessments">
      <Box>
        {(['62%', '48%', '70%', '54%'] as const).map((w, i) => (
          <View key={i} style={styles.skeletonRow}>
            <Bone style={styles.skeletonIcon} />
            <View style={styles.flex}>
              <BoneLine height={20} size={14} width={w} />
              <BoneLine height={16} size={11} width={76} />
            </View>
          </View>
        ))}
      </Box>
    </View>
  )
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headingText: { flex: 1, minWidth: 0, gap: 6 },
  titleText: { fontFamily: FONTS.pageTitle, fontSize: 20, lineHeight: 26 },
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 14 },
  form: { gap: 12 },
  sectionHead: { marginTop: 6, marginHorizontal: 6 },
  description: { minHeight: 120, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, textAlignVertical: 'top' },
  days: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  daysInput: { minWidth: 44, height: 34, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 0, textAlign: 'center' },
  prerequisite: { paddingVertical: 10 },
  addRow: { justifyContent: 'flex-start', gap: 8 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  sheet: { padding: 16, gap: 10 },
  uploadActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
  nested: { paddingLeft: 48 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  skeletonArtwork: { width: 64, height: 64, borderRadius: 16 },
  skeletonBadges: { flexDirection: 'row', gap: 6 },
  skeletonBadge: { width: 52, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 76, height: 22, borderRadius: 11 },
  skeletonSegments: { height: 40, borderRadius: 20 },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 56 },
  skeletonIcon: { width: 38, height: 38, borderRadius: 12 },
})
