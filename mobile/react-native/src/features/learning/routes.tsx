import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useTheme } from '../../design/theme.ts'
import { LessonAccessPageView } from '../students/LearningAccess.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { LessonEditor } from './LessonEditor.tsx'
import { CreateLessonPage, LessonAccessList, LessonAccessListPage, LessonHistoryPage } from './LessonPages.tsx'
import { ACADEMY_ZONE, LessonScreen, type Platform } from './LessonScreen.tsx'
import { CatalogModel, CreateLessonModel, LessonModel, type LessonMedia } from './models.ts'
import { LessonModels, type LearningNavigator } from './navigation.ts'
import { programLabel } from './present.ts'
import { ExamScreen, ExamSheetScreen } from './exams/ExamScreens.tsx'
import { ExamEditor } from './exams/ExamEditor.tsx'
import { ExamEditorModel } from './exams/editor.ts'
import { AssignmentEditor } from './assignments/AssignmentEditor.tsx'
import { AssignmentEditorModel } from './assignments/editor.ts'
import { assignmentEvents } from './assignments/events.ts'
import { AcademyResource } from '../teaching/models.ts'
import type { GroupsPage } from '../teaching/contract.ts'
import { Empty, Pending } from '../teaching/ui.tsx'
import { ExamModels, ExamSheetModel, ExamWorkspace } from './exams/models.ts'

type StackRoutes = readonly Readonly<{ key: string; element: ReactNode; guarded?: boolean }>[]

/** The models of one Learning tab (one academy selection): the catalog and one shared model per open lesson. */
export class LearningModels {
  readonly catalog: CatalogModel
  readonly lessons: LessonModels<LessonModel>
  readonly exams: ExamModels

  constructor(context: AcademyContext, deps: TeachingDeps, media: LessonMedia | null) {
    this.exams = new ExamModels((examId) => new ExamWorkspace(context, examId, deps))
    const catalog = new CatalogModel(context, deps)
    this.catalog = catalog
    this.lessons = new LessonModels((lessonId) => new LessonModel(context, lessonId, deps, media, {
      onChanged: () => catalog.markStale(),
      onLost: (id) => catalog.evict(id),
    }))
  }

  /** The academy selection or account ended: every lesson model stops (timers, uploads, temporary copies). */
  dispose() {
    this.lessons.keep(new Set())
    this.exams.dispose()
  }
}

/** The lesson's path for headers: program and section, from the catalog row when known. */
function lessonPath(catalog: CatalogModel, lessonId: string): string | null {
  const data = catalog.catalog
  const row = data?.lessons.find((l) => l.id === lessonId)
  if (!data || !row) return null
  const program = data.programs.find((p) => p.id === row.program_id)
  return [program ? programLabel(program) : null, ...row.section_path].filter(Boolean).join(' › ') || null
}

