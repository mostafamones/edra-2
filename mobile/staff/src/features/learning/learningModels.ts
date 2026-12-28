import type { AcademyContext } from '../sessions/port.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { CatalogModel, LessonModel, type LessonMedia } from './models.ts'
import { LessonModels } from './navigation.ts'
import { ExamModels, ExamSheetPrefetch, ExamWorkspace } from './exams/models.ts'

// The Learning models live with the shell (data, read ahead and kept across routes); the screens in `routes.tsx` load
// when Learning is first opened.

/** The models of one Learning tab (one academy selection): the catalog and one shared model per open lesson. */
export class LearningModels {
  readonly catalog: CatalogModel
  readonly lessons: LessonModels<LessonModel>
  readonly exams: ExamModels
  /** Marking sheets read ahead from a student's Needs action list. */
  readonly examSheets: ExamSheetPrefetch

  constructor(context: AcademyContext, deps: TeachingDeps, media: LessonMedia | null) {
    this.exams = new ExamModels((examId) => new ExamWorkspace(context, examId, deps))
    this.examSheets = new ExamSheetPrefetch(this.exams, deps)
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
    this.examSheets.dispose()
    this.exams.dispose()
  }
}
