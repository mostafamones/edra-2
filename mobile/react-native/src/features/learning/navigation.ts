import { Model } from '../../core/model.ts'

export type LearningSegment = 'lessons' | 'assessments' | 'exams'

export type LearningRoute =
  | Readonly<{ key: string; kind: 'lesson'; lessonId: string; title: string }>
  | Readonly<{ key: string; kind: 'editor'; lessonId: string }>
  | Readonly<{ key: string; kind: 'history'; lessonId: string; title: string }>
  | Readonly<{ key: string; kind: 'access'; lessonId: string; title: string }>
  | Readonly<{ key: string; kind: 'accessRecord'; lessonId: string; title: string; record: Readonly<{ id: string; full_name: string }> }>
  | Readonly<{ key: string; kind: 'create' }>
  | Readonly<{ key: string; kind: 'exam'; examId: string; title: string }>
  | Readonly<{ key: string; kind: 'examStudent'; examId: string; recordId: string; title: string }>
  | Readonly<{ key: string; kind: 'examEditor'; examId: string | null }>
  | Readonly<{ key: string; kind: 'assignmentEditor'; assignmentId: string | null }>

type Without<T> = T extends unknown ? Omit<T, 'key'> : never

/**
 * The Learning tab for one academy selection: the Lessons / Assessments switch and the lesson stack. A lesson's
 * delivery, editor and history routes share one lesson model (see `LessonModels`), so the editor's saved draft is what
 * delivery shows.
 */
export class LearningNavigator extends Model {
  segment: LearningSegment = 'lessons'
  path: readonly LearningRoute[] = []
  private next = 0

  show(segment: LearningSegment) {
    if (this.segment === segment) return
    this.segment = segment
    this.changed()
  }

  push(route: Without<LearningRoute>) {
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