/** The Learning tab's pushed routes. Editing and creating are guarded (their own Done/Cancel decide leaving). */
export function learningRoutes({ context, deps, navigator, models, platform }: {
  context: AcademyContext; deps: TeachingDeps; navigator: LearningNavigator; models: LearningModels; platform: Platform & Pick<SessionsPlatform, 'Menu'>
}): StackRoutes {
  return navigator.path.map((route, index) => {
    const done = () => {
      navigator.pop(index)
      if (index === 0) void models.catalog.refreshIfStale()
    }
    switch (route.kind) {
      case 'lesson':
        return {
          key: route.key,
          element: <LessonScreen key={route.key} model={models.lessons.get(route.lessonId)} path={lessonPath(models.catalog, route.lessonId)} platform={platform}
            onEdit={() => navigator.push({ kind: 'editor', lessonId: route.lessonId })}
            onHistory={() => navigator.push({ kind: 'history', lessonId: route.lessonId, title: models.lessons.get(route.lessonId).draft?.title ?? route.title })}
            onAccess={() => navigator.push({ kind: 'access', lessonId: route.lessonId, title: models.lessons.get(route.lessonId).draft?.title ?? route.title })} />,
        }
      case 'editor':
        return { key: route.key, guarded: true, element: <LessonEditor key={route.key} model={models.lessons.get(route.lessonId)} platform={platform} onDone={done} /> }
      case 'history':
        return { key: route.key, element: <LessonHistoryPage key={route.key} model={models.lessons.get(route.lessonId)} title={route.title} platform={platform} /> }
      case 'access':
        return {
          key: route.key,
          element: <AccessRoute key={route.key} context={context} deps={deps} lessonId={route.lessonId} title={route.title} platform={platform}
            onOpen={(record) => navigator.push({ kind: 'accessRecord', lessonId: route.lessonId, title: route.title, record })} />,
        }
      case 'accessRecord':
        return {
          key: route.key,
          element: <LessonAccessPageView key={route.key} context={context} deps={deps} record={route.record} lessonId={route.lessonId} title={route.title}
            leading={undefined} trailing={undefined} timeZone={ACADEMY_ZONE} platform={platform} />,
        }
      case 'exam':
        return {
          key: route.key,
          element: <ExamRoute key={route.key} models={models} examId={route.examId} platform={platform}
            onEdit={() => navigator.push({ kind: 'examEditor', examId: route.examId })}
            onOpenStudent={(student) => navigator.push({ kind: 'examStudent', examId: route.examId, recordId: student.annual_student_record_id, title: student.full_name })} />,
        }
      case 'examStudent':
        return {
          key: route.key,
          guarded: true,
          element: <ExamStudentRoute key={route.key} models={models} deps={deps} examId={route.examId} recordId={route.recordId} platform={platform} onDone={() => navigator.pop(index)} />,
        }
      case 'examEditor':
        return {
          key: route.key,
          guarded: true,
          element: <ExamEditorRoute key={route.key} context={context} deps={deps} models={models} examId={route.examId} platform={platform}
            onDone={() => {
              navigator.pop(index)
              if (route.examId) void models.exams.peek(route.examId)?.load()
            }} />,
        }
      case 'assignmentEditor':
        return {
          key: route.key,
          guarded: true,
          element: <AssignmentEditorRoute key={route.key} context={context} deps={deps} models={models} assignmentId={route.assignmentId} platform={platform} onDone={() => navigator.pop(index)} />,
        }
      case 'create':
        return {
          key: route.key,
          guarded: true,
          element: <CreateRoute key={route.key} context={context} deps={deps} catalog={models.catalog} platform={platform} onCancel={() => navigator.pop(index)}
            onCreated={(lessonId, title) => {
              models.catalog.markStale()
              navigator.replaceTop({ kind: 'lesson', lessonId, title })
              navigator.push({ kind: 'editor', lessonId })
            }} />,
        }
    }
  })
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
 * Whether this person is an academy manager, from the Lessons catalog: loaded here when the editor is reached first
 * (through Assignments, Exams or Home), and followed so the controls appear once it answers.
 */
function useManager(models: LearningModels) {
  useModel(models.catalog)
  useEffect(() => {
    if (!models.catalog.catalog && models.catalog.state.kind !== 'loading') void models.catalog.load()
  }, [models.catalog])
  return !!models.catalog.catalog?.manager
}

/** Holds the exam's shared workspace while the route is shown. */
function useExamWorkspace(models: LearningModels, examId: string) {
  const [handle] = useState(() => models.exams.acquire(examId))
  useEffect(() => handle.release, [handle])
  return handle.model
}

function ExamRoute({ models, examId, onOpenStudent, onEdit, platform }: {
  models: LearningModels; examId: string; onOpenStudent: (student: { annual_student_record_id: string; full_name: string }) => void; onEdit: () => void; platform: Platform
}) {
  const workspace = useExamWorkspace(models, examId)
  return <ExamScreen model={workspace} onOpenStudent={onOpenStudent} onEdit={onEdit} platform={platform} />
}

/** New or existing exam preparation over the academy structure (grades, tracks, groups of the open year). */
function ExamEditorRoute({ context, deps, models, examId, onDone, platform }: {
  context: AcademyContext; deps: TeachingDeps; models: LearningModels; examId: string | null; onDone: () => void; platform: Platform
}) {
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  useEffect(() => void structure.load(), [structure])
  const year = structure.value?.academic_year?.id ?? null
  const manager = useManager(models)
  const [model, setModel] = useState<ExamEditorModel | null>(() => (examId ? new ExamEditorModel(context, deps, { examId }) : null))
  useEffect(() => {
    if (!model && year) setModel(new ExamEditorModel(context, deps, { yearId: year }))
  }, [model, year, context, deps])
  useEffect(() => () => model?.dispose(), [model])
  if (!model) {
    const body = structure.state.kind === 'failed' ? <Empty text={structure.state.message} action="Retry" onAction={() => void structure.load()} />
      : structure.value && !year ? <Empty text="No open academic year" /> : <Pending label="Loading" />
    return <EditorShell platform={platform} onDone={onDone}>{body}</EditorShell>
  }
  return <ExamEditor model={model} structure={structure.value} manager={manager} onDone={onDone} platform={platform} />
}

function ExamStudentRoute({ models, deps, examId, recordId, onDone, platform }: {
  models: LearningModels; deps: TeachingDeps; examId: string; recordId: string; onDone: () => void; platform: Platform
}) {
  const workspace = useExamWorkspace(models, examId)
  const [sheet] = useState(() => new ExamSheetModel(workspace, recordId, deps))
  useEffect(() => {
    // Opened directly (no exam route behind it): the sheet needs the exam document too.
    if (!workspace.exam && workspace.state.kind !== 'loading') void workspace.load()
    return () => sheet.dispose()
  }, [workspace, sheet])
  return <ExamSheetScreen model={sheet} onDone={onDone} platform={platform} />
}

/** New or existing assignment preparation over the academy structure of the open year. */
function AssignmentEditorRoute({ context, deps, models, assignmentId, onDone, platform }: {
  context: AcademyContext; deps: TeachingDeps; models: LearningModels; assignmentId: string | null; onDone: () => void; platform: Platform
}) {
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  useEffect(() => void structure.load(), [structure])
  const year = structure.value?.academic_year?.id ?? null
  const manager = useManager(models)
  const changed = () => assignmentEvents.emit()
  const [model, setModel] = useState<AssignmentEditorModel | null>(() => (assignmentId ? new AssignmentEditorModel(context, deps, { assignmentId }, changed) : null))
  useEffect(() => {
    if (!model && year) setModel(new AssignmentEditorModel(context, deps, { yearId: year }, changed))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, year, context, deps])
  useEffect(() => () => model?.dispose(), [model])
  if (!model) {
    const body = structure.state.kind === 'failed' ? <Empty text={structure.state.message} action="Retry" onAction={() => void structure.load()} />
      : structure.value && !year ? <Empty text="No open academic year" /> : <Pending label="Loading" />
    return <EditorShell platform={platform} onDone={onDone} title="New assignment">{body}</EditorShell>
  }
  return <AssignmentEditor model={model} structure={structure.value} manager={manager} onDone={onDone} platform={platform} />
}

function EditorShell({ platform, onDone, title = 'New exam', children }: { platform: Platform; onDone: () => void; title?: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title} leading={{ title: 'Done', onPress: onDone }} />
      {children}
    </View>
  )
}
