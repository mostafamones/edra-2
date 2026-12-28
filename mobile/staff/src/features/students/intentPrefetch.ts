import { sameContext, type AcademyContext } from '../sessions/port.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import type { ReportAttendanceRow } from './contract.ts'
import { StudentAssessments, StudentLearning } from './models.ts'

/** Student profile sub-destinations eligible for session-local predictive prefetch. */
export type StudentDestination = 'learning' | 'assessments' | 'attendance'

/** Where a student navigation originated (abstract screen kind only; never stores student identifiers). */
export type StudentNavigationSource = 'profile' | StudentDestination

/** Keyset cursor for the next page of older attendance rows. */
export type AttendanceCursor = Readonly<{ before: string; beforeId: string }>

export type PrefetchCandidate = Readonly<{
  recordId: string
  from?: StudentNavigationSource
  eligible?: ReadonlySet<StudentDestination>
  attendanceCursor?: AttendanceCursor | null
}>

export type PredictorOptions = Readonly<{
  now?: () => number
  maxEvents?: number
  windowMs?: number
  halfLifeMs?: number
  minScore?: number
  maxPredictions?: number
}>

const DESTINATIONS: readonly StudentDestination[] = ['learning', 'assessments', 'attendance']

type Observation = Readonly<{
  from: StudentNavigationSource
  to: StudentDestination
  at: number
}>

/**
 * Bounded, privacy-safe in-memory intent predictor.
 *
 * Learns only abstract session-local destination transitions (e.g. `profile -> learning`,
 * `assessments -> attendance`) with recency decay. Stores no student IDs, names, phones,
 * or persistent state.
 */
export class StudentIntentPredictor {
  static readonly MAX_EVENTS = 24
  static readonly WINDOW_MS = 10 * 60_000
  /** Keep a repeated five-minute instructor workflow useful while still forgetting it within the session window. */
  static readonly HALF_LIFE_MS = 5 * 60_000
  static readonly MIN_SCORE = 0.75
  static readonly MAX_PREDICTIONS = 2

  private readonly now: () => number
  private readonly maxEvents: number
  private readonly windowMs: number
  private readonly halfLifeMs: number
  private readonly minScore: number
  private readonly maxPredictions: number
  private events: Observation[] = []

  constructor(options: PredictorOptions = {}) {
    this.now = options.now ?? Date.now
    this.maxEvents = Math.max(1, options.maxEvents ?? StudentIntentPredictor.MAX_EVENTS)
    this.windowMs = Math.max(1, options.windowMs ?? StudentIntentPredictor.WINDOW_MS)
    this.halfLifeMs = Math.max(1, options.halfLifeMs ?? StudentIntentPredictor.HALF_LIFE_MS)
    this.minScore = options.minScore ?? StudentIntentPredictor.MIN_SCORE
    this.maxPredictions = Math.max(1, options.maxPredictions ?? StudentIntentPredictor.MAX_PREDICTIONS)
  }

  /** Records one abstract navigation transition within the current session. */
  observe(from: StudentNavigationSource, to: StudentDestination): void {
    const at = this.now()
    this.prune(at)
    this.events.push({ from, to, at })
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents)
    }
  }

  /**
   * Predicts the most likely next destinations from `from`, ordered by descending confidence.
   * Returns an empty list on cold start or once prior observations have decayed/expired.
   */
  predict(
    from: StudentNavigationSource,
    options: Readonly<{ eligible?: ReadonlySet<StudentDestination>; limit?: number }> = {},
  ): StudentDestination[] {
    const at = this.now()
    this.prune(at)
    if (!this.events.length) return []

    const limit = Math.max(0, Math.min(options.limit ?? this.maxPredictions, DESTINATIONS.length))
    if (limit === 0) return []

    const scored: { destination: StudentDestination; score: number; lastAt: number }[] = []
    for (const destination of DESTINATIONS) {
      if (destination === from) continue
      if (options.eligible && !options.eligible.has(destination)) continue

      let score = 0
      let lastAt = -1
      for (const event of this.events) {
        if (event.to !== destination) continue
        const age = Math.max(0, at - event.at)
        const decay = Math.exp(-age / this.halfLifeMs)
        score += (event.from === from ? 1 : 0.35) * decay
        if (event.at > lastAt) lastAt = event.at
      }

      if (score >= this.minScore) {
        scored.push({ destination, score, lastAt })
      }
    }

    scored.sort((a, b) => (b.score - a.score) || (b.lastAt - a.lastAt))
    return scored.slice(0, limit).map((item) => item.destination)
  }

  /** Current number of retained in-memory observations (bounded by `maxEvents`). */
  get size(): number {
    this.prune(this.now())
    return this.events.length
  }

  clear(): void {
    this.events = []
  }

  private prune(at: number): void {
    const cutoff = at - this.windowMs
    if (!this.events.length || this.events[0]!.at >= cutoff) return
    this.events = this.events.filter((e) => e.at >= cutoff)
  }
}

