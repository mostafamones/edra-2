import { useEffect, useState, type ReactNode } from 'react'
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

type StackRoutes = readonly Readonly<{ key: string; element: ReactNode; guarded?: boolean }>[]

/** The models of one Learning tab (one academy selection): the catalog and one shared model per open lesson. */
export class LearningModels {
  readonly catalog: CatalogModel
  readonly lessons: LessonModels<LessonModel>

  constructor(context: AcademyContext, deps: TeachingDeps, media: LessonMedia | null) {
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
