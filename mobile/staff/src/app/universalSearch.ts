import type { SearchHit } from '../features/concerns/api.ts'
import type { ConcernLinkRecord } from '../features/records/contract.ts'
import type { RecordSearchResult, RecordSearchSource } from '../features/records/sources.ts'

export type SearchCategory = 'students' | 'groups' | 'sessions' | 'schedules' | 'assessments' | 'lessons' | 'concerns'

export const SEARCH_CATEGORIES: readonly Readonly<{ key: SearchCategory; title: string; icon: string }>[] = [
  { key: 'students', title: 'Students', icon: 'users' },
  { key: 'groups', title: 'Groups', icon: 'user-group' },
  { key: 'sessions', title: 'Sessions', icon: 'calendar-03' },
  { key: 'schedules', title: 'Schedules', icon: 'calendar-clock' },
  { key: 'assessments', title: 'Assessments', icon: 'checkmark-square-02' },
  { key: 'lessons', title: 'Lessons', icon: 'book-open-01' },
  { key: 'concerns', title: 'Concerns', icon: 'bubble-chat' },
]

export type SearchEntry =
  | Readonly<{
      key: string
      kind: 'record'
      category: Exclude<SearchCategory, 'concerns'>
      title: string
      detail: string | null
      icon: string
      record: ConcernLinkRecord
    }>
  | Readonly<{
      key: string
      kind: 'concern'
      category: 'concerns'
      title: string
      detail: string | null
      icon: string
      hit: SearchHit
    }>

export type SearchSection = Readonly<{
  category: SearchCategory
  title: string
  items: readonly SearchEntry[]
}>

export type UniversalSearchState = Readonly<{
  status: 'idle' | 'loading' | 'loaded' | 'failed'
  sections: readonly SearchSection[]
  error: string | null
  partialError: string | null
}>

export type UniversalSearchDeps = Readonly<{
  recordSource: Pick<RecordSearchSource<ConcernLinkRecord>, 'search'>
  searchConcerns: (q: string, signal: AbortSignal) => Promise<{ ok: true; hits: readonly SearchHit[] } | { ok: false; message: string } | null>
}>

function categoryOfRecord(record: ConcernLinkRecord): Exclude<SearchCategory, 'concerns'> | null {
  switch (record.kind) {
    case 'student': return 'students'
    case 'group': return 'groups'
    case 'session': return 'sessions'
    case 'schedule': return 'schedules'
    case 'assignment':
    case 'exam': return 'assessments'
    case 'content_lesson': return 'lessons'
    default: return null
  }
}

const ICON_BY_CATEGORY = new Map(SEARCH_CATEGORIES.map((c) => [c.key, c.icon]))

export function groupSearchResults(
  records: readonly ConcernLinkRecord[],
  concerns: readonly SearchHit[],
): SearchSection[] {
  const buckets = new Map<SearchCategory, SearchEntry[]>()
  for (const cat of SEARCH_CATEGORIES) buckets.set(cat.key, [])

  for (const record of records) {
    if (record.label === null) continue
    const category = categoryOfRecord(record)
    if (!category) continue
    const detail = [record.info, record.level].filter(Boolean).join(' · ') || null
    buckets.get(category)!.push({
      key: `record:${record.kind}:${record.id}`,
      kind: 'record',
      category,
      title: record.label,
      detail,
      icon: ICON_BY_CATEGORY.get(category) ?? 'search-01',
      record,
    })
  }

  const seenConcerns = new Set<string>()
  for (const hit of concerns) {
    const key = `concern:${hit.concernId}:${hit.messageId ?? 'title'}`
    if (seenConcerns.has(key)) continue
    seenConcerns.add(key)
    const detail = [hit.authorName, hit.body].filter(Boolean).join(': ') || (hit.status === 'settled' ? 'Settled' : null)
    buckets.get('concerns')!.push({
      key,
      kind: 'concern',
      category: 'concerns',
      title: hit.title,
      detail,
      icon: 'bubble-chat',
      hit,
    })
  }

  return SEARCH_CATEGORIES
    .map((cat) => ({ category: cat.key, title: cat.title, items: buckets.get(cat.key)! }))
    .filter((section) => section.items.length > 0)
}

/**
 * Fans out a staff search query across the academy's existing per-domain search endpoints (students, groups,
 * sessions, schedules, assessments, lessons, and concerns) in parallel, returning grouped results and surfacing
 * partial failures without discarding succeeded domains.
 */
export async function runUniversalSearch(
  query: string,
  deps: UniversalSearchDeps,
  signal: AbortSignal,
): Promise<UniversalSearchState | null> {
  const trimmed = query.trim()
  if (!trimmed) return { status: 'idle', sections: [], error: null, partialError: null }

  const [recordResult, concernResult]: [
    RecordSearchResult<ConcernLinkRecord> | null,
    { ok: true; hits: readonly SearchHit[] } | { ok: false; message: string } | null,
  ] = await Promise.all([
    deps.recordSource.search({ q: trimmed, kind: null, offset: 0, signal }),
    deps.searchConcerns(trimmed, signal),
  ])

  if (signal.aborted) return null

  const recordsOk = recordResult?.ok === true
  const concernsOk = concernResult?.ok === true
  if (!recordsOk && !concernsOk) {
    if (recordResult === null && concernResult === null) return null
    const message = (recordResult && !recordResult.ok ? recordResult.message : null)
      ?? (concernResult && !concernResult.ok ? concernResult.message : null)
      ?? "Couldn't complete search. Try again."
    return { status: 'failed', sections: [], error: message, partialError: null }
  }

  const records = recordsOk ? recordResult.items : []
  const hits = concernsOk ? concernResult.hits : []
  const partialError = (recordsOk && recordResult.partialError)
    || (!recordsOk ? 'Some entity types could not load.' : null)
    || (!concernsOk && concernResult !== null ? 'Concerns could not load.' : null)

  return {
    status: 'loaded',
    sections: groupSearchResults(records, hits),
    error: null,
    partialError,
  }
}
