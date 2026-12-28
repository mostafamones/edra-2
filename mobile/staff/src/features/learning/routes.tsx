import { useEffect, useState } from 'react'
import { LessonAccessPageView } from '../students/LearningAccess.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { LessonEditor } from './LessonEditor.tsx'
import { CreateLessonPage, LessonAccessList, LessonAccessListPage, LessonHistoryPage } from './LessonPages.tsx'
import { ACADEMY_ZONE, LessonScreen, type Platform } from './LessonScreen.tsx'
import type { LearningModels } from './learningModels.ts'
import { CreateLessonModel, type CatalogModel } from './models.ts'
import type { LearningNavigator, LearningRoute } from './navigation.ts'
import { programLabel } from './present.ts'
import { ExamWorkspaceSurface } from './exams/surface.ts'
import type { NoteSeed } from '../notes/contract.ts'
import { seedRecord } from '../notes/present.ts'
import type { Feedback } from '../assignments/environment.ts'
import type { NoteSheetRenderer } from '../assignments/MarkingSheet.tsx'
import type { AssessmentPlatform } from '../assignments/platform.ts'
import { WorkspaceView } from '../assignments/WorkspaceScreen.tsx'

/** The lesson's path for headers: program and section, from the catalog row when known. */
function lessonPath(catalog: CatalogModel, lessonId: string): string | null {
  const data = catalog.catalog
  const row = data?.lessons.find((l) => l.id === lessonId)
  if (!data || !row) return null
  const program = data.programs.find((p) => p.id === row.program_id)
  return [program ? programLabel(program) : null, ...row.section_path].filter(Boolean).join(' › ') || null
}

/** What one Learning route needs from the shell. */
export type LearningRouteProps = Readonly<{
  route: LearningRoute
  /** The route's position in the stack, for closing back to the page below it. */
  index: number
  context: AcademyContext; deps: TeachingDeps; navigator: LearningNavigator; models: LearningModels; platform: Platform & Pick<SessionsPlatform, 'Menu'>
  /** The shared assessment workspace (exams present it as assignments do), with haptics and the marking sheet's notes. */
  assessments: { platform: AssessmentPlatform; feedback?: (kind: Feedback) => void; noteSheet?: NoteSheetRenderer }
  /** Starts a student note from a route that knows the student (a student's lesson access). */
  onAddNote?: (seed: NoteSeed) => void
}>

/**
 * One of the Learning tab's pushed routes; `learningRouteOptions` gives its stack options. Lesson editing and creating
 * are guarded (their own Done/Cancel decide leaving). Assignments and exams are authored on the web; the companion
 * marks them and applies managers' scoring corrections.
 */
export function LearningRouteScreen({ route, index, context, deps, navigator, models, platform, assessments, onAddNote }: LearningRouteProps) {
  const done = () => {
    navigator.pop(index)
    if (index === 0) void models.catalog.refreshIfStale()
  }
  switch (route.kind) {
    case 'lesson':
      return <LessonScreen model={models.lessons.get(route.lessonId)} path={lessonPath(models.catalog, route.lessonId)} platform={platform}
        onEdit={() => navigator.push({ kind: 'editor', lessonId: route.lessonId })}
        onHistory={() => navigator.push({ kind: 'history', lessonId: route.lessonId, title: models.lessons.get(route.lessonId).draft?.title ?? route.title })}
        onAccess={() => navigator.push({ kind: 'access', lessonId: route.lessonId, title: models.lessons.get(route.lessonId).draft?.title ?? route.title })} />
    case 'editor':
      return <LessonEditor model={models.lessons.get(route.lessonId)} platform={platform} onDone={done} />
    case 'history':
      return <LessonHistoryPage model={models.lessons.get(route.lessonId)} title={route.title} platform={platform} />
    case 'access':
      return <AccessRoute context={context} deps={deps} lessonId={route.lessonId} title={route.title} platform={platform}
        onOpen={(record) => navigator.push({ kind: 'accessRecord', lessonId: route.lessonId, title: route.title, record })} />
    case 'accessRecord':
      return <LessonAccessPageView context={context} deps={deps} record={route.record} lessonId={route.lessonId} title={route.title}
        leading={undefined} timeZone={ACADEMY_ZONE} platform={platform}
        trailing={onAddNote ? {
          title: 'Add note', icon: 'hugeicons-pencil-edit-02',
          onPress: () => onAddNote({ kind: 'student', student: { id: route.record.id, name: route.record.full_name }, records: [seedRecord('content_lesson', route.lessonId, route.title)] }),
        } : undefined} />
    case 'exam':
      return <ExamWorkspaceRoute models={models} deps={deps} examId={route.examId} title={route.title} focusRecordId={route.recordId}
        assessments={assessments} onClose={() => navigator.pop(index)} />
    case 'create':
      return <CreateRoute context={context} deps={deps} catalog={models.catalog} platform={platform} onCancel={() => navigator.pop(index)}
        onCreated={(lessonId, title) => {
          models.catalog.markStale()
          navigator.replaceTop({ kind: 'lesson', lessonId, title })
          navigator.push({ kind: 'editor', lessonId })
        }} />
  }
}

function AccessRoute({ context, deps, lessonId, title, onOpen, platform }: {
  context: AcademyContext; deps: TeachingDeps; lessonId: string; title: string; onOpen: (record: { id: string; full_name: string }) => void; platform: Platform
}) {
  const [list] = useState(() => new LessonAccessList(context, lessonId, deps))
  return <LessonAccessListPage list={list} title={title} onOpen={onOpen} platform={platform} />
}

function CreateRoute({ context, deps, catalog, onCancel, onCreated, platform }: {
  context: AcademyContext; deps: TeachingDeps; catalog: CatalogModel; onCancel: () => void; onCreated: (lessonId: string, title: string) => void; platform: Platform
}) {
  const [model] = useState(() => new CreateLessonModel(context, deps))
  useModel(catalog)
  useEffect(() => {
    if (!catalog.catalog && catalog.state.kind !== 'loading') void catalog.load()
  }, [catalog])
  return <CreateLessonPage model={model} catalog={catalog} onCancel={onCancel} onCreated={onCreated} platform={platform} />
}

/**
 * One exam on the shared assessment workspace, as assignments: Students and Scan, filters, selection and
 * announcement, and the same marking sheet. `focusRecordId` opens that student's sheet once the roster arrives
 * (from a profile, a record or a notification); a sheet read ahead from the profile opens on its data.
 */
export function ExamWorkspaceRoute({ models, deps, examId, title, focusRecordId, assessments, onClose }: {
  models: LearningModels; deps: TeachingDeps; examId: string; title: string; focusRecordId?: string
  assessments: { platform: AssessmentPlatform; feedback?: (kind: Feedback) => void; noteSheet?: NoteSheetRenderer }
  onClose: () => void
}) {
  const [{ surface, release }] = useState(() => {
    const handle = models.exams.acquire(examId)
    const prefetched = focusRecordId ? models.examSheets.take(examId, focusRecordId) : null
    const focus = focusRecordId ? { recordId: focusRecordId, sheet: prefetched?.sheet ?? null, release: prefetched?.release } : null
    return { surface: new ExamWorkspaceSurface(handle.model, deps, { title, feedback: assessments.feedback, focus }), release: handle.release }
  })
  useEffect(() => () => {
    surface.dispose()
    release()
  }, [surface, release])
  return <WorkspaceView model={surface} platform={assessments.platform} onClose={onClose} noteSheet={assessments.noteSheet} />
}
