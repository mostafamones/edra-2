import { Model } from '../../core/model.ts'
import { LatestRequest } from '../../core/ownership.ts'
import { recordKey, type NormalizedRecord } from './contract.ts'
import type { RecordPickerKindChip, RecordSearchSource } from './sources.ts'

export type RecordSearchState = 'idle' | 'loading' | 'loadingMore' | 'loaded' | 'failed'

export const RECORD_SEARCH_DEBOUNCE_MS = 250

export class RecordSearchController<T extends NormalizedRecord = NormalizedRecord> extends Model {
  query = ''
  kind: string | null = null
  items: T[] = []
  hasMore = false
  rawOffset = 0
  state: RecordSearchState = 'idle'
  error: string | null = null
  loadMoreError: string | null = null

  private source: RecordSearchSource<T> | null
  private readonly debounceMs: number
  private readonly req = new LatestRequest()
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private disposed = false

  constructor(source: RecordSearchSource<T> | null = null, options?: { debounceMs?: number }) {
    super()
    this.source = source
    this.kind = source?.defaultKind ?? null
    this.debounceMs = options?.debounceMs ?? RECORD_SEARCH_DEBOUNCE_MS
  }

  get kinds(): readonly RecordPickerKindChip[] {
    return this.source?.kinds ?? []
  }

  get maxQueryLength(): number {
    return this.source?.maxQueryLength ?? 200
  }

  private clearTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
  }

  private scheduleInitialSearch(): void {
    this.clearTimer()
    this.req.cancel()
    const gen = ++this.generation
    if (!this.source || this.disposed) return

    this.state = 'loading'
    this.error = null
    this.loadMoreError = null
    this.changed()

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      if (this.disposed || gen !== this.generation) return
      void this.runSearch('initial', gen)
    }, this.debounceMs)
  }

  /** Starts the initial debounced search (with the current query, e.g. empty string). */
  start(): void {
    if (this.disposed || !this.source) return
    this.scheduleInitialSearch()
  }

  setQuery(q: string): void {
    if (this.disposed) return
    this.query = q
    this.scheduleInitialSearch()
  }

  clear(): void {
    if (this.disposed) return
    if (this.query === '') return
    this.setQuery('')
  }

  setKind(kind: string): void {
    if (this.disposed || !this.source) return
    if (!this.source.kinds.some((k) => k.key === kind)) return
    if (this.kind === kind) return

    this.kind = kind
    this.clearTimer()
    this.req.cancel()
    const gen = ++this.generation
    this.items = []
    this.rawOffset = 0
    this.hasMore = false
    this.error = null
    this.loadMoreError = null
    this.state = 'loading'
    this.changed()

    void this.runSearch('initial', gen)
  }

  loadMore(): void {
    if (this.disposed || !this.source) return
    if (!this.hasMore || this.state === 'loadingMore' || this.state === 'loading') return
    void this.runSearch('more', this.generation)
  }

  retry(): void {
    if (this.disposed || !this.source) return
    this.clearTimer()
    if (this.items.length > 0 && this.loadMoreError !== null) {
      void this.runSearch('more', this.generation)
      return
    }
    const gen = ++this.generation
    void this.runSearch('initial', gen)
  }

  setSource(source: RecordSearchSource<T> | null): void {
    this.clearTimer()
    this.req.cancel()
    this.generation += 1
    this.source = source
    this.query = ''
    this.kind = source?.defaultKind ?? null
    this.items = []
    this.rawOffset = 0
    this.hasMore = false
    this.state = 'idle'
    this.error = null
    this.loadMoreError = null
    this.changed()
  }

  dispose(): void {
    this.disposed = true
    this.clearTimer()
    this.req.cancel()
    this.generation += 1
  }

  private async runSearch(mode: 'initial' | 'more', gen: number): Promise<void> {
    const source = this.source
    if (!source || this.disposed || gen !== this.generation) return

    const prevOffset = mode === 'more' ? this.rawOffset : 0
    const ticket = this.req.begin()

    if (mode === 'more') {
      this.state = 'loadingMore'
      this.loadMoreError = null
    } else {
      this.state = 'loading'
      this.error = null
      this.loadMoreError = null
    }
    this.changed()

    const res = await source.search({
      q: this.query,
      kind: this.kind,
      offset: prevOffset,
      signal: ticket.signal,
    })

    if (!res || this.disposed || !ticket.isCurrent() || gen !== this.generation || this.source !== source) {
      return
    }

    if (res.ok) {
      if (mode === 'more') {
        const seen = new Set(this.items.map((r) => recordKey(r)))
        const fresh = res.items.filter((r) => !seen.has(recordKey(r)))
        this.items = [...this.items, ...fresh]
        this.rawOffset = prevOffset + res.rawCount
        const progressed = res.rawCount > 0 && this.rawOffset > prevOffset
        this.hasMore = res.hasMore && progressed
      } else {
        const seen = new Set<string>()
        const deduped: T[] = []
        for (const item of res.items) {
          const k = recordKey(item)
          if (seen.has(k)) continue
          seen.add(k)
          deduped.push(item)
        }
        this.items = deduped
        this.rawOffset = res.rawCount
        this.hasMore = res.hasMore && res.rawCount > 0
      }
      this.state = 'loaded'
      this.error = null
      this.loadMoreError = null
    } else {
      if (mode === 'more' && this.items.length > 0) {
        this.state = 'loaded'
        this.loadMoreError = res.message
      } else {
        this.items = []
        this.rawOffset = 0
        this.hasMore = false
        this.state = 'failed'
        this.error = res.message
      }
    }
    this.changed()
  }
}
