import { ApiError, UNCODED_ERROR, type ApiClient } from '../../core/api.ts'
import { Model } from '../../core/model.ts'
import type { AcademyContext, AccountScope } from '../../core/ownership.ts'

/** `unsupported`: an older deployment without the endpoint (uncoded 404/405); not an empty result. */
export type ReadStatus = 'idle' | 'loading' | 'loaded' | 'failed' | 'unsupported'

export type AcademyReadDeps<T> = Readonly<{
  api: Pick<ApiClient, 'get'>
  scope: AccountScope
  path: (academyId: string) => string
  /** Decodes one response for the academy it was read from. */
  decode: (json: unknown, academyId: string) => T
  isCurrent: (context: AcademyContext) => boolean
  /** Scope-bound sign-out. */
  onUnauthenticated: () => void | Promise<void>
  /** Revalidates academy access (a suspended or removed membership drops the academy). */
  onForbidden: () => void | Promise<void>
}>

/**
 * One academy-scoped read for the selected academy. Only the newest load for the current context commits; a stale
 * 401/403 neither signs out nor clears a newer context. A failed refresh keeps the last value of the same context;
 * a context change drops it at once, so another academy's data is never shown.
 */
export class AcademyRead<T> extends Model {
  status: ReadStatus = 'idle'
  value: T | null = null
  context: AcademyContext | null = null
  private readonly deps: AcademyReadDeps<T>
  private generation = 0

  constructor(deps: AcademyReadDeps<T>) {
    super()
    this.deps = deps
  }

  async load(next: AcademyContext | null = this.context): Promise<void> {
    const { scope, isCurrent } = this.deps
    if (next !== this.context) this.value = null
    this.context = next
    const generation = ++this.generation
    if (!next) {
      this.status = 'idle'
      return this.changed()
    }
    this.status = 'loading'
    this.changed()
    const stale = () => generation !== this.generation || this.context !== next || !isCurrent(next) || !scope.isActive
    try {
      const value = await this.deps.api.get(this.deps.path(next.academyId), { signal: scope.signal, structuredErrors: true, decode: (json) => this.deps.decode(json, next.academyId) })
      if (stale()) return
      this.value = value
      this.status = 'loaded'
    } catch (error) {
      if (stale()) return
      const kind = error instanceof ApiError ? error.kind : 'network'
      if (kind === 'unauthenticated') return void this.deps.onUnauthenticated()
      const status = error instanceof ApiError ? error.failure?.status : undefined
      if (kind === 'forbidden' || status === 403) {
        this.value = null
        this.status = 'idle'
        this.changed()
        return void this.deps.onForbidden()
      }
      if (kind === 'cancelled') this.status = this.value ? 'loaded' : 'idle'
      // A route the server doesn't have answers without an API error code.
      else if ((status === 404 || status === 405) && error instanceof ApiError && error.failure?.code === UNCODED_ERROR) {
        this.value = null
        this.status = 'unsupported'
      } else this.status = 'failed'
    }
    this.changed()
  }
}
