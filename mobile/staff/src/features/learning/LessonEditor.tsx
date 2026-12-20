import { useEffect, useRef, useState } from 'react'
import { BackHandler, KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Notice, Text } from '../../design/components.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { FONTS } from '../../design/fonts.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { mediaAvailable, pickDocument, pickVideo } from '../../platform/services/media.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { ActionButton, Empty, Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { DraftItem, LessonAsset, Prerequisite } from './contract.ts'
import { Box, Line, Materials, type Platform } from './LessonScreen.tsx'
import type { LessonModel } from './models.ts'
import { ASSET_STATUS, isRevision, prerequisiteGroups, suggestCoupon, togglePrerequisite } from './present.ts'

type Tab = 'material' | 'details' | 'settings'
type Sheet = { kind: 'add' } | { kind: 'assessments' } | { kind: 'uploads' } | { kind: 'item'; item: DraftItem } | { kind: 'rename'; item: DraftItem }
  | { kind: 'coupon' } | { kind: 'type' } | { kind: 'prerequisites' }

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
  const [sheet, setSheet] = useState<Sheet | null>(null)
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
  const { fontScale } = useWindowDimensions()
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
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      void latestDone.current()
      return true
    })
    return () => sub.remove()
  }, [])
  const status = save.kind === 'saved' ? 'Saved' : save.kind === 'saving' ? 'Saving…' : save.kind === 'dirty' ? 'Unsaved changes' : 'Not saved'
  const header = (
    <platform.Header title="Lesson editor" leading={{ title: 'Done', onPress: () => void done() }} />
  )
  if (!detail || !draft) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading lesson" />}
      </View>
    )
  }
  const assets = new Map(detail.assets.map((a) => [a.id, a]))
  const unused = detail.assets.filter((a) => !draft.items.some((i) => i.asset_id === a.id) && a.status !== 'deleting' && a.status !== 'failed')
  const readOnly = !model.editable
  const largeText = fontScale > 1.2

  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <KeyboardAvoidingView style={styles.fill} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 32 }]} keyboardShouldPersistTaps="handled">
          <View style={[styles.topRow, largeText && styles.topRowWrap]}>
            <Text variant="caption" color={colors.secondary} numberOfLines={largeText ? undefined : 1} ellipsizeMode="tail"
              style={largeText ? styles.programWrap : styles.program}>
              {detail.program.label}
            </Text>
            <View style={styles.saveLine} accessibilityLiveRegion="polite">
              <FeatureIcon name={save.kind === 'saved' ? 'checkmark-circle-02' : save.kind === 'saving' || save.kind === 'dirty' ? 'clock-01' : 'alert-02'} size={16}
                color={save.kind === 'failed' || save.kind === 'conflict' || save.kind === 'invalid' ? colors.red : colors.secondary} />
              <Text variant="caption" color={colors.secondary} style={styles.noShrink}>{readOnly ? 'Read only' : status}</Text>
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
          <View style={styles.heading}>
            <Artwork artwork={detail.artwork} artwork_color={detail.artwork_color} size={64} />
            <Text variant="pageTitle" style={styles.headingText} accessibilityRole="header">{draft.title || 'Untitled lesson'}</Text>
          </View>
          <View accessibilityRole="tablist" style={[styles.segments, { backgroundColor: colors.fill }]}>
            {(['material', 'details', 'settings'] as Tab[]).map((t) => (
              <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} onPress={() => { setTab(t); setReorder(false) }}
                style={[styles.segment, tab === t && [styles.selected, { backgroundColor: colors.tile }]]}>
                <Text variant="callout" color={tab === t ? colors.label : colors.secondary}>{t === 'material' ? 'Material' : t === 'details' ? 'Details' : 'Settings'}</Text>
              </Pressable>
            ))}
          </View>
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
          ) : tab === 'details' ? (
            <Details model={model} readOnly={readOnly} />
          ) : (
            <Settings model={model} readOnly={readOnly} onSheet={setSheet} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <platform.Sheet visible={!!sheet} detent={sheet?.kind === 'assessments' || sheet?.kind === 'uploads' || sheet?.kind === 'prerequisites' ? 'large' : 'medium'} onDismiss={() => setSheet(null)}>
        {sheet?.kind === 'add' && (
          <AddMaterial platform={platform} unused={unused.length} canUpload={model.canUpload && mediaAvailable.documents()} canUploadVideo={model.canUploadVideo}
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
        {sheet?.kind === 'assessments' && <AssessmentPicker model={model} platform={platform} onClose={() => setSheet(null)} />}
        {sheet?.kind === 'uploads' && <UploadsPage model={model} assets={unused} platform={platform} onClose={() => setSheet(null)} />}
        {sheet?.kind === 'item' && <ItemActions model={model} item={sheet.item} platform={platform} onClose={() => setSheet(null)} onRename={() => setSheet({ kind: 'rename', item: sheet.item })} />}
        {sheet?.kind === 'coupon' && <ChoicePage model={model} which="coupon" platform={platform} onClose={() => setSheet(null)} />}
        {sheet?.kind === 'type' && <ChoicePage model={model} which="type" platform={platform} onClose={() => setSheet(null)} />}
        {sheet?.kind === 'prerequisites' && <PrerequisitePicker model={model} platform={platform} onClose={() => setSheet(null)} />}
        {sheet?.kind === 'rename' && <RenamePage item={sheet.item} platform={platform} onClose={() => setSheet(null)} onSave={(title) => { model.setItemTitle(sheet.item.id, title); setSheet(null) }} />}
      </platform.Sheet>
    </View>
  )
}

function Details({ model, readOnly }: { model: LessonModel; readOnly: boolean }) {
  const colors = useColors()
  const draft = model.draft!
  const [days, setDays] = useState(String(draft.access_days))
  // A reload (or another source) changes the stored value: the field follows it.
  useEffect(() => {
    if ((Number(days) || 0) !== draft.access_days) setDays(draft.access_days ? String(draft.access_days) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.access_days])
  const field = [type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]
  return (
    <View style={styles.form}>
      <Text variant="label" color={colors.secondary}>Lesson title</Text>
      <TextInput value={draft.title} onChangeText={model.setTitle} editable={!readOnly} maxLength={200} accessibilityLabel="Lesson title" placeholder="Title"
        placeholderTextColor={colors.secondary} style={field} />
      <Text variant="label" color={colors.secondary}>Description</Text>
      <TextInput value={draft.description} onChangeText={model.setDescription} editable={!readOnly} maxLength={10000} multiline accessibilityLabel="Description"
        placeholder="Description" placeholderTextColor={colors.secondary} style={[...field, styles.area]} />
      <Text variant="label" color={colors.secondary}>Explanation access (days)</Text>
      <TextInput value={days} editable={!readOnly} keyboardType="number-pad" accessibilityLabel="Explanation access in days" placeholderTextColor={colors.secondary} style={field}
        onChangeText={(text) => {
          const clean = text.replace(/[^0-9]/g, '').slice(0, 5)
          setDays(clean)
          // An empty or zero value is kept as invalid (not silently ignored), so it can't be left unsaved unnoticed.
          model.setAccessDays(Number(clean) || 0)
        }} />
      {(!days || Number(days) < 1) && <Text variant="small" color={colors.red}>Enter at least one day of access.</Text>}
      <Box>
        <Line title="Program" detail={model.detail?.program.label} />
      </Box>
    </View>
  )
}

/**
 * The web editor's Access requirements and lesson type: coupon type (with the optional revision suggestion), the
 * academy lesson type, and prerequisite lessons with their selected assessments. Saved privately with the draft and
 * published with it; the server rechecks scope and cycles.
 */
function Settings({ model, readOnly, onSheet }: { model: LessonModel; readOnly: boolean; onSheet: (sheet: Sheet) => void }) {
  const theme = useTheme()
  const colors = useColors()
  useEffect(() => {
    if (model.requirementsState.kind === 'idle') void model.loadRequirements()
  }, [model])
  const draft = model.draft!
  const options = model.requirements
  const [dismissed, setDismissed] = useState('')
  if (model.requirementsState.kind === 'failed' && !options) {
    return <Notice icon="cloud-off" title={model.requirementsState.message} action="Retry" onAction={() => void model.loadRequirements()} />
  }
  if (!options) return <Pending label="Loading settings" />
  const coupon = options.coupon_types.find((t) => t.id === draft.coupon_type_id)
  const type = options.lesson_types.find((t) => t.id === draft.type_id)
  const suggestion = readOnly ? null : suggestCoupon(draft.title, draft.coupon_type_id, options.coupon_types)
  const suggestionKey = `${isRevision(draft.title)}:${draft.coupon_type_id}:${suggestion?.id}`
  const groups = prerequisiteGroups(draft.prerequisites ?? [])
  const lessonOf = (id: string) => options.lessons.find((l) => l.id === id)
  return (
    <View style={styles.form}>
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
      <Box>
        <Line title="Coupon type" detail={coupon?.name ?? (draft.coupon_type_id ? 'Unavailable type' : 'No coupon type')} onPress={readOnly ? undefined : () => onSheet({ kind: 'coupon' })} />
        <Line title="Lesson type" detail={type ? `${type.name}${type.retired ? ' (retired)' : ''}` : 'None'} onPress={readOnly ? undefined : () => onSheet({ kind: 'type' })} />
      </Box>
      <SectionTitle gap={10} title="Prerequisites"
        trailing={!readOnly ? <Pressable accessibilityRole="button" onPress={() => onSheet({ kind: 'prerequisites' })} hitSlop={8}><Text variant="callout" color={theme.accentText}>{groups.length ? 'Edit' : 'Add'}</Text></Pressable> : undefined} />
      {groups.length ? (
        <Box>
          {groups.map((g) => {
            const lesson = lessonOf(g.lessonId)
            const names = g.assessments.map((a) => lesson?.assessments?.find((x) => x.id === a.assessment_id)?.title ?? (a.kind === 'exam' ? 'Exam' : 'Assignment'))
            return (
              <Line key={g.lessonId} icon="square-lock-02" title={lesson?.title ?? 'Unavailable lesson'} detail={['Unlocked', ...names.map((n) => `${n} submitted`)].join(' · ')}
                trailing={readOnly ? undefined : (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${lesson?.title ?? 'prerequisite'}`} hitSlop={8}
                    onPress={() => model.setPrerequisites((draft.prerequisites ?? []).filter((p) => p.lesson_id !== g.lessonId))}>
                    <FeatureIcon name="cancel-01" size={18} color={colors.secondary} />
                  </Pressable>
                )} />
            )
          })}
        </Box>
      ) : <Text variant="small" color={colors.secondary}>No prerequisites</Text>}
    </View>
  )
}

/** One choice: the coupon type (or none) or the lesson type (or none; retired types only while this lesson uses them). */
function ChoicePage({ model, which, platform, onClose }: { model: LessonModel; which: 'coupon' | 'type'; platform: Platform; onClose: () => void }) {
  const theme = useTheme()
  const draft = model.draft!
  const options = model.requirements
  const current = which === 'coupon' ? draft.coupon_type_id ?? null : draft.type_id ?? null
  const entries = which === 'coupon'
    ? (options?.coupon_types ?? []).map((t) => ({ id: t.id, name: t.name }))
    : (options?.lesson_types ?? []).filter((t) => !t.retired || t.id === current).map((t) => ({ id: t.id, name: t.retired ? `${t.name} (retired)` : t.name }))
  const choose = (id: string | null) => {
    if (which === 'coupon') model.setCouponType(id)
    else model.setLessonType(id)
    onClose()
  }
  const tick = (on: boolean) => (on ? <FeatureIcon name="tick-02" size={20} color={theme.accentText} /> : undefined)
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={which === 'coupon' ? 'Coupon type' : 'Lesson type'} leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <ScrollView contentContainerStyle={styles.sheet}>
        <Box>
          <Line title={which === 'coupon' ? 'No coupon type' : 'None'} onPress={() => choose(null)} trailing={tick(current === null)} />
          {entries.map((e) => <Line key={e.id} title={e.name} onPress={() => choose(e.id)} trailing={tick(current === e.id)} />)}
        </Box>
      </ScrollView>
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
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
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
    </View>
  )
}

function AddMaterial({ platform, unused, canUpload, canUploadVideo, onClose, onUpload, onUploadVideo, onAssessments, onUploads }: {
  platform: Platform; unused: number; canUpload: boolean; canUploadVideo: boolean; onClose: () => void; onUpload: () => void; onUploadVideo: () => void
  onAssessments: () => void; onUploads: () => void
}) {
  const theme = useTheme()
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Add material" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <View style={styles.sheet}>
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
      <ScrollView contentContainerStyle={styles.sheet}>
        {model.optionsState.kind === 'failed' ? <Notice icon="cloud-off" title={model.optionsState.message} action="Retry" onAction={() => void model.loadOptions()} />
          : model.options === null ? <Pending label="Loading assessments" />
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
    </View>
  )
}

function UploadsPage({ model, assets, platform, onClose }: { model: LessonModel; assets: readonly LessonAsset[]; platform: Platform; onClose: () => void }) {
  const theme = useTheme()
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Uploaded files" leading={{ title: 'Close', role: 'cancel', onPress: onClose }} />
      <ScrollView contentContainerStyle={styles.sheet}>
        {!assets.length ? <Empty text="Every uploaded file is in the draft" /> : (
          <Box>
            {assets.map((a) => (
              <Line key={a.id} icon={a.kind === 'video' ? 'video-01' : 'file-02'} title={a.name} detail={`${a.kind === 'video' ? 'Video' : 'Document'} · ${ASSET_STATUS[a.status] ?? a.status}`}
                onPress={() => { model.reattach(a); onClose() }} />
            ))}
          </Box>
        )}
      </ScrollView>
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

function RenamePage({ item, platform, onClose, onSave }: { item: DraftItem; platform: Platform; onClose: () => void; onSave: (title: string) => void }) {
  const theme = useTheme()
  const colors = useColors()
  const [title, setTitle] = useState(item.title)
  const valid = !!title.trim() && title.trim().length <= 250
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Rename" leading={{ title: 'Cancel', role: 'cancel', onPress: onClose }}
        trailing={{ title: 'Save', role: 'confirm', disabled: !valid, onPress: () => onSave(title.trim()) }} />
      <View style={styles.sheet}>
        <TextInput value={title} onChangeText={setTitle} maxLength={250} autoFocus accessibilityLabel="Material title" placeholderTextColor={colors.secondary}
          style={[type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headingText: { flex: 1, minWidth: 0, fontFamily: FONTS.pageTitle, fontSize: 20, lineHeight: 26 },
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 4 },
  topRowWrap: { flexWrap: 'wrap' },
  program: { flex: 1, minWidth: 0 },
  programWrap: { flexShrink: 1, minWidth: 0 },
  saveLine: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  noShrink: { flexShrink: 0 },
  segments: { flexDirection: 'row', borderRadius: 22, padding: 3, marginTop: 4 },
  segment: { flex: 1, minHeight: 36, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  selected: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  form: { gap: 8, marginTop: 8 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  area: { minHeight: 120, paddingTop: 12, textAlignVertical: 'top' },
  sheet: { padding: 16, gap: 10 },
  uploadActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
  nested: { paddingLeft: 48 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
})