export type StudentIntentPrefetchOptions = Readonly<{
  context: AcademyContext
  userId: string | null
  deps: TeachingDeps
  now?: () => number
  ttlMs?: number
  freshMs?: number
  deferMs?: number
  maxEntries?: number
  maxConcurrent?: number
  maxPredictions?: number
  predictor?: PredictorOptions
}>

type AttendanceEntry = {
  kind: 'attendance'
  recordId: string
  cursorKey: string
  status: 'loading' | 'loaded' | 'failed'
  items: readonly ReportAttendanceRow[]
  cancelled: boolean
  at: number
  timer: ReturnType<typeof setTimeout>
}

type LearningEntry = {
  kind: 'learning'
  recordId: string
  model: StudentLearning
  at: number
  timer: ReturnType<typeof setTimeout>
}

type AssessmentsEntry = {
  kind: 'assessments'
  recordId: string
  model: StudentAssessments
  at: number
  timer: ReturnType<typeof setTimeout>
}

type CacheEntry = LearningEntry | AssessmentsEntry | AttendanceEntry

type QueuedTask = {
  key: string
  recordId: string
  destination: StudentDestination
  run: () => Promise<void>
}

const cursorKeyOf = (cursor: AttendanceCursor) => `${cursor.before}:${cursor.beforeId}`

/**
 * Account- and academy-scoped predictive prefetcher for student profile destinations
 * (lesson access, assessments, and older attendance history).
 *
 * - Yields to visible content (`deferMs`) and runs with bounded concurrency (`maxConcurrent = 1`).
 * - Bounded in-memory cache (`maxEntries`) with short expiry (`ttlMs`).
 * - Cancels stale scheduled/queued work when navigating to another student or leaving a profile.
 * - Disposes cleanly on academy switch, epoch change, or account sign-out.
 */
export class StudentIntentPrefetch {
  static readonly TTL_MS = 30_000
  static readonly FRESH_MS = 10_000
  static readonly DEFER_MS = 180
  static readonly MAX_ENTRIES = 6
  static readonly MAX_CONCURRENT = 1
  static readonly MAX_PREDICTIONS = 2

  readonly context: AcademyContext
  readonly userId: string | null
  readonly predictor: StudentIntentPredictor

  private readonly deps: TeachingDeps
  private readonly now: () => number
  private readonly ttlMs: number
  private readonly freshMs: number
  private readonly deferMs: number
  private readonly maxEntries: number
  private readonly maxConcurrent: number
  private readonly maxPredictions: number

  private readonly entries = new Map<string, CacheEntry>()
  private queue: QueuedTask[] = []
  private running = 0
  private deferTimer: ReturnType<typeof setTimeout> | null = null
  private activeRecordId: string | null = null
  private disposed = false

