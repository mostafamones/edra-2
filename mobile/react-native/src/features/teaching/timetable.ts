import type { SchedulesPage, StartableSchedule } from '../sessions/contract.ts'
import type { LoadState } from '../sessions/live.ts'
import { readMessage } from '../sessions/outcome.ts'
import { Model, sameContext, type AcademyContext, type Ownership, type RequestPort, type Result } from '../sessions/port.ts'

const PAGE = 100
/** A safety bound on pages per load; an academy beyond it shows what loaded and reports it. */
const MAX_PAGES = 20

/**
 * Every active schedule of the selected academy's open year (`GET /schedules`, all pages), with the academy's
 * time zone and today. Teaching derives its calendar and agenda from it. Only the newest load for the current
 * academy commits; a context change drops the previous academy's schedules at once.
 */
export class TimetableModel extends Model {
  state: LoadState = { kind: 'idle' }
  schedules: readonly StartableSchedule[] = []
  timeZone: string | null = null
  /** The academy's calendar day when the server answered. */
  today: string | null = null
  hasOpenYear = true
  /** When this academy's timetable last loaded, for the offline "Last updated" line. */
  loadedAt: Date | null = null
  /** True when the page bound stopped the load before the last page. */
  truncated = false
  context: AcademyContext | null = null
  private generation = 0
  private readonly api: RequestPort
  private readonly isCurrent: (context: AcademyContext) => boolean
  private readonly owner: Ownership

  private readonly archive: 'active' | 'all'

  /** `archive: 'all'` also lists archived schedules (schedule management); the calendar uses active ones only. */
  constructor(deps: { api: RequestPort; isCurrent: (context: AcademyContext) => boolean; owner: Ownership; archive?: 'active' | 'all' }) {
    super()
    this.archive = deps.archive ?? 'active'
    this.api = deps.api
    this.isCurrent = deps.isCurrent
    this.owner = deps.owner
  }

  async load(next: AcademyContext | null = this.context): Promise<void> {
    if (!sameContext(next, this.context)) {
      this.schedules = []
      this.timeZone = null
      this.today = null
      this.truncated = false
      this.loadedAt = null
    }
    this.context = next
    const generation = ++this.generation
    if (!next) {
      this.state = { kind: 'idle' }
      return this.changed()
    }
    this.state = { kind: 'loading' }
    this.changed()
    const stale = () => generation !== this.generation || !sameContext(this.context, next) || !this.isCurrent(next)
    const collected: StartableSchedule[] = []
    let offset: number | null = 0
    let first: SchedulesPage | null = null
    for (let page = 0; offset !== null && page < MAX_PAGES; page++) {
      const result: Result<SchedulesPage> = await this.api.get<SchedulesPage>(`api/v1/academies/${next.academyId}/schedules?limit=${PAGE}&offset=${offset}${this.archive === 'all' ? '&archive=all' : ''}`)
      if (stale()) return
      if (!result.ok) {
        const { error } = result
        if (error.kind === 'unauthenticated') return this.owner.onUnauthenticated()
        if (error.kind === 'forbidden') {
          this.schedules = []
          this.state = { kind: 'idle' }
          this.changed()
          return this.owner.onForbidden()
        }
        // A failed refresh keeps the last complete timetable.
        this.state = error.kind === 'cancelled'
          ? { kind: this.schedules.length ? 'loaded' : 'idle' }
          : { kind: 'failed', message: readMessage(error) }
        return this.changed()
      }
      first ??= result.value
      const known = new Set(collected.map((s) => s.id))
      collected.push(...result.value.schedules.filter((s) => !known.has(s.id)))
      offset = result.value.next_offset
    }
    this.schedules = collected
    this.truncated = offset !== null
    this.timeZone = first!.time_zone
    this.today = first!.today
    this.hasOpenYear = first!.academic_year !== null
    this.loadedAt = new Date()
    this.state = { kind: 'loaded' }
    this.changed()
  }
}
