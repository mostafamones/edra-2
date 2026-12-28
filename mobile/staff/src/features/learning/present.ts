// Pure Learning rules for the companion: labels, filters, material editing and publication timing. The server
// decides permissions, attachment compatibility and readiness; these only shape what is sent.
import type { Catalog, Prerequisite, DraftItem, LessonAsset, LessonDetail, LessonDocument, LessonRow, LessonState } from './contract.ts'

export type LessonFilter = 'all' | 'published' | 'review' | 'draft' | 'archived'

export const STATE_LABEL: Record<LessonState, string> = { draft: 'Draft', review: 'In review', published: 'Published', archived: 'Archived' }

/** The row's status as the web shows it: a published lesson awaiting review reads In review. */
export const rowStatus = (row: Pick<LessonRow, 'state' | 'in_review'>): LessonState => (row.in_review && row.state !== 'archived' ? 'review' : row.state)

export function matchesFilter(row: Pick<LessonRow, 'state' | 'in_review'>, filter: LessonFilter) {
  if (filter === 'all') return row.state !== 'archived'
  if (filter === 'review') return row.in_review && row.state !== 'archived'
  return row.state === filter
}

export function materialSummary(m: LessonRow['material']): string {
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null)
  return [part(m.videos, 'video', 'videos'), part(m.documents, 'document', 'documents'), part(m.assessments, 'assessment', 'assessments')]
    .filter(Boolean).join(' · ') || 'No materials'
}

export type MaterialCount = { icon: 'video-01' | 'file-02' | 'file-edit'; count: number }

/** Non-zero material counts in catalog display order (videos, documents, assessments). */
export function materialCounts(m: LessonRow['material']): MaterialCount[] {
  const items: MaterialCount[] = []
  if (m.videos > 0) items.push({ icon: 'video-01', count: m.videos })
  if (m.documents > 0) items.push({ icon: 'file-02', count: m.documents })
  if (m.assessments > 0) items.push({ icon: 'file-edit', count: m.assessments })
  return items
}

/** The working draft's state as delivery.html names it. */
export function draftStatus(detail: Pick<LessonDetail, 'state' | 'in_review' | 'changed' | 'published_version' | 'feedback'>): string {
  if (detail.state === 'archived') return 'Archived'
  if (detail.in_review) return 'In review'
  if (detail.feedback.length && detail.changed) return 'Changes requested'
  if (!detail.changed && detail.published_version > 0) return 'Published'
  return 'Draft'
}

/** Live revision metadata when published and not archived; omitted otherwise (never v0). */
export function liveRevision(detail: Pick<LessonDetail, 'state' | 'published_revision'>): { short: string; spoken: string } | null {
  if (detail.state === 'archived' || detail.published_revision <= 0) return null
  return { short: `v${detail.published_revision}`, spoken: `Version ${detail.published_revision} live` }
}

export type CatalogSection = {
  key: string
  title: string
  path: string
  program: string | null
  section?: Catalog['sections'][number]
  lessons: LessonRow[]
}

/** Lessons of one program grouped by their section ID (or path), in authored order (the server sorts). */
export function catalogSections(catalog: Catalog, programId: string | null, filter: LessonFilter, search: string): CatalogSection[] {
  const q = search.trim().toLocaleLowerCase()
  const rows = catalog.lessons.filter((l) => (!programId || l.program_id === programId) && matchesFilter(l, filter)
    && (!q || l.title.toLocaleLowerCase().includes(q) || l.section_path.some((s) => s.toLocaleLowerCase().includes(q))))
  const byId = new Map(catalog.sections.map(s => [s.id, s]))
  const sections = new Map<string, CatalogSection>()
  for (const row of rows) {
    const program = catalog.programs.find((p) => p.id === row.program_id)
    const path = row.section_path.length ? row.section_path.join(' › ') : 'Lessons'
    const title = row.section_path.at(-1) || 'Lessons'
    const programTitle = program ? programLabel(program) : null
    const key = `${row.program_id}|${row.section_id ?? JSON.stringify(row.section_path)}`
    if (!sections.has(key)) sections.set(key, { key, title, path, program: programTitle, section: row.section_id ? byId.get(row.section_id) : undefined, lessons: [] })
    sections.get(key)!.lessons.push(row)
  }
  return [...sections.values()]
}

export const programLabel = (p: { level_name: string; track_name: string | null }) => (p.track_name ? `${p.level_name} · ${p.track_name}` : p.level_name)

/**
 * A lesson's program as Schedules rows show an audience: the grade, and the track only when the program has one. The
 * server labels a program "Grade · Track", or "Grade · All tracks" without one; "All tracks" is never shown.
 */
export function programParts(program: { label: string; track_id: string | null }): { level: string; track: string | null } {
  const at = program.label.indexOf(' · ')
  if (at < 0) return { level: program.label, track: null }
  return { level: program.label.slice(0, at), track: program.track_id ? program.label.slice(at + 3) || null : null }
}

/** Canonical JSON for comparing drafts (unsaved changes). */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(value)
}