  constructor(options: StudentIntentPrefetchOptions) {
    this.context = options.context
    this.userId = options.userId
    this.deps = options.deps
    this.now = options.now ?? Date.now
    this.ttlMs = Math.max(1, options.ttlMs ?? StudentIntentPrefetch.TTL_MS)
    this.freshMs = Math.max(0, options.freshMs ?? StudentIntentPrefetch.FRESH_MS)
    this.deferMs = Math.max(0, options.deferMs ?? StudentIntentPrefetch.DEFER_MS)
    this.maxEntries = Math.max(1, options.maxEntries ?? StudentIntentPrefetch.MAX_ENTRIES)
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? StudentIntentPrefetch.MAX_CONCURRENT)
    this.maxPredictions = Math.max(1, options.maxPredictions ?? StudentIntentPrefetch.MAX_PREDICTIONS)
    this.predictor = new StudentIntentPredictor({
      now: this.now,
      maxPredictions: this.maxPredictions,
      ...options.predictor,
    })
  }

  /** Records a completed/initiated student destination navigation for this account+academy session. */
  recordNavigation(from: StudentNavigationSource, to: StudentDestination): void {
    if (!this.isActiveScope()) return
    this.predictor.observe(from, to)
  }

  /**
   * Schedules background prefetch for the predicted destinations of `candidate.recordId`.
   * Deferred so visible profile content always renders and settles first.
   */
  schedule(candidate: PrefetchCandidate): void {
    if (!this.isActiveScope()) return

    // Moving to a different student cancels stale pending/queued work for earlier students.
    if (this.activeRecordId && this.activeRecordId !== candidate.recordId) {
      this.cancelPending(this.activeRecordId)
    }
    this.activeRecordId = candidate.recordId
    this.clearDeferTimer()

    const from = candidate.from ?? 'profile'
    const eligible = this.effectiveEligible(candidate)
    const predicted = this.predictor.predict(from, { eligible, limit: this.maxPredictions })
    if (!predicted.length) return

    const launch = () => {
      this.deferTimer = null
      if (!this.isActiveScope() || this.activeRecordId !== candidate.recordId) return
      for (const destination of predicted) {
        this.enqueue(candidate, destination)
      }
      this.pump()
    }

    if (this.deferMs === 0) {
      launch()
      return
    }
    this.deferTimer = setTimeout(launch, this.deferMs)
  }

  /**
   * Cancels deferred timers, queued tasks, and in-flight prefetches for `recordId`
   * (or for all records when omitted). Completed fresh entries stay available until TTL.
   */
  cancelPending(recordId?: string): void {
    if (!recordId || this.activeRecordId === recordId) {
      this.clearDeferTimer()
      if (!recordId) this.activeRecordId = null
    }
    this.queue = recordId
      ? this.queue.filter((task) => task.recordId !== recordId)
      : []

    for (const [key, entry] of [...this.entries]) {
      if (recordId && entry.recordId !== recordId) continue
      if (this.isLoading(entry)) this.drop(key)
    }
  }

  /** Hands over a prefetched `StudentLearning` model once, or null if absent/expired/failed/wrong scope. */
  takeLearning(
    recordId: string,
    context: AcademyContext,
    userId: string | null = this.userId,
  ): { model: StudentLearning; fresh: boolean } | null {
    const entry = this.takeEntry(this.key(recordId, 'learning'), context, userId)
    if (!entry || entry.kind !== 'learning') return null
    if (entry.model.state.kind === 'failed') {
      entry.model.cancel()
      return null
    }
    const fresh = this.now() - entry.at <= this.freshMs
    if (!fresh && entry.model.state.kind !== 'loading') void entry.model.load()
    return { model: entry.model, fresh }
  }

  /** Hands over a prefetched `StudentAssessments` model once, or null if absent/expired/failed/wrong scope. */
  takeAssessments(
    recordId: string,
    context: AcademyContext,
    userId: string | null = this.userId,
  ): { model: StudentAssessments; fresh: boolean } | null {
    const entry = this.takeEntry(this.key(recordId, 'assessments'), context, userId)
    if (!entry || entry.kind !== 'assessments') return null
    if (entry.model.state.kind === 'failed') {
      entry.model.cancel()
      return null
    }
    const fresh = this.now() - entry.at <= this.freshMs
    if (!fresh && entry.model.state.kind !== 'loading') void entry.model.load()
    return { model: entry.model, fresh }
  }

  /** Hands over a prefetched older-attendance page once when the cursor matches and the read succeeded. */
  takeAttendance(
    recordId: string,
    context: AcademyContext,
    cursor: AttendanceCursor,
    userId: string | null = this.userId,
  ): readonly ReportAttendanceRow[] | null {
    const entry = this.takeEntry(this.key(recordId, 'attendance'), context, userId)
    if (!entry || entry.kind !== 'attendance') return null
    if (entry.cursorKey !== cursorKeyOf(cursor) || entry.status !== 'loaded') {
      entry.cancelled = true
      return null
    }
    return entry.items
  }

  /** Drops and cancels all cached/pending prefetches (e.g. after a student mutation), preserving session patterns. */
  invalidateCache(): void {
    this.clearDeferTimer()
    this.queue = []
    for (const key of [...this.entries.keys()]) this.drop(key)
  }

  /** Ends this scope: cancels all timers and in-flight work, drops cache, and wipes learned patterns. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.activeRecordId = null
    this.invalidateCache()
    this.predictor.clear()
  }

  /** Number of currently cached entries (for tests/diagnostics). */
  get cachedCount(): number {
    return this.entries.size
  }

  private effectiveEligible(candidate: PrefetchCandidate): ReadonlySet<StudentDestination> {
    const base = candidate.eligible ? new Set(candidate.eligible) : new Set<StudentDestination>(DESTINATIONS)
    if (!candidate.attendanceCursor) base.delete('attendance')
    return base
  }

  private isActiveScope(): boolean {
    return !this.disposed && this.deps.isCurrent(this.context)
  }

  private scopeMatches(context: AcademyContext, userId: string | null): boolean {
    return this.isActiveScope() && sameContext(this.context, context) && this.userId === userId
  }

  private key(recordId: string, destination: StudentDestination): string {
    return `${this.userId ?? ''}:${this.context.academyId}:${this.context.epoch}:${recordId}:${destination}`
  }

  private isLoading(entry: CacheEntry): boolean {
    if (entry.kind === 'attendance') return entry.status === 'loading'
    return entry.model.state.kind === 'loading'
  }

  private enqueue(candidate: PrefetchCandidate, destination: StudentDestination): void {
    const key = this.key(candidate.recordId, destination)
    const existing = this.entries.get(key)
    if (existing) {
      if (this.now() - existing.at <= this.ttlMs) {
        if (existing.kind !== 'attendance' || (candidate.attendanceCursor && existing.cursorKey === cursorKeyOf(candidate.attendanceCursor))) {
          return
        }
      }
      this.drop(key)
    }
    if (this.queue.some((task) => task.key === key)) return

    if (destination === 'learning') {
      this.queue.push({
        key,
        recordId: candidate.recordId,
        destination,
        run: async () => {
          if (!this.isActiveScope()) return
          const model = new StudentLearning(this.context, candidate.recordId, this.deps)
          const entry: LearningEntry = {
            kind: 'learning',
            recordId: candidate.recordId,
            model,
            at: this.now(),
            timer: setTimeout(() => this.drop(key), this.ttlMs),
          }
          this.store(key, entry)
          await model.load()
          if (this.entries.get(key) === entry && (model.state.kind === 'failed' || !this.isActiveScope())) {
            this.drop(key)
          }
        },
      })
      return
    }

    if (destination === 'assessments') {
      this.queue.push({
        key,
        recordId: candidate.recordId,
        destination,
        run: async () => {
          if (!this.isActiveScope()) return
          const model = new StudentAssessments(this.context, candidate.recordId, this.deps)
          const entry: AssessmentsEntry = {
            kind: 'assessments',
            recordId: candidate.recordId,
            model,
            at: this.now(),
            timer: setTimeout(() => this.drop(key), this.ttlMs),
          }
          this.store(key, entry)
          await model.load()
          if (this.entries.get(key) === entry && (model.state.kind === 'failed' || !this.isActiveScope())) {
            this.drop(key)
          }
        },
      })
      return
    }

    const cursor = candidate.attendanceCursor
    if (!cursor) return
    this.queue.push({
      key,
      recordId: candidate.recordId,
      destination,
      run: async () => {
        if (!this.isActiveScope()) return
        const entry: AttendanceEntry = {
          kind: 'attendance',
          recordId: candidate.recordId,
          cursorKey: cursorKeyOf(cursor),
          status: 'loading',
          items: [],
          cancelled: false,
          at: this.now(),
          timer: setTimeout(() => this.drop(key), this.ttlMs),
        }
        this.store(key, entry)
        const path = `api/v1/academies/${this.context.academyId}/students/${candidate.recordId}/parent-report/attendance?before=${encodeURIComponent(cursor.before)}&before_id=${encodeURIComponent(cursor.beforeId)}`
        const result = await this.deps.api.get<{ items: ReportAttendanceRow[] }>(path)
        if (entry.cancelled || !this.isActiveScope() || this.entries.get(key) !== entry) return
        if (result.ok) {
          entry.items = result.value.items ?? []
          entry.status = 'loaded'
        } else {
          entry.status = 'failed'
          this.drop(key)
        }
      },
    })
  }

  private pump(): void {
    while (!this.disposed && this.running < this.maxConcurrent && this.queue.length > 0) {
      const task = this.queue.shift()!
      if (!this.isActiveScope()) {
        this.queue = []
        return
      }
      this.running++
      void task.run().finally(() => {
        this.running--
        this.pump()
      })
    }
  }

  private store(key: string, entry: CacheEntry): void {
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.drop(oldest)
    }
    this.entries.set(key, entry)
  }

  private takeEntry(key: string, context: AcademyContext, userId: string | null): CacheEntry | null {
    if (!this.scopeMatches(context, userId)) return null
    const entry = this.entries.get(key)
    if (!entry) return null
    clearTimeout(entry.timer)
    this.entries.delete(key)
    this.queue = this.queue.filter((task) => task.key !== key)
    if (this.now() - entry.at > this.ttlMs) {
      this.cancelEntry(entry)
      return null
    }
    return entry
  }

  private drop(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    clearTimeout(entry.timer)
    this.entries.delete(key)
    this.cancelEntry(entry)
  }

  private cancelEntry(entry: CacheEntry): void {
    if (entry.kind === 'attendance') {
      entry.cancelled = true
      return
    }
    entry.model.cancel()
  }

  private clearDeferTimer(): void {
    if (this.deferTimer === null) return
    clearTimeout(this.deferTimer)
    this.deferTimer = null
  }
}
