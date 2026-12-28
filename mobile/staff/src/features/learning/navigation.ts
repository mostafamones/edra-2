import { Model } from '../../core/model.ts'

export type LearningSegment = 'lessons' | 'assessments' | 'exams'

export type LearningRoute =
  | Readonly<{ key: string; kind: 'lesson'; lessonId: string; title: string }>
  | Readonly<{ key: string; kind: 'editor'; lessonId: string }>
  | Readonly<{ key: string; kind: 'history'; lessonId: string; title: string }>
  | Readonly<{ key: string; kind: 'access'; lessonId: string; title: string }>
  | Readonly<{ key: string; kind: 'accessRecord'; lessonId: string; title: string; record: Readonly<{ id: string; full_name: string }> }>
  | Readonly<{ key: string; kind: 'create' }>
  /** One exam's workspace; `recordId` opens that student's marking sheet once the roster arrives. */
  | Readonly<{ key: string; kind: 'exam'; examId: string; title: string; recordId?: string }>

/**
 * A Learning route's stack options, known before its screen's code loads: lessons draw under a transparent bar, the
 * editors are guarded (their own Done/Cancel decide leaving) and an exam's workspace is presented full screen.
 */
export function learningRouteOptions(route: LearningRoute): Readonly<{ overlayHeader?: boolean; guarded?: boolean; modal?: boolean }> {
  switch (route.kind) {
    case 'lesson': return { overlayHeader: true }
    case 'editor': return { guarded: true, overlayHeader: true }
    case 'create': return { guarded: true }
    case 'exam': return { modal: true }
    default: return {}
  }
}

type Without<T> = T extends unknown ? Omit<T, 'key'> : never

/**
 * The Learning tab for one academy selection: the Lessons / Assessments switch and the lesson stack. A lesson's
 * delivery, editor and history routes share one lesson model (see `LessonModels`), so the editor's saved draft is what
 * delivery shows.
 */
export class LearningNavigator extends Model {
  segment: LearningSegment
  path: readonly LearningRoute[] = []
  private next = 0

  constructor(initialSegment: LearningSegment = 'lessons') {
    super()
    this.segment = initialSegment
  }

  show(segment: LearningSegment) {
    if (this.segment === segment) return
    this.segment = segment
    this.changed()
  }

  push(route: Without<LearningRoute>) {
    // A lesson has one editor: a repeated Edit (a double tap, a bar button firing twice) never stacks another.
    if (route.kind === 'editor' && this.path.some((r) => r.kind === 'editor' && r.lessonId === route.lessonId)) return
    this.path = [...this.path, { ...route, key: `${route.kind}:${++this.next}` } as LearningRoute]
    this.changed()
  }

  /** Replaces the finished creation with its lesson's editor. */
  replaceTop(route: Without<LearningRoute>) {
    this.path = [...this.path.slice(0, -1), { ...route, key: `${route.kind}:${++this.next}` } as LearningRoute]
    this.changed()
  }

  pop = (length: number) => {
    if (length >= this.path.length) return
    this.path = this.path.slice(0, length)
    this.changed()
  }

  /** Lessons still shown by some route (their models stay alive). */
  get lessonIds(): ReadonlySet<string> {
    return new Set(this.path.flatMap((r) => ('lessonId' in r ? [r.lessonId] : [])))
  }
}

/** One model per open lesson, shared by its routes and disposed once no route shows the lesson. */
export class LessonModels<M extends { dispose(): void }> {
  private readonly models = new Map<string, M>()
  private readonly make: (lessonId: string) => M

  constructor(make: (lessonId: string) => M) {
    this.make = make
  }

  get(lessonId: string): M {
    let model = this.models.get(lessonId)
    if (!model) this.models.set(lessonId, (model = this.make(lessonId)))
    return model
  }

  /** Drops models of lessons no longer on the stack. */
  keep(lessonIds: ReadonlySet<string>) {
    for (const [id, model] of this.models) {
      if (lessonIds.has(id)) continue
      model.dispose()
      this.models.delete(id)
    }
  }
}