/** The rows of the material list: top-level items with the documents attached to a video and the answers of an assessment under them. */
export function materialBlocks(items: readonly DraftItem[]): { item: DraftItem; children: DraftItem[] }[] {
  const blocks: { item: DraftItem; children: DraftItem[] }[] = []
  for (const item of items) {
    const parent = blocks.at(-1)
    if (item.attached && parent?.item.kind === 'explanation') parent.children.push(item)
    else if (item.kind === 'answer' && item.assessment_id) {
      const owner = blocks.find((b) => b.item.kind === 'assessment' && b.item.assessment_id === item.assessment_id)
      if (owner) owner.children.push(item)
      else blocks.push({ item, children: [] })
    } else blocks.push({ item, children: [] })
  }
  return blocks
}

/** The items in stored order for blocks (attached documents right after their video; answers kept as they were). */
const flatten = (blocks: { item: DraftItem; children: DraftItem[] }[]) => blocks.flatMap((b) => [b.item, ...b.children])

/** Moves a top-level block (with its attached documents and answers) up or down. */
export function moveBlock(items: readonly DraftItem[], index: number, delta: -1 | 1): DraftItem[] {
  const blocks = materialBlocks(items)
  const target = index + delta
  if (index < 0 || target < 0 || target >= blocks.length) return [...items]
  ;[blocks[index], blocks[target]] = [blocks[target]!, blocks[index]!]
  // An attached document may only follow a video: a block moved off its video becomes standalone.
  return flatten(blocks).map((item, i, all) => (item.attached && !precededByVideo(all, i) ? withoutAttached(item) : item))
}

function precededByVideo(items: readonly DraftItem[], index: number) {
  for (let i = index - 1; i >= 0; i--) {
    if (!items[i]!.attached) return items[i]!.kind === 'explanation'
  }
  return false
}

const withoutAttached = (item: DraftItem): DraftItem => {
  const { attached: _attached, ...rest } = item
  return rest
}

/** Removes an item. Removing an assessment keeps its answers as ordinary material (the web rule); a video's attached documents stay standalone. */
export function removeItem(items: readonly DraftItem[], id: string): DraftItem[] {
  const removed = items.find((i) => i.id === id)
  const kept = items.filter((i) => i.id !== id)
  return kept.map((item, i, all) => {
    if (removed?.kind === 'assessment' && item.kind === 'answer' && item.assessment_id === removed.assessment_id) {
      const { assessment_id: _a, assessment_kind: _k, ...rest } = item
      return { ...rest, kind: 'document' as const }
    }
    return item.attached && !precededByVideo(all, i) ? withoutAttached(item) : item
  })
}

/** An uploaded file's item: a video is an explanation, anything else a document. */
export function itemForAsset(asset: Pick<LessonAsset, 'id' | 'kind' | 'name'>, id: string): DraftItem {
  return { id, kind: asset.kind === 'video' ? 'explanation' : 'document', title: asset.name.replace(/\.[a-z0-9]{1,5}$/i, '') || asset.name, asset_id: asset.id }
}

export function draftProblem(draft: LessonDocument): string | null {
  const title = draft.title.trim()
  if (!title) return 'Enter a title.'
  if (title.length > 200) return 'Keep the title to 200 characters or fewer.'
  if (draft.description.length > 10000) return 'Keep the description to 10,000 characters or fewer.'
  if (!Number.isInteger(draft.access_days) || draft.access_days < 1) return 'Enter at least one day of access.'
  if (draft.items.some((i) => !i.title.trim())) return 'Every material needs a title.'
  return null
}

/** Readiness the web checks before publishing (the server decides): a ready explanation video and every attached upload ready. */
export function publishBlockers(draft: LessonDocument, assets: readonly LessonAsset[]): string[] {
  const byId = new Map(assets.map((a) => [a.id, a]))
  const out: string[] = []
  const videos = draft.items.filter((i) => i.kind === 'explanation')
  if (!videos.some((v) => v.asset_id && byId.get(v.asset_id)?.status === 'ready')) out.push('Add at least one ready explanation video before publishing.')
  if (draft.items.some((i) => i.asset_id && byId.get(i.asset_id) && byId.get(i.asset_id)!.status !== 'ready')) out.push('Wait until every attached upload is ready before publishing.')
  return out
}

export const ASSET_STATUS: Record<string, string> = { uploading: 'Uploading', processing: 'Processing', ready: 'Ready', failed: 'Failed', deleting: 'Deleting' }

/** "YYYY-MM-DD" and "HH:mm" as the web's schedule form; null when either is malformed. */
export function scheduleInput(date: string, time: string): { date: string; time: string } | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time.trim())
  if (!d || !t) return null
  const day = new Date(Date.UTC(+d[1]!, +d[2]! - 1, +d[3]!))
  if (day.getUTCMonth() !== +d[2]! - 1 || day.getUTCDate() !== +d[3]!) return null
  return { date: date.trim(), time: time.trim() }
}

/** "18 min", "1 h 5 min": a total running time, rounded to the minute (under a minute reads "<1 min"). */
export function runtimeLabel(seconds: number): string | null {
  if (seconds <= 0) return null
  const minutes = Math.round(seconds / 60)
  if (minutes < 1) return '<1 min'
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}

