import { newKey } from '../../core/key.ts'
import { readMessage } from '../sessions/outcome.ts'
import { Model, UNREADABLE_RESPONSE, type AcademyContext, type APIError, type RequestPort } from '../sessions/port.ts'
import type { GroupChangePreview, GroupChangeProblem, GroupInput, StudentPage, StudentRow } from './contract.ts'
import type { CommandOutcome, TeachingDeps } from './models.ts'

/** A failure's message for the screen (auth and access failures are handled by the owner). */
function messageOf(error: APIError): string {
  if (error.kind === 'rejected') return error.failure.message
  if (error.kind === 'network' || error.kind === 'server') return readMessage(error)
  return error.kind === 'forbidden' ? 'You no longer have access to this academy.' : 'Something went wrong. Try again.'
}

/** Group capacity text field → the API value: empty is unlimited; otherwise a whole number ≥ 1. */
export function parseCapacity(text: string): number | null | 'invalid' {
  const trimmed = text.trim()
  if (!trimmed) return null
  return /^\d{1,5}$/.test(trimmed) && Number(trimmed) >= 1 ? Number(trimmed) : 'invalid'
}

/** The first problem a group save would hit (web rules; the server decides). */
export function groupProblem(input: { name: string; levelId: string | null; capacity: string; notes: string }): string | null {
  const name = input.name.trim()
  if (name.length < 2 || name.length > 100) return 'Enter a name of 2 to 100 characters.'
  if (!input.levelId) return 'Choose a grade.'
  if (parseCapacity(input.capacity) === 'invalid') return 'Capacity is a whole number of at least 1, or empty for no limit.'
  if (input.notes.trim().length > 2000) return 'Keep notes to 2000 characters or fewer.'
  return null
}

const PROBLEMS: Record<GroupChangeProblem, [string, string]> = {
  missing: ['no longer exists', 'no longer exist'],
  stale: ['changed since you selected it', 'changed since you selected them'],
  archived: ['is archived', 'are archived'],
  incompatible: ['is in another grade or track', 'are in another grade or track'],
}

/** "2 changed since you selected them · 1 is archived", or null when nothing blocks the change. */
export function problemSummary(problems: Record<GroupChangeProblem, number>): string | null {
  const parts = (Object.keys(PROBLEMS) as GroupChangeProblem[]).filter((p) => problems[p] > 0)
    .map((p) => `${problems[p]} ${PROBLEMS[p][problems[p] === 1 ? 0 : 1]}`)
  return parts.length ? parts.join(' · ') : null
}

/**
 * Group commands (managers) and bulk placement through the student group commands. Creation isn't idempotent on the
 * server (a repeat is GROUP_NAME_TAKEN); an unanswered request is reported as uncertain and the caller reloads.
 */
export class GroupCommands extends Model {
  busy = false
  private readonly deps: TeachingDeps
  readonly context: AcademyContext

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  private get base() {
    return `api/v1/academies/${this.context.academyId}`
  }

  create(input: GroupInput) {
    return this.run((api) => api.post(`${this.base}/groups`, input, { structuredErrors: true }))
  }

  update(groupId: string, input: GroupInput, expectedUpdatedAt: string) {
    // PATCH carries an Idempotency-Key; the version check is what keeps a repeat from overwriting a newer edit.
    return this.run((api) => api.patch(`${this.base}/groups/${groupId}`, { ...input, expected_updated_at: expectedUpdatedAt }, { structuredErrors: true, idempotencyKey: newKey() }))
  }

  archive(groupId: string) {
    return this.run((api) => api.post(`${this.base}/groups/${groupId}/archive`, {}, { structuredErrors: true }))
  }

  /** Fresh placement of `records` and what blocks moving them to `groupId` (null: removes them from their group). */
  async preview(academicYearId: string, records: readonly { id: string; version: number }[], groupId: string | null): Promise<{ ok: true; preview: GroupChangePreview } | { ok: false; message: string }> {
    const result = await this.deps.api.post<GroupChangePreview>(`${this.base}/students/group-preview`, { academic_year_id: academicYearId, records, group_id: groupId }, { structuredErrors: true })
    if (!this.deps.isCurrent(this.context)) return { ok: false, message: 'The academy changed.' }
    if (result.ok) return { ok: true, preview: result.value }
    if (result.error.kind === 'unauthenticated') void this.deps.owner.onUnauthenticated()
    if (result.error.kind === 'forbidden') void this.deps.owner.onForbidden()
    return { ok: false, message: messageOf(result.error) }
  }