/** The lesson page's key figures: videos, their total running time (known durations only) and assessments. */
export function lessonStats(items: readonly DraftItem[], assets: ReadonlyMap<string, Pick<LessonAsset, 'duration_seconds'>>) {
  const videos = items.filter((i) => i.kind === 'explanation')
  const seconds = videos.reduce((sum, v) => sum + ((v.asset_id && assets.get(v.asset_id)?.duration_seconds) || 0), 0)
  return { videos: videos.length, runtime: runtimeLabel(seconds), assessments: items.filter((i) => i.kind === 'assessment').length }
}

/** Cairo calendar day of an instant ("YYYY-MM-DD"). */
const zoneDay = (at: Date, zone: string) => at.toLocaleDateString('en-CA', { timeZone: zone })

/** "Today, 2:00 PM", "Yesterday, 9:15 AM", or the day and time ("24 Oct · 2:00 PM"), as the web's history. */
export function historyWhen(at: string, now: Date, zone: string, format: (iso: string) => string): string {
  const day = zoneDay(new Date(at), zone)
  const time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone })
  if (day === zoneDay(now, zone)) return `Today, ${time}`
  if (day === zoneDay(new Date(now.getTime() - 86_400_000), zone)) return `Yesterday, ${time}`
  return format(at)
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", "4 months ago". */
export function timeAgo(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000)
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`
  if (minutes < 1) return 'just now'
  if (minutes < 60) return ago(minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return ago(hours, 'hour')
  const days = Math.floor(hours / 24)
  if (days < 30) return ago(days, 'day')
  return days < 365 ? ago(Math.floor(days / 30), 'month') : ago(Math.floor(days / 365), 'year')
}

/** "Mona", "Mona, Omar", "Mona, 2 others": first names, as the web's history. */
export function authorNames(names: readonly string[]): string {
  const first = names.map((n) => n.trim().split(/\s+/)[0] ?? n)
  if (first.length <= 2) return first.join(', ')
  const others = first.length - 1
  return `${first[0]}, ${others} other${others === 1 ? '' : 's'}`
}

export const formatDuration = (seconds: number | null) => {
  if (!seconds) return null
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Lesson settings (the web editor's Access requirements): coupon suggestion and prerequisite edits.

function words(value: string) {
  return value.normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/** English revision/review/recap words and Arabic مراجعة/ملخص patterns (web coupon-suggestion.ts). */
export function isRevision(value: string) {
  return words(value).some((word) => /^(revision|revisions|revise|revised|review|reviews|recap|recaps|recapitulation)$/.test(word)
    || /^(?:ال)?(?:مراجعه|مراجعات|تلخيص|ملخص|ملخصات)$/.test(word))
}

/** A naming hint only, as on the web: a coupon type matching the title's revision intent; it never changes the choice itself. */
export function suggestCoupon(title: string, selectedId: string | null | undefined, types: readonly { id: string; name: string }[]) {
  if (words(title).join('').length < 3) return null
  const revision = isRevision(title)
  const selected = types.find((type) => type.id === selectedId)
  if (selected && isRevision(selected.name) === revision) return null
  if (!revision && !selected) return null
  const titleWords = new Set(words(title))
  const score = (type: { name: string }) => words(type.name).filter((word) => titleWords.has(word)).length + (!revision && /^(regular|standard|عادي|العادي)$/i.test(type.name.trim()) ? 2 : 0)
  return [...types].filter((type) => type.id !== selectedId && isRevision(type.name) === revision)
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))[0] ?? null
}

/** Chosen requirements grouped by source lesson, in the order first chosen. */
export function prerequisiteGroups(prerequisites: readonly Prerequisite[]) {
  const groups: { lessonId: string; access: boolean; assessments: Prerequisite[] }[] = []
  for (const p of prerequisites) {
    let group = groups.find((g) => g.lessonId === p.lesson_id)
    if (!group) groups.push(group = { lessonId: p.lesson_id, access: false, assessments: [] })
    if (p.kind === 'access') group.access = true
    else group.assessments.push(p)
  }
  return groups
}

/**
 * Toggles one requirement. A lesson requirement is prior activation; choosing one of its assessments requires its
 * official submission (which also needs activation, so the lesson stays chosen). Removing the lesson removes its
 * assessment requirements.
 */
export function togglePrerequisite(list: readonly Prerequisite[], next: Prerequisite): Prerequisite[] {
  const same = (p: Prerequisite) => p.lesson_id === next.lesson_id && p.kind === next.kind && p.assessment_id === next.assessment_id
  if (list.some(same)) {
    return next.kind === 'access' ? list.filter((p) => p.lesson_id !== next.lesson_id) : list.filter((p) => !same(p))
  }
  const withLesson = list.some((p) => p.lesson_id === next.lesson_id && p.kind === 'access') || next.kind === 'access'
    ? [...list] : [...list, { lesson_id: next.lesson_id, kind: 'access' as const }]
  return [...withLesson, next]
}