  /** All or nothing with each record's version; records already there are unchanged. Not retried automatically. */
  move(academicYearId: string, records: readonly { id: string; version: number }[], groupId: string | null) {
    return this.run((api) => api.post(`${this.base}/students/group`, { academic_year_id: academicYearId, records, group_id: groupId }, { structuredErrors: true }))
  }

  private async run(send: (api: RequestPort) => ReturnType<RequestPort['post']>): Promise<CommandOutcome | null> {
    if (this.busy || !this.deps.isCurrent(this.context)) return null
    this.busy = true
    this.changed()
    try {
      const result = await send(this.deps.api)
      if (!this.deps.isCurrent(this.context)) return null
      if (result.ok) return { ok: true, id: (result.value as { id?: string | null } | null)?.id ?? null }
      const { error } = result
      if (error.kind === 'unauthenticated') { void this.deps.owner.onUnauthenticated(); return null }
      if (error.kind === 'forbidden') { void this.deps.owner.onForbidden(); return { ok: false, message: 'You no longer have access to this academy.', uncertain: false } }
      if (error.kind === 'rejected') {
        const { status, code, message } = error.failure
        const uncertain = status === 429 || status >= 500 || code === UNREADABLE_RESPONSE
        return { ok: false, message: uncertain ? "Couldn't confirm the change. Reload before trying again." : message, uncertain }
      }
      return { ok: false, message: "Couldn't confirm the change. Reload before trying again.", uncertain: true }
    } finally {
      this.busy = false
      this.changed()
    }
  }
}

/**
 * The open year's active students for placement, from the student directory (versions included), searched by the
 * server; `group` narrows to one group's members. Newest search wins.
 */
export class StudentDirectory extends Model {
  state: 'idle' | 'loading' | 'loaded' | 'failed' = 'idle'
  rows: readonly StudentRow[] = []
  academicYearId: string | null = null
  total = 0
  /** Every matching student is in `rows` (false when the page bound stopped first). */
  complete = false
  message: string | null = null
  private generation = 0
  private readonly deps: TeachingDeps
  readonly context: AcademyContext

  constructor(context: AcademyContext, deps: TeachingDeps) {
    super()
    this.context = context
    this.deps = deps
  }

  /**
   * Loads matching students. `all` follows every page (100 each, at most 20 pages) so a large group's members all
   * carry versions; `size` reads one small page (the open year's id only).
   */
  async load(filter: { search?: string; level?: string | null; group?: string | null }, options: { all?: boolean; size?: 15 | 100 } = {}): Promise<void> {
    const generation = ++this.generation
    this.state = 'loading'
    this.changed()
    const size = options.size ?? 100
    const params = ['status=active', `size=${size}`]
    if (filter.search?.trim()) params.push(`q=${encodeURIComponent(filter.search.trim().slice(0, 100))}`)
    if (filter.level) params.push(`level=${encodeURIComponent(filter.level)}`)
    if (filter.group) params.push(`group=${encodeURIComponent(filter.group)}`)
    const rows: StudentRow[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await this.deps.api.get<StudentPage>(`api/v1/academies/${this.context.academyId}/students?${params.join('&')}${page > 1 ? `&page=${page}` : ''}`)
      if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
      if (!result.ok) {
        if (result.error.kind === 'unauthenticated') void this.deps.owner.onUnauthenticated()
        if (result.error.kind === 'forbidden') void this.deps.owner.onForbidden()
        this.state = 'failed'
        this.message = messageOf(result.error)
        return this.changed()
      }
      rows.push(...result.value.students)
      this.total = result.value.total
      this.academicYearId = result.value.academic_year_id
      if (!options.all || !result.value.students.length || rows.length >= result.value.total) break
    }
    this.rows = rows
    this.complete = rows.length >= this.total
    this.state = 'loaded'
    this.message = null
    this.changed()
  }
}

const MAX_PAGES = 20

/** "Groups changed": a group or placement command succeeded; open group lists and pages reload. */
export const groupEvents = (() => {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    emit() {
      for (const listener of listeners) listener()
    },
  }
})()
